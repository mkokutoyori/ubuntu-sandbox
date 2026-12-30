import { fileTextToBytes } from '@/crypto/encoding';
import type { CertificateRevocationList } from '@/network/pki/CertificateRevocationList';
import { encodeName } from '@/network/pki/der/DistinguishedName';
import { COMPATIBLE_NAME } from '@/network/pki/der/NamePrinting';
import { certificateOfBag, keyInfoOfBag, parsePkcs12, pkcs12Bags, PKCS12_BAG, verifiesPkcs12Mac, type Pkcs12Bag } from '@/network/pki/der/Pkcs12Der';
import { objectLongName } from '@/network/pki/der/objectIdentifiers';
import {
  armourDer, certToPem, crlToPem, dhParametersToPem, isDerText, isEncryptedPrivateKeyPem, pemToCert, pemToCrl, pemToDhParameters,
  pemToPrivateKeyWithPassphrase, pemToPublicKey, privateKeyToPem, publicKeyToPem, splitPemChain, type DhParameters,
} from '@/network/pki/pem';
import type { PkiPrivateKey, PkiPublicKey } from '@/network/pki/PkiKeyPair';
import type { X509Certificate } from '@/network/pki/X509Certificate';
import { STOREUTL_OPTIONS } from './ContainerOptionTables';
import { nameHash } from './OpenSslCertificateText';
import { crlText } from './OpenSslCrl';
import { dhParametersText } from './OpenSslDhText';
import { findDigest } from './OpenSslDigests';
import { BAD_DECRYPT, DECODE_UNSUPPORTED, NO_PASS_PHRASE, PKCS12_CIPHERFINAL, printErrors, storeOpenFailed, withErrors, type QueuedError } from './OpenSslErrorQueue';
import { fail, type OpenSslHost, type OpenSslResult } from './OpenSslHost';
import { outputRefusal } from './OpenSslIo';
import { passPhraseFailure, passPhraseSource } from './OpenSslKeys';
import { privateKeyText, publicKeyText } from './KeyText';
import { parseCommandLine, parseLong, type CommandLine } from './OpenSslOptions';
import { compatibleCertificateText } from './OpenSslPkcs7';
import { nameFromOption } from './OpenSslSubject';
import { Transcript } from './OpenSslTranscript';

type StoreObject =
  | { readonly kind: 'Name'; readonly path: string }
  | { readonly kind: 'Parameters'; readonly value: DhParameters }
  | { readonly kind: 'Public key'; readonly value: PkiPublicKey }
  | { readonly kind: 'Pkey'; readonly value: PkiPrivateKey }
  | { readonly kind: 'Certificate'; readonly value: X509Certificate }
  | { readonly kind: 'CRL'; readonly value: CertificateRevocationList }
  | { readonly kind: 'unreadable'; readonly notice: string; readonly queue: readonly QueuedError[] };

const storeError = (code: number, routine: string, reason: string, line: number, data?: string): QueuedError => ({
  code: 0x16000000 + code, library: 'STORE routines', routine, reason, file: '../crypto/store/store_result.c', line, ...(data === undefined ? {} : { data }),
});

const providerError = (code: number, routine: string, reason: string, line: number, data?: string): QueuedError => ({
  code: 0x1c800000 + code, library: 'Provider routines', routine, reason, file: '../providers/implementations/storemgmt/file_store.c', line,
  ...(data === undefined ? {} : { data }),
});

const unreadable = (queue: readonly QueuedError[], notice = ''): StoreObject => ({ kind: 'unreadable', notice, queue });

