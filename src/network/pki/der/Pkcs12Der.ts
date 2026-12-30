import { equalBytes, hexToBytes } from '@/crypto/encoding';
import { SHA1, SHA256, type HashAlgorithm } from '@/crypto/hash';
import { pkcs12Kdf, PKCS12_MAC_ID } from '@/crypto/kdf';
import { hmac } from '@/crypto/mac/hmac';
import type { PkiPrivateKey } from '../PkiKeyPair';
import { certificateThumbprint } from '../thumbprint';
import type { X509Certificate } from '../X509Certificate';
import { der, children, contextTag, DerError, integerValue, oidValue, parseDer, type DerNode } from './Asn1';
import { encodePrivateKeyPkcs8, decodePrivateKeyPkcs8 } from './KeyDer';
import { DEFAULT_PBE_ITERATIONS, openWithPassword, sealWithPassword } from './PasswordEncryption';
import { OID, encodeCertificate, decodeCertificate } from './X509Der';

const OID_DATA = '1.2.840.113549.1.7.1';
const OID_ENCRYPTED_DATA = '1.2.840.113549.1.7.6';
const OID_X509_CERTIFICATE = '1.2.840.113549.1.9.22.1';

export const PKCS12_BAG = {
  key: '1.2.840.113549.1.12.10.1.1',
  shroudedKey: '1.2.840.113549.1.12.10.1.2',
  certificate: '1.2.840.113549.1.12.10.1.3',
  secret: '1.2.840.113549.1.12.10.1.5',
  safeContents: '1.2.840.113549.1.12.10.1.6',
} as const;

export const OID_FRIENDLY_NAME = '1.2.840.113549.1.9.20';
export const OID_LOCAL_KEY_ID = '1.2.840.113549.1.9.21';
const OID_CSP_NAME = '1.3.6.1.4.1.311.17.1';
const OID_LOCAL_KEY_SET = '1.3.6.1.4.1.311.17.2';

const MAC_SALT_LENGTH = 8;
const DEFAULT_SCHEME = 'aes-256-cbc';

type Random = (length: number) => Uint8Array;

export interface Pkcs12Digest { readonly oid: string; readonly hash: HashAlgorithm }

export interface Pkcs12Attribute { readonly oid: string; readonly values: readonly DerNode[] }

export interface Pkcs12Bag {
  readonly type: string;
  readonly value: DerNode;
  readonly attributes: readonly Pkcs12Attribute[] | null;
}

export interface Pkcs12Safe { readonly encryption: DerNode | null; readonly content: Uint8Array }

export interface Pkcs12Mac {
  readonly digestOid: string;
  readonly digest: Uint8Array;
  readonly salt: Uint8Array;
  readonly iterations: number;
}

export interface Pkcs12File {
  readonly mac: Pkcs12Mac | null;
  readonly authenticatedSafe: Uint8Array;
  readonly safes: readonly Pkcs12Safe[];
}

export interface Pkcs12CertificateEntry {
  readonly certificate: X509Certificate;
  readonly friendlyName?: string;
  readonly localKeyId?: Uint8Array;
}

export interface Pkcs12KeyEntry {
  readonly key: PkiPrivateKey;
  readonly friendlyName?: string;
  readonly localKeyId?: Uint8Array;
  readonly cspName?: string;
  readonly localMachineKeySet?: boolean;
  readonly keyUsage?: number;
}

export interface Pkcs12Protection {
  readonly certificateScheme?: string | null;
  readonly keyScheme?: string | null;
  readonly iterations?: number;
  readonly mac?: { readonly digest: Pkcs12Digest; readonly iterations: number } | null;
}

const SHA256_DIGEST: Pkcs12Digest = { oid: OID.sha256, hash: SHA256 };
const SHA1_DIGEST: Pkcs12Digest = { oid: OID.sha1, hash: SHA1 };

