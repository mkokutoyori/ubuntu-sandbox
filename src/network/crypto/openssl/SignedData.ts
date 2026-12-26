import { bytesToHex, concatBytes, equalBytes } from '@/crypto/encoding';
import { children, contextTag, der, DerError, expectTag, integerMagnitude, integerValue, oidValue, parseDer, TAG, tlv, type DerNode } from '@/network/pki/der/Asn1';
import { canonicalNameBytes } from '@/network/pki/der/DistinguishedName';
import { digestByOid } from '@/network/pki/signatureAlgorithms';
import { decodeCertificate, encodeCertificate, issuerNameDerOf, keyIdentifierBytes } from '@/network/pki/der/X509Der';
import { objectByText } from '@/network/pki/der/objectIdentifiers';
import type { X509Certificate } from '@/network/pki/X509Certificate';
import { encapsulatedContent, messageSequence, messageWrapper, type EncodedContent } from './MessageEncoding';
import { findDigest, type OpenSslDigest } from './OpenSslDigests';
import { CONTENT_TYPE } from './Pkcs7Structure';

export type Dialect = 'pkcs7' | 'cms';

export const ATTRIBUTE = {
  contentType: '1.2.840.113549.1.9.3',
  messageDigest: '1.2.840.113549.1.9.4',
  signingTime: '1.2.840.113549.1.9.5',
  capabilities: '1.2.840.113549.1.9.15',
  receiptRequest: '1.2.840.113549.1.9.16.2.1',
  signedDigest: '1.2.840.113549.1.9.16.2.5',
  signingCertificate: '1.2.840.113549.1.9.16.2.12',
  signingCertificateV2: '1.2.840.113549.1.9.16.2.47',
} as const;

export const RSA_ENCRYPTION = '1.2.840.113549.1.1.1';

export type PartyIdentifier =
  | { readonly kind: 'issuer'; readonly issuer: Uint8Array; readonly serial: Uint8Array }
  | { readonly kind: 'key'; readonly keyIdentifier: Uint8Array };

export interface Attribute { readonly type: string; readonly values: readonly DerNode[] }

export interface SignerRecord {
  readonly version: number;
  readonly identifier: PartyIdentifier;
  readonly digestAlgorithm: Uint8Array;
  readonly signedAttributes: Uint8Array | null;
  readonly signatureAlgorithm: Uint8Array;
  readonly signature: Uint8Array;
  readonly unsignedAttributes: Uint8Array | null;
}

export interface SignedData {
  readonly version: number;
  readonly digestAlgorithms: readonly Uint8Array[];
  readonly contentType: string;
  readonly content: Uint8Array | null;
  readonly certificates: readonly Uint8Array[];
  readonly lists: readonly Uint8Array[] | null;
  readonly signers: readonly SignerRecord[];
}

export function algorithm(oid: string, ...parameters: readonly Uint8Array[]): Uint8Array {
  return der.sequence(der.oid(oid), ...parameters);
}

export function digestIdentifier(digest: OpenSslDigest): string {
  const oid = objectByText(digest.name)?.oid;
  if (oid === undefined) throw new DerError(`digest ${digest.name} has no identifier`);
  return oid;
}

export function digestOfAlgorithm(encoded: Uint8Array): OpenSslDigest | null {
  const oid = oidValue(children(parseDer(encoded))[0]);
  const known = digestByOid(oid);
  return known === null ? findDigestByIdentifier(oid) : findDigest(known);
}

function findDigestByIdentifier(oid: string): OpenSslDigest | null {
  return ['blake2b512', 'blake2s256', 'sm3', 'shake128', 'shake256'].map(findDigest).find((digest) => digest !== null && digestIdentifier(digest) === oid) ?? null;
}

export function certificateIdentifier(certificate: X509Certificate): PartyIdentifier {
  const tbs = children(children(parseDer(encodeCertificate(certificate)))[0]);
  const serial = tbs.find((node) => node.tag === TAG.INTEGER);
  if (serial === undefined) throw new DerError('certificate without a serial number');
  return { kind: 'issuer', issuer: issuerNameDerOf(certificate), serial: serial.raw };
}

export function keyIdentifierOf(certificate: X509Certificate): Uint8Array | null {
  const text = certificate.extensions?.subjectKeyIdentifier;
  return text === undefined ? null : keyIdentifierBytes(text);
}

export function identifies(identifier: PartyIdentifier, certificate: X509Certificate): boolean {
  if (identifier.kind === 'key') {
    const own = keyIdentifierOf(certificate);
    return own !== null && equalBytes(own, identifier.keyIdentifier);
  }
  const own = certificateIdentifier(certificate);
  return own.kind === 'issuer' && bytesToHex(integerMagnitude(parseDer(own.serial))) === bytesToHex(integerMagnitude(parseDer(identifier.serial)))
    && equalBytes(canonicalNameBytes(parseDer(own.issuer)), canonicalNameBytes(parseDer(identifier.issuer)));
}

export function encodedIdentifier(identifier: PartyIdentifier): Uint8Array {
  return identifier.kind === 'issuer' ? der.sequence(identifier.issuer, identifier.serial) : der.implicit(0, identifier.keyIdentifier);
}

