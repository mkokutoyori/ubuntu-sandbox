import { IPv6Address } from '@/network/core/types';
import { rrClassFromName, ptrQName, rrTypeFromName } from '@/network/dns/compat/DnsWireCompat';
import { DnsClass, RRType } from '@/network/dns/wire/RRType';
import { DEFAULT_COOKIE_SETTING, type DigCookieSetting } from './DigCookie';
import { DIG_HELP, DIG_USAGE } from './DigUsage';

export interface DigDisplay {
  readonly comments: boolean;
  readonly question: boolean;
  readonly answer: boolean;
  readonly authority: boolean;
  readonly additional: boolean;
  readonly stats: boolean;
  readonly multiline: boolean;
  readonly ttl: boolean;
  readonly ttlUnits: boolean;
  readonly recordClass: boolean;
}

export interface DigLookup {
  readonly server: string;
  readonly serverGiven: boolean;
  readonly announcesServer: boolean;
  readonly domain: string;
  readonly qtype: string | null;
  readonly qclass: number | null;
  readonly display: DigDisplay;
  readonly edns: boolean;
  readonly tcp: boolean | null;
  readonly ignoreTruncation: boolean;
  readonly tls: boolean;
  readonly https: { readonly path: string; readonly method: 'GET' | 'POST'; readonly plain: boolean } | null;
  readonly tlsCa: { readonly file: string | null } | null;
  readonly tlsHostname: string | null;
  readonly tlsCertFile: string | null;
  readonly tlsKeyFile: string | null;
  readonly recurse: boolean;
  readonly dnssec: boolean;
  readonly keepalive: boolean;
  readonly nsid: boolean;
  readonly cookie: DigCookieSetting;
  readonly bufsize: number | null;
  readonly tries: number;
  readonly trace: boolean;
  readonly microseconds: boolean;
}

export interface DigSession {
  readonly short: boolean;
  readonly printsCommand: boolean;
  readonly searches: boolean;
  readonly ndots: number | null;
  readonly searchDomain: string | null;
  readonly timeoutSeconds: number;
  readonly port: number | null;
  readonly transport: 4 | 6 | null;
  readonly batchFile: string | null;
}

export interface DigCommandLine {
  readonly session: DigSession;
  readonly lookups: readonly DigLookup[];
  readonly warnings: readonly string[];
}

export class DigExit extends Error {
  constructor(readonly exitCode: number, readonly stderr: string, readonly stdout: string = '') { super(stderr); }
}

const EXIT_FATAL = 1;
const EXIT_BAD_VALUE = 10;
const USAGE = `${DIG_USAGE}\n\nUse "dig -h" (or "dig -h | more") for complete list of options`;
const DEFAULT_EDNS_BUFFER = 1232;
const DEFAULT_DOH_PATH = '/dns-query';
const DEFAULT_TIMEOUT_SECONDS = 5;
const DEFAULT_TRIES = 3;
const MAX_TRIES = 0xffffffff;
const MAX_WIRE_VALUE = 0xffff;
const LONE_LETTERS = '46dhimnruv';
const VALUE_LETTERS = 'bcfkpqtyx';

const invalidOption = (option: string): DigExit => new DigExit(EXIT_FATAL, `Invalid option: ${option}\n${USAGE}`);
export const digFatal = (message: string, stdout = ''): DigExit => new DigExit(EXIT_FATAL, `dig: ${message}`, stdout);
const notSimulated = (option: string): DigExit => new DigExit(EXIT_BAD_VALUE, `dig: '${option}' is not implemented in this simulator`);

function parsedNumber(text: string, maximum: number, description: string, refusal: (complaint: string) => DigExit): number {
  const whole = /^\d+$/.test(text);
  if (whole && Number(text) <= maximum) return Number(text);
  throw refusal(`invalid ${description} '${text}': ${whole ? 'out of range' : 'not a valid number'}`);
}

function plusNumber(text: string, maximum: number, description: string, noun = description): number {
  return parsedNumber(text, maximum, description, (complaint) => new DigExit(EXIT_BAD_VALUE, `dig: Couldn't parse ${noun}`, complaint));
}