function bmpString(text: string): Uint8Array {
  return der.tagged(0x1e, Uint8Array.from(Array.from({ length: text.length }, (_, i) => text.charCodeAt(i)).flatMap((unit) => [unit >> 8, unit & 0xff])));
}

export function bmpText(content: Uint8Array): string {
  let text = '';
  for (let i = 0; i + 1 < content.length; i += 2) text += String.fromCharCode((content[i] << 8) | content[i + 1]);
  return text;
}

function attribute(oid: string, ...values: readonly Uint8Array[]): Uint8Array {
  return der.sequence(der.oid(oid), der.set(...values));
}

function identifyingAttributes(entry: { readonly friendlyName?: string; readonly localKeyId?: Uint8Array }): Uint8Array[] {
  return [
    ...(entry.friendlyName ? [attribute(OID_FRIENDLY_NAME, bmpString(entry.friendlyName))] : []),
    ...(entry.localKeyId ? [attribute(OID_LOCAL_KEY_ID, der.octetString(entry.localKeyId))] : []),
  ];
}

function safeBag(type: string, value: Uint8Array, attributes: readonly Uint8Array[]): Uint8Array {
  return der.sequence(der.oid(type), der.explicit(0, value), ...(attributes.length > 0 ? [der.setOf(...attributes)] : []));
}

function certificateBag(entry: Pkcs12CertificateEntry): Uint8Array {
  const value = der.sequence(der.oid(OID_X509_CERTIFICATE), der.explicit(0, der.octetString(encodeCertificate(entry.certificate))));
  return safeBag(PKCS12_BAG.certificate, value, identifyingAttributes(entry));
}

function keyUsageBits(usage: number): Uint8Array {
  let unused = 0;
  while (unused < 7 && (usage & (1 << unused)) === 0) unused++;
  return der.bitString(Uint8Array.of(usage), unused);
}

function privateKeyInfo(entry: Pkcs12KeyEntry): Uint8Array {
  const encoded = encodePrivateKeyPkcs8(entry.key);
  if (entry.keyUsage === undefined) return encoded;
  return der.sequence(...children(parseDer(encoded)).map((node) => node.raw), der.implicit(0, attribute(OID.keyUsage, keyUsageBits(entry.keyUsage)), true));
}

function keyBag(entry: Pkcs12KeyEntry, password: string | null, random: Random, iterations: number, scheme: string | null): Uint8Array {
  const attributes = [
    ...(entry.cspName === undefined ? [] : [attribute(OID_CSP_NAME, bmpString(entry.cspName))]),
    ...(entry.localMachineKeySet === true ? [attribute(OID_LOCAL_KEY_SET)] : []),
    ...identifyingAttributes(entry),
  ];
  const info = privateKeyInfo(entry);
  if (scheme === null) return safeBag(PKCS12_BAG.key, info, attributes);
  const sealed = sealWithPassword(info, password, random, iterations, scheme);
  return safeBag(PKCS12_BAG.shroudedKey, der.sequence(sealed.algorithm, der.octetString(sealed.ciphertext)), attributes);
}

function contentInfo(type: string, content: Uint8Array): Uint8Array {
  return der.sequence(der.oid(type), der.explicit(0, content));
}

function safe(bags: readonly Uint8Array[], password: string | null, random: Random, iterations: number, scheme: string | null): Uint8Array {
  const contents = der.sequence(...bags);
  if (scheme === null) return contentInfo(OID_DATA, der.octetString(contents));
  const sealed = sealWithPassword(contents, password, random, iterations, scheme);
  return contentInfo(OID_ENCRYPTED_DATA, der.sequence(
    der.integer(0n), der.sequence(der.oid(OID_DATA), sealed.algorithm, der.implicit(0, sealed.ciphertext)),
  ));
}

function macOf(hash: HashAlgorithm, password: string | null, salt: Uint8Array, iterations: number, content: Uint8Array): Uint8Array {
  return hmac(hash, pkcs12Kdf(hash, password, salt, iterations, PKCS12_MAC_ID, hash.digestSize), content);
}

