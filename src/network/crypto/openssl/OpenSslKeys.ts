import { ecPointBytes, materialToEcPrivate, materialToEcPublic } from '@/crypto/ecc';
import { bitLength, materialToPrivateKey, materialToPublicKey, modInverse } from '@/crypto/rsa';
import { hexToBytes } from '@/crypto/encoding';
import {
  materialToEd25519Public, materialToEd25519Seed, publicKeyOf, type PkiPrivateKey, type PkiPublicKey,
} from '@/network/pki/PkiKeyPair';
import { recoverRsaPrimes } from '@/network/pki/der/KeyDer';
import {
  armourDer, encryptedPrivateKeyToPem, isDerText, isEncryptedPrivateKeyPem, pemToCert, pemToCertChain, pemToCrls, pemToPrivateKey as strictPemToPrivateKey,
  pemToPrivateKeyWithPassphrase, pemToPublicKey as strictPemToPublicKey, privateKeyToPem, traditionalEncryptedKeyToPem,
  type PemLabel,
} from '@/network/pki/pem';
import type { CertificateRevocationList } from '@/network/pki/CertificateRevocationList';
import { parseDer } from '@/network/pki/der/Asn1';
import { ONE_LINE_NAME, titledName, type NamePrintingStyle } from '@/network/pki/der/NamePrinting';
import { issuerNameDerOf, subjectNameDerOf } from '@/network/pki/der/X509Der';
import type { X509Certificate } from '@/network/pki/X509Certificate';
import type { OpenSslHost } from './OpenSslHost';
import { BAD_DECRYPT, DECODE_UNSUPPORTED, NO_PASS_PHRASE, openFailed, PKCS12_CIPHERFINAL, storeOpenFailed, withErrors, type QueuedError } from './OpenSslErrorQueue';
import { loaded, refused, type Loaded } from './OpenSslIo';
import { curveTrailer } from './OpenSslCurves';
import { colonHexLines, labeledBignumLines } from './OpenSslText';

export function inputPem(text: string, label: PemLabel): string {
  return isDerText(text) ? armourDer(text, label) : text;
}

export function privateKeyInput(text: string): string {
  if (!isDerText(text)) return text;
  for (const label of ['PRIVATE KEY', 'RSA PRIVATE KEY', 'EC PRIVATE KEY'] as const) {
    const candidate = armourDer(text, label);
    if (strictPemToPrivateKey(candidate)) return candidate;
  }
  return armourDer(text, 'ENCRYPTED PRIVATE KEY');
}

export function pemToPrivateKey(text: string): PkiPrivateKey | null {
  return strictPemToPrivateKey(privateKeyInput(text));
}

export function pemToPublicKey(text: string): PkiPublicKey | null {
  return strictPemToPublicKey(inputPem(text, 'PUBLIC KEY'));
}

const PASS_SOURCE_NAME_LIMIT = 5;

export function passPhraseSource(host: OpenSslHost, argument: string | undefined): Loaded<string | null> {
  if (argument === undefined) return loaded(null);
  if (argument.startsWith('pass:')) return loaded(argument.slice(5));
  if (argument.startsWith('env:')) {
    const value = host.environmentVariable?.(argument.slice(4)) ?? null;
    return value === null ? refused(`No environment variable ${argument.slice(4)}`) : loaded(value);
  }
  if (argument.startsWith('file:')) {
    const path = argument.slice(5);
    const errno = host.readErrno(path);
    if (errno !== null) return { ok: false, error: `Can't open file ${path}` };
    return loaded(((host.readFile(path) ?? '').split('\n')[0] ?? '').replace(/\r$/, ''));
  }
  if (argument === 'stdin') return loaded((host.stdin() ?? '').split('\n')[0] ?? '');
  const colon = argument.slice(0, PASS_SOURCE_NAME_LIMIT).indexOf(':');
  return refused(colon < 0
    ? `Invalid password argument, missing ':' within the first ${PASS_SOURCE_NAME_LIMIT} chars`
    : `Invalid password argument, starting with "${argument.slice(0, colon + 1)}"`);
}

export function passPhraseFailure(host: OpenSslHost, argument: string, summary: string, reason: string): string {
  const path = argument.startsWith('file:') ? argument.slice(5) : null;
  const errno = path === null ? null : host.readErrno(path);
  return withErrors(host, `${reason}\n${summary}`, path === null || errno === null ? [] : openFailed(path, 'r', errno));
}

const CERTIFICATE_KIND = 'cert';

