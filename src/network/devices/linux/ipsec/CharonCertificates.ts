import { sha1 } from '@/crypto/hash';
import { encodeSubjectPublicKeyInfo, colonSeparatedHex, subjectKeyIdentifierOf } from '../../../pki/der/X509Der';
import type { PkiPublicKey } from '../../../pki/PkiKeyPair';
import type { X509Certificate } from '../../../pki/X509Certificate';
import { strongswanDn } from './StrongswanCredentials';

export interface ListedCertificate {
  readonly certificate: X509Certificate;
  readonly hasPrivateKey: boolean;
}

export interface CertificatePrinting {
  readonly nowMs: number;
  readonly clockText: (epochMs: number) => string;
  readonly delta: (seconds: number) => string;
}

export type CertificateCaption = 'X.509 End Entity Certificate' | 'X.509 CA Certificate';

const EXTENDED_USAGE_FLAGS: readonly (readonly [RegExp, string])[] = Object.freeze([
  [/^(ocspSigning|OCSPSigning)$/, 'ocspSigning'], [/^serverAuth$/, 'serverAuth'], [/^clientAuth$/, 'clientAuth'],
]);

const lowerHex = (text: string): string => text.toLowerCase();

function keyText(key: PkiPublicKey): string {
  if (key.algorithm === 'ecdsa') return 'ECDSA 256 bits';
  if (key.algorithm === 'ed25519') return 'ED25519 256 bits';
  const modulus = (key.material.split(':')[1] ?? '').replace(/^0+/, '');
  const leading = Number.parseInt(modulus[0] ?? '0', 16);
  return `RSA ${modulus.length * 4 - Math.clz32(leading) + 28} bits`;
}

function serialText(serial: string): string {
  const digits = serial.replace(/[^0-9a-f]/gi, '').replace(/^(00)+(?=..)/, '');
  return ((digits.length % 2 === 1 ? `0${digits}` : digits).toLowerCase().match(/../g) ?? []).join(':');
}

function flagsOf(certificate: X509Certificate): string[] {
  const extensions = certificate.extensions;
  return [
    ...(extensions?.basicConstraints?.cA ? ['CA'] : []),
    ...(extensions?.keyUsage?.includes('cRLSign') ? ['CRLSign'] : []),
    ...EXTENDED_USAGE_FLAGS.filter(([usage]) => extensions?.extKeyUsage?.some(name => usage.test(name))).map(([, flag]) => flag),
    ...(certificate.subject === certificate.issuer ? ['self-signed'] : []),
  ];
}

function certificateLines({ certificate, hasPrivateKey }: ListedCertificate, printing: CertificatePrinting): string[] {
  const { extensions, notBefore, notAfter, publicKey } = certificate;
  const remaining = (epochMs: number): string => printing.delta((epochMs - printing.nowMs) / 1000);
  const alternatives = (extensions?.subjectAltName ?? []).map(name => name.replace(/^(DNS|IP|email|URI):/, ''));
  const flags = flagsOf(certificate);
  const lines = [
    `  subject:  "${strongswanDn(certificate.subject)}"`,
    `  issuer:   "${strongswanDn(certificate.issuer)}"`,
    `  validity:  not before ${printing.clockText(notBefore)}, `
      + (printing.nowMs < notBefore ? `not valid yet (valid in ${remaining(notBefore)})` : 'ok'),
    `             not after  ${printing.clockText(notAfter)}, `
      + (printing.nowMs > notAfter ? `expired (${remaining(notAfter)} ago)` : `ok (expires in ${remaining(notAfter)})`),
    `  serial:    ${serialText(certificate.serialNumber)}`,
  ];
  if (alternatives.length > 0) lines.push(`  altNames:  ${alternatives.join(', ')}`);
  if (flags.length > 0) lines.push(`  flags:     ${flags.map(flag => `${flag} `).join('')}`);
  (extensions?.crlDistributionPoints ?? []).forEach((uri, index) => {
    lines.push(index === 0 ? `  CRL URIs:  ${uri}` : `           ${uri}`);
  });
  (extensions?.authorityInfoAccess ?? []).filter(access => access.method === 'OCSP').forEach((access, index) => {
    lines.push(index === 0 ? `  OCSP URIs: ${access.uri}` : `           ${access.uri}`);
  });
  if (extensions?.basicConstraints?.pathLenConstraint !== undefined) {
    lines.push(`  pathlen:   ${extensions.basicConstraints.pathLenConstraint}`);
  }
  if (extensions?.authorityKeyIdentifier?.keyid !== undefined) {
    lines.push(`  authkeyId: ${lowerHex(extensions.authorityKeyIdentifier.keyid)}`);
  }
  if (extensions?.subjectKeyIdentifier !== undefined) lines.push(`  subjkeyId: ${lowerHex(extensions.subjectKeyIdentifier)}`);
  lines.push(
    `  pubkey:    ${keyText(publicKey)}${hasPrivateKey ? ', has private key' : ''}`,
    `  keyid:     ${lowerHex(colonSeparatedHex(sha1(encodeSubjectPublicKeyInfo(publicKey))))}`,
    `  subjkey:   ${lowerHex(subjectKeyIdentifierOf(publicKey))}`,
  );
  return lines;
}

function groupedByIssuer(certificates: readonly ListedCertificate[]): ListedCertificate[] {
  const unique = certificates.filter((listed, index) =>
    certificates.findIndex(other => other.certificate.signature === listed.certificate.signature) === index);
  const issuers = [...new Set(unique.map(listed => listed.certificate.issuer))];
  return issuers.flatMap(issuer => unique.filter(listed => listed.certificate.issuer === issuer));
}

export function certificateListing(
  caption: CertificateCaption, certificates: readonly ListedCertificate[], printing: CertificatePrinting,
): string {
  const shown = groupedByIssuer(certificates);
  if (shown.length === 0) return '';
  return ['', `List of ${caption}s`, ...shown.flatMap(listed => ['', ...certificateLines(listed, printing)])].join('\n');
}
