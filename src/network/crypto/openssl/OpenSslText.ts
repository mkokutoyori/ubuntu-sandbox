import { certToPem } from '@/network/pki/pem';
import { padToWidth } from '@/network/devices/shells/cli/TextTable';
import { bytesToHex, hexToBytes } from '@/crypto/encoding';
import { materialToPublicKey, bitLength } from '@/crypto/rsa';
import { signatureToDer } from '@/network/pki/der/X509Der';
import type { PkiPublicKey, PkiSignatureAlgorithm } from '@/network/pki/PkiKeyPair';
import { ecPointBytes, materialToEcPublic } from '@/crypto/ecc';
import { signatureScheme } from '@/network/pki/signatureAlgorithms';
import { curveTrailer } from './OpenSslCurves';
import type { X509Certificate } from '@/network/pki/X509Certificate';
import { opensslDistinguishedName } from '@/network/pki/der/DistinguishedName';


export function colonHexLines(bytes: Uint8Array, perLine: number, indent: string): string[] {
  const pairs = bytesToHex(bytes).match(/../g) ?? [];
  const lines: string[] = [];
  for (let i = 0; i < pairs.length; i += perLine) {
    const chunk = pairs.slice(i, i + perLine).join(':');
    lines.push(`${indent}${chunk}${i + perLine < pairs.length ? ':' : ''}`);
  }
  return lines;
}

export function labeledBignumLines(label: string, value: bigint): string[] {
  if (value < 0x10000000000000000n) return [`${label} ${value.toString()} (0x${value.toString(16)})`];
  return [label, ...colonHexLines(signedMagnitude(value.toString(16)), 15, '    ')];
}

function signedMagnitude(hex: string): Uint8Array {
  const bytes = hexToBytes(hex.length % 2 === 1 ? `0${hex}` : hex);
  let start = 0;
  while (start < bytes.length - 1 && bytes[start] === 0) start++;
  const magnitude = bytes.slice(start);
  if (magnitude[0] & 0x80) return Uint8Array.of(0, ...magnitude);
  return magnitude;
}

export function publicKeyTextLines(key: PkiPublicKey): string[] {
  const rsa = materialToPublicKey(key.material);
  if (rsa) {
    return [
      '        Subject Public Key Info:',
      '            Public Key Algorithm: rsaEncryption',
      `                Public-Key: (${bitLength(rsa.n)} bit)`,
      '                Modulus:',
      ...colonHexLines(signedMagnitude(rsa.n.toString(16)), 15, '                    '),
      `                Exponent: ${rsa.e} (0x${rsa.e.toString(16)})`,
    ];
  }
  const edwards = /^ed25519-pub:([0-9a-fA-F]+)$/.exec(key.material);
  if (edwards) {
    return [
      '        Subject Public Key Info:',
      '            Public Key Algorithm: ED25519',
      '                ED25519 Public-Key:',
      '                pub:',
      ...colonHexLines(hexToBytes(edwards[1]), 15, '                    '),
    ];
  }
  const elliptic = materialToEcPublic(key.material);
  if (elliptic !== null) {
    return [
      '        Subject Public Key Info:',
      '            Public Key Algorithm: id-ecPublicKey',
      `                Public-Key: (${elliptic.curve.orderBits} bit)`,
      '                pub:',
      ...colonHexLines(ecPointBytes(elliptic), 15, '                    '),
      ...curveTrailer(elliptic.curve).map((row) => `                ${row}`),
    ];
  }
  return ['        Subject Public Key Info:', `            Public Key Algorithm: ${key.algorithm}`];
}

export function signatureName(algorithm: PkiSignatureAlgorithm): string {
  return signatureScheme(algorithm)?.pss === undefined ? algorithm : 'rsassaPss';
}

export function pssLines(algorithm: PkiSignatureAlgorithm, indent: string): string[] {
  const scheme = signatureScheme(algorithm);
  if (scheme?.pss === undefined || scheme.digest === null) return [];
  const shown = (digest: string): string => (digest === 'sha1' ? 'sha1 (default)' : digest);
  const salt = scheme.pss.saltLength.toString(16).toUpperCase();
  return [
    `Hash Algorithm: ${shown(scheme.digest)}`, `Mask Algorithm: mgf1 with ${shown(scheme.pss.maskDigest)}`,
    ` Salt Length: 0x${scheme.pss.saltLength === 20 ? '14 (default)' : salt.padStart(salt.length + (salt.length % 2), '0')}`, 'Trailer Field: 0x01 (default)',
  ].map((row) => `${indent}${row}`);
}

