import { bytesToHex, hexToBytes } from '@/crypto/encoding';
import { parseDer } from '../der/Asn1';
import { decodeCertificate, decodeSubjectPublicKeyInfo, encodeCertificate, encodeSubjectPublicKeyInfo } from '../der/X509Der';
import type { PkiPublicKey } from '../PkiKeyPair';
import { DIGESTS } from '../signatureAlgorithms';
import type { X509Certificate } from '../X509Certificate';

export const DANE_USAGE = { pkixAuthority: 0, pkixEndEntity: 1, authority: 2, endEntity: 3 } as const;
const SELECTOR = { certificate: 0, publicKey: 1 } as const;
const MATCHING_DIGESTS = [null, 'sha256', 'sha512'] as const;

const AUTHORITY_USAGES: readonly number[] = [DANE_USAGE.pkixAuthority, DANE_USAGE.authority];
const PKIX_USAGES: readonly number[] = [DANE_USAGE.pkixAuthority, DANE_USAGE.pkixEndEntity];

export interface DaneRecord {
  readonly usage: number;
  readonly selector: number;
  readonly matching: number;
  readonly data: Uint8Array;
  readonly certificate?: X509Certificate;
  readonly key?: PkiPublicKey;
}

export type DaneProblem = 'bad certificate usage' | 'bad selector' | 'bad matching type' | 'bad digest length' | 'bad certificate' | 'bad public key';

function decoded<T>(decode: () => T, encode: (value: T) => Uint8Array, data: Uint8Array): T | null {
  try {
    const value = decode();
    return bytesToHex(encode(value)) === bytesToHex(data) ? value : null;
  } catch {
    return null;
  }
}

export function daneRecord(usage: number, selector: number, matching: number, data: Uint8Array): DaneRecord | DaneProblem {
  if (usage > DANE_USAGE.endEntity) return 'bad certificate usage';
  if (selector > SELECTOR.publicKey) return 'bad selector';
  const digest = MATCHING_DIGESTS[matching];
  if (digest === undefined) return 'bad matching type';
  const record = { usage, selector, matching, data };
  if (digest !== null) return data.length === DIGESTS[digest].hash.digestSize ? record : 'bad digest length';
  if (selector === SELECTOR.certificate) {
    const certificate = decoded(() => decodeCertificate(data), encodeCertificate, data);
    return certificate === null ? 'bad certificate' : AUTHORITY_USAGES.includes(usage) ? { ...record, certificate } : record;
  }
  const key = decoded(() => decodeSubjectPublicKeyInfo(parseDer(data)), encodeSubjectPublicKeyInfo, data);
  return key === null ? 'bad public key' : usage === DANE_USAGE.authority ? { ...record, key } : record;
}

export interface DaneMatch {
  readonly record: DaneRecord;
  readonly depth: number;
  readonly signedByKey: boolean;
}

export class DanePolicy {
  match: DaneMatch | null = null;
  private pkixDepth = -1;
  private readonly records: readonly DaneRecord[];

  constructor(records: readonly DaneRecord[], readonly checksEndEntityName: boolean) {
    this.records = [...records].sort((a, b) => b.usage - a.usage || b.selector - a.selector || b.matching - a.matching);
  }

  get certificates(): readonly X509Certificate[] {
    return this.records.flatMap(({ certificate }) => (certificate === undefined ? [] : [certificate]));
  }

  get usesStore(): boolean {
    return this.has(PKIX_USAGES) || !this.has([DANE_USAGE.authority, DANE_USAGE.endEntity]);
  }

  get namesAuthorities(): boolean {
    return this.has(AUTHORITY_USAGES);
  }

  get leavesPkixBroken(): boolean {
    return !this.has(PKIX_USAGES) || this.pkixDepth >= 0;
  }

  notePkixTrust(depth: number): boolean {
    if (this.pkixDepth < 0) this.pkixDepth = depth;
    return this.match !== null;
  }

  matches(certificate: X509Certificate, depth: number, untrusted: number): boolean {
    let usages: readonly number[] = depth === 0 ? [DANE_USAGE.pkixEndEntity, DANE_USAGE.endEntity] : AUTHORITY_USAGES;
    if (depth >= untrusted) usages = usages.filter((usage) => PKIX_USAGES.includes(usage));
    if (this.match !== null) usages = usages.filter((usage) => !PKIX_USAGES.includes(usage));
    let [usage, selector, strongest] = [-1, -1, 0];
    for (const record of this.records) {
      if (!usages.includes(record.usage)) continue;
      if (record.usage !== usage || record.selector !== selector) [usage, selector, strongest] = [record.usage, record.selector, record.matching];
      else if (record.matching !== 0 && record.matching < strongest) continue;
      if (this.presented(certificate, record) !== bytesToHex(record.data)) continue;
      this.match = { record, depth, signedByKey: false };
      return !PKIX_USAGES.includes(record.usage);
    }
    return false;
  }

  matchesKey(depth: number, signedBy: (key: PkiPublicKey) => boolean): boolean {
    const record = this.records.find(({ key }) => key !== undefined && signedBy(key));
    if (record === undefined) return false;
    this.match = { record, depth, signedByKey: true };
    return true;
  }

  private has(usages: readonly number[]): boolean {
    return this.records.some(({ usage }) => usages.includes(usage));
  }

  private presented(certificate: X509Certificate, { selector, matching }: DaneRecord): string {
    const content = selector === SELECTOR.certificate ? encodeCertificate(certificate) : encodeSubjectPublicKeyInfo(certificate.publicKey);
    const digest = MATCHING_DIGESTS[matching];
    return bytesToHex(digest === null ? content : DIGESTS[digest].hash.digest(content));
  }
}

const SHOWN_TAIL = 12;

export function daneMatchText({ record: { usage, selector, matching, data }, depth, signedByKey }: DaneMatch): string {
  const shown = bytesToHex(data.length > SHOWN_TAIL ? data.subarray(data.length - SHOWN_TAIL) : data);
  const what = signedByKey ? 'signed the certificate' : depth > 0 ? 'matched TA certificate' : 'matched EE certificate';
  return `DANE TLSA ${usage} ${selector} ${matching} ${data.length > SHOWN_TAIL ? '...' : ''}${shown} ${what} at depth ${depth}`;
}

export function parsedDaneData(text: string): Uint8Array | null {
  const digits = text.replace(/\s+/g, '');
  return /^(?:[0-9A-Fa-f]{2})+$/.test(digits) ? hexToBytes(digits) : null;
}
