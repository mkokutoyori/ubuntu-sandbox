import { bytesToHex, concatBytes } from '@/crypto/encoding';
import { bitStringBytes, children, contextTag, der, integerValue, oidValue, parseDer, TAG, type DerNode } from '../der/Asn1';
import { canonicalNameBytes } from '../der/DistinguishedName';
import {
  certificateExtensionNodes, certificateVersion, encodeCertificate, issuerNameDerOf, OID, subjectNameDerOf, type ExtensionNode,
} from '../der/X509Der';
import type { PkiPublicKey } from '../PkiKeyPair';
import { signatureScheme } from '../signatureAlgorithms';
import type { X509Certificate } from '../X509Certificate';
import { VERIFY_ERROR, type VerifyErrorCode } from './verificationErrors';

export const EXTENSION_OID = {
  subjectKeyIdentifier: OID.subjectKeyIdentifier, keyUsage: OID.keyUsage, subjectAltName: OID.subjectAltName, basicConstraints: OID.basicConstraints,
  nameConstraints: '2.5.29.30', crlDistributionPoints: OID.crlDistributionPoints, certificatePolicies: '2.5.29.32', policyMappings: '2.5.29.33',
  authorityKeyIdentifier: OID.authorityKeyIdentifier, policyConstraints: '2.5.29.36', extKeyUsage: OID.extKeyUsage, freshestCrl: '2.5.29.46',
  inhibitAnyPolicy: '2.5.29.54', issuerAltName: '2.5.29.18', netscapeCertType: '2.16.840.1.113730.1.1', proxyCertInfo: '1.3.6.1.5.5.7.1.14',
  ocspNoCheck: '1.3.6.1.5.5.7.48.1.5', issuingDistributionPoint: '2.5.29.28', certificateIssuer: '2.5.29.29',
} as const;

const SUPPORTED_CRITICAL: ReadonlySet<string> = new Set([
  EXTENSION_OID.netscapeCertType, EXTENSION_OID.keyUsage, EXTENSION_OID.subjectAltName, EXTENSION_OID.basicConstraints, EXTENSION_OID.certificatePolicies,
  EXTENSION_OID.crlDistributionPoints, EXTENSION_OID.extKeyUsage, EXTENSION_OID.ocspNoCheck, EXTENSION_OID.policyConstraints, EXTENSION_OID.proxyCertInfo,
  EXTENSION_OID.nameConstraints, EXTENSION_OID.policyMappings, EXTENSION_OID.inhibitAnyPolicy,
]);

export const KEY_USAGE = {
  digitalSignature: 0x80, nonRepudiation: 0x40, keyEncipherment: 0x20, dataEncipherment: 0x10, keyAgreement: 0x08, keyCertSign: 0x04, crlSign: 0x02,
} as const;

export const NETSCAPE_TYPE = { sslClient: 0x80, sslServer: 0x40, smime: 0x20, sslCa: 0x04, smimeCa: 0x02, anyCa: 0x07 } as const;

export const ALL_REASONS = 0x807f;

export interface AuthorityKeyFacts {
  readonly keyId?: string;
  readonly issuer?: string;
  readonly serial?: string;
}

export interface PointName {
  readonly full?: readonly DerNode[];
  readonly relative?: string;
}

export interface DistributionPoint {
  readonly name: PointName | null;
  readonly reasons: number;
  readonly issuers: readonly DerNode[] | null;
}

export interface CertificateFacts {
  readonly certificate: X509Certificate;
  readonly identity: string;
  readonly subject: string;
  readonly issuer: string;
  readonly subjectNode: DerNode;
  readonly issuerNode: DerNode;
  readonly serial: string;
  readonly version: number;
  readonly extensions: readonly ExtensionNode[];
  readonly invalid: boolean;
  readonly unhandledCritical: boolean;
  readonly authority: boolean;
  readonly constrained: boolean;
  readonly constraintsCritical: boolean;
  readonly pathLength: number | null;
  readonly proxy: { readonly pathLength: number | null } | null;
  readonly keyUsage: number | null;
  readonly extendedKeyUsages: readonly string[] | null;
  readonly extendedKeyUsageCritical: boolean;
  readonly netscapeType: number | null;
  readonly subjectKeyId: string | null;
  readonly subjectKeyIdCritical: boolean;
  readonly authorityKey: AuthorityKeyFacts | null;
  readonly authorityKeyCritical: boolean;
  readonly alternativeNames: readonly DerNode[] | null;
  readonly alternativeNamesCritical: boolean;
  readonly nameConstraints: DerNode | null;
  readonly distributionPoints: readonly DistributionPoint[];
  readonly freshestCrl: boolean;
  readonly selfIssued: boolean;
  readonly selfSigned: boolean;
}

export const flagBits = (bytes: Uint8Array): number => (bytes[0] ?? 0) | ((bytes[1] ?? 0) << 8);