const FRESH_LOOKUP: DigLookup = {
  server: '', serverGiven: false, announcesServer: false, domain: '', qtype: null, qclass: null,
  display: {
    comments: true, question: true, answer: true, authority: true, additional: true, stats: true, multiline: false,
    ttl: true, ttlUnits: false, recordClass: true,
  },
  edns: true, tcp: null, ignoreTruncation: false, tls: false, https: null, tlsCa: null, tlsHostname: null, tlsCertFile: null, tlsKeyFile: null,
  recurse: true, dnssec: false, keepalive: false, nsid: false, cookie: DEFAULT_COOKIE_SETTING, bufsize: null, tries: DEFAULT_TRIES, trace: false,
  microseconds: false,
};

type Applied = Partial<DigLookup> | null;
interface PlusOption {
  readonly names: readonly string[];
  readonly shortest: number;
  apply(parser: DigParser, on: boolean, value: string | null, typed: string): Applied;
}

const option = (names: string, shortest: number, apply: PlusOption['apply']): PlusOption => ({ names: names.split(' '), shortest, apply });
const shows = (part: keyof DigDisplay) => (parser: DigParser, on: boolean): Applied => ({ display: { ...parser.current.display, [part]: on } });
const harmless = (): Applied => null;
const onlyWhen = (wanted: boolean) => (_parser: DigParser, on: boolean, _value: string | null, typed: string): Applied => {
  if (on !== wanted) throw notSimulated(typed);
  return null;
};
const deprecated = (text: string) => (parser: DigParser): Applied => {
  parser.warnings.push(`;; ${text}`);
  return null;
};
const needed = (value: string | null, on: boolean, typed: string): string => {
  if (value === null || !on) throw invalidOption(typed);
  return value;
};
const sectionsShown = (on: boolean): Partial<DigDisplay> => ({ comments: on, question: on, answer: on, authority: on, additional: on, stats: on });

