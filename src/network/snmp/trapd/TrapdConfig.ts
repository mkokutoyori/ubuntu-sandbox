import type { UsmSecurityLevel } from '../v3/SnmpV3Message';
import { parseCreateUser, PASSPHRASE_TOO_SHORT, securityLevelOf, type UsmUserDirective } from '../v3/UsmOptions';
import { IPAddress, IPv6Address, SubnetMask } from '../../core/types';
import { hostMask128, ipv6ToBigInt, prefixMask128 } from '../../core/Ipv6Arithmetic';
import type { SnmpSource } from '../SnmpSource';
import { oidCompare } from '../types';
import type { MibViewEntry } from '../mibView';
import { applyOutputToggles, defaultOutputOptions, type NetSnmpOutputOptions } from '../netsnmp/NetSnmpOutput';
import { parseObjectIdentifier } from '../netsnmp/NetSnmpOid';

export type AuthType = 'log' | 'execute' | 'net';

export type ViewReference =
  | { readonly kind: 'subtree'; readonly oid: string }
  | { readonly kind: 'named'; readonly name: string };

export interface AuthCommunityRule {
  readonly types: ReadonlySet<AuthType>;
  readonly community: string;
  readonly version: 'v1' | 'v2c' | 'any';
  readonly sources: readonly SnmpSource[];
  readonly view: ViewReference;
}

export interface AuthUserRule {
  readonly types: ReadonlySet<AuthType>;
  readonly user: string;
  readonly minimumLevel: UsmSecurityLevel;
  readonly view: ViewReference;
}

export interface TrapHandle {
  readonly kind: 'execute' | 'forward';
  readonly oid: string;
  readonly tree: boolean;
  readonly command: string;
  readonly format: string | null;
}

export interface TrapFormats {
  printV1: string | null;
  printV2: string | null;
  syslogV1: string | null;
  syslogV2: string | null;
  executeV1: string | null;
  executeV2: string | null;
}

export interface LogDestination {
  readonly kind: 'stderr' | 'stdout' | 'file' | 'syslog' | 'none';
  readonly target: string;
  readonly lowest: number;
  readonly highest: number;
  readonly keepExisting: boolean;
}

export interface TrapdConfig {
  authRules: AuthCommunityRule[];
  authUserRules: AuthUserRule[];
  users: UsmUserDirective[];
  views: Map<string, MibViewEntry[]>;
  authorizationDisabled: boolean;
  handlesSpecific: TrapHandle[];
  handlesDefault: TrapHandle[];
  formats: TrapFormats;
  syslogDisabled: boolean;
  ignoreAuthFailure: boolean;
  output: NetSnmpOutputOptions;
  listenAddresses: string[];
  pidFile: string | null;
  doNotFork: boolean;
  logDestinations: LogDestination[];
  appendLogFiles: boolean;
  addForwarderInfo: boolean;
}

export function configWords(text: string): string[] {
  const words: string[] = [];
  for (let rest: string | null = text; rest !== null && rest.trim() !== '';) {
    const next = nextWord(rest);
    words.push(next.word);
    rest = next.rest;
  }
  return words;
}

export interface TrapdConfigHost {
  resolveHost(name: string): IPAddress | null;
  resolveHost6(name: string): readonly IPv6Address[] | { readonly error: string };
  mibSearchPath(): string;
}

export interface ConfigDiagnostic {
  readonly priority: number | null;
  readonly text: string;
}

export interface ParsedTrapdConfig {
  readonly config: TrapdConfig;
  readonly diagnostics: readonly ConfigDiagnostic[];
}

