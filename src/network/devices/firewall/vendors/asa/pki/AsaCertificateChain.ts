import { bytesToHex, hexToBytes } from '@/crypto/encoding';
import { displayedSerial } from '@/network/devices/router/pki/CertificateDisplay';
import { decodeCertificate, encodeCertificate } from '@/network/pki/der/X509Der';
import type { X509Certificate } from '@/network/pki/X509Certificate';
import type { AsaTrustpoint } from './AsaRevocation';

const WORDS_PER_ROW = 8;
const END = 'quit';

const comparable = (serial: string): string => serial.toLowerCase().replace(/^0+(?=.)/, '');

export const hasSerial = (certificate: X509Certificate | undefined, serial: string): boolean => certificate !== undefined && comparable(certificate.serialNumber) === comparable(serial);

function blockOf(certificate: X509Certificate, kind: string): string[] {
  const words = bytesToHex(encodeCertificate(certificate)).toUpperCase().match(/.{1,8}/g) ?? [];
  const rows = Array.from({ length: Math.ceil(words.length / WORDS_PER_ROW) }, (_, at) => `    ${words.slice(at * WORDS_PER_ROW, (at + 1) * WORDS_PER_ROW).join(' ')}`);
  return [` certificate ${kind}${displayedSerial(certificate.serialNumber)}`, ...rows, `  ${END}`];
}

export function certificateChainLines({ name, localCert, caCert }: AsaTrustpoint): string[] {
  if (localCert === undefined && caCert === undefined) return [];
  return [`crypto ca certificate chain ${name}`, ...(localCert === undefined ? [] : blockOf(localCert, '')), ...(caCert === undefined ? [] : blockOf(caCert, 'ca '))];
}

export class CertificateReading {
  private digits = '';

  constructor(readonly serial: string, readonly authority: boolean) {}

  take(line: string): X509Certificate | 'more' | 'unreadable' {
    if (line.trim() !== END) { this.digits += line.replace(/\s+/g, ''); return 'more'; }
    if (!/^(?:[\da-f]{2})+$/i.test(this.digits)) return 'unreadable';
    try {
      const certificate = decodeCertificate(hexToBytes(this.digits));
      return hasSerial(certificate, this.serial) ? certificate : 'unreadable';
    } catch { return 'unreadable'; }
  }
}
