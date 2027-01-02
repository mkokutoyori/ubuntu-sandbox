import { getoptDiagnostic, shortOptions } from '@/network/devices/linux/commands/Getopt';
import type { OpenConnectBuild } from './OpenConnectTexts';

export const PROGRESS = { error: 0, info: 1, debug: 2, trace: 3 } as const;

export interface AcceptedFingerprint { readonly host?: string; readonly fingerprint: string }

export interface OpenConnectSettings {
  host: string;
  port: number;
  path: string;
  user: string | null;
  asksPassword: boolean;
  passwordOnStdin: boolean;
  interactive: boolean;
  authGroup: string | null;
  readonly formEntries: { readonly form: string; readonly option: string; readonly value: string }[];
  certificate: string | null;
  key: string | null;
  keyPassphrase: string | null;
  expiryWarningDays: number;
  readonly fingerprints: AcceptedFingerprint[];
  trustsSystem: boolean;
  caFile: string | null;
  resolved: { readonly host: string; readonly address: string } | null;
  cookie: string | null;
  cookieOnStdin: boolean;
  cookieMode: 'connect' | 'only' | 'print' | 'details';
  background: boolean;
  pidFile: string | null;
  syslog: boolean;
  timestamps: boolean;
  verbosity: number;
  dumpsHttp: boolean;
  interfaceName: string | null;
  baseMtu: number;
  mtu: number;
  ipv6: boolean;
  forcedDpd: number;
  datagrams: boolean;
  dtlsCiphers: string | null;
  dtls12Ciphers: string | null;
  dtlsLocalPort: number;
  reconnectSeconds: number;
  userAgent: string;
  version: string;
  localHostname: string;
  platform: string;
  readonly script: string;
}

export type OpenConnectLine =
  | { readonly kind: 'run'; readonly settings: OpenConnectSettings; readonly notices: readonly string[] }
  | { readonly kind: 'version' }
  | { readonly kind: 'refused'; readonly complaint: string | null; readonly usage: boolean };

const PLATFORMS = ['linux', 'linux-64', 'win', 'mac-intel', 'android', 'apple-ios'];
const KEEPALIVE_NOTICE = 'Disabling all HTTP connection re-use due to --no-http-keepalive option.\nIf this helps, please report to <openconnect-devel@lists.infradead.org>.';
const NO_CERT_CHECK = "The --no-cert-check option was insecure and has been removed.\nFix your server's certificate or use --servercert to trust it.";
const BAD_ENTRY = 'Form field invalid. Use --form-entry=FORM_ID:OPT_NAME=VALUE';

const defaults = ({ version, platform, script }: OpenConnectBuild): OpenConnectSettings => ({
  host: '', port: 443, path: '', user: null, asksPassword: true, passwordOnStdin: false, interactive: true, authGroup: null, formEntries: [], certificate: null, key: null, keyPassphrase: null, expiryWarningDays: 60,
  fingerprints: [], trustsSystem: true, caFile: null, resolved: null, cookie: null, cookieOnStdin: false, cookieMode: 'connect', background: false, pidFile: null, syslog: false,
  timestamps: false, verbosity: PROGRESS.info, dumpsHttp: false, interfaceName: null, baseMtu: 0, mtu: 0, ipv6: true, forcedDpd: 0, datagrams: true, dtlsCiphers: null, dtls12Ciphers: null, dtlsLocalPort: 0, reconnectSeconds: 300,
  userAgent: `Open AnyConnect VPN Agent ${version}`, version, localHostname: 'localhost', platform, script,
});

type Apply = (settings: OpenConnectSettings, value: string, notices: string[]) => string | void;

export function applyUrl(settings: OpenConnectSettings, url: string): string | void {
  const parts = /^(?:(\w+):\/\/)?([^/:]+)(?::(\d+))?(?:\/(.*))?$/.exec(url);
  if (parts === null) return `Failed to parse server URL '${url}'`;
  if (parts[1] !== undefined && parts[1] !== 'https') return 'Only https:// permitted for server URL';
  settings.host = parts[2];
  settings.port = Number(parts[3] ?? 443);
  if (parts[4]) settings.path = parts[4];
}