const SYSLOG_PRIORITY = { emerg: 0, alert: 1, crit: 2, err: 3, warning: 4, notice: 5, info: 6, debug: 7 } as const;
const AUTH_TYPE_NAMES: readonly AuthType[] = ['log', 'execute', 'net'];
const SYSLOG_FACILITIES: Readonly<Record<string, string>> = {
  d: 'daemon', D: 'daemon', u: 'user', U: 'user',
  '0': 'local0', '1': 'local1', '2': 'local2', '3': 'local3', '4': 'local4', '5': 'local5', '6': 'local6', '7': 'local7',
};
const PRIORITY_LETTERS: Readonly<Record<string, number>> = {
  '0': 0, '!': 0, '1': 1, a: 1, A: 1, '2': 2, c: 2, C: 2, '3': 3, e: 3, E: 3,
  '4': 4, w: 4, W: 4, '5': 5, n: 5, N: 5, '6': 6, i: 6, I: 6, '7': 7, d: 7, D: 7,
};

export function emptyTrapdConfig(): TrapdConfig {
  return {
    authRules: [], authUserRules: [], users: [], views: new Map(), authorizationDisabled: false, handlesSpecific: [], handlesDefault: [],
    formats: { printV1: null, printV2: null, syslogV1: null, syslogV2: null, executeV1: null, executeV2: null },
    syslogDisabled: false, ignoreAuthFailure: false, output: defaultOutputOptions(),
    listenAddresses: [], pidFile: null, doNotFork: false, logDestinations: [], appendLogFiles: false, addForwarderInfo: false,
  };
}

export function nextWord(line: string): { word: string; rest: string | null } {
  let index = 0;
  while (index < line.length && /\s/.test(line[index])) index++;
  if (index >= line.length) return { word: '', rest: null };
  let word = '';
  const quote = line[index] === '"' || line[index] === '\'' ? line[index] : null;
  if (quote !== null) index++;
  while (index < line.length) {
    const char = line[index];
    if (quote !== null ? char === quote : /\s/.test(char)) break;
    if (char === '\\' && index + 1 < line.length) index++;
    word += line[index];
    index++;
  }
  if (quote !== null && index < line.length) index++;
  while (index < line.length && /\s/.test(line[index])) index++;
  return { word, rest: index >= line.length ? null : line.slice(index) };
}

export function decodePriority(text: string): { low: number; high: number; consumed: number } | null {
  const first = PRIORITY_LETTERS[text[0] ?? ''];
  if (first === undefined) return null;
  let low = first;
  let high = 0;
  let consumed = 1;
  if (text[1] === '-') {
    const second = PRIORITY_LETTERS[text[2] ?? ''];
    if (second === undefined) return null;
    high = second;
    if (low < high) [low, high] = [high, low];
    consumed = 3;
  }
  return { low, high, consumed };
}

export function parseLogOption(
  argument: string, take: () => string | undefined, config: TrapdConfig, keepExisting: boolean,
): string | null {
  const letter = argument[0] ?? 'e';
  let rest = argument.slice(1).replace(/^=/, '').trim();
  let low = SYSLOG_PRIORITY.debug as number;
  let high = SYSLOG_PRIORITY.emerg as number;
  const takesNext = 'EOFSNfs'.includes(letter);
  if (rest === '' && takesNext) rest = take() ?? '';
  if ('EOFSN'.includes(letter)) {
    const decoded = decodePriority(rest);
    if (decoded === null) return `invalid priority: ${rest[0] ?? ''}`;
    low = decoded.low;
    high = decoded.high;
    rest = rest.slice(decoded.consumed).trim();
    if (rest === '' && 'FS'.includes(letter)) rest = take() ?? '';
  }
  switch (letter.toLowerCase()) {
    case 'e': config.logDestinations.push({ kind: 'stderr', target: '', lowest: low, highest: high, keepExisting }); break;
    case 'o': config.logDestinations.push({ kind: 'stdout', target: '', lowest: low, highest: high, keepExisting }); break;
    case 'f':
      if (rest === '') return 'Missing log file';
      config.logDestinations.push({ kind: 'file', target: rest, lowest: low, highest: high, keepExisting });
      break;
    case 's': {
      if (rest === '') return 'Missing syslog facility';
      const facility = SYSLOG_FACILITIES[rest[0]];
      if (facility === undefined) return `invalid syslog facility: ${rest[0]}`;
      config.logDestinations.push({ kind: 'syslog', target: facility, lowest: low, highest: high, keepExisting });
      break;
    }
    case 'n':
      config.logDestinations.length = 0;
      config.logDestinations.push({ kind: 'none', target: '', lowest: low, highest: high, keepExisting });
      break;
    default: return `Unknown logging option passed to -L: ${letter}.`;
  }
  return null;
}

