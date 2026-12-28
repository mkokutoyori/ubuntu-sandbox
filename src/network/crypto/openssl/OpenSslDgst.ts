import { isEdwards } from '@/network/pki/rawKeys';
import { providersWereRequested } from './OpenSslProviders';
import { canSign } from '@/network/pki/signatureAlgorithms';
import { CANNOT_SIGN } from './OpenSslCertificateSigning';
import { bytesToBase64, bytesToFileText, bytesToHex, fileTextToBytes, utf8ToBytes } from '@/crypto/encoding';
import { hmac } from '@/crypto/mac';
import { strerror } from '@/network/core/Errno';
import { publicKeyOf, type PkiPrivateKey, type PkiPublicKey } from '@/network/pki/PkiKeyPair';
import { fail, type OpenSslHost, type OpenSslResult } from './OpenSslHost';
import { findDigest, digestFetchFailure, unavailableDigestErrors, SUPPORTED_DIGEST_NAMES, type OpenSslDigest } from './OpenSslDigests';
import { DIRECTORY_READ, openFailed, printErrors, readFilenameFailed, withErrors, type QueuedError } from './OpenSslErrorQueue';
import { finishWith, type Loaded } from './OpenSslIo';
import { keyTypeName, loadPrivateKey, loadPublicKey, passPhraseFailure, passPhraseSource } from './OpenSslKeys';
import {
  header, HELP_OPTION, numberError, option, parameters, parseCommandLine, parseLong, PROVIDER_OPTIONS, RANDOM_OPTIONS, section,
  type OptionTable,
} from './OpenSslOptions';
import {
  largestSignature,
  applyKeyOption, defaultSettings, settingsForKey, signatureDigestRefusal, signDigestValue, signatureIsUnreadable, verifyDigestValue, type KeyOperationSettings,
} from './OpenSslSigning';

const DGST_ENTRIES = [
  header('Usage: %s [options] [file...]\n'),
  section('General'), HELP_OPTION, option('list', '-', 'List digests'),
  option('engine', 's', 'Use engine e, possibly a hardware device'),
  option('engine_impl', '-', 'Also use engine given by -engine for digest operations'),
  option('passin', 's', 'Input file pass phrase source'),
  section('Output'),
  option('c', '-', 'Print the digest with separating colons'),
  option('r', '-', 'Print the digest in coreutils format'),
  option('out', '>', 'Output to filename rather than stdout'),
  option('keyform', 'f', 'Key file format (ENGINE, other values ignored)'),
  option('hex', '-', 'Print as hex dump'),
  option('binary', '-', 'Print in binary form'),
  option('xoflen', 'p', 'Output length for XOF algorithms'),
  option('d', '-', 'Print debug info'),
  option('debug', '-', 'Print debug info'),
  section('Signing'),
  option('sign', 's', 'Sign digest using private key'),
  option('verify', 's', 'Verify a signature using public key'),
  option('prverify', 's', 'Verify a signature using private key'),
  option('sigopt', 's', 'Signature parameter in n:v form'),
  option('signature', '<', 'File with signature to verify'),
  option('hmac', 's', 'Create hashed MAC with key'),
  option('mac', 's', 'Create MAC (not necessarily HMAC)'),
  option('macopt', 's', 'MAC algorithm parameters in n:v form or key'),
  option('', '-', 'Any supported digest'),
  option('fips-fingerprint', '-', 'Compute HMAC with the key used in OpenSSL-FIPS fingerprint'),
  ...RANDOM_OPTIONS, ...PROVIDER_OPTIONS,
  parameters, option('file', '', 'Files to digest (optional; default is stdin)'),
];

const FIPS_FINGERPRINT_KEY = 'etaonrishdlcupfm';

function supportedDigests(): string {
  let text = 'Supported digests:\n';
  SUPPORTED_DIGEST_NAMES.forEach((name, index) => { text += `-${name.padEnd(25)}${(index + 1) % 3 === 0 ? '\n' : ' '}`; });
  return `${text}\n`;
}

function escapedFilename(name: string): { readonly text: string; readonly prefix: string } {
  return name.includes('\n') ? { text: name.replace(/\n/g, '\\n'), prefix: '\\' } : { text: name, prefix: '' };
}

type SigningKey =
  | { readonly kind: 'sign'; readonly key: PkiPrivateKey }
  | { readonly kind: 'verify'; readonly key: PkiPublicKey; readonly signature: Uint8Array };

interface MacKey { readonly kind: 'hmac'; readonly key: Uint8Array }

