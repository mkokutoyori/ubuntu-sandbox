import { dhSharedSecret, materialToDhPrivate, materialToDhPublic } from '@/crypto/dh/keys';
import { isAllZero, materialToEcPrivate, materialToEcPublic, x25519 } from '@/crypto/ecc';
import { bytesToFileText, fileTextToBytes } from '@/crypto/encoding';
import { SHA1 } from '@/crypto/hash';
import {
  beToBig, bigToBe, bitLength, byteLength, materialToPrivateKey, materialToPublicKey, modPow, rsaDecryptPkcs1, rsaEncryptPkcs1,
  rsaOaepDecrypt, rsaOaepEncrypt,
} from '@/crypto/rsa';
import { canSign } from '@/network/pki/signatureAlgorithms';
import { materialToX25519Point, materialToX25519Scalar, PkiKeyPair, publicKeyOf, type PkiPrivateKey, type PkiPublicKey } from '@/network/pki/PkiKeyPair';
import { findDigest, type OpenSslDigest } from './OpenSslDigests';
import {
  openFailed, PROVIDER_RSA_VERIFY, rsaError, SIGNATURE_KEYTYPE_UNSUPPORTED, withErrors, type QueuedError,
} from './OpenSslErrorQueue';
import { fail, type OpenSslHost, type OpenSslResult } from './OpenSslHost';
import { finishWith, loaded, readInputText, refused, type Loaded } from './OpenSslIo';
import { loadCertificate, loadPrivateKey, loadPublicKey, passPhraseFailure, passPhraseSource } from './OpenSslKeys';
import {
  CONFIG_OPTION, HELP_OPTION, option, parseCommandLine, PROVIDER_OPTIONS, RANDOM_OPTIONS, section, type CommandLine, type OptionTable,
} from './OpenSslOptions';
import {
  applyKeyOption, cipherRefusal, defaultSettings, paddingRefusal, settingsForKey, digestFromRecoveredBlock, recoverSignedBlock, signatureDigestRefusal, signDigestValue,
  verifyDigestValue, type KeyOperationSettings,
} from './OpenSslSigning';
import { opensslHexDump } from './OpenSslText';

type Operation = 'sign' | 'verify' | 'verifyrecover' | 'encrypt' | 'decrypt' | 'derive';

const OPERATIONS: readonly Operation[] = ['sign', 'verify', 'verifyrecover', 'encrypt', 'decrypt', 'derive'];
const PRIVATE_OPERATIONS: ReadonlySet<Operation> = new Set(['sign', 'decrypt', 'derive']);
const EVP_MAX_MD_SIZE = 64;

export const PKEYUTL_TABLE: OptionTable = {
  prog: 'pkeyutl',
  entries: [
    section('General'), HELP_OPTION, option('engine', 's', 'Use engine, possibly a hardware device'),
    option('engine_impl', '-', 'Also use engine given by -engine for crypto operations'),
    option('sign', '-', 'Sign input data with private key'),
    option('verify', '-', 'Verify with public key'),
    option('encrypt', '-', 'Encrypt input data with public key'),
    option('decrypt', '-', 'Decrypt input data with private key'),
    option('derive', '-', 'Derive shared secret'),
    CONFIG_OPTION,
    section('Input'),
    option('in', '<', 'Input file - default stdin'),
    option('rawin', '-', 'Indicate the input data is in raw form'),
    option('pubin', '-', 'Input is a public key'),
    option('inkey', 's', 'Input private key file'),
    option('passin', 's', 'Input file pass phrase source'),
    option('peerkey', 's', 'Peer key file used in key derivation'),
    option('peerform', 'E', 'Peer key format (DER/PEM/P12/ENGINE)'),
    option('certin', '-', 'Input is a cert with a public key'),
    option('rev', '-', 'Reverse the order of the input buffer'),
    option('sigfile', '<', 'Signature file (verify operation only)'),
    option('keyform', 'E', 'Private key format (ENGINE, other values ignored)'),
    section('Output'),
    option('out', '>', 'Output file - default stdout'),
    option('asn1parse', '-', 'asn1parse the output data'),
    option('hexdump', '-', 'Hex dump output'),
    option('verifyrecover', '-', 'Verify with public key, recover original data'),
    section('Signing/Derivation'),
    option('digest', 's', 'Specify the digest algorithm when signing the raw input data'),
    option('pkeyopt', 's', 'Public key options as opt:value'),
    option('pkeyopt_passin', 's', 'Public key option that is read as a passphrase argument opt:passphrase'),
    option('kdf', 's', 'Use KDF algorithm'),
    option('kdflen', 'p', 'KDF algorithm output length'),
    ...RANDOM_OPTIONS, ...PROVIDER_OPTIONS,
  ],
};

