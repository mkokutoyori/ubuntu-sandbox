import { materialToPrivateKey, rsaFactors } from '@/crypto/rsa';
import { publicKeyOf, type PkiPrivateKey, type PkiPublicKey } from '@/network/pki/PkiKeyPair';
import {
  armourDer, encryptedPrivateKeyToPem, hasTraditionalForm, isDerText, isEncryptedPrivateKeyPem, pemToCert, pemToCertChain, pemToCrls, pemToPrivateKey as strictPemToPrivateKey,
  pemToPrivateKeyWithPassphrase, pemToPublicKey as strictPemToPublicKey, privateKeyToPem, traditionalEncryptedKeyToPem,
  type PemLabel,
} from '@/network/pki/pem';
import type { CertificateRevocationList } from '@/network/pki/CertificateRevocationList';
import { fileTextToBytes } from '@/crypto/encoding';
import { isMicrosoftKey, keyOfBlob, keyVaultOf, openVault } from '@/network/pki/MicrosoftKey';
import { parseDer } from '@/network/pki/der/Asn1';
import { ONE_LINE_NAME, titledName, type NamePrintingStyle } from '@/network/pki/der/NamePrinting';
import { issuerNameDerOf, subjectNameDerOf } from '@/network/pki/der/X509Der';
import type { X509Certificate } from '@/network/pki/X509Certificate';
import type { OpenSslHost } from './OpenSslHost';
import { VAULT_PROMPT } from './MicrosoftKeyOutput';
import { providerIsActive } from './OpenSslProviders';
import { keyDecryptionRefusal } from './KeyEncryptionRefusals';
import { BAD_DECRYPT, DECODE_UNSUPPORTED, NO_PASS_PHRASE, openFailed, PKCS12_CIPHERFINAL, storeOpenFailed, withErrors, type QueuedError } from './OpenSslErrorQueue';
import { loaded, refused, type Loaded } from './OpenSslIo';

export function inputPem(text: string, label: PemLabel): string {
  return isDerText(text) ? armourDer(text, label) : text;
}

export function privateKeyInput(text: string): string {
  if (!isDerText(text)) return text;
  for (const label of ['PRIVATE KEY', 'RSA PRIVATE KEY', 'DSA PRIVATE KEY', 'EC PRIVATE KEY'] as const) {
    const candidate = armourDer(text, label);
    if (strictPemToPrivateKey(candidate)) return candidate;
  }
  return armourDer(text, 'ENCRYPTED PRIVATE KEY');
}

export function pemToPrivateKey(text: string): PkiPrivateKey | null {
  return strictPemToPrivateKey(privateKeyInput(text));
}

