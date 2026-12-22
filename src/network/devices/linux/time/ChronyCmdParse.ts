import { scanfDouble, scanfHex, scanfInt, scanfUnsigned, scanInteger, type Scanned } from '@/network/core/CRuntime';
import { inetPton4, inetPton6 } from '@/network/core/InetAton';
import type { IPAddress, IPv6Address } from '@/network/core/types';

const C_SPACE = /[ \t\n\v\f\r]/;
const COMMENT_STARTS = '!;#%';
const NTP_MAX_STRATUM = 16;
const INACTIVE_AUTHKEY = 0;
const NTP_EF_EXP_MONO_ROOT = 0xf323;
const NTP_EF_EXP_NET_CORRECTION = 0xf324;
const SRC_DEFAULT_NTSPORT = 4460;
const SRC_DEFAULT_CERTSET = 0;

export function normalizeChronyLine(line: string): string {
  let normalized = '';
  let space = true;
  let first = true;
  for (const char of line) {
    if (C_SPACE.test(char)) {
      if (!space) normalized += ' ';
      space = true;
      continue;
    }
    if (first && COMMENT_STARTS.includes(char)) break;
    normalized += char;
    space = false;
    first = false;
  }
  return normalized.endsWith(' ') ? normalized.slice(0, -1) : normalized;
}

export function splitChronyWord(line: string): [string, string] {
  let start = 0;
  while (start < line.length && C_SPACE.test(line[start])) start++;
  let end = start;
  while (end < line.length && !C_SPACE.test(line[end])) end++;
  let next = end;
  while (next < line.length && C_SPACE.test(line[next])) next++;
  return [line.slice(start, end), line.slice(next)];
}

export function chronyWordCount(line: string): number {
  const text = line.startsWith(' ') ? line.slice(1) : line;
  return text === '' ? 0 : text.split(' ').length;
}

export type ChronySelectOption = 'noselect' | 'prefer' | 'require' | 'trust';

export function chronySelectOption(option: string): ChronySelectOption | null {
  const lower = option.toLowerCase();
  return lower === 'noselect' || lower === 'prefer' || lower === 'require' || lower === 'trust' ? lower : null;
}

export interface ChronySource {
  readonly genre: 'server' | 'pool' | 'peer';
  readonly hote: string;
  readonly iburst: boolean;
  readonly prefer: boolean;
  readonly keyId?: number;
  readonly maxsources?: number;
  readonly minpoll?: number;
  readonly maxpoll?: number;
  readonly offline: boolean;
  readonly noselect: boolean;
  readonly trust: boolean;
  readonly require: boolean;
  readonly maxdelay?: number;
  readonly maxdelayratio?: number;
  readonly maxdelaydevratio?: number;
  readonly minstratum?: number;
  readonly polltarget?: number;
  readonly burst: boolean;
  readonly version?: number;
  readonly minsamples?: number;
  readonly maxsamples?: number;
  readonly mindelay?: number;
  readonly offsetCorrection?: number;
  readonly port?: number;
  readonly presend?: number;
  readonly autoOffline: boolean;
  readonly copy: boolean;
  readonly maxdelayquant?: number;
  readonly filter?: number;
  readonly asymmetry?: number;
  readonly nts: boolean;
  readonly ntsPort: number;
  readonly certSet: number;
  readonly unevaluated: readonly string[];
}

type SourceValueScanner = (text: string) => Scanned | null;

const SOURCE_VALUE_OPTIONS: Readonly<Record<string, SourceValueScanner>> = {
  certset: scanfUnsigned, key: scanfUnsigned, asymmetry: scanfDouble, extfield: scanfHex, filter: scanfInt,
  maxdelay: scanfDouble, maxdelayratio: scanfDouble, maxdelaydevratio: scanfDouble, maxdelayquant: scanfDouble,
  maxpoll: scanfInt, maxsamples: scanfInt, maxsources: scanfInt, mindelay: scanfDouble,
  minpoll: scanfInt, minsamples: scanfInt, minstratum: scanfInt, ntsport: scanfInt,
  offset: scanfDouble, port: scanfInt, polltarget: scanfInt, presend: scanfInt, version: scanfInt,
};

const SOURCE_FLAG_OPTIONS = new Set(['auto_offline', 'burst', 'copy', 'iburst', 'offline', 'nts', 'xleave']);

const UNEVALUATED_SOURCE_OPTIONS = new Set(['extfield', 'xleave']);

function sourceValueIsValid(option: string, value: number): boolean {
  if (option === 'key') return value !== INACTIVE_AUTHKEY;
  if (option === 'extfield') return value === NTP_EF_EXP_MONO_ROOT || value === NTP_EF_EXP_NET_CORRECTION;
  return true;
}