function objectsOfPkcs12(text: string, password: string | null): readonly StoreObject[] | null {
  let file: ReturnType<typeof parsePkcs12>;
  try { file = parsePkcs12(fileTextToBytes(text)); } catch { return null; }
  const digest = file.mac === null ? null : findDigest(objectLongName(file.mac.digestOid));
  const verifies = (candidate: string | null): boolean => digest !== null && verifiesPkcs12Mac(file, candidate, digest.hash);
  let opened: string | null = null;
  if (!verifies(null)) {
    if (verifies('')) opened = '';
    else if (password === null) {
      return [unreadable([...NO_PASS_PHRASE.slice(0, 2), storeError(0x72, 'try_pkcs12', 'passphrase callback error', 573)], 'Enter pass phrase for PKCS12 import pass phrase:')];
    } else if (verifies(password)) opened = password;
    else return [unreadable([storeError(0x71, 'try_pkcs12', 'error verifying pkcs12 mac', 584, 'maybe wrong password')])];
  }
  const keys: StoreObject[] = [];
  const certificates: StoreObject[] = [];
  const collect = (bag: Pkcs12Bag): void => {
    if (bag.type === PKCS12_BAG.key || bag.type === PKCS12_BAG.shroudedKey) keys.push({ kind: 'Pkey', value: keyInfoOfBag(bag, opened).key });
    const certificate = bag.type === PKCS12_BAG.certificate ? certificateOfBag(bag) : null;
    if (certificate !== null) certificates.push({ kind: 'Certificate', value: certificate });
  };
  file.safes.flatMap((safe) => pkcs12Bags(safe, opened)).forEach(collect);
  return [...keys, ...certificates];
}

function objectOfBlock(block: string, path: string, password: string | null): StoreObject {
  if (isEncryptedPrivateKeyPem(block)) {
    const key = pemToPrivateKeyWithPassphrase(block, password);
    if (key !== null) return { kind: 'Pkey', value: key };
    return password === null
      ? unreadable([DECODE_UNSUPPORTED, ...NO_PASS_PHRASE], Array.from({ length: 3 }, () => `Enter pass phrase for ${path}:`).join('\n'))
      : unreadable([DECODE_UNSUPPORTED, BAD_DECRYPT, PKCS12_CIPHERFINAL]);
  }
  const certificate = pemToCert(block);
  if (certificate !== null) return { kind: 'Certificate', value: certificate };
  const crl = pemToCrl(block);
  if (crl !== null) return { kind: 'CRL', value: crl };
  const key = pemToPrivateKeyWithPassphrase(block, null);
  if (key !== null) return { kind: 'Pkey', value: key };
  const publicKey = pemToPublicKey(block);
  if (publicKey !== null) return { kind: 'Public key', value: publicKey };
  const parameters = pemToDhParameters(block);
  return parameters === null ? unreadable([DECODE_UNSUPPORTED]) : { kind: 'Parameters', value: parameters };
}

const DER_LABELS = ['CERTIFICATE', 'X509 CRL', 'PRIVATE KEY', 'RSA PRIVATE KEY', 'EC PRIVATE KEY', 'PUBLIC KEY', 'DH PARAMETERS'] as const;

function objectsOfFile(text: string, path: string, password: string | null): readonly StoreObject[] {
  if (!isDerText(text)) return splitPemChain(text).map((block) => objectOfBlock(block, path, password));
  const fromContainer = objectsOfPkcs12(text, password);
  if (fromContainer !== null) return fromContainer;
  for (const label of DER_LABELS) {
    const object = objectOfBlock(armourDer(text, label), path, password);
    if (object.kind !== 'unreadable') return [object];
  }
  return [unreadable([DECODE_UNSUPPORTED])];
}

const SEARCHED_KINDS: Readonly<Record<string, StoreObject['kind']>> = { certs: 'Certificate', keys: 'Pkey', crls: 'CRL' };

interface Search { readonly kind: StoreObject['kind'] | null; readonly subject: string | null; readonly criterion: 'none' | 'name' | 'other' }

class StoreWalk {
  constructor(
    private readonly host: OpenSslHost, private readonly line: CommandLine, private readonly transcript: Transcript,
    private readonly password: string | null, private readonly search: Search,
  ) {}