interface OperationKey { readonly privateKey: PkiPrivateKey | null; readonly publicKey: PkiPublicKey }

function certificateKey(host: OpenSslHost, path: string): Loaded<PkiPublicKey> {
  const certificate = loadCertificate(host, path, 'Certificate');
  return certificate.ok === false ? certificate : loaded(certificate.value.publicKey);
}

function operationKey(host: OpenSslHost, line: CommandLine, operation: Operation): Loaded<OperationKey> {
  const source = line.lastOf(['pubin', 'certin']);
  if (PRIVATE_OPERATIONS.has(operation) && source !== undefined) return refused('A private key is needed for this operation');
  const passIn = passPhraseSource(host, line.value('passin'));
  if (passIn.ok === false) return refused(passPhraseFailure(host, line.value('passin')!, 'Error getting password', passIn.error));
  const path = line.value('inkey')!;
  if (source === undefined) {
    const key = loadPrivateKey(host, path, passIn.value);
    return key.ok === false ? key : loaded({ privateKey: key.value, publicKey: publicKeyOf(key.value) });
  }
  const key = source === 'pubin' ? loadPublicKey(host, path) : certificateKey(host, path);
  return key.ok === false ? key : loaded({ privateKey: null, publicKey: key.value });
}

function impliedDigest({ pss }: PkiPublicKey): OpenSslDigest | null {
  const name = pss?.restrictions?.digest;
  return name === undefined ? null : findDigest(name);
}

function keytypeUnsupported(routine: string, file: string, line: number): QueuedError {
  return { ...SIGNATURE_KEYTYPE_UNSUPPORTED, routine, file: `../crypto/evp/${file}`, line };
}

function initializationErrors(operation: Operation, key: OperationKey, raw: boolean): readonly QueuedError[] | null {
  const { algorithm } = key.publicKey;
  if (key.publicKey.pss !== undefined && (operation === 'encrypt' || operation === 'decrypt')) return [cipherRefusal(operation)];
  if (operation === 'encrypt' || operation === 'decrypt') {
    return algorithm === 'rsa' ? null : [keytypeUnsupported('evp_pkey_asym_cipher_init', 'asymcipher.c', 189)];
  }
  if (operation === 'derive') return DERIVING.has(algorithm) ? null : [keytypeUnsupported('EVP_PKEY_derive_init_ex', 'exchange.c', 363)];
  if (operation === 'verifyrecover') return algorithm === 'rsa' ? null : [keytypeUnsupported('evp_pkey_signature_init', 'signature.c', 545)];
  if (!canSign(algorithm) || (algorithm === 'ed25519' && !raw)) return [keytypeUnsupported('evp_pkey_signature_init', 'signature.c', operation === 'sign' ? 529 : 537)];
  return null;
}

const DERIVING: ReadonlySet<PkiPublicKey['algorithm']> = new Set(['ecdsa', 'dh', 'x25519']);

type Outcome = { readonly bytes: Uint8Array } | { readonly errors: readonly QueuedError[] };

