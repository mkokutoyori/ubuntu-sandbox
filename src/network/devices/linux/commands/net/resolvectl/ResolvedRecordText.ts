import { rrTypeName } from '@/network/dns/compat/DnsWireCompat';
import { keyTagOf } from '@/network/dns/dnssec/DnsKey';
import { encodeCanonicalRData } from '@/network/dns/wire/DnsMessageCodec';
import { dnssecTimestamp } from '@/network/dns/wire/DnssecPresentation';
import { DnsClass, RRType } from '@/network/dns/wire/RRType';
import type { ResourceRecord, ResourceRecordData } from '@/network/dns/wire/ResourceRecord';
import { utf8ToBytes } from '@/crypto/encoding';
import { stripDot } from '../../dns/RecordFormat';

const CONTINUATION_INDENT = 8;
const KEY_FLAG_SEP = 0x0001;
const KEY_FLAG_REVOKE = 0x0080;
const KEY_FLAG_ZONE = 0x0100;
const DEL = 127;
const ALGORITHM_NAMES: Readonly<Record<number, string>> = {
  1: 'RSAMD5', 2: 'DH', 3: 'DSA', 4: 'ECC', 5: 'RSASHA1', 6: 'DSA-NSEC3-SHA1', 7: 'RSASHA1-NSEC3-SHA1', 8: 'RSASHA256', 10: 'RSASHA512', 12: 'ECC-GOST',
  13: 'ECDSAP256SHA256', 14: 'ECDSAP384SHA384', 15: 'ED25519', 16: 'ED448', 252: 'INDIRECT', 253: 'PRIVATEDNS', 254: 'PRIVATEOID',
};

const algorithmName = (algorithm: number): string => ALGORITHM_NAMES[algorithm] ?? String(algorithm);

function base64Block(prefix: string, base64: string, separator: string, indent: number, width: number): string {
  const pieces: string[] = [];
  for (let at = 0; at < base64.length; at += width) pieces.push(base64.slice(at, at + width));
  const margin = ' '.repeat(indent);
  return `${prefix}${separator}${pieces.map((piece, index) => (index > 0 || separator === '\n' ? margin + piece : piece)).join('\n')}`;
}

function withBase64(prefix: string, base64: string, columns: number): string {
  return prefix.length > columns / 2 || prefix.length + CONTINUATION_INDENT > columns
    ? base64Block(prefix, base64, '\n', CONTINUATION_INDENT, columns - CONTINUATION_INDENT - 1)
    : base64Block(prefix, base64, ' ', prefix.length + 1, columns - prefix.length - 1);
}

function escapedText(segments: readonly string[]): string {
  return segments.map((segment) => `"${[...utf8ToBytes(segment)].map((byte) => (byte < 0x20 || byte === 0x22 || byte >= DEL
    ? `\\${String(byte).padStart(3, '0')}` : String.fromCharCode(byte))).join('')}"`).join(' ');
}

function hexadecimal(bytes: Uint8Array): string {
  return [...bytes].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

function recordKey(rr: ResourceRecord<ResourceRecordData>): string {
  const recordClass = rr.rrClass === DnsClass.IN ? 'IN' : rr.rrClass === DnsClass.ANY ? 'ANY' : `CLASS${rr.rrClass}`;
  return `${stripDot(rr.name)} ${recordClass} ${rrTypeName(rr.data.type).replace(/_/g, '-')}`;
}

export function resolvedRecordText(rr: ResourceRecord<ResourceRecordData>, columns: number): string {
  const key = recordKey(rr);
  const { data } = rr;
  switch (data.type) {
    case RRType.A:
    case RRType.AAAA: return `${key} ${data.address.toString()}`;
    case RRType.NS: return `${key} ${stripDot(data.nsdname)}`;
    case RRType.CNAME: return `${key} ${stripDot(data.cname)}`;
    case RRType.PTR: return `${key} ${stripDot(data.ptrdname)}`;
    case RRType.SRV: return `${key} ${data.priority} ${data.weight} ${data.port} ${stripDot(data.target)}`;
    case RRType.MX: return `${key} ${data.preference} ${stripDot(data.exchange)}`;
    case RRType.TXT: return `${key} ${escapedText(data.text)}`;
    case RRType.SOA:
      return `${key} ${stripDot(data.mname)} ${stripDot(data.rname)} ${data.serial} ${data.refresh} ${data.retry} ${data.expire} ${data.minimum}`;
    case RRType.DS: return `${key} ${data.keyTag} ${data.algorithm} ${data.digestType} ${data.digest.toLowerCase()}`;
    case RRType.DNSKEY: {
      const flags = [[KEY_FLAG_SEP, ' SEP'], [KEY_FLAG_REVOKE, ' REVOKE'], [KEY_FLAG_ZONE, ' ZONE_KEY']] as const;
      return `${withBase64(`${key} ${data.flags} ${data.protocol} ${algorithmName(data.algorithm)}`, data.publicKey, columns)}\n`
        + `        -- Flags:${flags.filter(([bit]) => (data.flags & bit) !== 0).map(([, name]) => name).join('')}\n        -- Key tag: ${keyTagOf(data)}`;
    }
    case RRType.RRSIG:
      return withBase64(
        `${key} ${rrTypeName(data.typeCovered)} ${algorithmName(data.algorithm)} ${data.labels} ${data.originalTtl} `
        + `${dnssecTimestamp(data.expiration)} ${dnssecTimestamp(data.inception)} ${data.keyTag} ${stripDot(data.signerName)}`, data.signature, columns,
      );
    case RRType.NSEC: return `${key} ${stripDot(data.nextDomainName)} ( ${data.types.map(rrTypeName).join(' ')} )`;
    default: {
      const rdata = encodeCanonicalRData(data);
      return `${key} \\# ${rdata.length} ${hexadecimal(rdata)}`;
    }
  }
}