  visit(uri: string, indent: number): number {
    const path = this.localPath(uri);
    if ('problem' in path) {
      this.transcript.say(withErrors(this.host, `Couldn't open file or uri ${uri}`, path.problem));
      return 1;
    }
    const errno = this.host.readErrno(path.path);
    if (errno !== null && errno !== 'EISDIR') {
      this.transcript.say(withErrors(this.host, `Couldn't open file or uri ${uri}`, storeOpenFailed(path.path, errno)));
      return 1;
    }
    const isDirectory = errno === 'EISDIR';
    if (this.search.criterion === 'other') {
      this.transcript.say("storeutl: the store scheme doesn't support the given search criteria.");
      return 1;
    }
    if (this.search.criterion === 'name' && !isDirectory) {
      this.transcript.say(printErrors(this.host, [providerError(0xde, 'file_set_ctx_params', 'search only supported for directories', 344)]));
      return 1;
    }
    const objects = isDirectory ? this.directoryNames(uri, path.path) : objectsOfFile(this.host.readFile(path.path) ?? '', uri, this.password);
    return this.list(objects, indent);
  }

  private localPath(uri: string): { readonly path: string } | { readonly problem: readonly QueuedError[] } {
    if (!uri.startsWith('file:') || this.host.fileExists(uri)) return { path: uri };
    const path = uri.replace(/^file:(\/\/(localhost)?(?=\/))?/, '');
    return path.startsWith('/') ? { path } : {
      problem: [...storeOpenFailed(uri, 'ENOENT'), providerError(0xdb, 'file_open', 'path must be absolute', 261, `Given path=${path}`)],
    };
  }

  private directoryNames(uri: string, path: string): readonly StoreObject[] {
    const { subject } = this.search;
    return (this.host.rehashFiles?.list(path) ?? [])
      .filter((name) => subject === null || this.hashedFor(subject, name)).map((name): StoreObject => ({ kind: 'Name', path: `${uri.replace(/\/$/, '')}/${name}` }));
  }

  private hashedFor(subject: string, name: string): boolean {
    return new RegExp(`^${subject}\\.(r?)\\d+$`).test(name);
  }

  private list(objects: readonly StoreObject[], indent: number): number {
    const pad = ' '.repeat(indent);
    let failures = 0;
    let items = 0;
    for (const object of objects) {
      if (object.kind === 'unreadable' || this.isUnexpected(object)) {
        failures++;
        this.transcript.say(withErrors(this.host, object.kind === 'unreadable' ? object.notice : '', object.kind === 'unreadable' ? object.queue : [DECODE_UNSUPPORTED]));
        continue;
      }
      if (object.kind !== 'Name' && this.search.kind !== null && object.kind !== this.search.kind) continue;
      this.transcript.print(`${pad}${items}: ${object.kind}${object.kind === 'Name' ? `: ${object.path}` : ''}\n`);
      if (object.kind === 'Name') { if (this.line.has('r')) failures += this.visit(object.path, indent + 2); }
      else this.transcript.print(this.describe(object));
      items++;
    }
    this.transcript.print(`${pad}Total found: ${items}\n`);
    return failures;
  }

  private isUnexpected(object: StoreObject): boolean {
    const { kind } = this.search;
    return kind !== null && object.kind !== kind && (object.kind === 'Pkey' || object.kind === 'Public key' || object.kind === 'Parameters');
  }

  private describe(object: Exclude<StoreObject, { kind: 'Name' | 'unreadable' }>): string {
    const lines = (rows: readonly string[]): string => rows.map((row) => `${row}\n`).join('');
    const shown = (text: () => string, pem: () => string): string => `${this.line.has('text') ? text() : ''}${this.line.has('noout') ? '' : pem()}`;
    switch (object.kind) {
      case 'Parameters': return shown(() => lines(dhParametersText(object.value).split('\n').map((row) => row.replace(/^ {4}/, ''))), () => dhParametersToPem(object.value));
      case 'Public key': return shown(() => lines(publicKeyText(object.value)), () => publicKeyToPem(object.value));
      case 'Pkey': return shown(() => lines(privateKeyText(object.value)), () => privateKeyToPem(object.value));
      case 'Certificate': return shown(() => compatibleCertificateText(object.value), () => certToPem(object.value));
      case 'CRL': return shown(() => crlText(object.value, COMPATIBLE_NAME), () => crlToPem(object.value));
    }
  }
}

