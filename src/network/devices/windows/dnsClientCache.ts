import type { DnsCacheRecordView } from '@/network/dns/resolver/DnsCache';
import type { ResourceRecord } from '@/network/dns/wire/ResourceRecord';
import { RRType } from '@/network/dns/wire/RRType';
import { rrTypeFromName, rrTypeName } from '@/network/dns/compat/DnsWireCompat';
import { DnsRcode } from '@/network/dns/wire/DnsHeaderFlags';
import { applyCimCriteria, cimNotFound } from './cimQuery';
import { matchEnumValue } from './netIpAddress';

export type DnsCacheStatus = 'Success' | 'NotExist' | 'NoRecords';
export type DnsCacheSection = 'Answer' | 'Authority' | 'Additional';
export type DnsCacheRecordType = 'A' | 'NS' | 'CNAME' | 'SOA' | 'PTR' | 'MX' | 'AAAA' | 'SRV';

export const DNS_CACHE_STATUSES: readonly DnsCacheStatus[] = ['Success', 'NotExist', 'NoRecords'];
export const DNS_CACHE_SECTIONS: readonly DnsCacheSection[] = ['Answer', 'Authority', 'Additional'];
export const DNS_CACHE_RECORD_TYPES: readonly DnsCacheRecordType[] =
  ['A', 'NS', 'CNAME', 'SOA', 'PTR', 'MX', 'AAAA', 'SRV'];

export const DNS_CACHE_CIM_CLASS = 'MSFT_DNSClientCache';

const SINGLE_NAME_RDATA_LENGTH = 8;
const SINGLE_NAME_TYPES: ReadonlySet<string> = new Set(['CNAME', 'PTR', 'NS']);

export function dnsRdataLength(type: string, value: string): number {
  const upper = type.toUpperCase();
  if (upper === 'A') return 4;
  if (upper === 'AAAA') return 16;
  if (SINGLE_NAME_TYPES.has(upper)) return SINGLE_NAME_RDATA_LENGTH;
  if (upper === 'TXT') return value.length + 1;
  return value.length + 2;
}

export interface DnsCacheRow {
  entry: string;
  recordName: string;
  recordType: string;
  status: DnsCacheStatus;
  section: DnsCacheSection;
  timeToLive: number;
  dataLength: number;
  data: string;
}

export interface DnsCacheSelection {
  entry?: string[];
  name?: string[];
  type?: string[];
  status?: string[];
  section?: string[];
  timeToLive?: string[];
  dataLength?: string[];
  data?: string[];
}

export function selectDnsCacheEntries<T extends DnsCacheRow>(
  rows: readonly T[], selection: DnsCacheSelection,
): T[] {
  return applyCimCriteria(rows, [
    [selection.entry, r => r.entry],
    [selection.name, r => r.recordName],
    [selection.type, r => r.recordType],
    [selection.status, r => r.status],
    [selection.section, r => r.section],
    [selection.timeToLive, r => String(r.timeToLive)],
    [selection.dataLength, r => String(r.dataLength)],
    [selection.data, r => r.data],
  ]);
}

export function dnsCacheSelectionIsEmpty(selection: DnsCacheSelection): boolean {
  return Object.values(selection).every(v => v === undefined);
}

export function noMatchingDnsCacheEntry(selection: DnsCacheSelection): string | null {
  return cimNotFound(DNS_CACHE_CIM_CLASS, [
    ['Entry', selection.entry],
    ['Name', selection.name],
    ['Type', selection.type],
    ['Status', selection.status],
    ['Section', selection.section],
    ['Data', selection.data],
  ]);
}

const DNS_CACHE_ENUMS: ReadonlyArray<readonly [keyof DnsCacheSelection, string, readonly string[]]> = [
  ['type', 'Type', DNS_CACHE_RECORD_TYPES],
  ['status', 'Status', DNS_CACHE_STATUSES],
  ['section', 'Section', DNS_CACHE_SECTIONS],
];

export function dnsCacheEnumProblem(selection: DnsCacheSelection): string | null {
  for (const [key, label, table] of DNS_CACHE_ENUMS) {
    for (const given of selection[key] ?? []) {
      if (matchEnumValue(table, given) === null) {
        return `Cannot validate argument on parameter '${label}'. The argument "${given}" does not belong to the set "${table.join(',')}".`;
      }
    }
  }
  return null;
}