export const canonicalName = (name: DerNode): string => bytesToHex(canonicalNameBytes(name));

export function pointName(node: DerNode, issuer: DerNode): PointName {
  if ((node.tag & 0x1f) === 0) return { full: children(node) };
  const relative = parseDer(der.sequence(der.set(node.content)));
  return { relative: bytesToHex(concatBytes([canonicalNameBytes(issuer), canonicalNameBytes(relative)])) };
}

export function directoryNames(names: readonly DerNode[]): DerNode[] {
  return names.filter((name) => name.tag === contextTag(4, true)).map((name) => children(name)[0]);
}

export function authorityKeyFacts(value: DerNode): AuthorityKeyFacts {
  const facts: { keyId?: string; issuer?: string; serial?: string } = {};
  for (const field of children(value)) {
    const number = field.tag & 0x1f;
    if (number === 0) facts.keyId = bytesToHex(field.content);
    if (number === 1) {
      const [name] = directoryNames(children(field));
      if (name !== undefined) facts.issuer = canonicalName(name);
    }
    if (number === 2) facts.serial = integerValue({ ...field, tag: TAG.INTEGER }).toString(16);
  }
  return facts;
}

class ExtensionReader {
  invalid = false;

  constructor(readonly nodes: readonly ExtensionNode[]) {}

  isCritical(oid: string): boolean {
    return this.nodes.some((node) => node.oid === oid && node.critical);
  }

  has(oid: string): boolean {
    return this.nodes.some((node) => node.oid === oid);
  }

  read<T>(oid: string, decode: (value: DerNode) => T): T | null {
    const found = this.nodes.filter((node) => node.oid === oid);
    if (found.length === 0) return null;
    if (found.length === 1) {
      try { return decode(parseDer(found[0].value)); } catch { this.invalid = true; return null; }
    }
    this.invalid = true;
    return null;
  }
}

function distributionPoint(node: DerNode, issuer: DerNode): DistributionPoint {
  const fields = children(node);
  const field = (number: number): DerNode | undefined => fields.find((candidate) => (candidate.tag & 0x1f) === number);
  const [name, reasons, issuers] = [field(0), field(1), field(2)];
  if (name === undefined && issuers === undefined) throw new Error('invalid distribution point');
  const issuerNames = issuers === undefined ? null : children(issuers);
  const base = issuerNames === null ? undefined : directoryNames(issuerNames)[0];
  return {
    name: name === undefined ? null : pointName(children(name)[0], base ?? issuer),
    reasons: reasons === undefined ? ALL_REASONS : flagBits(reasons.content.slice(1)) & ALL_REASONS,
    issuers: issuerNames,
  };
}

function basicConstraints(value: DerNode): { readonly authority: boolean; readonly pathLength: number | null } {
  const fields = children(value);
  const length = fields.find((field) => field.tag === TAG.INTEGER);
  const pathLength = length === undefined ? null : Number(integerValue(length));
  if (pathLength !== null && pathLength < 0) throw new Error('negative path length');
  return { authority: fields.some((field) => field.tag === TAG.BOOLEAN && field.content[0] !== 0), pathLength };
}

function proxyConstraint(value: DerNode): { readonly pathLength: number | null } {
  const length = children(value).find((field) => field.tag === TAG.INTEGER);
  return { pathLength: length === undefined ? null : Number(integerValue(length)) };
}

function keyUsage(value: DerNode): number {
  const bits = flagBits(bitStringBytes(value).bytes);
  if (bits === 0) throw new Error('empty key usage');
  return bits;
}

const CACHE = new WeakMap<X509Certificate, CertificateFacts>();

export function factsOf(certificate: X509Certificate): CertificateFacts {
  const known = CACHE.get(certificate);
  if (known !== undefined) return known;
  const facts = readFacts(certificate);
  CACHE.set(certificate, facts);
  return facts;
}

