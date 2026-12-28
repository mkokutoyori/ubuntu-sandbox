import { bytesToHex } from '@/crypto/encoding';
import { contextTag, type DerNode } from '../der/Asn1';
import { OID } from '../der/X509Der';
import { canonicalName, directoryNames, EXTENSION_OID, type CertificateFacts, type DistributionPoint, type PointName } from './CertificateFacts';
import type { CrlFacts } from './CrlFacts';

function sameGeneralName(left: DerNode, right: DerNode): boolean {
  if (left.tag !== right.tag) return false;
  return left.tag === contextTag(4, true)
    ? canonicalName(directoryNames([left])[0]) === canonicalName(directoryNames([right])[0]) : bytesToHex(left.raw) === bytesToHex(right.raw);
}

function pointsMeet(left: PointName | null, right: PointName | null): boolean {
  if (left === null || right === null) return true;
  if (left.relative !== undefined && right.relative !== undefined) return left.relative === right.relative;
  const relative = left.relative ?? right.relative;
  if (relative !== undefined) return directoryNames(left.full ?? right.full ?? []).some((name) => canonicalName(name) === relative);
  return (left.full ?? []).some((name) => (right.full ?? []).some((other) => sameGeneralName(name, other)));
}

function issuedForPoint(point: DistributionPoint, list: CrlFacts, sameIssuer: boolean): boolean {
  return point.issuers === null ? sameIssuer : directoryNames(point.issuers).some((name) => canonicalName(name) === list.issuer);
}

export function coveredReasons(certificate: CertificateFacts, list: CrlFacts, sameIssuer: boolean): number | null {
  const { point } = list;
  if (point?.onlyAttribute === true || (certificate.authority ? point?.onlyUser : point?.onlyAuthority) === true) return null;
  const reasons = point?.reasons ?? 0x807f;
  for (const candidate of certificate.distributionPoints) {
    if (issuedForPoint(candidate, list, sameIssuer) && (point === null || pointsMeet(candidate.name, point.name))) return reasons & candidate.reasons;
  }
  return (point === null || point.name === null) && sameIssuer ? reasons : null;
}

export function completesBase(delta: CrlFacts, base: CrlFacts): boolean {
  if (delta.baseNumber === null || base.number === null || delta.number === null || delta.issuer !== base.issuer) return false;
  const matches = (oid: string): boolean => {
    const [left, right] = [delta.rawExtension(oid), base.rawExtension(oid)];
    return left !== 'several' && right !== 'several' && left === right;
  };
  return matches(OID.authorityKeyIdentifier) && matches(EXTENSION_OID.issuingDistributionPoint) && delta.baseNumber <= base.number && delta.number > base.number;
}