function macKeyFrom(name: string, options: readonly string[]): MacKey | string {
  if (name.toUpperCase() !== 'HMAC') return `openssl: '-mac ${name}' is not implemented in this simulator`;
  for (const given of options) {
    if (given.startsWith('key:')) return { kind: 'hmac', key: utf8ToBytes(given.slice(4)) };
    if (/^hexkey:([0-9a-fA-F]{2})+$/.test(given)) {
      return { kind: 'hmac', key: Uint8Array.from(given.slice(7).match(/../g)!.map((pair) => Number.parseInt(pair, 16))) };
    }
    return `MAC parameter error "${given}"`;
  }
  return 'Error generating HMAC key';
}

function verificationKey(host: OpenSslHost, path: string, usePublic: boolean, passPhrase: string | null): Loaded<PkiPublicKey> {
  if (usePublic) return loadPublicKey(host, path);
  const loadedKey = loadPrivateKey(host, path, passPhrase);
  return loadedKey.ok === false ? loadedKey : { ok: true, value: publicKeyOf(loadedKey.value) };
}

export const digestTable = (prog: string): OptionTable => ({ prog, entries: DGST_ENTRIES });

export function runDgst(host: OpenSslHost, argv: readonly string[], prog = 'dgst'): OpenSslResult {
  const table = digestTable(prog);
  const parsed = parseCommandLine(table, argv);
  if (parsed.ok === false) return parsed.result;
  const { line } = parsed;
  if (line.has('list')) return { output: supportedDigests(), stderr: '', exitCode: 0 };

  const keyOption = line.lastOf(['sign', 'verify', 'prverify']);
  const keyFile = keyOption === undefined ? undefined : line.value(keyOption);
  const verifying = line.has('verify') || line.has('prverify');
  if (keyFile !== undefined && line.rest.length > 1) return fail(`${prog}: Can only sign or verify one file.`);

  const digestName = line.unknown ?? (prog === 'dgst' ? null : prog);
  let digest: OpenSslDigest = { ...findDigest('sha256')!, ...(keyFile === undefined ? { label: 'SHA256' } : {}) };
  if (digestName !== null) {
    const named = findDigest(digestName);
    if (named !== null) digest = named;
    else {
      const legacy = unavailableDigestErrors(digestName);
      if (legacy !== null && !providersWereRequested()) return fail(withErrors(host, 'Error setting digest', legacy));
      return fail(withErrors(host, `${prog}: Unknown option or message digest: ${digestName}\n${prog}: Use -help for summary.`, [digestFetchFailure(digestName)]));
    }
  }

  const signatureFile = line.value('signature');
  if (verifying && signatureFile === undefined) return fail('No signature to verify: use the -signature option');
  const passIn = passPhraseSource(host, line.value('passin'));
  if (passIn.ok === false) return fail(passPhraseFailure(host, line.value('passin')!, 'Error getting password', passIn.error));

  const format = line.lastOf(['hex', 'binary']);
  const binary = format === undefined ? keyFile !== undefined : format === 'binary';
  const hmacText = line.value('hmac') ?? (line.has('fips-fingerprint') ? FIPS_FINGERPRINT_KEY : undefined);
  const macName = line.value('mac');
  if ([keyFile, hmacText, macName].filter((given) => given !== undefined).length > 1) return fail('MAC and signing key cannot both be specified');

  let signing: SigningKey | null = null;
  let mac: MacKey | null = hmacText === undefined ? null : { kind: 'hmac', key: utf8ToBytes(hmacText) };
  if (macName !== undefined) {
    const made = macKeyFrom(macName, line.values('macopt'));
    if (typeof made === 'string') return fail(made);
    mac = made;
  }
  let settings: KeyOperationSettings = { ...defaultSettings(), digest };
  if (keyFile !== undefined) {
    const key = verifying ? verificationKey(host, keyFile, line.has('verify'), passIn.value) : loadPrivateKey(host, keyFile, passIn.value);
    if (key.ok === false) return fail(key.error);
    if (!canSign(key.value.algorithm)) return fail(withErrors(host, 'Error setting context', [CANNOT_SIGN]));
    if (isEdwards(key.value.algorithm)) return fail('Key type not supported for this operation');
    const refusal = signatureDigestRefusal(key.value, digest);
    if (refusal !== null) return fail(withErrors(host, 'Error setting context', refusal));
    settings = settingsForKey(key.value, digest, verifying);
    for (const given of line.values('sigopt')) {
      const errors = applyKeyOption(settings, given, key.value.algorithm);
      if (errors !== null) return fail(withErrors(host, `Signature parameter error "${given}"`, errors));
    }
    if (verifying) {
      const errno = host.readErrno(signatureFile!);
      if (errno !== null) return fail(withErrors(host, `Error opening signature file ${signatureFile}`, openFailed(signatureFile!, 'rb', errno)));
      const signature = fileTextToBytes(host.readFile(signatureFile!) ?? '').slice(0, largestSignature(key.value));
      if (signature.length === 0) return fail(`Error reading signature file ${signatureFile}`);
      signing = { kind: 'verify', key: key.value, signature };
    } else {
      signing = { kind: 'sign', key: key.value };
    }
  }
  const xofLength = line.value('xoflen') === undefined ? 0 : Number(line.value('xoflen'));
  if (xofLength > 0 && digest.extend === undefined) return fail('Length can only be specified for XOF');
  if (xofLength > 0 && (signing !== null || mac !== null)) return fail('Signing key cannot be specified for XOF');

  let output = '';
  let status = 0;
  const messages: string[] = [];
  const queue: QueuedError[] = [];

  const process = (content: Uint8Array, name: string, signatureType: string | null): void => {
    if (signing !== null && signing.kind === 'verify') {
      const errors = verifyDigestValue(signing.key, digest.hash.digest(content), signing.signature, digest, settings);
      const isUnreadable = signatureIsUnreadable(signing.key, signing.signature);
      if (isUnreadable) messages.push('Error verifying data');
      else output += errors === null ? 'Verified OK\n' : 'Verification failure\n';
      if (errors !== null) { status = 1; queue.push(...errors); }
      return;
    }
    let bytes: Uint8Array;
    if (signing !== null) {
      const signed = signDigestValue(signing.key, digest.hash.digest(content), digest, settings, (n) => host.randomBytes(n));
      if (signed.ok === false) { status = 1; messages.push('Error signing data'); queue.push(...signed.errors); return; }
      bytes = signed.signature;
    } else if (mac !== null) bytes = hmac(digest.hash, mac.key, content);
    else if (xofLength > 0) bytes = digest.extend!(content, xofLength);
    else bytes = digest.hash.digest(content);

    const hex = bytesToHex(bytes);
    if (binary) { output += bytesToFileText(bytes); return; }
    const style = line.lastOf(['c', 'r']);
    if (style === 'r') {
      const escaped = escapedFilename(name);
      output += `${escaped.prefix}${hex} *${escaped.text}\n`;
      return;
    }
    const label = signatureType === null ? digest.label : `${signatureType}-${digest.label}`;
    output += `${label}(${name})= ${style === 'c' ? hex.match(/../g)!.join(':') : hex}\n`;
  };

  if (line.rest.length === 0) process(fileTextToBytes(host.stdin() ?? ''), 'stdin', null);
  for (const file of line.rest) {
    const errno = host.readErrno(file);
    if (errno === 'EISDIR') {
      messages.push(`Read error in ${file}`);
      queue.push(...DIRECTORY_READ);
      status = 1;
    } else if (errno !== null) {
      messages.push(`${file}: ${strerror(errno)}`);
      queue.push(...readFilenameFailed(file, errno));
      status = 1;
    } else {
      process(fileTextToBytes(host.readFile(file) ?? ''), file, signing !== null ? keyTypeName(signing.key) : mac !== null ? 'HMAC' : null);
    }
  }
  if (status !== 0 && queue.length > 0) messages.push(printErrors(host, queue));
  return finishWith(host, { path: line.value('out'), mode: binary && signing?.kind !== 'verify' ? 'binary' : 'text' }, output, messages.join('\n'), status);
}

