import { RRType } from '@/network/dns/wire/RRType';
import { keyTagOf } from '@/network/dns/dnssec/DnsKey';
import { dnssecRdataToPresentation, dnssecTimestamp } from '@/network/dns/wire/DnssecPresentation';
import { rrClassText, rrTypeName } from '@/network/dns/compat/DnsWireCompat';
import type { DnsMessage } from '@/network/dns/wire/DnsMessage';
import type { ResourceRecord, ResourceRecordData } from '@/network/dns/wire/ResourceRecord';

export function rrClassName(rrClass: number): string {
  return rrClassText(rrClass);
}

export function absolute(name: string): string {
  return name.endsWith('.') ? name : `${name}.`;
}

/** Strips a trailing root dot, e.g. for `nslookup`-style non-FQDN display. Never strips a bare `.`. */
export function stripDot(name: string): string {
  return name.endsWith('.') && name !== '.' ? name.slice(0, -1) : name;
}

export function quoteTxt(segments: readonly string[]): string {
  const text = segments.join('');
  return text.startsWith('"') && text.endsWith('"') && text.length >= 2 ? text : `"${text}"`;
}

export function formatRdata(rr: ResourceRecord<ResourceRecordData>): string {
  const data = rr.data;
  switch (data.type) {
    case RRType.A:
    case RRType.AAAA:
      return data.address.toString();
    case RRType.NS:
      return absolute(data.nsdname);
    case RRType.CNAME:
      return absolute(data.cname);
    case RRType.PTR:
      return absolute(data.ptrdname);
    case RRType.MX:
      return `${data.preference} ${absolute(data.exchange)}`;
    case RRType.TXT:
      return quoteTxt(data.text);
    case RRType.SOA:
      return `${absolute(data.mname)} ${absolute(data.rname)} ` +
        `${data.serial} ${data.refresh} ${data.retry} ${data.expire} ${data.minimum}`;
    case RRType.SRV:
      return `${data.priority} ${data.weight} ${data.port} ${absolute(data.target)}`;
    default:
      return dnssecRdataToPresentation(data) ?? '';
  }
}

const MASTER_TAB_WIDTH = 8;
const DEBUG_STYLE_COLUMNS = { ttl: 24, className: 32, type: 40, rdata: 48 } as const;
const QUESTION_STYLE_COLUMNS = { className: 32, type: 40 } as const;

export function masterIndent(current: number, target: number): { text: string; column: number } {
  const to = Math.max(target, current + 1);
  const tabs = Math.floor(to / MASTER_TAB_WIDTH) - Math.floor(current / MASTER_TAB_WIDTH);
  if (tabs > 0) {
    const reached = Math.floor(to / MASTER_TAB_WIDTH) * MASTER_TAB_WIDTH;
    return { text: '\t'.repeat(tabs) + ' '.repeat(to - reached), column: to };
  }
  return { text: ' '.repeat(to - current), column: to };
}

function masterFields(first: string, fields: ReadonlyArray<readonly [number, string]>): string {
  let text = first;
  let column = first.length;
  for (const [target, field] of fields) {
    const gap = masterIndent(column, target);
    text += gap.text + field;
    column = gap.column + field.length;
  }
  return text;
}

export interface RecordColumns {
  readonly ttl: boolean;
  readonly units: boolean;
  readonly recordClass: boolean;
}

const EVERY_COLUMN: RecordColumns = { ttl: true, units: false, recordClass: true };
const TTL_UNITS: readonly (readonly [string, number])[] = [['w', 604800], ['d', 86400], ['h', 3600], ['m', 60], ['s', 1]];

function ttlText(ttl: number, units: boolean): string {
  if (!units) return String(ttl);
  let left = ttl;
  let text = '';
  for (const [unit, size] of TTL_UNITS) {
    if (left >= size) text += `${Math.floor(left / size)}${unit}`;
    left %= size;
  }
  return text === '' ? '0s' : text;
}

export function formatRecordLine(rr: ResourceRecord<ResourceRecordData>, columns: RecordColumns = EVERY_COLUMN): string {
  return masterFields(absolute(rr.name), [
    ...(columns.ttl ? [[DEBUG_STYLE_COLUMNS.ttl, ttlText(rr.ttl, columns.units)] as const] : []),
    ...(columns.recordClass ? [[DEBUG_STYLE_COLUMNS.className, rrClassName(rr.rrClass)] as const] : []),
    [DEBUG_STYLE_COLUMNS.type, rrTypeName(rr.data.type)],
    [DEBUG_STYLE_COLUMNS.rdata, formatRdata(rr)],
  ]);
}