export function loadCertificate(host: OpenSslHost, path: string | undefined, description = 'certificate'): Loaded<X509Certificate> {
  const read = readStore(host, path, description, CERTIFICATE_KIND);
  if (read.ok === false) return refused(`${read.error}\nUnable to load ${description}`);
  const certificate = pemToCert(inputPem(read.value, 'CERTIFICATE'));
  return certificate === null
    ? refused(withErrors(
      host, `Could not read ${describesKey(description, CERTIFICATE_KIND)} from ${path ?? '<stdin>'}`,
      read.value.includes('-----BEGIN ') ? [DECODE_UNSUPPORTED] : [],
    ) + `\nUnable to load ${description}`)
    : loaded(certificate);
}

export function loadCertificates(host: OpenSslHost, path: string | undefined, description: string): Loaded<readonly X509Certificate[]> {
  const read = readStore(host, path, description, 'certs');
  if (read.ok === false) return read;
  const certificates = pemToCertChain(inputPem(read.value, 'CERTIFICATE'));
  return certificates.length === 0
    ? refused(withErrors(host, `Could not read any ${describesKey(description, CERTIFICATE_KIND)} from ${path ?? '<stdin>'}`, undecodable(read.value)))
    : loaded(certificates);
}

export function loadRevocationLists(host: OpenSslHost, path: string | undefined, description: string): Loaded<readonly CertificateRevocationList[]> {
  const read = readStore(host, path, description, 'CRLs');
  if (read.ok === false) return read;
  const lists = pemToCrls(inputPem(read.value, 'X509 CRL'));
  return lists.length === 0
    ? refused(withErrors(host, `Could not read any ${describesKey(description, 'CRL')} from ${path ?? '<stdin>'}`, undecodable(read.value)))
    : loaded(lists);
}

export function loadRevocationList(host: OpenSslHost, path: string | undefined, description: string): Loaded<CertificateRevocationList> {
  const read = readStore(host, path, description, 'CRL');
  if (read.ok === false) return read;
  const [list] = pemToCrls(inputPem(read.value, 'X509 CRL'));
  return list === undefined
    ? refused(withErrors(host, `Could not read ${describesKey(description, 'CRL')} from ${path ?? '<stdin>'}`, undecodable(read.value)))
    : loaded(list);
}

const undecodable = (text: string): readonly QueuedError[] => (/-----BEGIN (?!CERTIFICATE-|X509 CRL)/.test(text) ? [DECODE_UNSUPPORTED] : []);

export function certificateNameText(certificate: X509Certificate, style: NamePrintingStyle = ONE_LINE_NAME): string {
  return titledName('subject=', parseDer(subjectNameDerOf(certificate)), style) + titledName('issuer=', parseDer(issuerNameDerOf(certificate)), style);
}

export function describesKey(description: string, failed: string): string {
  return description.includes(failed) ? description : `${failed} of ${description}`;
}

function promptFailure(path: string): string {
  return Array.from({ length: 3 }, () => `Enter pass phrase for ${path}:`).join('\n');
}

function readStore(host: OpenSslHost, path: string | undefined, description: string, kind = 'key'): Loaded<string> {
  if (path === undefined || path === '-') return loaded(host.stdin() ?? '');
  const errno = host.readErrno(path);
  if (errno === 'EISDIR') return loaded('');
  if (errno !== null) {
    return refused(withErrors(host, `Could not open file or uri for loading ${describesKey(description, kind)} from ${path}`, storeOpenFailed(path, errno)));
  }
  return loaded(host.readFile(path) ?? '');
}

export function loadPrivateKey(
  host: OpenSslHost, path: string | undefined, passPhrase: string | null, description = 'private key',
): Loaded<PkiPrivateKey> {
  const read = readStore(host, path, description);
  if (read.ok === false) return read;
  const from = path ?? '<stdin>';
  const text = privateKeyInput(read.value);
  const key = pemToPrivateKeyWithPassphrase(text, passPhrase);
  if (key !== null) return loaded(key);
  const failure = `Could not read ${describesKey(description, 'key')} from ${from}`;
  if (isEncryptedPrivateKeyPem(text)) {
    return passPhrase === null
      ? refused(withErrors(host, `${promptFailure(from)}\n${failure}`, [DECODE_UNSUPPORTED, ...NO_PASS_PHRASE]))
      : refused(withErrors(host, failure, [DECODE_UNSUPPORTED, BAD_DECRYPT, PKCS12_CIPHERFINAL]));
  }
  return refused(withErrors(host, failure, /-----BEGIN (?!CERTIFICATE-)/.test(text) ? [DECODE_UNSUPPORTED, DECODE_UNSUPPORTED] : []));
}