function overHttps(typed: string, value: string | null): NonNullable<DigLookup['https']> {
  if (value !== null && !/^\/[^\s"<>\\^`{}|]*$/.test(value)) {
    throw new DigExit(EXIT_FATAL, `;; The given HTTP path "${value}" is not a valid absolute path\nInvalid option: ${typed}\n${USAGE}`);
  }
  const name = typed.replace(/^\+/, '').replace(/=.*$/s, '').toLowerCase();
  return { path: value ?? DEFAULT_DOH_PATH, method: /-g[et]*$/.test(name) ? 'GET' : 'POST', plain: name.startsWith('http-') };
}

const secured = (field: 'tlsHostname' | 'tlsCertFile' | 'tlsKeyFile', label: string) =>
  (_parser: DigParser, on: boolean, value: string | null, typed: string): Applied => {
    if (!on) return { [field]: null };
    if (value === null || value === '') throw new DigExit(EXIT_FATAL, `;; TLS ${label} is not specified\nInvalid option: ${typed}\n${USAGE}`);
    return { [field]: value, tls: true };
  };

const PLUS_OPTIONS: readonly PlusOption[] = [
  option('aaonly aaflag', 2, onlyWhen(false)),
  option('additional', 3, shows('additional')),
  option('adflag', 2, onlyWhen(true)),
  option('all', 2, (parser, on) => {
    parser.session = { ...parser.session, printsCommand: on };
    return { display: { ...parser.current.display, ...sectionsShown(on) } };
  }),
  option('answer', 2, shows('answer')),
  option('authority', 2, shows('authority')),
  option('badcookie', 2, (parser, on) => ({ cookie: { ...parser.current.cookie, retryBadCookie: on } })),
  option('besteffort', 2, harmless),
  option('bufsize', 2, (_parser, on, value, typed) => {
    if (!on) throw invalidOption(typed);
    return { bufsize: value === null ? DEFAULT_EDNS_BUFFER : plusNumber(value, MAX_WIRE_VALUE, 'buffer size') };
  }),
  option('cdflag', 2, onlyWhen(false)),
  option('class', 2, shows('recordClass')),
  option('cmd', 2, (parser, on) => {
    parser.session = { ...parser.session, printsCommand: on };
    return null;
  }),
  option('comments', 3, shows('comments')),
  option('cookie', 3, (parser, on, value) => ({ ...(on ? { edns: true } : {}), cookie: { ...parser.current.cookie, send: on, hex: value } })),
  option('crypto', 2, onlyWhen(true)),
  option('defname search', 2, (parser, on) => {
    if (!parser.current.trace) parser.session = { ...parser.session, searches: on };
    return null;
  }),
  option('dns64prefix', 4, onlyWhen(false)),
  option('dnssec', 4, (_parser, on) => ({ ...(on ? { edns: true } : {}), dnssec: on })),
  option('domain', 3, (parser, on, value, typed) => {
    parser.session = { ...parser.session, searchDomain: needed(value, on, typed) };
    return null;
  }),
  option('dscp', 2, deprecated('+dscp option is obsolete and has no effect')),
  option('edns', 4, (_parser, on, value, typed) => {
    if (on && value !== null && plusNumber(value, 255, 'edns') !== 0) throw notSimulated(typed);
    return { edns: on };
  }),
  option('ednsflags ednsopt', 5, onlyWhen(false)),
  option('ednsnegotiation', 5, harmless),
  option('expandaaaa', 4, onlyWhen(false)),
  option('expire', 4, onlyWhen(false)),
  option('fail', 2, onlyWhen(true)),
  option('fuzztime', 2, onlyWhen(false)),
  option('header-only', 2, onlyWhen(false)),
  option('https https-get https-post http-plain http-plain-get http-plain-post', 5, (parser, on, value, typed) => (
    { https: on ? overHttps(typed, value) : null, tcp: parser.current.tcp ?? on })),
  option('identify', 3, onlyWhen(false)),
  option('idnin idnout', 4, harmless),
  option('ignore', 1, (_parser, on) => ({ ignoreTruncation: on })),
  option('keepalive', 5, (_parser, on) => ({ keepalive: on })),
  option('keepopen', 5, harmless),
  option('mapped', 2, deprecated('+mapped option is deprecated')),
  option('multiline', 2, shows('multiline')),
  option('ndots', 2, (parser, on, value, typed) => {
    parser.session = { ...parser.session, ndots: plusNumber(needed(value, on, typed), MAX_WIRE_VALUE, 'ndots') };
    return null;
  }),
  option('nsid', 3, (_parser, on) => ({ ...(on ? { edns: true } : {}), nsid: on })),
  option('nssearch', 3, onlyWhen(false)),
  option('onesoa', 2, onlyWhen(false)),
  option('opcode', 2, (_parser, on, value, typed) => {
    if (on && needed(value, on, typed).toUpperCase() !== 'QUERY' && value !== '0') throw notSimulated(typed);
    return null;
  }),
  option('padding', 1, (_parser, on, value, typed) => {
    if (plusNumber(needed(value, true, typed), 512, 'padding') !== 0 && on) throw notSimulated(typed);
    return null;
  }),
  option('qid', 2, onlyWhen(false)),
  option('qr', 2, onlyWhen(false)),
  option('question', 2, shows('question')),
  option('raflag', 2, onlyWhen(false)),
  option('rdflag', 2, (_parser, on) => ({ recurse: on })),
  option('recurse', 3, (_parser, on) => ({ recurse: on })),
  option('retry retries', 3, (_parser, on, value, typed) => ({ tries: plusNumber(needed(value, on, typed), MAX_TRIES - 1, 'retries') + 1 })),
  option('rrcomments', 2, onlyWhen(false)),
  option('short', 4, (parser, on) => {
    parser.session = { ...parser.session, short: on, ...(on ? { printsCommand: false } : {}) };
    return on ? { display: { ...parser.current.display, ...sectionsShown(false), answer: true } } : null;
  }),
  option('showbadcookie', 5, (parser, on) => ({ cookie: { ...parser.current.cookie, showBadCookie: on } })),
  option('showsearch', 5, onlyWhen(false)),
  option('sigchase', 2, deprecated('+sigchase option is deprecated')),
  option('split', 2, harmless),
  option('stats', 2, shows('stats')),
  option('subnet', 2, (_parser, on, value, typed) => {
    if (!on) return null;
    needed(value, on, typed);
    throw notSimulated(typed);
  }),
  option('tcflag', 3, onlyWhen(false)),
  option('tcp', 3, (_parser, on) => ({ tcp: on })),
  option('timeout', 2, (parser, on, value, typed) => {
    parser.session = { ...parser.session, timeoutSeconds: Math.max(1, plusNumber(needed(value, on, typed), MAX_WIRE_VALUE, 'timeout')) };
    return null;
  }),
  option('tls', 3, (_parser, on) => ({ tls: on })),
  option('tls-ca', 6, (_parser, on, value) => (on ? { tlsCa: { file: value }, tls: true } : { tlsCa: null })),
  option('tls-hostname', 5, secured('tlsHostname', 'hostname')),
  option('tls-certfile', 6, secured('tlsCertFile', 'certificate file')),
  option('tls-keyfile', 5, secured('tlsKeyFile', 'private key file')),
  option('topdown', 2, deprecated('+topdown option is deprecated')),
  option('trace', 3, (parser, on) => {
    if (on) parser.session = { ...parser.session, searches: false };
    return { trace: on, recurse: !on, ...(on ? { dnssec: true } : {}) };
  }),
  option('tries', 3, (_parser, on, value, typed) => ({ tries: Math.max(1, plusNumber(needed(value, on, typed), MAX_TRIES, 'tries')) })),
  option('trusted-key', 3, deprecated('+trusted-key option is deprecated')),
  option('ttlid', 3, shows('ttl')),
  option('ttlunits', 4, (parser, on) => ({ display: { ...parser.current.display, ttl: true, ttlUnits: on } })),
  option('unexpected', 3, deprecated('+unexpected option is deprecated')),
  option('unknownformat', 3, onlyWhen(false)),
  option('vc', 1, (_parser, on) => ({ tcp: on })),
  option('yaml', 1, onlyWhen(false)),
  option('zflag', 1, onlyWhen(false)),
];

const SYNONYMS: Readonly<Record<string, string | undefined>> = { do: 'dnssec', cl: 'class', ad: 'adflag', cd: 'cdflag' };

function plusOptionNamed(word: string): PlusOption | undefined {
  const wanted = SYNONYMS[word] ?? word;
  return PLUS_OPTIONS.find(({ names, shortest }) => names.includes(wanted) || (wanted.length >= shortest && names.some((name) => name.startsWith(wanted))));
}

function reversedName(address: string): string {
  if (address.includes(':') && IPv6Address.tryParse(address) !== null) return ptrQName(address);
  return `${address.split('.').reverse().join('.')}.in-addr.arpa.`;
}

class DigParser {
  readonly warnings: string[] = [];
  session: DigSession = {
    short: false, printsCommand: true, searches: false, ndots: null, searchDomain: null, timeoutSeconds: DEFAULT_TIMEOUT_SECONDS,
    port: null, transport: null, batchFile: null,
  };
  private template: DigLookup;
  private readonly lookups: DigLookup[] = [];
  private typeStillOpen = true;

  constructor(resolver: string) { this.template = { ...FRESH_LOOKUP, server: resolver }; }

  get current(): DigLookup { return this.lookups[this.lookups.length - 1] ?? this.template; }

  private change(part: Applied): void {
    if (part === null) return;
    const changed = { ...this.current, ...part };
    if (this.lookups.length === 0) this.template = changed;
    else this.lookups[this.lookups.length - 1] = changed;
  }

  private open(part: Pick<DigLookup, 'domain'> & Partial<DigLookup>): void {
    this.lookups.push({ ...this.template, ...part, announcesServer: this.current.serverGiven });
  }

  static checkLetters(args: readonly string[]): void {
    let only: '4' | '6' | null = null;
    for (let at = 0; at < args.length; at++) {
      if (!args[at].startsWith('-')) continue;
      let word = args[at].slice(1);
      for (; word !== '' && LONE_LETTERS.includes(word[0]); word = word.slice(1)) {
        if (word[0] !== '4' && word[0] !== '6') continue;
        if (only !== null && only !== word[0]) throw digFatal('only one of -4 and -6 allowed');
        only = word[0];
      }
      if (word === '') continue;
      if (!VALUE_LETTERS.includes(word[0])) throw invalidOption(`-${word}`);
      if (word.length === 1 && ++at >= args.length) throw invalidOption(`-${word}`);
    }
  }

  read(args: readonly string[]): DigCommandLine {
    DigParser.checkLetters(args);
    for (let at = 0; at < args.length; at++) {
      const word = args[at];
      if (word.startsWith('%')) break;
      if (word.startsWith('@')) this.change({ server: word.slice(1), serverGiven: true });
      else if (word.startsWith('+')) this.plus(word);
      else if (word.startsWith('-')) at += this.dash(word.slice(1), args[at + 1]);
      else this.word(word);
    }
    if (this.lookups.length === 0 && this.session.batchFile === null) this.open({ domain: '.', qtype: 'NS' });
    return { session: this.session, lookups: this.lookups, warnings: this.warnings };
  }

  private plus(typed: string): void {
    const [, no, name, , value] = /^\+(no)?([^=]*)(=(.*))?$/is.exec(typed)!;
    const known = plusOptionNamed(name.toLowerCase());
    if (known === undefined) throw invalidOption(typed);
    this.change(known.apply(this, no === undefined, value ?? null, typed));
  }

  private word(word: string): void {
    if (this.typeStillOpen) {
      const upper = word.toUpperCase();
      if (upper.startsWith('IXFR=') || rrTypeFromName(word) !== null) {
        if (upper === 'IXFR') {
          this.warnings.push(';; Warning, ixfr requires a serial number');
          return;
        }
        if (this.current.qtype !== null) this.warnings.push(';; Warning, extra type option');
        this.change({ qtype: upper.startsWith('IXFR=') ? 'IXFR' : upper });
        return;
      }
      const qclass = rrClassFromName(word);
      if (qclass !== null) {
        if (this.current.qclass !== null) this.warnings.push(';; Warning, extra class option');
        this.change({ qclass });
        return;
      }
    }
    this.open({ domain: word });
  }

  private dash(option: string, next: string | undefined): 0 | 1 {
    let word = option;
    for (; word !== '' && LONE_LETTERS.includes(word[0]); word = word.slice(1)) {
      if (word[0] === 'h') throw new DigExit(0, '', DIG_HELP);
      if (word[0] === 'v') throw new DigExit(0, 'DiG');
      if (word[0] === 'u') this.change({ microseconds: true });
      if (word[0] === '4' || word[0] === '6') this.session = { ...this.session, transport: word[0] === '4' ? 4 : 6 };
    }
    if (word === '') return 0;
    const attached = word.length > 1;
    this.valued(word[0], attached ? word.slice(1) : next!);
    return attached ? 0 : 1;
  }

  private valued(letter: string, value: string): void {
    switch (letter) {
      case 'c': {
        if (this.current.qclass !== null) this.warnings.push(';; Warning, extra class option');
        this.typeStillOpen = false;
        const qclass = rrClassFromName(value);
        if (qclass === null) this.warnings.push(`;; Warning, ignoring invalid class ${value}`);
        else this.change({ qclass });
        return;
      }
      case 'f': this.session = { ...this.session, batchFile: value }; return;
      case 'p':
        this.session = { ...this.session, port: parsedNumber(value, MAX_WIRE_VALUE, 'port number', (complaint) => digFatal("Couldn't parse port number", complaint)) };
        return;
      case 'q': this.open({ domain: value }); return;
      case 't': {
        this.typeStillOpen = false;
        const upper = value.toUpperCase();
        if (upper === 'IXFR' || (!upper.startsWith('IXFR=') && rrTypeFromName(value) === null)) {
          this.warnings.push(`;; Warning, ignoring invalid type ${value}`);
          return;
        }
        if (this.current.qtype !== null) this.warnings.push(';; Warning, extra type option');
        this.change({ qtype: upper.startsWith('IXFR=') ? 'IXFR' : upper });
        return;
      }
      case 'x': this.open({ domain: reversedName(value), qtype: this.template.qtype ?? 'PTR', qclass: this.template.qclass ?? DnsClass.IN }); return;
      default: throw notSimulated(`-${letter}`);
    }
  }
}

export const parseDigCommandLine = (args: readonly string[], resolver: string): DigCommandLine => new DigParser(resolver).read(args);

export function usesStream(lookup: DigLookup): boolean {
  const type = lookup.qtype === null ? null : rrTypeFromName(lookup.qtype);
  return lookup.tcp ?? (type === RRType.AXFR || type === RRType.IXFR || type === RRType.ANY);
}