function encodeMac(digest: Pkcs12Digest, password: string | null, random: Random, iterations: number, content: Uint8Array): Uint8Array {
  const salt = random(MAC_SALT_LENGTH);
  return der.sequence(
    der.sequence(der.sequence(der.oid(digest.oid), der.null()), der.octetString(macOf(digest.hash, password, salt, iterations, content))),
    der.octetString(salt), ...(iterations > 1 ? [der.integer(BigInt(iterations))] : []),
  );
}

export function buildPkcs12(
  certificates: readonly Pkcs12CertificateEntry[], key: Pkcs12KeyEntry | null, password: string | null, random: Random,
  protection: Pkcs12Protection = {},
): Uint8Array {
  const iterations = protection.iterations ?? DEFAULT_PBE_ITERATIONS;
  const scheme = (chosen: string | null | undefined): string | null => (chosen === undefined ? DEFAULT_SCHEME : chosen);
  const authenticatedSafe = der.sequence(
    ...(certificates.length > 0 ? [safe(certificates.map(certificateBag), password, random, iterations, scheme(protection.certificateScheme))] : []),
    ...(key === null ? [] : [safe([keyBag(key, password, random, iterations, scheme(protection.keyScheme))], password, random, iterations, null)]),
  );
  const mac = protection.mac === undefined ? { digest: SHA256_DIGEST, iterations: DEFAULT_PBE_ITERATIONS } : protection.mac;
  return der.sequence(
    der.integer(3n), contentInfo(OID_DATA, der.octetString(authenticatedSafe)),
    ...(mac === null ? [] : [encodeMac(mac.digest, password, random, mac.iterations, authenticatedSafe)]),
  );
}

function explicitContent(info: DerNode): DerNode {
  const [, wrapper] = children(info);
  return children(wrapper)[0];
}

export function parsePkcs12(bytes: Uint8Array): Pkcs12File {
  const [version, authSafe, macData] = children(parseDer(bytes));
  if (integerValue(version) !== 3n) throw new DerError('unsupported PFX version');
  const authenticatedSafe = explicitContent(authSafe).content;
  const safes = children(parseDer(authenticatedSafe)).flatMap((info): Pkcs12Safe[] => {
    const type = oidValue(children(info)[0]);
    const body = explicitContent(info);
    if (type === OID_DATA) return [{ encryption: null, content: body.content }];
    if (type !== OID_ENCRYPTED_DATA) return [];
    const [, algorithm, ciphertext] = children(children(body)[1]);
    if (ciphertext.tag !== contextTag(0, false)) throw new DerError('unsupported encrypted content');
    return [{ encryption: algorithm, content: ciphertext.content }];
  });
  if (macData === undefined) return { mac: null, authenticatedSafe, safes };
  const [digestInfo, salt, iterations] = children(macData);
  const [algorithm, digest] = children(digestInfo);
  return {
    authenticatedSafe, safes,
    mac: {
      digestOid: oidValue(children(algorithm)[0]), digest: digest.content, salt: salt.content,
      iterations: iterations === undefined ? 1 : Number(integerValue(iterations)),
    },
  };
}

export function verifiesPkcs12Mac(file: Pkcs12File, password: string | null, hash: HashAlgorithm): boolean {
  return file.mac !== null && equalBytes(macOf(hash, password, file.mac.salt, file.mac.iterations, file.authenticatedSafe), file.mac.digest);
}

function bagsOf(contents: DerNode): readonly Pkcs12Bag[] {
  return children(contents).map((bag) => {
    const [type, wrapper, attributes] = children(bag);
    return {
      type: oidValue(type), value: children(wrapper)[0], attributes: attributes === undefined ? null : pkcs12Attributes(attributes),
    };
  });
}

