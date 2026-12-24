import { rrTypeFromName } from '@/network/dns/compat/DnsWireCompat';
import type { ResolutionProtocol } from '../../../net/ResolvedService';
import { parseBoolean } from '../../../systemd/ConfigFiles';
import type { SystemdPalette } from '../../../systemd/SystemdColors';
import { getoptDiagnostic, shortOptions, type LongOption } from '../../Getopt';
import { compatHelp, DNS_CLASS_NAMES, DNS_TYPE_NAMES, namesHelp, nativeHelp, PROTOCOL_NAMES } from './ResolvectlHelp';

export type RawDump = 'payload' | 'packet';

export interface ResolvectlSettings {
  family: 4 | 6 | null;
  link: string | null;
  type: number | null;
  typeName: string;
  anyClass: boolean;
  legend: boolean;
  protocols: Set<ResolutionProtocol>;
  cname: boolean;
  search: boolean;
  validate: boolean;
  synthesize: boolean;
  cache: boolean;
  zone: boolean;
  trustAnchor: boolean;
  network: boolean;
  serviceAddress: boolean;
  serviceTxt: boolean;
  raw: RawDump | null;
}

export type ResolvectlInvocation =
  | { readonly kind: 'print'; readonly text: string }
  | { readonly kind: 'version' }
  | { readonly kind: 'fail'; readonly message: string }
  | { readonly kind: 'run'; readonly settings: ResolvectlSettings; readonly calls: readonly (readonly string[])[] };

export interface ArgumentHost {
  readonly program: string;
  readonly palette: SystemdPalette;
  readonly onTerminal: boolean;
  linkExists(name: string): boolean;
}

const GENERIC_TYPE = /^TYPE(\d{1,5})$/i;
const MAX_TYPE = 65535;
const SERVICE_FAMILIES: ReadonlySet<string> = new Set(['tcp', 'udp', 'sctp']);
const SHORT_OPTIONS = 'h46i:t:c:p:';
const LINK_REQUIRED = '--set-dns=, --set-domain=, --set-llmnr=, --set-mdns=, --set-dnsovertls=, --set-dnssec=, --set-nta= and --revert require --interface=.';

const flag = (name: string, letter = ''): LongOption => ({ name, letter, takesArgument: false });
const valued = (name: string, letter = ''): LongOption => ({ name, letter, takesArgument: true });
const optional = (name: string): LongOption => ({ name, letter: '', takesArgument: false, optionalArgument: true });

const SHARED_OPTIONS: readonly LongOption[] = [
  flag('help', 'h'), flag('version'), valued('type', 't'), valued('class', 'c'), valued('legend'), valued('interface', 'i'), valued('protocol', 'p'),
  valued('cname'), valued('service-address'), valued('service-txt'), optional('raw'), valued('search'), flag('no-pager'),
];
const NATIVE_OPTIONS: readonly LongOption[] = [
  ...SHARED_OPTIONS, valued('validate'), valued('synthesize'), valued('cache'), valued('zone'), valued('trust-anchor'), valued('network'),
];
const COMPAT_OPTIONS: readonly LongOption[] = [
  ...SHARED_OPTIONS, flag('service'), flag('openpgp'), optional('tlsa'), flag('statistics'), flag('reset-statistics'), flag('status'), flag('flush-caches'),
  flag('reset-server-features'), valued('set-dns'), valued('set-domain'), valued('set-llmnr'), valued('set-mdns'), valued('set-dnsovertls'),
  valued('set-dnssec'), valued('set-nta'), flag('revert'),
];
const BOOLEAN_SETTINGS = {
  legend: 'legend', cname: 'cname', search: 'search', validate: 'validate', synthesize: 'synthesize', cache: 'cache', zone: 'zone',
  'trust-anchor': 'trustAnchor', network: 'network', 'service-address': 'serviceAddress', 'service-txt': 'serviceTxt',
} as const;
const LONG_NAME_OF: Readonly<Record<string, string>> = { h: 'help', t: 'type', c: 'class', i: 'interface', p: 'protocol' };
const PLAIN_COMPAT_MODES: Readonly<Record<string, string>> = {
  service: 'service', openpgp: 'openpgp', statistics: 'statistics', 'reset-statistics': 'reset-statistics', status: 'status', 'flush-caches': 'flush-caches',
  'reset-server-features': 'reset-server-features', revert: 'revert',
};
const VERBS_WITHOUT_OPERANDS: ReadonlySet<string> = new Set(['statistics', 'reset-statistics', 'flush-caches', 'reset-server-features']);
const LINK_SETTERS = ['dns', 'domain', 'nta', 'llmnr', 'mdns', 'dnsovertls', 'dnssec'] as const;
const LIST_SETTERS: ReadonlySet<string> = new Set(['dns', 'domain', 'nta']);

function typeNumber(text: string): number | null {
  const generic = GENERIC_TYPE.exec(text);
  if (generic !== null) return Number(generic[1]) <= MAX_TYPE ? Number(generic[1]) : null;
  return DNS_TYPE_NAMES.includes(text.toUpperCase()) ? rrTypeFromName(text.replace(/-/g, '_')) ?? rrTypeFromName(text) : null;
}

interface Reading {
  readonly settings: ResolvectlSettings;
  readonly operands: string[];
  readonly setters: Map<string, string[]>;
  mode: string;
  tlsaFamily: string | null;
}