export function formatQuestionLine(name: string, qclass: number, qtype: number): string {
  return `;${masterFields(absolute(name), [
    [QUESTION_STYLE_COLUMNS.className, rrClassName(qclass)],
    [QUESTION_STYLE_COLUMNS.type, rrTypeName(qtype)],
  ])}`;
}

export function headerFlags(message: DnsMessage): string {
  const flags: string[] = [];
  if (message.flags.qr) flags.push('qr');
  if (message.flags.aa) flags.push('aa');
  if (message.flags.tc) flags.push('tc');
  if (message.flags.rd) flags.push('rd');
  if (message.flags.ra) flags.push('ra');
  if (message.flags.ad) flags.push('ad');
  if (message.flags.cd) flags.push('cd');
  return flags.join(' ');
}

export function isDisplayableRecord(rr: ResourceRecord<ResourceRecordData>): boolean {
  return rr.data.type !== RRType.OPT;
}

const NSLOOKUP_RDATA_LABELS: Readonly<Record<number, string>> = {
  1: 'internet address = ', 2: 'nameserver = ', 3: 'md = ', 4: 'mf = ', 5: 'canonical name = ', 6: 'soa = ', 7: 'mb = ', 8: 'mg = ', 9: 'mr = ',
  11: 'protocol = ', 12: 'name = ', 13: 'hinfo = ', 14: 'minfo = ', 15: 'mail exchanger = ', 16: 'text = ', 17: 'rp = ', 18: 'afsdb = ',
  19: 'x25 address = ', 20: 'isdn address = ', 21: 'rt = ', 22: 'nsap = ', 23: 'nsap_ptr = ', 24: 'signature = ', 25: 'key = ', 26: 'px = ',
  27: 'gpos = ', 28: 'has AAAA address ', 29: 'loc = ', 30: 'next = ', 33: 'service = ', 35: 'naptr = ', 36: 'kx = ', 37: 'cert = ',
  38: 'v6 address = ', 39: 'dname = ', 41: 'optional = ',
};
const NSLOOKUP_NAMED_TYPES = 41;

const nslookupLabel = (type: number): string =>
  NSLOOKUP_RDATA_LABELS[type] ?? (type <= NSLOOKUP_NAMED_TYPES ? `rtype_${type} = ` : `rdata_${type} = `);

export function formatAnswerLines(records: readonly ResourceRecord<ResourceRecordData>[], answerSection = true): string[] {
  return records.flatMap((rr) => {
    const { data } = rr;
    const name = stripDot(rr.name);
    if (answerSection && (data.type === RRType.A || data.type === RRType.AAAA)) return [`Name:\t${name}`, `Address: ${data.address.toString()}`];
    if (data.type === RRType.SOA) {
      return [
        name, `\torigin = ${stripDot(data.mname)}`, `\tmail addr = ${stripDot(data.rname)}`, `\tserial = ${data.serial}`,
        `\trefresh = ${data.refresh}`, `\tretry = ${data.retry}`, `\texpire = ${data.expire}`, `\tminimum = ${data.minimum}`,
      ];
    }
    return [`${name}\t${nslookupLabel(data.type)}${formatRdata(rr)}`];
  });
}

const MULTILINE_COLUMNS = { ttl: 24, className: 24, type: 24, rdata: 32, lineLength: 80 } as const;
const MULTILINE_WORD_WIDTH = MULTILINE_COLUMNS.lineLength - MULTILINE_COLUMNS.rdata - 2;
const BASE64_GROUP = (Math.ceil(MULTILINE_WORD_WIDTH / 4) - 1) * 4;
const HEX_GROUP = (Math.ceil(MULTILINE_WORD_WIDTH / 2) - 1) * 2;
const MULTILINE_BREAK = `\n${masterIndent(0, MULTILINE_COLUMNS.rdata).text}`;
const SOA_FIELD_NAMES = ['serial', 'refresh', 'retry', 'expire', 'minimum'] as const;
const KEY_ALGORITHM_NAMES: Readonly<Record<number, string>> = {
  1: 'RSAMD5', 2: 'DH', 3: 'DSA', 5: 'RSASHA1', 6: 'NSEC3DSA', 7: 'NSEC3RSASHA1', 8: 'RSASHA256', 10: 'RSASHA512',
  12: 'ECCGOST', 13: 'ECDSAP256SHA256', 14: 'ECDSAP384SHA384', 15: 'ED25519', 16: 'ED448',
};