export function embeddedAlgorithmLines(algorithm: PkiSignatureAlgorithm): string[] {
  const parameters = pssLines(algorithm, '        ');
  return [`        Signature Algorithm: ${signatureName(algorithm)}${parameters.length === 0 ? '' : '        '}`, ...parameters];
}

export function signatureTextLines(algorithm: string, signature: string): string[] {
  return [
    `    Signature Algorithm: ${signatureName(algorithm)}`, `    Signature Value:${signatureScheme(algorithm)?.pss === undefined ? '' : '        '}`, ...pssLines(algorithm, '        '),
    ...colonHexLines(signatureToDer(algorithm, signature), 18, '        '),
  ];
}

export function peerChainLines(chain: readonly X509Certificate[], formatDate: (ms: number) => string, withCertificates = false): string[] {
  const lines: string[] = [];
  chain.forEach((cert, depth) => {
    const rsa = materialToPublicKey(cert.publicKey.material);
    const keyText = rsa ? `rsaEncryption, ${bitLength(rsa.n)} (bit)`
      : cert.publicKey.algorithm === 'ed25519' ? 'ED25519, 256 (bit)' : `id-ecPublicKey, ${materialToEcPublic(cert.publicKey.material)?.curve.orderBits ?? 256} (bit)`;
    const sigalg = signatureScheme(cert.signatureAlgorithm)?.shortName ?? cert.signatureAlgorithm;
    lines.push(` ${depth} s:${opensslDistinguishedName(cert.subject)}`, `   i:${opensslDistinguishedName(cert.issuer)}`,
      `   a:PKEY: ${keyText}; sigalg: ${sigalg}`,
      `   v:NotBefore: ${formatDate(cert.notBefore)}; NotAfter: ${formatDate(cert.notAfter)}`,
      ...(withCertificates ? [certToPem(cert).trimEnd()] : []));
  });
  return lines;
}

export function opensslHexDump(bytes: Uint8Array, indent: string): string[] {
  const lines: string[] = [];
  const width = 16 - Math.floor((indent.length - Math.min(indent.length, 6) + 3) / 4);
  for (let offset = 0; offset < bytes.length; offset += width) {
    const row = bytes.slice(offset, offset + width);
    let hex = '';
    for (let i = 0; i < width; i++) {
      hex += i < row.length ? `${bytesToHex(row.slice(i, i + 1))}${i === 7 ? '-' : ' '}` : '   ';
    }
    const ascii = Array.from(row, (b) => (b >= 0x20 && b <= 0x7e ? String.fromCharCode(b) : '.')).join('');
    lines.push(`${indent}${offset.toString(16).padStart(4, '0')} - ${hex}  ${ascii}`);
  }
  return lines;
}

export function opensslDate(ms: number): string {
  const d = new Date(ms);
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const p = (n: number) => String(n).padStart(2, '0');
  const day = padToWidth(String(d.getUTCDate()), 2, 'right');
  return `${months[d.getUTCMonth()]} ${day} ${p(d.getUTCHours())}:${p(d.getUTCMinutes())}:`
    + `${p(d.getUTCSeconds())} ${d.getUTCFullYear()} GMT`;
}

export type DatePrinter = (ms: number) => string;

export function dateStyleFrom(option: string | undefined): DatePrinter | null {
  if (option === undefined || option.toLowerCase() === 'rfc_822') return opensslDate;
  return option.toLowerCase() === 'iso_8601' ? (ms) => new Date(ms).toISOString().replace('T', ' ').replace(/\.\d+Z$/, 'Z') : null;
}

export function shownSerial(serial: string): string {
  const digits = serial.replace(/^0+/, '').toUpperCase();
  return digits.length % 2 === 1 ? `0${digits}` : digits === '' ? '00' : digits;
}

const OCTETS_BY_LINE = 35;

export function continuedHex(bytes: Uint8Array): string {
  const rows = Array.from({ length: Math.ceil(bytes.length / OCTETS_BY_LINE) }, (_, row) =>
    bytesToHex(bytes.slice(row * OCTETS_BY_LINE, (row + 1) * OCTETS_BY_LINE)).toUpperCase());
  return rows.length === 0 ? '0' : rows.join('\\\n');
}