export function dnsCacheRowsOf(views: readonly DnsCacheRecordView[]): DnsCacheRow[] {
  return views.map((v) => ({
    entry: v.entry,
    recordName: v.name,
    recordType: v.negative && v.rcode !== DnsRcode.NXDOMAIN ? rrTypeName(v.typeNumber) : v.type,
    status: v.negative
      ? (v.rcode === DnsRcode.NXDOMAIN ? 'NotExist' : 'NoRecords')
      : 'Success',
    section: v.negative ? 'Authority' : 'Answer',
    timeToLive: v.ttl,
    dataLength: v.negative ? 0 : dnsRdataLength(v.type, v.data),
    data: v.data,
  }));
}

export interface DnsAnswerRow {
  name: string;
  type: string;
  ttl: number;
  section: DnsCacheSection;
  fields: Record<string, string | number | readonly string[]>;
}

export function dnsAnswerRowOf(record: ResourceRecord): DnsAnswerRow {
  const base = { name: record.name, type: rrTypeName(record.data.type), ttl: record.ttl, section: 'Answer' as const };
  const data = record.data;
  switch (data.type) {
    case RRType.A:
      return { ...base, fields: { IPAddress: data.address.toString(), IP4Address: data.address.toString() } };
    case RRType.AAAA:
      return { ...base, fields: { IPAddress: data.address.toString(), IP6Address: data.address.toString() } };
    case RRType.SRV:
      return { ...base, fields: { NameTarget: data.target, Priority: data.priority, Weight: data.weight, Port: data.port } };
    case RRType.MX:
      return { ...base, fields: { NameExchange: data.exchange, Preference: data.preference } };
    case RRType.NS:
      return { ...base, fields: { NameHost: data.nsdname } };
    case RRType.CNAME:
      return { ...base, fields: { NameHost: data.cname } };
    case RRType.PTR:
      return { ...base, fields: { NameHost: data.ptrdname } };
    case RRType.TXT:
      return { ...base, fields: { Strings: [...data.text] } };
    case RRType.SOA:
      return {
        ...base,
        fields: {
          PrimaryServer: data.mname, NameAdministrator: data.rname, SerialNumber: data.serial,
          TimeToZoneRefresh: data.refresh, TimeToZoneFailureRetry: data.retry,
          TimeToExpiration: data.expire, DefaultTTL: data.minimum,
        },
      };
    default:
      return { ...base, fields: {} };
  }
}

const DISPLAY_DNS_HEADER = '\nWindows IP Configuration\n';
const DISPLAY_DNS_EMPTY = 'Could not display the DNS Resolver Cache.';
const DISPLAY_DNS_RULE = '----------------------------------------';
const DISPLAY_DNS_LABEL_WIDTH = 22;

const displayDnsLine = (label: string, value: string | number): string => {
  const start = label.length % 2 === 0 ? `${label}  ` : `${label} `;
  return `${start}${'. '.repeat((DISPLAY_DNS_LABEL_WIDTH - start.length) / 2)}: ${value}`;
};

function displayedEntry(row: DnsCacheRow): string[] {
  if (row.status === 'NotExist') return ['Name does not exist.'];
  if (row.status === 'NoRecords') return [`No records of type ${row.recordType}`];
  return [
    displayDnsLine('Record Name', row.recordName),
    displayDnsLine('Record Type', rrTypeFromName(row.recordType) ?? 0),
    displayDnsLine('Time To Live', row.timeToLive),
    displayDnsLine('Data Length', row.dataLength),
    displayDnsLine('Section', row.section),
    displayDnsLine(row.recordType === 'A' ? 'A (Host) Record' : `${row.recordType} Record`, row.data),
  ];
}

const continuesAnswer = (previous: DnsCacheRow | undefined, row: DnsCacheRow): boolean => previous !== undefined
  && previous.entry === row.entry && previous.status === 'Success' && row.status === 'Success'
  && (previous.recordType === 'CNAME' || (previous.recordType === row.recordType && previous.recordName === row.recordName));

export function renderDisplayDns(rows: readonly DnsCacheRow[]): string {
  if (rows.length === 0) return `${DISPLAY_DNS_HEADER}\n${DISPLAY_DNS_EMPTY}`;
  const blocks = rows.map((row, index) => {
    const continued = continuesAnswer(rows[index - 1], row);
    const heading = continued ? [] : [...(index === 0 ? [] : ['']), row.entry, DISPLAY_DNS_RULE];
    return [...heading, ...displayedEntry(row)].map((line) => (line === '' ? '' : `    ${line}`)).join('\n');
  });
  return `${DISPLAY_DNS_HEADER}\n${blocks.join('\n\n')}`;
}