function readFacts(certificate: X509Certificate): CertificateFacts {
  const subjectNode = parseDer(subjectNameDerOf(certificate));
  const issuerNode = parseDer(issuerNameDerOf(certificate));
  const nodes = certificateExtensionNodes(certificate);
  const reader = new ExtensionReader(nodes);
  const constraints = reader.read(EXTENSION_OID.basicConstraints, basicConstraints);
  const proxy = reader.read(EXTENSION_OID.proxyCertInfo, proxyConstraint);
  if (proxy !== null && (constraints?.authority === true || reader.has(EXTENSION_OID.subjectAltName) || reader.has(EXTENSION_OID.issuerAltName))) reader.invalid = true;
  const subject = canonicalName(subjectNode);
  const issuer = canonicalName(issuerNode);
  const partial = {
    certificate, identity: bytesToHex(encodeCertificate(certificate)), subject, issuer, subjectNode, issuerNode,
    serial: BigInt(`0x${certificate.serialNumber}`).toString(16), version: certificateVersion(certificate), extensions: nodes,
    unhandledCritical: nodes.some(({ oid, critical }) => critical && !SUPPORTED_CRITICAL.has(oid)),
    authority: constraints?.authority === true, constrained: constraints !== null, constraintsCritical: reader.isCritical(EXTENSION_OID.basicConstraints),
    pathLength: constraints?.pathLength ?? null, proxy, keyUsage: reader.read(EXTENSION_OID.keyUsage, keyUsage),
    extendedKeyUsages: reader.read(EXTENSION_OID.extKeyUsage, (value) => children(value).map(oidValue)),
    extendedKeyUsageCritical: reader.isCritical(EXTENSION_OID.extKeyUsage),
    netscapeType: reader.read(EXTENSION_OID.netscapeCertType, (value) => flagBits(bitStringBytes(value).bytes) & 0xff),
    subjectKeyId: reader.read(EXTENSION_OID.subjectKeyIdentifier, (value) => bytesToHex(value.content)),
    subjectKeyIdCritical: reader.isCritical(EXTENSION_OID.subjectKeyIdentifier),
    authorityKey: reader.read(EXTENSION_OID.authorityKeyIdentifier, authorityKeyFacts), authorityKeyCritical: reader.isCritical(EXTENSION_OID.authorityKeyIdentifier),
    alternativeNames: reader.read(EXTENSION_OID.subjectAltName, children), alternativeNamesCritical: reader.isCritical(EXTENSION_OID.subjectAltName),
    nameConstraints: reader.read(EXTENSION_OID.nameConstraints, (value) => { children(value).forEach(children); return value; }),
    distributionPoints: reader.read(EXTENSION_OID.crlDistributionPoints, (value) => children(value).map((point) => distributionPoint(point, issuerNode))) ?? [],
    freshestCrl: reader.has(EXTENSION_OID.freshestCrl), selfIssued: subject === issuer,
  };
  return {
    ...partial, invalid: reader.invalid,
    selfSigned: partial.selfIssued && authorityKeyMismatch(partial, partial.authorityKey) === null && signatureAlgorithmMismatch(certificate.publicKey, certificate) === null,
  };
}

type KeyIdentity = Pick<CertificateFacts, 'subjectKeyId' | 'serial' | 'issuer'>;

export function authorityKeyMismatch(issuer: KeyIdentity, key: AuthorityKeyFacts | null): VerifyErrorCode | null {
  if (key === null) return null;
  if (key.keyId !== undefined && issuer.subjectKeyId !== null && key.keyId !== issuer.subjectKeyId) return VERIFY_ERROR.AKID_SKID_MISMATCH;
  if (key.serial !== undefined && key.serial !== issuer.serial) return VERIFY_ERROR.AKID_ISSUER_SERIAL_MISMATCH;
  return key.issuer !== undefined && key.issuer !== issuer.issuer ? VERIFY_ERROR.AKID_ISSUER_SERIAL_MISMATCH : null;
}

export function signatureAlgorithmMismatch(issuerKey: PkiPublicKey, subject: X509Certificate): VerifyErrorCode | null {
  const scheme = signatureScheme(subject.signatureAlgorithm);
  if (scheme === null) return VERIFY_ERROR.UNSUPPORTED_SIGNATURE_ALGORITHM;
  return scheme.key === issuerKey.algorithm ? null : VERIFY_ERROR.SIGNATURE_ALGORITHM_MISMATCH;
}

export function issuanceProblem(issuer: CertificateFacts, subject: CertificateFacts): VerifyErrorCode | null {
  if (issuer.subject !== subject.issuer) return VERIFY_ERROR.SUBJECT_ISSUER_MISMATCH;
  if (issuer.invalid || subject.invalid) return VERIFY_ERROR.UNSPECIFIED;
  return authorityKeyMismatch(issuer, subject.authorityKey) ?? signatureAlgorithmMismatch(issuer.certificate.publicKey, subject.certificate);
}

export function signingRefusal(issuer: CertificateFacts, subject: CertificateFacts): VerifyErrorCode | null {
  if (subject.proxy !== null) return lacksUsage(issuer, KEY_USAGE.digitalSignature) ? VERIFY_ERROR.KEYUSAGE_NO_DIGITAL_SIGNATURE : null;
  return lacksUsage(issuer, KEY_USAGE.keyCertSign) ? VERIFY_ERROR.KEYUSAGE_NO_CERTSIGN : null;
}

export const lacksUsage = (facts: CertificateFacts, usage: number): boolean => facts.keyUsage !== null && (facts.keyUsage & usage) === 0;
export const lacksNetscapeType = (facts: CertificateFacts, type: number): boolean => facts.netscapeType !== null && (facts.netscapeType & type) === 0;