export function loadPublicKey(
  host: OpenSslHost, path: string | undefined, description = 'public key',
): Loaded<PkiPublicKey> {
  const read = readStore(host, path, description);
  if (read.ok === false) return read;
  const key = pemToPublicKey(read.value);
  if (key !== null) return loaded(key);
  return refused(withErrors(
    host, `Could not read ${describesKey(description, 'public key')} from ${path ?? '<stdin>'}`,
    read.value.includes('-----BEGIN ') ? [DECODE_UNSUPPORTED] : [],
  ));
}

export function writtenPrivateKey(
  host: OpenSslHost, key: PkiPrivateKey, options: { readonly cipher: string | null; readonly passPhrase: string | null; readonly traditional: boolean },
): string {
  if (options.cipher === null || options.passPhrase === null) return privateKeyToPem(key, options.traditional);
  const random = (n: number): Uint8Array => host.randomBytes(n);
  return options.traditional && key.algorithm !== 'ed25519'
    ? traditionalEncryptedKeyToPem(key, options.passPhrase, options.cipher, random)
    : encryptedPrivateKeyToPem(key, options.passPhrase, random, options.cipher);
}

const VALUE_INDENT = '    ';

function bytesSection(label: string, bytes: Uint8Array): string[] {
  return [`${label}:`, ...colonHexLines(bytes, 15, VALUE_INDENT)];
}

export function publicKeyText(key: PkiPublicKey): string[] {
  const rsa = materialToPublicKey(key.material);
  if (rsa !== null) {
    return [`Public-Key: (${bitLength(rsa.n)} bit)`, ...labeledBignumLines('Modulus:', rsa.n), ...labeledBignumLines('Exponent:', rsa.e)];
  }
  const edwards = materialToEd25519Public(key.material);
  if (edwards !== null) return ['ED25519 Public-Key:', ...bytesSection('pub', edwards)];
  const elliptic = materialToEcPublic(key.material);
  if (elliptic === null) return [];
  return [`Public-Key: (${elliptic.curve.orderBits} bit)`, ...bytesSection('pub', ecPointBytes(elliptic)), ...curveTrailer(elliptic.curve)];
}

export function privateKeyText(key: PkiPrivateKey): string[] {
  const rsa = materialToPrivateKey(key.material);
  if (rsa !== null) {
    const { p, q } = recoverRsaPrimes(rsa.n, rsa.e, rsa.d);
    return [
      `Private-Key: (${bitLength(rsa.n)} bit, 2 primes)`,
      ...labeledBignumLines('modulus:', rsa.n), ...labeledBignumLines('publicExponent:', rsa.e),
      ...labeledBignumLines('privateExponent:', rsa.d), ...labeledBignumLines('prime1:', p), ...labeledBignumLines('prime2:', q),
      ...labeledBignumLines('exponent1:', rsa.d % (p - 1n)), ...labeledBignumLines('exponent2:', rsa.d % (q - 1n)),
      ...labeledBignumLines('coefficient:', modInverse(q, p)),
    ];
  }
  const seed = materialToEd25519Seed(key.material);
  const edwards = materialToEd25519Public(key.material);
  if (seed !== null && edwards !== null) return ['ED25519 Private-Key:', ...bytesSection('priv', seed), ...bytesSection('pub', edwards)];
  const elliptic = materialToEcPrivate(key.material);
  if (elliptic === null) return [];
  return [
    `Private-Key: (${elliptic.curve.orderBits} bit)`, ...bytesSection('priv', hexToBytes(key.material.split(':')[1])),
    ...bytesSection('pub', ecPointBytes(elliptic)), ...curveTrailer(elliptic.curve),
  ];
}

export function privateKeyIsConsistent(key: PkiPrivateKey): boolean {
  const rsa = materialToPrivateKey(key.material);
  if (rsa !== null) {
    try { recoverRsaPrimes(rsa.n, rsa.e, rsa.d); return true; } catch { return false; }
  }
  return publicKeyOf(key).material !== key.material;
}

export function keyTypeName(key: { readonly algorithm: PkiPrivateKey['algorithm'] }): string {
  return key.algorithm === 'rsa' ? 'RSA' : key.algorithm === 'ecdsa' ? 'EC' : 'ED25519';
}