function encrypt(host: OpenSslHost, key: PkiPublicKey, data: Uint8Array, settings: KeyOperationSettings): Outcome {
  const rsa = materialToPublicKey(key.material)!;
  const random = (n: number): Uint8Array => host.randomBytes(n);
  try {
    if (settings.padding === 'oaep') {
      const hash = settings.oaep?.hash ?? SHA1;
      return { bytes: rsaOaepEncrypt(rsa, data, hash, settings.mgf1?.hash ?? hash, random) };
    }
    if (settings.padding === 'none') {
      const k = byteLength(rsa.n);
      if (data.length > k) return { errors: [rsaError(0x6e, 'RSA_padding_add_none', 'data too large for key size', 'rsa_none.c', 24)] };
      if (data.length < k) return { errors: [rsaError(0x7a, 'RSA_padding_add_none', 'data too small for key size', 'rsa_none.c', 29)] };
      return { bytes: bigToBe(modPow(beToBig(data), rsa.e, rsa.n), k) };
    }
    return { bytes: rsaEncryptPkcs1(rsa, data, random) };
  } catch {
    return { errors: [settings.padding === 'oaep'
      ? rsaError(0x6e, 'ossl_rsa_padding_add_PKCS1_OAEP_mgf1_ex', 'data too large for key size', 'rsa_oaep.c', 87)
      : rsaError(0x6e, 'ossl_rsa_padding_add_PKCS1_type_2_ex', 'data too large for key size', 'rsa_pk1.c', 129)] };
  }
}

const PRIVATE_DECRYPT = 'rsa_ossl_private_decrypt';

function decrypt(key: PkiPrivateKey, data: Uint8Array, settings: KeyOperationSettings): Outcome {
  const rsa = materialToPrivateKey(key.material)!;
  const k = byteLength(rsa.n);
  if (data.length > k) return { errors: [rsaError(0x6c, PRIVATE_DECRYPT, 'data greater than mod len', 'rsa_ossl.c', 406)] };
  if (beToBig(data) >= rsa.n) return { errors: [rsaError(0x84, PRIVATE_DECRYPT, 'data too large for modulus', 'rsa_ossl.c', 415)] };
  const block = new Uint8Array(k);
  block.set(data, k - data.length);
  if (settings.padding === 'none') return { bytes: bigToBe(modPow(beToBig(block), rsa.d, rsa.n), k) };
  if (settings.padding === 'oaep') {
    const hash = settings.oaep?.hash ?? SHA1;
    const plain = rsaOaepDecrypt(rsa, block, hash, settings.mgf1?.hash ?? hash);
    return plain === null
      ? { errors: [rsaError(0x79, 'RSA_padding_check_PKCS1_OAEP_mgf1', 'oaep decoding error', 'rsa_oaep.c', 314)] }
      : { bytes: plain };
  }
  const plain = rsaDecryptPkcs1(rsa, block);
  return plain === null
    ? { errors: [
      rsaError(0x9f, 'RSA_padding_check_PKCS1_type_2', 'pkcs decoding error', 'rsa_pk1.c', 269),
      rsaError(0x72, PRIVATE_DECRYPT, 'padding check failed', 'rsa_ossl.c', 500),
    ] }
    : { bytes: plain };
}

const INVALID_DIGEST_LENGTH: QueuedError = {
  code: 0x1c8000a6, library: 'Provider routines', routine: 'rsa_sign', reason: 'invalid digest length',
  file: '../providers/implementations/signature/rsa_sig.c', line: 539,
};

function sign(host: OpenSslHost, key: PkiPrivateKey, data: Uint8Array, digest: OpenSslDigest | null, settings: KeyOperationSettings): Outcome {
  if (key.algorithm === 'rsa' && digest !== null && data.length !== digest.hash.digestSize) return { errors: [INVALID_DIGEST_LENGTH] };
  const signed = signDigestValue(key, data, digest, settings, (n) => host.randomBytes(n));
  return signed.ok === false ? { errors: signed.errors } : { bytes: signed.signature };
}