function parseBoolean(word: string): boolean | null {
  const lowered = word.toLowerCase();
  if (lowered === 'yes' || lowered === 'true') return true;
  if (lowered === 'no' || lowered === 'false') return false;
  if (lowered === '0') return false;
  if (lowered === '1') return true;
  return null;
}

export type ParsedSources = { readonly sources: readonly SnmpSource[] } | { readonly error: string };

function splitSource(text: string): { address: string; mask: string; negated: boolean } {
  const negated = text.startsWith('!');
  const range = negated ? text.slice(1) : text;
  const slash = range.indexOf('/');
  return slash < 0 ? { address: range, mask: '', negated } : { address: range.slice(0, slash), mask: range.slice(slash + 1), negated };
}

function parseMask<M>(text: string, longest: number, prefix: (length: number) => M, literal: (text: string) => M | null): { mask: M } | { error: string } {
  if (text === '') return { mask: prefix(longest) };
  if (/^\d+$/.test(text)) return Number(text) > longest ? { error: 'bad mask length' } : { mask: prefix(Number(text)) };
  const mask = literal(text);
  return mask === null ? { error: 'bad mask' } : { mask };
}

export function parseIpv4Source(text: string, host: TrapdConfigHost): ParsedSources {
  if (text === 'default') return { sources: [{ family: 'ipv4', network: 0, mask: 0 }] };
  const typed = splitSource(text);
  const address = IPAddress.tryParse(typed.address) ?? host.resolveHost(typed.address);
  if (address === null) return { error: 'cannot resolve IPv4 source hostname' };
  const parsed = parseMask(typed.mask, 32, (length) => (length === 0 ? 0 : SubnetMask.fromCIDR(length).toUint32()), (dotted) => IPAddress.tryParse(dotted)?.toUint32() ?? null);
  if ('error' in parsed) return parsed;
  const network = address.toUint32();
  return (network & ~parsed.mask) >>> 0 !== 0 ? { error: 'source/mask mismatch' } : { sources: [{ family: 'ipv4', network, mask: parsed.mask, negated: typed.negated }] };
}

export function parseIpv6Source(text: string, host: TrapdConfigHost): ParsedSources {
  if (text === 'default') return { sources: [{ family: 'ipv6', network: 0n, mask: 0n }] };
  const typed = splitSource(text);
  const literal = (word: string): bigint | null => {
    const address = word.includes(':') ? IPv6Address.tryParse(word) : null;
    return address === null ? null : ipv6ToBigInt(address);
  };
  const parsed = parseMask(typed.mask, 128, prefixMask128, literal);
  if ('error' in parsed) return parsed;
  const numeric = literal(typed.address);
  if (numeric === null && IPAddress.tryParse(typed.address) !== null) return { sources: [] };
  const resolved = numeric === null ? host.resolveHost6(typed.address) : [];
  if ('error' in resolved) return resolved;
  const networks = numeric === null ? resolved.map(ipv6ToBigInt) : [numeric];
  if (networks.some((network) => (network & hostMask128(parsed.mask)) !== 0n)) return { error: 'source/mask mismatch' };
  return { sources: networks.map((network) => ({ family: 'ipv6', network, mask: parsed.mask, negated: typed.negated })) };
}

