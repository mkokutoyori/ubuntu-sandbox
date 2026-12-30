import { bytesToUtf8, concatBytes, utf8ToBytes } from '@/crypto/encoding';
import { children, contextTag, der, oidValue, parseDer, TAG } from './der/Asn1';
import { decodeCertificate, encodeCertificate, EXTENDED_KEY_USAGE_OIDS } from './der/X509Der';
import type { X509Certificate } from './X509Certificate';

const { anyExtendedKeyUsage } = EXTENDED_KEY_USAGE_OIDS;

export interface CertificateTrust {
  readonly trusted?: readonly string[];
  readonly rejected?: readonly string[];
  readonly alias?: string;
  readonly keyIdentifier?: Uint8Array;
}

const TRUST = new WeakMap<object, CertificateTrust>();

export function trustOf(certificate: X509Certificate): CertificateTrust | undefined {
  return TRUST.get(certificate);
}

export function withTrust(certificate: X509Certificate, trust: CertificateTrust): X509Certificate {
  TRUST.set(certificate, trust);
  return certificate;
}

const EVERY_USE: readonly string[] = [anyExtendedKeyUsage, EXTENDED_KEY_USAGE_OIDS.OCSPSigning];

export function rejectForEveryUse(certificate: X509Certificate): X509Certificate {
  return withTrust(certificate, { rejected: EVERY_USE });
}

export function rejectedForEveryUse(certificate: X509Certificate): boolean {
  return trustOf(certificate)?.rejected?.includes(anyExtendedKeyUsage) === true;
}

export function encodeTrustedCertificate(certificate: X509Certificate): Uint8Array {
  const { trusted, rejected, alias, keyIdentifier } = trustOf(certificate) ?? {};
  const encoded = encodeCertificate(certificate);
  if (trustOf(certificate) === undefined) return encoded;
  return concatBytes([encoded, der.sequence(
    ...(trusted === undefined ? [] : [der.sequence(...trusted.map(der.oid))]),
    ...(rejected === undefined ? [] : [der.implicit(0, concatBytes(rejected.map(der.oid)), true)]),
    ...(alias === undefined ? [] : [der.tagged(TAG.UTF8_STRING, utf8ToBytes(alias))]),
    ...(keyIdentifier === undefined ? [] : [der.octetString(keyIdentifier)]),
  )]);
}

export function decodeTrustedCertificate(bytes: Uint8Array): X509Certificate {
  const [body, auxiliary] = children(parseDer(der.sequence(bytes)));
  const certificate = decodeCertificate(body.raw);
  if (auxiliary === undefined) return certificate;
  const fields = children(auxiliary);
  const field = (tag: number) => fields.find((node) => node.tag === tag);
  const trusted = field(TAG.SEQUENCE);
  const rejected = field(contextTag(0, true));
  const alias = field(TAG.UTF8_STRING);
  const keyIdentifier = field(TAG.OCTET_STRING);
  return withTrust(certificate, {
    ...(trusted === undefined ? {} : { trusted: children(trusted).map(oidValue) }),
    ...(rejected === undefined ? {} : { rejected: children(rejected).map(oidValue) }),
    ...(alias === undefined ? {} : { alias: bytesToUtf8(alias.content) }),
    ...(keyIdentifier === undefined ? {} : { keyIdentifier: keyIdentifier.content }),
  });
}