function readShared(name: string, value: string | undefined, reading: Reading, host: ArgumentHost): ResolvectlInvocation | null {
  const { settings } = reading;
  const fail = (message: string): ResolvectlInvocation => ({ kind: 'fail', message });
  if (name in BOOLEAN_SETTINGS) {
    const parsed = parseBoolean(value ?? '');
    if (parsed === null) return fail(`Failed to parse boolean argument to --${name}=: ${value}.`);
    settings[BOOLEAN_SETTINGS[name as keyof typeof BOOLEAN_SETTINGS]] = parsed;
    return null;
  }
  switch (name) {
    case 'version': return { kind: 'version' };
    case '4': settings.family = 4; return null;
    case '6': settings.family = 6; return null;
    case 'interface':
      if (!host.linkExists(value!)) return fail(`Failed to resolve interface "${value}": No such device`);
      if (settings.link !== null && settings.link !== value) return fail('Specified multiple different interfaces. Refusing.');
      settings.link = value!;
      return null;
    case 'type': {
      if (value === 'help') return { kind: 'print', text: namesHelp('Known DNS RR types:', DNS_TYPE_NAMES, settings.legend) };
      const type = typeNumber(value!);
      if (type === null) return fail(`Failed to parse RR record type ${value}: Invalid argument`);
      settings.type = type;
      settings.typeName = `TYPE${type}`;
      return null;
    }
    case 'class':
      if (value === 'help') return { kind: 'print', text: namesHelp('Known DNS RR classes:', DNS_CLASS_NAMES, settings.legend) };
      if (!DNS_CLASS_NAMES.includes(value!.toUpperCase())) return fail(`Failed to parse RR record class ${value}: Invalid argument`);
      settings.anyClass = value!.toUpperCase() === 'ANY';
      return null;
    case 'protocol':
      if (value === 'help') return { kind: 'print', text: namesHelp('Known protocol types:', PROTOCOL_NAMES, settings.legend) };
      if (!PROTOCOL_NAMES.includes(value!)) return fail(`Unknown protocol specifier: ${value}`);
      settings.protocols.add(value!.split('-')[0] as ResolutionProtocol);
      return null;
    case 'raw':
      if (host.onTerminal) return fail('Refusing to write binary data to tty.');
      if (value !== undefined && value !== 'payload' && value !== 'packet') return fail(`Unknown --raw specifier "${value}".`);
      settings.raw = value === 'packet' ? 'packet' : 'payload';
      settings.legend = false;
      return null;
    default:
      return null;
  }
}

function readCompat(name: string, value: string | undefined, reading: Reading): string | null {
  if (name in PLAIN_COMPAT_MODES) reading.mode = PLAIN_COMPAT_MODES[name];
  else if (name === 'tlsa') {
    if (value !== undefined && !SERVICE_FAMILIES.has(value)) return `Unknown service family "${value}".`;
    reading.mode = 'tlsa';
    reading.tlsaFamily = value ?? null;
  } else if (name.startsWith('set-')) {
    const setter = name.slice('set-'.length);
    reading.setters.set(setter, LIST_SETTERS.has(setter) ? [...(reading.setters.get(setter) ?? []), value!] : [value!]);
    reading.mode = 'set-link';
  }
  return null;
}

function compatCalls(reading: Reading): readonly (readonly string[])[] {
  const link = reading.settings.link;
  if (reading.mode === 'set-link') return LINK_SETTERS.flatMap((setter) => (reading.setters.has(setter) ? [[setter, link!, ...reading.setters.get(setter)!]] : []));
  if (reading.mode === 'revert') return [['revert', link!]];
  if (reading.mode === 'tlsa') return [['tlsa', ...(reading.tlsaFamily === null ? [] : [reading.tlsaFamily]), ...reading.operands]];
  return [[reading.mode, ...(VERBS_WITHOUT_OPERANDS.has(reading.mode) ? [] : reading.operands)]];
}

export function readResolvectlArguments(args: readonly string[], host: ArgumentHost): ResolvectlInvocation {
  const compat = host.program === 'systemd-resolve';
  const reading: Reading = {
    settings: {
      family: null, link: null, type: null, typeName: 'A', anyClass: false, legend: true, protocols: new Set(), cname: true, search: true, validate: true,
      synthesize: true, cache: true, zone: true, trustAnchor: true, network: true, serviceAddress: true, serviceTxt: true, raw: null,
    },
    operands: [], setters: new Map(), mode: 'query', tlsaFamily: null,
  };
  let classGiven = false;
  for (const token of shortOptions(args, SHORT_OPTIONS, compat ? COMPAT_OPTIONS : NATIVE_OPTIONS)) {
    if (token.kind === 'operand') {
      reading.operands.push(token.value);
      continue;
    }
    if (token.kind !== 'option') return { kind: 'fail', message: getoptDiagnostic(host.program, token) };
    const name = token.long ?? LONG_NAME_OF[token.letter] ?? token.letter;
    if (name === 'help') return { kind: 'print', text: (compat ? compatHelp : nativeHelp)(host.program, host.palette) };
    if (name === 'class') classGiven = true;
    const stopped = readShared(name, token.argument, reading, host);
    if (stopped !== null) return stopped;
    const refused = compat ? readCompat(name, token.argument, reading) : null;
    if (refused !== null) return { kind: 'fail', message: refused };
  }
  const { settings } = reading;
  if (settings.type === null && classGiven) return { kind: 'fail', message: '--class= may only be used in conjunction with --type=.' };
  if (!compat) return { kind: 'run', settings, calls: [reading.operands] };
  if (settings.type !== null && reading.mode === 'service') return { kind: 'fail', message: '--service and --type= may not be combined.' };
  if ((reading.mode === 'set-link' || reading.mode === 'revert') && settings.link === null) return { kind: 'fail', message: LINK_REQUIRED };
  return { kind: 'run', settings, calls: compatCalls(reading) };
}