function parseAuthTypes(text: string, report: (message: string) => void): ReadonlySet<AuthType> {
  const types = new Set<AuthType>();
  for (const name of text.split(/[,|:]/)) {
    if (name === '') continue;
    const known = AUTH_TYPE_NAMES.find((type) => type === name);
    if (known === undefined) report('Illegal view name');
    else types.add(known);
  }
  return types;
}

function parseViewReference(text: string, host: TrapdConfigHost, report: (message: string) => void): ViewReference | null {
  const viewWord = nextWord(text);
  if (viewWord.word === '-V') return viewWord.rest === null ? { kind: 'subtree', oid: '1' } : { kind: 'named', name: nextWord(viewWord.rest).word };
  const parsed = parseObjectIdentifier(viewWord.word.replace(/^\./, ''), host.mibSearchPath());
  if (parsed.kind !== 'unknown') return { kind: 'subtree', oid: parsed.oid };
  report('bad SUBTREE object id');
  return null;
}

function parseAuthUser(line: string, host: TrapdConfigHost, report: (message: string) => void): AuthUserRule | null {
  const typesWord = nextWord(line);
  if (typesWord.rest === null) {
    report('Illegal configuration line: missing fields');
    return null;
  }
  const types = parseAuthTypes(typesWord.word, report);
  let cursor = nextWord(typesWord.rest);
  if (cursor.word === '-s') cursor = nextWord(nextWord(cursor.rest ?? '').rest ?? '');
  const user = cursor.word;
  const levelWord = cursor.rest === null ? null : nextWord(cursor.rest);
  const minimumLevel = levelWord === null ? 'auth-no-priv' : securityLevelOf(levelWord.word);
  if (user === '' || minimumLevel === null) {
    report('illegal line');
    return null;
  }
  const view = levelWord === null || levelWord.rest === null ? { kind: 'subtree' as const, oid: '1' } : parseViewReference(levelWord.rest, host, report);
  return view === null ? null : { types, user, minimumLevel, view };
}

function parseAuthCommunity(line: string, host: TrapdConfigHost, report: (message: string) => void): AuthCommunityRule | null {
  const typesWord = nextWord(line);
  if (typesWord.rest === null) {
    report('Illegal configuration line: missing fields');
    return null;
  }
  const types = parseAuthTypes(typesWord.word, report);
  let cursor = nextWord(typesWord.rest);
  let version: AuthCommunityRule['version'] = 'any';
  if (cursor.word === '-v') {
    if (cursor.rest === null) {
      report('illegal line');
      return null;
    }
    const versionWord = nextWord(cursor.rest);
    const lowered = versionWord.word.toLowerCase();
    if (lowered === '1' || lowered === 'v1') version = 'v1';
    else if (lowered === '2c' || lowered === 'v2c') version = 'v2c';
    cursor = versionWord.rest === null ? { word: '', rest: null } : nextWord(versionWord.rest);
  }
  const community = cursor.word;
  let sourceText = 'default';
  let view: ViewReference = { kind: 'subtree', oid: '1' };
  if (cursor.rest !== null) {
    const sourceWord = nextWord(cursor.rest);
    sourceText = sourceWord.word;
    if (sourceWord.rest !== null) {
      const parsed = parseViewReference(sourceWord.rest, host, report);
      if (parsed === null) return null;
      view = parsed;
    }
  }
  const sources = [parseIpv4Source, parseIpv6Source].flatMap((parse) => {
    const parsed = parse(sourceText, host);
    if ('sources' in parsed) return parsed.sources;
    report(parsed.error);
    return [];
  });
  return { types, community, version, sources, view };
}