const SUPPORTED: Readonly<Record<string, Apply>> = {
  b: (s) => { s.background = true; }, 'pid-file': (s, v) => { s.pidFile = v; }, l: (s) => { s.syslog = true; },
  c: (s, v) => { s.certificate = v; }, k: (s, v) => { s.key = v; }, p: (s, v) => { s.keyPassphrase = v; }, e: (s, v) => { s.expiryWarningDays = Number.parseInt(v, 10) || 0; }, C: (s, v) => { s.cookie = v; }, 'cookie-on-stdin': (s) => { s.cookieOnStdin = true; },
  D: () => undefined, compression: (_s, v) => (['none', 'off', 'all', 'stateless'].includes(v) ? undefined : `Invalid compression mode '${v}'`),
  g: (s, v) => { s.path = v; }, i: (s, v) => { s.interfaceName = v; }, m: (s, v) => { s.mtu = tunnelMtu(v, s); }, 'base-mtu': (s, v) => { s.baseMtu = Math.max(576, Number.parseInt(v, 10) || 0); },
  s: (s, v) => (v === s.script ? undefined : `openconnect: --script=${v}: only ${s.script} is available here`),
  timestamp: (s) => { s.timestamps = true; }, u: (s, v) => { s.user = v; }, v: (s) => { s.verbosity++; }, q: (s) => { s.verbosity = PROGRESS.error; },
  cafile: (s, v) => { s.caFile = v; }, 'no-system-trust': (s) => { s.trustsSystem = false; }, 'no-dtls': (s) => { s.datagrams = false; }, 'dtls-ciphers': (s, v) => { s.dtlsCiphers = v; }, 'dtls12-ciphers': (s, v) => { s.dtls12Ciphers = v; },
  'dtls-local-port': (s, v) => { s.dtlsLocalPort = Number.parseInt(v, 10) || 0; }, 'no-proxy': () => undefined,
  authenticate: (s) => { s.cookieMode = 'details'; }, cookieonly: (s) => { s.cookieMode = 'only'; }, printcookie: (s) => { s.cookieMode = 'print'; },
  'passwd-on-stdin': (s) => { s.passwordOnStdin = true; }, 'no-passwd': (s) => { s.asksPassword = false; }, 'non-inter': (s) => { s.interactive = false; },
  'reconnect-timeout': (s, v) => { s.reconnectSeconds = Number.parseInt(v, 10) || 0; }, authgroup: (s, v) => { s.authGroup = v; },
  servercert: (s, v) => { s.fingerprints.push({ fingerprint: v }); },
  resolve: (s, v) => {
    const at = v.indexOf(':');
    if (at < 0) return `Missing colon in resolve option`;
    s.resolved = { host: v.slice(0, at), address: v.slice(at + 1) };
  },
  useragent: (s, v) => { s.userAgent = v; }, 'version-string': (s, v) => { s.version = v; }, 'local-hostname': (s, v) => { s.localHostname = v; },
  'disable-ipv6': (s) => { s.ipv6 = false; }, 'no-http-keepalive': (_s, _v, notices) => { notices.push(KEEPALIVE_NOTICE); }, 'no-cert-check': () => NO_CERT_CHECK,
  'force-dpd': (s, v) => { s.forcedDpd = Number.parseInt(v, 10) || 0; },
  os: (s, v) => { if (!PLATFORMS.includes(v)) return `Invalid OS identity "${v}"\nAllowed values: ${PLATFORMS.join(', ')}`; s.platform = v; },
  'dump-http-traffic': (s) => { s.dumpsHttp = true; s.verbosity = Math.max(s.verbosity, PROGRESS.debug); },
  protocol: (_s, v) => (v === 'anyconnect' ? undefined : `Unknown VPN protocol '${v}'`),
  F: (s, v) => {
    const entry = /^([^:=]+):([^=]+)=(.*)$/.exec(v);
    if (entry === null) return BAD_ENTRY;
    s.formEntries.push({ form: entry[1], option: entry[2], value: entry[3] });
  },
  server: (s, v) => applyUrl(s, v),
};

function tunnelMtu(typed: string, settings: OpenConnectSettings): number {
  const wanted = Number.parseInt(typed, 10) || 0;
  return wanted < 576 ? settings.mtu || 576 : wanted;
}

export function readOptions(args: readonly string[], readFile: (path: string) => string | null, build: OpenConnectBuild): OpenConnectLine {
  const settings = defaults(build);
  const notices: string[] = [];
  const operands: string[] = [];
  const queue = [...args];
  const refused = (complaint: string | null, usage = false): OpenConnectLine => ({ kind: 'refused', complaint, usage });
  for (const word of shortOptions(queue, build.shortOptions, build.longOptions)) {
    if (word.kind === 'operand') { operands.push(word.value); continue; }
    if (word.kind !== 'option') return refused(getoptDiagnostic('openconnect', word), true);
    if (word.letter === 'V') return { kind: 'version' };
    if (word.letter === 'h') return refused(null, true);
    if (word.letter === 'config') {
      const content = readFile(word.argument ?? '');
      if (content === null) return refused(`Failed to open config file '${word.argument}': No such file or directory`);
      const problem = readConfiguration(content, settings, notices, build);
      if (problem !== undefined) return refused(problem);
      continue;
    }
    const problem = applyOption(word.letter, word.long ?? word.letter, word.argument ?? '', settings, notices);
    if (problem !== undefined) return refused(problem);
  }
  const wanted = settings.host === '' ? 1 : 0;
  if (operands.length > wanted) return refused('Too many arguments on command line', true);
  if (operands.length < wanted) return refused('No server specified', true);
  const problem = wanted === 1 ? applyUrl(settings, operands[0]) : undefined;
  return typeof problem === 'string' ? refused(problem) : { kind: 'run', settings, notices };
}

function applyOption(letter: string, shown: string, value: string, settings: OpenConnectSettings, notices: string[]): string | undefined {
  const apply = SUPPORTED[letter];
  if (apply === undefined) return `openconnect: option '--${shown}' is not available in this simulation`;
  const problem = apply(settings, value, notices);
  return typeof problem === 'string' ? problem : undefined;
}

function readConfiguration(content: string, settings: OpenConnectSettings, notices: string[], { longOptions }: OpenConnectBuild): string | undefined {
  for (const [at, raw] of content.split('\n').entries()) {
    const line = raw.trim();
    if (line === '' || line.startsWith('#')) continue;
    const [, name, value] = /^([\w-]+)\s*=?\s*(.*)$/.exec(line) ?? [];
    const option = longOptions.find((each) => each.name === name);
    if (option === undefined) return `Unrecognised option at line ${at + 1}: '${name ?? line}'`;
    if (option.takesArgument && value === '') return `Option '${name}' requires an argument at line ${at + 1}`;
    if (!option.takesArgument && value !== '') return `Option '${name}' does not take an argument at line ${at + 1}`;
    const problem = applyOption(option.letter, option.name, value, settings, notices);
    if (problem !== undefined) return problem;
  }
  return undefined;
}