export const RAND_TABLE: OptionTable = {
  prog: 'rand',
  entries: [
    header('Usage: %s [options] num\n'),
    section('General'), HELP_OPTION, option('engine', 's', 'Use engine, possibly a hardware device'),
    section('Output'),
    option('out', '>', 'Output file'),
    option('base64', '-', 'Base64 encode output'),
    option('hex', '-', 'Hex encode output'),
    ...RANDOM_OPTIONS, ...PROVIDER_OPTIONS,
    parameters, option('num', '', 'Number of bytes to generate'),
  ],
};

const BASE64_LINE = 64;

export function runRand(host: OpenSslHost, argv: readonly string[]): OpenSslResult {
  const parsed = parseCommandLine(RAND_TABLE, argv);
  if (parsed.ok === false) return parsed.result;
  const { line } = parsed;
  if (line.rest.length > 1) return line.usageError();
  let count = 0;
  if (line.rest.length === 1) {
    const requested = parseLong(line.rest[0]);
    if (requested === null) return line.usageError(numberError(line.prog, line.rest[0]));
    if (requested <= 0) return line.usageError();
    count = requested;
  }
  const bytes = host.randomBytes(count);
  const format = line.lastOf(['base64', 'hex']);
  const text = format === 'hex' ? `${bytesToHex(bytes)}\n`
    : format === 'base64' ? (bytesToBase64(bytes).match(new RegExp(`.{1,${BASE64_LINE}}`, 'g')) ?? []).map((row) => `${row}\n`).join('')
      : bytesToFileText(bytes);
  return finishWith(host, { path: line.value('out'), mode: format === undefined ? 'binary' : 'text' }, text);
}