export function identifierFrom(node: DerNode): PartyIdentifier {
  if (node.tag === contextTag(0, false)) return { kind: 'key', keyIdentifier: node.content };
  expectTag(node, TAG.SEQUENCE, 'IssuerAndSerialNumber');
  const [issuer, serial] = children(node);
  return { kind: 'issuer', issuer: issuer.raw, serial: expectTag(serial, TAG.INTEGER, 'serialNumber').raw };
}

export function attribute(type: string, ...values: readonly Uint8Array[]): Uint8Array {
  return der.sequence(der.oid(type), der.set(...values));
}

export function attributesOf(content: Uint8Array | null): readonly Attribute[] {
  if (content === null) return [];
  return children(parseDer(tlv(TAG.SET, content))).map((node) => {
    const [type, values] = children(node);
    return { type: oidValue(type), values: children(expectTag(values, TAG.SET, 'attribute values')) };
  });
}

export function attributeValue(content: Uint8Array | null, type: string): DerNode | null {
  const found = attributesOf(content).filter((candidate) => candidate.type === type);
  return found.length === 1 && found[0].values.length === 1 ? found[0].values[0] : null;
}

export function sortedAttributes(attributes: readonly Uint8Array[]): Uint8Array {
  return parseDer(der.setOf(...attributes)).content;
}

export const signedBytes = (attributes: Uint8Array): Uint8Array => tlv(TAG.SET, attributes);

function encodedSigner(signer: SignerRecord): Uint8Array {
  return der.sequence(
    der.integer(BigInt(signer.version)), encodedIdentifier(signer.identifier), signer.digestAlgorithm,
    ...(signer.signedAttributes === null ? [] : [der.implicit(0, signer.signedAttributes, true)]), signer.signatureAlgorithm, der.octetString(signer.signature),
    ...(signer.unsignedAttributes === null ? [] : [der.implicit(1, signer.unsignedAttributes, true)]),
  );
}

export function encodedSignedData(data: SignedData, content: EncodedContent, dialect: Dialect): Uint8Array {
  const ordered = (members: readonly Uint8Array[]): Uint8Array => (dialect === 'cms' ? sortedAttributes(members) : concatBytes(members));
  const { certificates, lists } = data;
  return messageWrapper(CONTENT_TYPE.signed, content, messageSequence(
    content, der.integer(BigInt(data.version)), der.setOf(...data.digestAlgorithms), encapsulatedContent(data.contentType, content),
    ...(certificates.length === 0 ? [] : [der.implicit(0, ordered(certificates), true)]), ...(lists === null ? [] : [der.implicit(1, ordered(lists), true)]),
    der.setOf(...data.signers.map(encodedSigner)),
  ));
}

function signerFrom(node: DerNode): SignerRecord {
  const [version, identifier, digest, ...rest] = children(expectTag(node, TAG.SEQUENCE, 'SignerInfo'));
  const signed = rest[0]?.tag === contextTag(0, true) ? rest.shift()! : null;
  const [signature, value, unsigned] = rest;
  return {
    version: Number(integerValue(version)), identifier: identifierFrom(identifier), digestAlgorithm: expectTag(digest, TAG.SEQUENCE, 'digestAlgorithm').raw,
    signedAttributes: signed?.content ?? null, signatureAlgorithm: expectTag(signature, TAG.SEQUENCE, 'signatureAlgorithm').raw,
    signature: expectTag(value, TAG.OCTET_STRING, 'signature').content, unsignedAttributes: unsigned?.content ?? null,
  };
}

export function signedDataFrom(node: DerNode): SignedData {
  const [version, digests, encapsulated, ...rest] = children(expectTag(node, TAG.SEQUENCE, 'SignedData'));
  const [type, wrapper] = children(expectTag(encapsulated, TAG.SEQUENCE, 'EncapsulatedContentInfo'));
  const field = (number: number): readonly Uint8Array[] | null => {
    const set = rest.find((candidate) => candidate.tag === contextTag(number, true));
    return set === undefined ? null : children(set).map((member) => member.raw);
  };
  const signers = rest.find((candidate) => candidate.tag === TAG.SET);
  if (signers === undefined) throw new DerError('SignedData without signerInfos');
  return {
    version: Number(integerValue(version)), digestAlgorithms: children(expectTag(digests, TAG.SET, 'digestAlgorithms')).map((member) => member.raw),
    contentType: oidValue(type), content: wrapper === undefined ? null : children(wrapper)[0]?.content ?? null,
    certificates: field(0) ?? [], lists: field(1), signers: children(signers).map(signerFrom),
  };
}

export function includedCertificates(data: SignedData): readonly X509Certificate[] {
  return data.certificates.filter((raw) => raw[0] === TAG.SEQUENCE).map(decodeCertificate);
}

export function withCertificate(certificates: readonly Uint8Array[], added: X509Certificate): readonly Uint8Array[] {
  const encoded = encodeCertificate(added);
  return certificates.some((present) => equalBytes(present, encoded)) ? certificates : [...certificates, encoded];
}

function capability(name: string, keyBits?: number): Uint8Array {
  return algorithm(objectByText(name)!.oid, ...(keyBits === undefined ? [] : [der.integer(BigInt(keyBits))]));
}

export function standardCapabilities(): Uint8Array {
  return der.sequence(
    ...['aes-256-cbc', 'aes-192-cbc', 'aes-128-cbc', 'des-ede3-cbc'].map((name) => capability(name)), capability('rc2-cbc', 128), capability('rc2-cbc', 64),
    capability('des-cbc'), capability('rc2-cbc', 40),
  );
}