export function parseView(line: string, host: TrapdConfigHost, report: (message: string) => void): { name: string; subtree: MibViewEntry } | null {
  const name = nextWord(line);
  if (name.word === '') { report('missing NAME parameter'); return null; }
  const type = name.rest === null ? { word: '', rest: null } : nextWord(name.rest);
  if (type.word === '') { report('missing TYPE parameter'); return null; }
  const subtree = type.rest === null ? { word: '', rest: null } : nextWord(type.rest);
  if (subtree.word === '') { report('missing SUBTREE parameter'); return null; }
  if (type.word !== 'included' && type.word !== 'excluded') { report('TYPE must be included/excluded?'); return null; }
  const parsed = parseObjectIdentifier(subtree.word.replace(/^\./, '').replace(/\.$/, ''), host.mibSearchPath());
  if (parsed.kind === 'unknown') { report('bad SUBTREE object id'); return null; }
  const mask: number[] = [];
  if (subtree.rest !== null) {
    for (const part of subtree.rest.split(/[ .:]+/).filter((piece) => piece !== '')) {
      if (!/^[0-9a-fA-F]+$/.test(part)) { report('invalid MASK'); return null; }
      mask.push(parseInt(part, 16) & 0xff);
    }
  }
  return { name: name.word, subtree: { oid: parsed.oid, mask, type: type.word } };
}

function parseHandleDirective(
  line: string, kind: TrapHandle['kind'], report: (message: string) => void,
): { handle: TrapHandle; isDefault: boolean } | null {
  let cursor = nextWord(line);
  let format: string | null = null;
  if (cursor.word.startsWith('-F')) {
    if (cursor.rest === null) {
      if (kind === 'execute') report(`Missing traphandle command (${cursor.word})`);
      return null;
    }
    const formatWord = nextWord(cursor.rest);
    format = formatWord.word;
    cursor = formatWord.rest === null ? { word: '', rest: null } : nextWord(formatWord.rest);
  }
  if (cursor.rest === null) {
    if (kind === 'execute') report(`Missing traphandle command (${cursor.word})`);
    return null;
  }
  const command = kind === 'forward' ? nextWord(cursor.rest).word : cursor.rest;
  if (cursor.word === 'default') return { handle: { kind, oid: '', tree: false, command, format }, isDefault: true };
  const tree = cursor.word.endsWith('*');
  const text = tree ? cursor.word.slice(0, -1).replace(/\.$/, '') : cursor.word;
  const parsed = /^\.?\d+(\.\d+)*$/.test(text) ? text.replace(/^\./, '') : null;
  if (parsed === null) {
    report(`Bad trap OID in ${kind === 'execute' ? 'traphandle' : 'forward'} directive: ${cursor.word}`);
    return null;
  }
  return { handle: { kind, oid: parsed, tree, command, format }, isDefault: false };
}

function addSpecific(config: TrapdConfig, handle: TrapHandle): void {
  const list = config.handlesSpecific;
  const at = list.findIndex((existing) => oidCompare(existing.oid, handle.oid) <= 0);
  if (at < 0) {
    list.push(handle);
    return;
  }
  if (oidCompare(list[at].oid, handle.oid) !== 0) {
    list.splice(at, 0, handle);
    return;
  }
  let end = at;
  while (end < list.length && oidCompare(list[end].oid, handle.oid) === 0) end++;
  list.splice(end, 0, handle);
}

function leadingInteger(text: string): number {
  const match = /^\s*[+-]?\d+/.exec(text);
  return match === null ? 0 : Number(match[0]);
}

export function applyFormat(config: TrapdConfig, line: string): void {
  const separator = /\s/.exec(line);
  if (separator === null) return;
  const word = line.slice(0, separator.index);
  const value = line.slice(separator.index).replace(/^\s+/, '');
  const formats = config.formats;
  switch (word) {
    case 'print1': formats.printV1 = value; break;
    case 'print2': formats.printV2 = value; break;
    case 'print': formats.printV1 = value; formats.printV2 = value; break;
    case 'syslog1': formats.syslogV1 = value; break;
    case 'syslog2': formats.syslogV2 = value; break;
    case 'syslog': formats.syslogV1 = value; formats.syslogV2 = value; break;
    case 'execute1': formats.executeV1 = value; break;
    case 'execute2': formats.executeV2 = value; break;
    case 'execute': formats.executeV1 = value; formats.executeV2 = value; break;
  }
}