export function pemToPublicKey(text: string): PkiPublicKey | null {
  return strictPemToPublicKey(inputPem(text, 'PUBLIC KEY')) ?? (isDerText(text) ? strictPemToPublicKey(armourDer(text, 'RSA PUBLIC KEY')) : null);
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

export function loadCertificate(
  host: OpenSslHost, path: string | undefined, description = 'certificate', format?: EncodedFormat,
): Loaded<X509Certificate> {
  const read = readStore(host, path, description, CERTIFICATE_KIND);
  if (read.ok === false) return refused(`${read.error}\nUnable to load ${description}`);
  const certificate = isEncodedAs(read.value, format) ? pemToCert(inputPem(read.value, 'CERTIFICATE')) : null;
  return certificate === null
    ? refused(withErrors(
      host, `Could not read ${describesKey(description, CERTIFICATE_KIND)} from ${path ?? '<stdin>'}`,
      (format === undefined && read.value.includes('-----BEGIN ')) || isMicrosoftKey(fileTextToBytes(read.value)) ? [DECODE_UNSUPPORTED] : [],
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

export function loadRevocationList(
  host: OpenSslHost, path: string | undefined, description: string, format?: EncodedFormat,
): Loaded<CertificateRevocationList> {
  const read = readStore(host, path, description, 'CRL');
  if (read.ok === false) return read;
  const [list] = isEncodedAs(read.value, format) ? pemToCrls(inputPem(read.value, 'X509 CRL')) : [];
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

function decryptionErrors(pem: string): readonly QueuedError[] {
  const missing = keyDecryptionRefusal(pem);
  return missing === null ? [BAD_DECRYPT, PKCS12_CIPHERFINAL] : [missing];
}

export type EncodedFormat = 'PEM' | 'DER';

function isEncodedAs(text: string, format: EncodedFormat | undefined): boolean {
  if (format === undefined) return true;
  return format === 'PEM' ? text.includes('-----BEGIN ') : isDerText(text);
}

function microsoftPrivateKey(host: OpenSslHost, text: string, passPhrase: string | null, failure: string): Loaded<PkiPrivateKey> | null {
  const bytes = fileTextToBytes(text);
  const found = keyOfBlob(bytes);
  if (found !== null) return found.kind === 'private' ? loaded(found.key) : refused(failure);
  const vault = keyVaultOf(bytes);
  if (vault === null) return null;
  const isSealed = vault.salt.length > 0;
  const key = isSealed && !providerIsActive('legacy') ? null : openVault(vault, passPhrase);
  if (key !== null) return loaded(key);
  return refused(withErrors(host, isSealed && passPhrase === null ? `${VAULT_PROMPT}\n${failure}` : failure, [DECODE_UNSUPPORTED]));
}

export function loadPrivateKey(
  host: OpenSslHost, path: string | undefined, passPhrase: string | null, description = 'private key', format?: EncodedFormat,
): Loaded<PkiPrivateKey> {
  const read = readStore(host, path, description);
  if (read.ok === false) return read;
  const from = path ?? '<stdin>';
  const failure = `Could not read ${describesKey(description, 'key')} from ${from}`;
  if (!isEncodedAs(read.value, format)) return refused(failure);
  const microsoft = microsoftPrivateKey(host, read.value, passPhrase, failure);
  if (microsoft !== null) return microsoft;
  const text = privateKeyInput(read.value);
  const key = keyDecryptionRefusal(text) === null ? pemToPrivateKeyWithPassphrase(text, passPhrase) : null;
  if (key !== null) return loaded(key);
  if (isEncryptedPrivateKeyPem(text)) {
    return passPhrase === null
      ? refused(withErrors(host, `${promptFailure(from)}\n${failure}`, [DECODE_UNSUPPORTED, ...NO_PASS_PHRASE]))
      : refused(withErrors(host, failure, [DECODE_UNSUPPORTED, ...decryptionErrors(text)]));
  }
  return refused(withErrors(host, failure, /-----BEGIN (?!CERTIFICATE-)/.test(text) ? [DECODE_UNSUPPORTED, DECODE_UNSUPPORTED] : []));
}

export function loadPublicKey(
  host: OpenSslHost, path: string | undefined, description = 'public key', format?: EncodedFormat,
): Loaded<PkiPublicKey> {
  const read = readStore(host, path, description);
  if (read.ok === false) return read;
  const failure = `Could not read ${describesKey(description, 'key')} from ${path ?? '<stdin>'}`;
  if (!isEncodedAs(read.value, format)) return refused(failure);
  const bytes = fileTextToBytes(read.value);
  const blob = keyOfBlob(bytes);
  const key = blob?.kind === 'public' ? blob.key : pemToPublicKey(read.value);
  if (key !== null) return loaded(key);
  const isPrivate = isMicrosoftKey(bytes) || (read.value.includes('-----BEGIN ') && !read.value.includes('-----BEGIN CERTIFICATE-'));
  return refused(withErrors(host, failure, isPrivate ? [DECODE_UNSUPPORTED] : []));
}

export function writtenPrivateKey(
  host: OpenSslHost, key: PkiPrivateKey, options: { readonly cipher: string | null; readonly passPhrase: string | null; readonly traditional: boolean },
): string {
  if (options.cipher === null || options.passPhrase === null) return privateKeyToPem(key, options.traditional);
  const random = (n: number): Uint8Array => host.randomBytes(n);
  return options.traditional && hasTraditionalForm(key)
    ? traditionalEncryptedKeyToPem(key, options.passPhrase, options.cipher, random)
    : encryptedPrivateKeyToPem(key, options.passPhrase, random, options.cipher);
}

export function privateKeyIsConsistent(key: PkiPrivateKey): boolean {
  const rsa = materialToPrivateKey(key.material);
  if (rsa !== null) return rsaFactors(rsa) !== null;
  return publicKeyOf(key).material !== key.material;
}

const KEY_TYPE_NAMES: Readonly<Record<PkiPrivateKey['algorithm'], string>> = { rsa: 'RSA', ecdsa: 'EC', ed25519: 'ED25519', ed448: 'ED448', dsa: 'DSA', dh: 'DH', x25519: 'X25519', x448: 'X448' };

export function keyTypeName(key: Pick<PkiPrivateKey, 'algorithm' | 'pss'>): string {
  return key.pss !== undefined ? 'RSA-PSS' : KEY_TYPE_NAMES[key.algorithm];
}