function verboseDuration(seconds: number): string {
  const units: ReadonlyArray<readonly [number, string]> = [[604800, 'week'], [86400, 'day'], [3600, 'hour'], [60, 'minute']];
  let remaining = seconds;
  const parts: string[] = [];
  for (const [size, name] of units) {
    const count = Math.floor(remaining / size);
    remaining %= size;
    if (count !== 0) parts.push(`${count} ${name}${count === 1 ? '' : 's'}`);
  }
  if (remaining !== 0 || parts.length === 0) parts.push(`${remaining} second${remaining === 1 ? '' : 's'}`);
  return parts.join(' ');
}

function wrappedBy(text: string, characters: number): string {
  const groups: string[] = [];
  for (let index = 0; index < text.length; index += characters) groups.push(text.slice(index, index + characters));
  return groups.join(MULTILINE_BREAK);
}

function multilineRdata(rr: ResourceRecord<ResourceRecordData>): string {
  const data = rr.data;
  switch (data.type) {
    case RRType.SOA: {
      const fields = [data.serial, data.refresh, data.retry, data.expire, data.minimum];
      const lines = fields.map((value, index) => `${String(value).padEnd(10)} ; ${SOA_FIELD_NAMES[index]}${index >= 1 ? ` (${verboseDuration(value)})` : ''}`);
      return `${absolute(data.mname)} ${absolute(data.rname)} (${MULTILINE_BREAK}${lines.join(MULTILINE_BREAK)}${MULTILINE_BREAK})`;
    }
    case RRType.DNSKEY: {
      const keyInfo = (data.flags & 0x0001) !== 0 ? ((data.flags & 0x0080) !== 0 ? 'revoked KSK' : 'KSK') : 'ZSK';
      const algorithm = KEY_ALGORITHM_NAMES[data.algorithm] ?? `ALG${data.algorithm}`;
      return `${data.flags} ${data.protocol} ${data.algorithm} (${MULTILINE_BREAK}${wrappedBy(data.publicKey, BASE64_GROUP)}${MULTILINE_BREAK}) ; ${keyInfo}; alg = ${algorithm} ; key id = ${keyTagOf(data)}`;
    }
    case RRType.DS:
      return `${data.keyTag} ${data.algorithm} ${data.digestType} (${MULTILINE_BREAK}${wrappedBy(data.digest.toUpperCase(), HEX_GROUP)} )`;
    case RRType.RRSIG:
      return `${rrTypeName(data.typeCovered)} ${data.algorithm} ${data.labels} ${data.originalTtl} (${MULTILINE_BREAK}${dnssecTimestamp(data.expiration)} ${dnssecTimestamp(data.inception)} ${data.keyTag} ${absolute(data.signerName)}${MULTILINE_BREAK}${wrappedBy(data.signature, BASE64_GROUP)} )`;
    default:
      return formatRdata(rr);
  }
}

export function formatRecordLinesMultiline(records: readonly ResourceRecord<ResourceRecordData>[], columns: RecordColumns = EVERY_COLUMN): string[] {
  return records.map((rr, index) => {
    const previous = records[index - 1];
    const continuesRrset = previous !== undefined && previous.name === rr.name && previous.data.type === rr.data.type && previous.rrClass === rr.rrClass;
    return masterFields(continuesRrset ? '' : absolute(rr.name), [
      ...(columns.ttl ? [[MULTILINE_COLUMNS.ttl, ttlText(rr.ttl, columns.units)] as const] : []),
      ...(columns.recordClass ? [[MULTILINE_COLUMNS.className, rrClassName(rr.rrClass)] as const] : []),
      [MULTILINE_COLUMNS.type, rrTypeName(rr.data.type)],
      [MULTILINE_COLUMNS.rdata, multilineRdata(rr)],
    ]);
  });
}