export function pkcs12Attributes(set: DerNode): readonly Pkcs12Attribute[] {
  return children(set).map((entry) => {
    const [oid, values] = children(entry);
    return { oid: oidValue(oid), values: children(values) };
  });
}

export function pkcs12Bags(entry: Pkcs12Safe, password: string | null): readonly Pkcs12Bag[] {
  return bagsOf(parseDer(entry.encryption === null ? entry.content : openWithPassword(entry.encryption, entry.content, password)));
}

export function nestedPkcs12Bags(bag: Pkcs12Bag): readonly Pkcs12Bag[] {
  return bagsOf(bag.value);
}

export function certificateOfBag(bag: Pkcs12Bag): X509Certificate | null {
  const [type, certificate] = children(bag.value);
  return oidValue(type) === OID_X509_CERTIFICATE ? decodeCertificate(children(certificate)[0].content) : null;
}

export function keyInfoOfBag(bag: Pkcs12Bag, password: string | null): { readonly key: PkiPrivateKey; readonly attributes: readonly Pkcs12Attribute[] | null } {
  let info = bag.value;
  if (bag.type === PKCS12_BAG.shroudedKey) {
    const [algorithm, data] = children(bag.value);
    info = parseDer(openWithPassword(algorithm, data.content, password));
  }
  const attributes = children(info).find((node) => node.tag === contextTag(0, true));
  return { key: decodePrivateKeyPkcs8(info.raw), attributes: attributes === undefined ? null : pkcs12Attributes(attributes) };
}

export interface Pkcs12Contents {
  readonly certificates: readonly X509Certificate[];
  readonly key?: PkiPrivateKey;
  readonly friendlyName?: string;
}

export type Pkcs12Result = { readonly contents: Pkcs12Contents } | { readonly error: 'bad-password' | 'malformed' };

export function encodePkcs12(contents: Pkcs12Contents, password: string, random: Random, scheme = DEFAULT_SCHEME): Uint8Array {
  const [own] = contents.certificates;
  const identity = {
    ...(contents.friendlyName === undefined ? {} : { friendlyName: contents.friendlyName }),
    localKeyId: own === undefined ? random(20) : hexToBytes(certificateThumbprint(own)),
  };
  return buildPkcs12(
    contents.certificates.map((certificate, index) => ({ certificate, ...(index === 0 && contents.key ? identity : {}) })),
    contents.key === undefined ? null : { key: contents.key, ...identity }, password, random, { certificateScheme: scheme, keyScheme: scheme },
  );
}

export function decodePkcs12(bytes: Uint8Array, password: string, digests: readonly Pkcs12Digest[] = [SHA256_DIGEST, SHA1_DIGEST]): Pkcs12Result {
  try {
    const file = parsePkcs12(bytes);
    if (file.mac !== null) {
      const digest = digests.find((candidate) => candidate.oid === file.mac?.digestOid);
      if (digest === undefined) throw new DerError('unsupported MAC digest');
      if (!verifiesPkcs12Mac(file, password, digest.hash)) return { error: 'bad-password' };
    }
    const collected: { certificates: X509Certificate[]; key?: PkiPrivateKey; friendlyName?: string } = { certificates: [] };
    for (const bag of file.safes.flatMap((entry) => pkcs12Bags(entry, password))) {
      if (bag.type === PKCS12_BAG.certificate) {
        const certificate = certificateOfBag(bag);
        if (certificate !== null) collected.certificates.push(certificate);
      } else if (bag.type === PKCS12_BAG.shroudedKey || bag.type === PKCS12_BAG.key) collected.key = keyInfoOfBag(bag, password).key;
      const name = bag.attributes?.find((entry) => entry.oid === OID_FRIENDLY_NAME)?.values[0];
      if (name !== undefined) collected.friendlyName = bmpText(name.content);
    }
    return { contents: collected };
  } catch {
    return { error: 'malformed' };
  }
}