export function parseChronySourceLine(genre: ChronySource['genre'], line: string): ChronySource | null {
  const [hostname, options] = splitChronyWord(line);
  if (hostname === '') return null;
  const flags = new Set<string>();
  const values = new Map<string, number>();
  const unevaluated: string[] = [];
  let rest = options;
  while (rest !== '') {
    const [word, afterWord] = splitChronyWord(rest);
    rest = afterWord;
    const option = word.toLowerCase();
    const scanner = SOURCE_VALUE_OPTIONS[option];
    if (scanner !== undefined) {
      const scanned = scanner(rest);
      if (scanned === null || !sourceValueIsValid(option, scanned.value)) return null;
      values.set(option, scanned.value);
      rest = rest.slice(scanned.consumed);
    } else if (SOURCE_FLAG_OPTIONS.has(option)) {
      flags.add(option);
    } else {
      const selectOption = chronySelectOption(word);
      if (selectOption === null) return null;
      flags.add(selectOption);
    }
    if (UNEVALUATED_SOURCE_OPTIONS.has(option)) unevaluated.push(option);
  }
  return {
    genre,
    hote: hostname,
    iburst: flags.has('iburst'),
    prefer: flags.has('prefer'),
    keyId: values.get('key'),
    maxsources: values.get('maxsources'),
    minpoll: values.get('minpoll'),
    maxpoll: values.get('maxpoll'),
    offline: flags.has('offline'),
    noselect: flags.has('noselect'),
    trust: flags.has('trust'),
    require: flags.has('require'),
    maxdelay: values.get('maxdelay'),
    maxdelayratio: values.get('maxdelayratio'),
    maxdelaydevratio: values.get('maxdelaydevratio'),
    minstratum: values.get('minstratum'),
    polltarget: values.get('polltarget'),
    burst: flags.has('burst'),
    version: values.get('version'),
    minsamples: values.get('minsamples'),
    maxsamples: values.get('maxsamples'),
    mindelay: values.get('mindelay'),
    offsetCorrection: values.get('offset'),
    port: values.get('port'),
    presend: values.get('presend'),
    autoOffline: flags.has('auto_offline'),
    copy: flags.has('copy'),
    maxdelayquant: values.get('maxdelayquant'),
    filter: values.get('filter'),
    asymmetry: values.get('asymmetry'),
    nts: flags.has('nts'),
    ntsPort: values.get('ntsport') ?? SRC_DEFAULT_NTSPORT,
    certSet: values.get('certset') ?? SRC_DEFAULT_CERTSET,
    unevaluated,
  };
}

export type ChronyAccessTarget =
  | { readonly family: 'unspec' }
  | { readonly family: 'inet4'; readonly address: IPAddress; readonly bits: number }
  | { readonly family: 'inet6'; readonly address: IPv6Address; readonly bits: number }
  | { readonly family: 'name'; readonly name: string };

export interface ChronyAllowDeny {
  readonly all: boolean;
  readonly target: ChronyAccessTarget;
}

function shortenedIpv4(net: string): { octets: number[]; count: number } | null {
  const octets: number[] = [];
  let rest = net;
  while (octets.length < 3) {
    const scanned = scanInteger(rest, 10);
    if (scanned.digits === 0) break;
    octets.push(Number(BigInt.asUintN(32, scanned.negative ? -scanned.magnitude : scanned.magnitude)));
    rest = rest.slice(scanned.consumed);
    if (octets.length === 3 || !rest.startsWith('.')) break;
    rest = rest.slice(1);
    if (scanInteger(rest, 10).digits === 0) {
      rest = `.${rest}`;
      break;
    }
  }
  if (octets.length === 0 || rest !== '') return null;
  return { octets, count: octets.length };
}

export function parseChronyAllowDeny(line: string): ChronyAllowDeny | null {
  const [first, afterFirst] = splitChronyWord(line);
  const all = first === 'all';
  const [net, extra] = all ? splitChronyWord(afterFirst) : [first, afterFirst];
  if (extra !== '') return null;
  if (net === '') return { all, target: { family: 'unspec' } };
  const slash = net.indexOf('/');
  let bits = -1;
  let address = net;
  if (slash >= 0) {
    const scanned = scanfInt(net.slice(slash + 1));
    if (scanned === null || slash + 1 + scanned.consumed !== net.length || scanned.value < 0) return null;
    bits = scanned.value;
    address = net.slice(0, slash);
  }
  const ipv4 = inetPton4(address);
  if (ipv4 !== null) return { all, target: { family: 'inet4', address: ipv4, bits: bits >= 0 ? bits : 32 } };
  const ipv6 = inetPton6(address);
  if (ipv6 !== null) return { all, target: { family: 'inet6', address: ipv6, bits: bits >= 0 ? bits : 128 } };
  const shortened = shortenedIpv4(address);
  if (shortened !== null) {
    if (shortened.octets.some((octet) => octet > 255)) return null;
    const dotted = [0, 1, 2, 3].map((i) => shortened.octets[i] ?? 0).join('.');
    return { all, target: { family: 'inet4', address: inetPton4(dotted)!, bits: bits >= 0 ? bits : shortened.count * 8 } };
  }
  if (bits < 0) return { all, target: { family: 'name', name: address } };
  return null;
}

export interface ChronyLocal {
  readonly stratum: number;
  readonly orphan: boolean;
  readonly distance: number;
}

export function parseChronyLocal(line: string): ChronyLocal | null {
  let stratum = 10;
  let distance = 1.0;
  let orphan = false;
  let rest = line;
  while (rest !== '') {
    const [word, afterWord] = splitChronyWord(rest);
    rest = afterWord;
    const option = word.toLowerCase();
    if (option === 'stratum') {
      const scanned = scanfInt(rest);
      if (scanned === null || scanned.value >= NTP_MAX_STRATUM || scanned.value <= 0) return null;
      stratum = scanned.value;
      rest = rest.slice(scanned.consumed);
    } else if (option === 'orphan') {
      orphan = true;
    } else if (option === 'distance') {
      const scanned = scanfDouble(rest);
      if (scanned === null) return null;
      distance = scanned.value;
      rest = rest.slice(scanned.consumed);
    } else {
      return null;
    }
  }
  return { stratum, orphan, distance };
}

export function parseChronyRefid(line: string): { readonly refId: number; readonly length: number } {
  let refId = 0;
  let i = 0;
  for (; i < line.length && !C_SPACE.test(line[i]); i++) {
    if (i >= 4) return { refId: 0, length: 0 };
    refId = (refId | (line.charCodeAt(i) << (24 - i * 8))) >>> 0;
  }
  return { refId, length: i };
}