function recover(key: PkiPublicKey, signature: Uint8Array, digest: OpenSslDigest | null): Outcome {
  const recovered = recoverSignedBlock(key, signature, { ...PROVIDER_RSA_VERIFY, routine: 'rsa_verify_recover', line: digest === null ? 746 : 730 });
  if (recovered.ok === false) return { errors: recovered.errors };
  if (digest === null) return { bytes: recovered.block };
  const value = digestFromRecoveredBlock(recovered.block, digest);
  return value === null ? { errors: [rsaError(0x68, 'ossl_rsa_verify', 'bad signature', 'rsa_sign.c', 399)] } : { bytes: value };
}

function sharedSecret({ material: own }: PkiPrivateKey, { material: other }: PkiPublicKey): Uint8Array | null {
  const [elliptic, point] = [materialToEcPrivate(own), materialToEcPublic(other)];
  if (elliptic !== null) return point === null || elliptic.curve !== point.curve ? null : elliptic.curve.ecdh(elliptic.scalar, point.point);
  const [scalar, montgomery] = [materialToX25519Scalar(own), materialToX25519Point(other)];
  if (scalar !== null) {
    const shared = montgomery === null ? null : x25519(scalar, montgomery);
    return shared === null || isAllZero(shared) ? null : shared;
  }
  const [exchange, peer] = [materialToDhPrivate(own), materialToDhPublic(other)];
  const secret = exchange === null || peer === null ? null : dhSharedSecret(exchange, peer);
  return secret === null ? null : bigToBe(secret, Math.max(1, Math.ceil(bitLength(secret) / 8)));
}

function edwardsBytes(signature: string): Uint8Array {
  const hex = signature.slice(signature.indexOf(':') + 1);
  return Uint8Array.from(hex.match(/../g) ?? [], (pair) => Number.parseInt(pair, 16));
}

function edwardsText(signature: Uint8Array): string {
  return `ed25519:${Array.from(signature, (byte) => byte.toString(16).padStart(2, '0')).join('')}`;
}