export function parseTrapdConfig(
  files: ReadonlyArray<{ readonly path: string; readonly text: string }>, host: TrapdConfigHost,
  base: TrapdConfig = emptyTrapdConfig(),
): ParsedTrapdConfig {
  const config = base;
  const diagnostics: ConfigDiagnostic[] = [];
  for (const file of files) {
    file.text.split('\n').forEach((raw, index) => {
      const line = raw.replace(/\r$/, '').trim();
      if (line === '' || line.startsWith('#')) return;
      const directive = nextWord(line);
      const arguments_ = directive.rest ?? '';
      const label = (level: 'Warning' | 'Error', message: string): void => {
        diagnostics.push({ priority: level === 'Error' ? SYSLOG_PRIORITY.err : SYSLOG_PRIORITY.warning, text: `${file.path}: line ${index + 1}: ${level}: ${message}\n` });
      };
      const error = (message: string): void => label('Error', message);
      const booleanSetting = (assign: (value: boolean) => void, onlyWhenTrue = false): void => {
        const value = parseBoolean(nextWord(arguments_).word);
        if (value === null) error('Should be yes|no|true|false|0|1');
        else if (value || !onlyWhenTrue) assign(value);
      };
      switch (directive.word.toLowerCase()) {
        case 'authcommunity': {
          const rule = parseAuthCommunity(arguments_, host, error);
          if (rule !== null) config.authRules.push(rule);
          break;
        }
        case 'authuser': {
          const rule = parseAuthUser(arguments_, host, error);
          if (rule !== null) config.authUserRules.push(rule);
          break;
        }
        case 'createuser': {
          const parsed = parseCreateUser(configWords(arguments_));
          if ('error' in parsed) {
            if (parsed.tooShort === true) diagnostics.push({ priority: null, text: `${PASSPHRASE_TOO_SHORT}\n` });
            error(parsed.error);
          } else config.users.push(parsed.user);
          break;
        }
        case 'view': {
          const view = parseView(arguments_, host, error);
          if (view !== null) config.views.set(view.name, [...(config.views.get(view.name) ?? []), view.subtree]);
          break;
        }
        case 'disableauthorization': booleanSetting((value) => { config.authorizationDisabled = value; }); break;
        case 'donotlogtraps':
          if (leadingInteger(arguments_) > 0) config.syslogDisabled = true;
          break;
        case 'ignoreauthfailure': booleanSetting(() => { config.ignoreAuthFailure = true; }, true); break;
        case 'donotfork': booleanSetting(() => { config.doNotFork = true; }, true); break;
        case 'pidfile': config.pidFile = arguments_; break;
        case 'snmptrapdaddr': config.listenAddresses.unshift(nextWord(arguments_).word); break;
        case 'outputoption': {
          const outcome = applyOutputToggles(arguments_, config.output);
          if (outcome.kind === 'unknown') diagnostics.push({ priority: null, text: `Unknown output option passed to -O: ${outcome.letter}\n` });
          break;
        }
        case 'logoption': {
          const failure = parseLogOption(arguments_, () => undefined, config, config.appendLogFiles);
          if (failure !== null) error(failure);
          break;
        }
        case 'traphandle': case 'forward': {
          const parsed = parseHandleDirective(arguments_, directive.word.toLowerCase() === 'forward' ? 'forward' : 'execute', error);
          if (parsed === null) break;
          if (parsed.isDefault) config.handlesDefault.unshift(parsed.handle);
          else addSpecific(config, parsed.handle);
          break;
        }
        case 'addforwarderinfo': booleanSetting(() => { config.addForwarderInfo = true; }, true); break;
        case 'format': applyFormat(config, arguments_); break;
        case 'format1': config.formats.printV1 = arguments_; break;
        case 'format2': config.formats.printV2 = arguments_; break;
        default: label('Warning', `Unknown token: ${directive.word}.`);
      }
    });
  }
  return { config, diagnostics };
}