function searchFrom(host: OpenSslHost, line: CommandLine): Search | { readonly refusal: string } {
  const kinds = line.inOrder().filter(([option]) => SEARCHED_KINDS[option] !== undefined);
  if (kinds.length > 1) return { refusal: 'storeutl: only one search type can be given.' };
  const kind = kinds.length === 0 ? null : SEARCHED_KINDS[kinds[0][0]];
  const criteria = line.inOrder().filter(([option]) => ['subject', 'issuer', 'serial', 'fingerprint', 'alias'].includes(option));
  if (criteria.length === 0) return { kind, subject: null, criterion: 'none' };
  let subject: string | null = null;
  for (const [index, [option, value]] of criteria.entries()) {
    if (index > 0) return { refusal: 'storeutl: criterion already given.' };
    if (option === 'subject' || option === 'issuer') {
      const named = nameFromOption('storeutl', value, option);
      if ('refusal' in named) return { refusal: named.refusal };
      if (option === 'subject') subject = nameHash(encodeName(named.subject));
    }
    if (option === 'serial' && parseLong(value) === null) return { refusal: "storeutl: can't parse serial number argument." };
    if (option === 'fingerprint' && !/^([0-9a-fA-F]{2}:?)+$/.test(value)) return { refusal: "storeutl: can't parse fingerprint argument." };
  }
  const [[option, value]] = criteria;
  if (option === 'issuer' || option === 'serial') return { refusal: 'storeutl: both -issuer and -serial must be given.' };
  if (option === 'fingerprint' && line.unknown !== null) {
    const digest = findDigest(line.unknown);
    if (digest !== null && digest.hash.digestSize !== value.replace(/:/g, '').length / 2) {
      return {
        refusal: printErrors(host, [{
          code: 0x16000079, library: 'STORE routines', routine: 'OSSL_STORE_SEARCH_by_key_fingerprint', reason: 'fingerprint size does not match digest',
          file: '../crypto/store/store_lib.c', line: 865, data: `${digest.label} size is ${digest.hash.digestSize}, fingerprint size is ${value.replace(/:/g, '').length / 2}`,
        }]),
      };
    }
  }
  return { kind, subject, criterion: option === 'subject' ? 'name' : 'other' };
}

export function runStoreUtility(host: OpenSslHost, argv: readonly string[]): OpenSslResult {
  const parsed = parseCommandLine(STOREUTL_OPTIONS, argv);
  if (parsed.ok === false) return parsed.result;
  const { line } = parsed;
  const search = searchFrom(host, line);
  if ('refusal' in search && !search.refusal.includes('both -issuer') && !search.refusal.includes('error:')) return fail(search.refusal);
  if (line.rest.length !== 1) return line.usageError();
  if (line.unknown !== null && findDigest(line.unknown) === null) return line.usageError(`storeutl: Unknown option or message digest: ${line.unknown}`);
  if ('refusal' in search) return fail(search.refusal);
  const pass = passPhraseSource(host, line.value('passin'));
  if (pass.ok === false) return fail(passPhraseFailure(host, line.value('passin')!, 'Error getting passwords', pass.error));
  const target = { path: line.value('out'), mode: 'text' as const };
  const blocked = outputRefusal(host, target);
  if (blocked !== null) return fail(blocked);
  const transcript = new Transcript();
  const failures = new StoreWalk(host, line, transcript, pass.value, search).visit(line.rest[0], 0);
  return transcript.result(host, target, failures);
}