export function runPkeyutl(host: OpenSslHost, argv: readonly string[]): OpenSslResult {
  const parsed = parseCommandLine(PKEYUTL_TABLE, argv);
  if (parsed.ok === false) return parsed.result;
  const { line } = parsed;
  if (line.rest.length > 0) return line.usageError();
  const operation = (line.lastOf(OPERATIONS) ?? 'sign') as Operation;
  const raw = line.has('rawin');
  if (raw && operation !== 'sign' && operation !== 'verify') return line.usageError('pkeyutl: -rawin can only be used with -sign or -verify');
  if (line.value('digest') !== undefined && !raw) return line.usageError('pkeyutl: -digest can only be used with -rawin');
  if (raw && line.has('rev')) return line.usageError('pkeyutl: -rev cannot be used with raw input');
  for (const name of ['kdf', 'pkeyopt_passin', 'asn1parse']) {
    if (line.lastOf([name]) !== undefined) return fail(`openssl: 'pkeyutl -${name}' is not implemented in this simulator`);
  }
  if (line.value('inkey') === undefined) return line.usageError('pkeyutl: no private key given (-inkey parameter).');
  if (line.value('peerkey') !== undefined && operation !== 'derive') return line.usageError('pkeyutl: no peer key given (-peerkey parameter).');

  const key = operationKey(host, line, operation);
  if (key.ok === false) return fail(`${key.error}\npkeyutl: Error initializing context`);
  const initialization = initializationErrors(operation, key.value, raw);
  if (initialization !== null) return fail(withErrors(host, 'pkeyutl: Error initializing context', initialization));
  const { privateKey, publicKey } = key.value;
  let rawDigest: OpenSslDigest | null = null;
  if (raw && publicKey.algorithm !== 'ed25519') {
    rawDigest = findDigest(line.value('digest') ?? 'sha256');
    const refusal = rawDigest === null ? [] : signatureDigestRefusal(publicKey, rawDigest);
    if (refusal !== null) return fail(withErrors(host, 'pkeyutl: Error initializing context', refusal));
  }

  let peer: PkiPublicKey | null = null;
  const peerPath = line.value('peerkey');
  if (peerPath !== undefined) {
    const peerKey = loadPublicKey(host, peerPath, 'peer key');
    if (peerKey.ok === false) return fail(`${peerKey.error}\nError reading peer key ${peerPath}\npkeyutl: Error setting up peer key`);
    if (peerKey.value.algorithm !== publicKey.algorithm) {
      return fail(withErrors(host, 'pkeyutl: Error setting up peer key', [keytypeUnsupported('EVP_PKEY_derive_set_peer_ex', 'exchange.c', 444)]));
    }
    peer = peerKey.value;
  }
  const settings = settingsForKey(publicKey, impliedDigest(publicKey), operation === 'verify');
  for (const given of line.values('pkeyopt')) {
    const errors = applyKeyOption(settings, given, publicKey.algorithm, operation !== 'encrypt' && operation !== 'decrypt');
    if (errors !== null) return fail(withErrors(host, `pkeyutl: Can't set parameter "${given}":`, errors));
  }
  const signaturePath = line.value('sigfile');
  if (signaturePath !== undefined && operation !== 'verify') return fail('pkeyutl: Signature file specified for non verify');
  if (signaturePath === undefined && operation === 'verify') return fail('pkeyutl: No signature file specified for verify');

  let data = new Uint8Array(0);
  if (operation !== 'derive') {
    const input = readInputText(host, line.value('in'), 'binary');
    if (input.ok === false) return fail(input.error);
    data = Uint8Array.from(fileTextToBytes(input.value));
    if (line.has('rev')) data.reverse();
  }
  let signature = new Uint8Array(0);
  if (signaturePath !== undefined) {
    const errno = host.readErrno(signaturePath);
    if (errno !== null) return fail(withErrors(host, `Can't open signature file ${signaturePath}`, openFailed(signaturePath, 'rb', errno)));
    signature = Uint8Array.from(fileTextToBytes(host.readFile(signaturePath) ?? ''));
  }
  if (!raw && data.length > EVP_MAX_MD_SIZE && (operation === 'sign' || operation === 'verify')) {
    return fail('Error: The input data looks too long to be a hash');
  }
  const digest = rawDigest ?? settings.digest;
  const digested = rawDigest === null ? data : rawDigest.hash.digest(data);

  if (operation === 'verify') {
    const errors = publicKey.algorithm === 'ed25519'
      ? (PkiKeyPair.verify(publicKey, data, edwardsText(signature)) ? null : [])
      : verifyDigestValue(publicKey, digested, signature, digest, settings);
    const verdict = errors === null ? 'Signature Verified Successfully\n' : 'Signature Verification Failure\n';
    return finishWith(host, { path: line.value('out'), mode: 'text' }, verdict, errors === null ? '' : withErrors(host, '', errors), errors === null ? 0 : 1);
  }
  let outcome: Outcome;
  if (operation === 'derive') {
    const shared = peer === null ? null : sharedSecret(privateKey!, peer);
    if (shared === null) return fail('Key derivation failed');
    outcome = { bytes: shared };
  } else if (operation === 'encrypt') outcome = encrypt(host, publicKey, data, settings);
  else if (operation === 'decrypt') outcome = decrypt(privateKey!, data, settings);
  else if (operation === 'verifyrecover') outcome = recover(publicKey, data, digest);
  else if (publicKey.algorithm === 'ed25519') outcome = { bytes: edwardsBytes(PkiKeyPair.sign(privateKey!, data)) };
  else outcome = sign(host, privateKey!, digested, digest, settings);

  if ('errors' in outcome) return fail(withErrors(host, 'Public Key operation error', outcome.errors));
  if (line.has('hexdump')) {
    return finishWith(host, { path: line.value('out'), mode: 'binary' }, opensslHexDump(outcome.bytes, '').map((row) => `${row}\n`).join(''));
  }
  return finishWith(host, { path: line.value('out'), mode: 'binary' }, bytesToFileText(outcome.bytes));
}

const RSAUTL_NOTICE = "The command rsautl was deprecated in version 3.0. Use 'pkeyutl' instead.";

export const RSAUTL_TABLE: OptionTable = {
  prog: 'rsautl',
  entries: [
    section('General'), HELP_OPTION,
    option('sign', '-', 'Sign with private key'),
    option('verify', '-', 'Verify with public key'),
    option('encrypt', '-', 'Encrypt with public key'),
    option('decrypt', '-', 'Decrypt with private key'),
    option('engine', 's', 'Use engine, possibly a hardware device'),
    section('Input'),
    option('in', '<', 'Input file'),
    option('inkey', 's', 'Input key'),
    option('keyform', 'E', 'Private key format (ENGINE, other values ignored)'),
    option('pubin', '-', 'Input is an RSA public'),
    option('certin', '-', 'Input is a cert carrying an RSA public key'),
    option('rev', '-', 'Reverse the order of the input buffer'),
    option('passin', 's', 'Input file pass phrase source'),
    section('Output'),
    option('out', '>', 'Output file'),
    option('raw', '-', 'Use no padding'),
    option('pkcs', '-', 'Use PKCS#1 v1.5 padding (default)'),
    option('x931', '-', 'Use ANSI X9.31 padding'),
    option('oaep', '-', 'Use PKCS#1 OAEP'),
    option('asn1parse', '-', 'Run output through asn1parse; useful with -verify'),
    option('hexdump', '-', 'Hex dump output'),
    ...RANDOM_OPTIONS, ...PROVIDER_OPTIONS,
  ],
};

export function runRsautl(host: OpenSslHost, argv: readonly string[]): OpenSslResult {
  const announced = (result: OpenSslResult): OpenSslResult => ({
    ...result, stderr: result.stderr === '' ? RSAUTL_NOTICE : `${RSAUTL_NOTICE}\n${result.stderr}`,
  });
  const parsed = parseCommandLine(RSAUTL_TABLE, argv);
  if (parsed.ok === false) return announced(parsed.result);
  const { line } = parsed;
  if (line.rest.length > 0) return announced(line.usageError());
  const chosen = (line.lastOf(['sign', 'verify', 'encrypt', 'decrypt']) ?? 'verify');
  const operation: Operation = chosen === 'verify' ? 'verifyrecover' : chosen as Operation;
  const padding = line.lastOf(['raw', 'pkcs', 'x931', 'oaep']);
  if (padding === 'x931' || line.has('asn1parse')) return announced(fail(`openssl: 'rsautl -${padding ?? 'asn1parse'}' is not implemented in this simulator`));
  const key = operationKey(host, line, operation);
  if (key.ok === false) return announced(fail(key.error));
  const { privateKey, publicKey } = key.value;
  if (publicKey.algorithm !== 'rsa') return announced(fail('RSA operation error'));
  const input = readInputText(host, line.value('in'), 'binary');
  if (input.ok === false) return announced(fail(input.error));
  const data = Uint8Array.from(fileTextToBytes(input.value));
  if (line.has('rev')) data.reverse();
  if (publicKey.pss !== undefined) {
    const errors = operation === 'encrypt' || operation === 'decrypt' ? [cipherRefusal(operation)] : [paddingRefusal('pkcs1')];
    return announced(fail(withErrors(host, 'RSA operation error', errors)));
  }
  const settings = defaultSettings();
  settings.padding = padding === 'raw' ? 'none' : padding === 'oaep' ? 'oaep' : 'pkcs1';
  const outcome = operation === 'encrypt' ? encrypt(host, publicKey, data, settings)
    : operation === 'decrypt' ? decrypt(privateKey!, data, settings)
      : operation === 'sign' ? sign(host, privateKey!, data, null, settings) : recover(publicKey, data, null);
  if ('errors' in outcome) return announced(fail(withErrors(host, 'RSA operation error', outcome.errors)));
  const target = { path: line.value('out'), mode: 'binary' as const };
  if (line.has('hexdump')) return announced(finishWith(host, target, opensslHexDump(outcome.bytes, '').map((row) => `${row}\n`).join('')));
  return announced(finishWith(host, target, bytesToFileText(outcome.bytes)));
}
