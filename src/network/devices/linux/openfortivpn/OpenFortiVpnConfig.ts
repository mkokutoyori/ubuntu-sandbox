import type { OpenFortiVpnLog } from './OpenFortiVpnLog';
import { OPENFORTIVPN_CONFIG_PATH } from './OpenFortiVpnPackageFiles';

export type MinimumTls = '1.0' | '1.1' | '1.2' | '1.3';

export interface VpnConfig {
  host: string;
  port: number;
  username: string;
  password: string | null;
  otp: string;
  otpDelay: number;
  noFtmPush: boolean;
  realm: string;
  bindInterface: string;
  setRoutes: boolean;
  setDns: boolean;
  halfInternetRoutes: boolean;
  persistent: number;
  usePeerDns: boolean;
  pppdLog: string | null;
  pppdPlugin: string | null;
  pppdIpParam: string | null;
  pppdInterface: string | null;
  pppdCall: string | null;
  caFile: string | null;
  userCertificate: string | null;
  userKey: string | null;
  pemPassphrase: string | null;
  insecureSsl: boolean;
  minimumTls: MinimumTls;
  cipherList: string | null;
  securityLevelOne: boolean;
  trustedCertificates: string[];
  useSyslog: boolean;
  userAgent: string;
}

const DEFAULTS: VpnConfig = {
  host: '', port: 443, username: '', password: null, otp: '', otpDelay: 0, noFtmPush: false, realm: '', bindInterface: '',
  setRoutes: true, setDns: true, halfInternetRoutes: false, persistent: 0, usePeerDns: false,
  pppdLog: null, pppdPlugin: null, pppdIpParam: null, pppdInterface: null, pppdCall: null,
  caFile: null, userCertificate: null, userKey: null, pemPassphrase: null, insecureSsl: false, minimumTls: '1.2', cipherList: null,
  securityLevelOne: false, trustedCertificates: [], useSyslog: false, userAgent: 'Mozilla/5.0 SV1',
};

const SHA256_HEX_LENGTH = 64;
const UINT_MAX = 0xffffffff;

type Reading = 'applied' | 'invalid';
type Apply = (config: Partial<VpnConfig>, value: string) => Reading;

function readBoolean(text: string): boolean | null {
  if (text.toLowerCase() === 'true') return true;
  if (text.toLowerCase() === 'false') return false;
  const value = /^[0-9]/.test(text) ? Number.parseInt(text, 10) : Number.NaN;
  return value === 0 ? false : value === 1 ? true : null;
}

function readCount(text: string): number | null {
  const value = Number.parseInt(text, 10);
  return Number.isNaN(value) ? 0 : value < 0 || value > UINT_MAX ? null : value;
}

function store<Key extends keyof VpnConfig>(key: Key, read: (value: string) => VpnConfig[Key] | null): Apply {
  return (config, value) => {
    const parsed = read(value);
    if (parsed === null) return 'invalid';
    config[key] = parsed;
    return 'applied';
  };
}

const text = (value: string): string => value;
const minimumTls = (value: string): MinimumTls | null => (/^1\.[0-3]$/.test(value) ? value as MinimumTls : null);
const trustedCertificate: Apply = (config, value) => {
  config.trustedCertificates = [...(config.trustedCertificates ?? []), value];
  return 'applied';
};

const SETTINGS: Readonly<Record<string, Apply>> = {
  username: store('username', text), password: store('password', text), otp: store('otp', text),
  'otp-prompt': () => 'applied', 'otp-delay': store('otpDelay', readCount), 'no-ftm-push': store('noFtmPush', readBoolean),
  realm: store('realm', text),
  'set-routes': store('setRoutes', readBoolean), 'set-dns': store('setDns', readBoolean),
  'half-internet-routes': store('halfInternetRoutes', readBoolean), persistent: store('persistent', readCount),
  'pppd-use-peerdns': store('usePeerDns', readBoolean), 'pppd-log': store('pppdLog', text), 'pppd-plugin': store('pppdPlugin', text),
  'pppd-ipparam': store('pppdIpParam', text), 'pppd-ifname': store('pppdInterface', text), 'pppd-call': store('pppdCall', text),
  'ca-file': store('caFile', text), 'user-cert': store('userCertificate', text), 'user-key': store('userKey', text),
  'pem-passphrase': store('pemPassphrase', text), 'trusted-cert': trustedCertificate, 'cipher-list': store('cipherList', text),
  'min-tls': store('minimumTls', minimumTls),
};

const FILE_ONLY: Readonly<Record<string, Apply>> = {
  host: store('host', text), 'use-syslog': store('useSyslog', readBoolean), 'insecure-ssl': store('insecureSsl', readBoolean),
  'seclevel-1': store('securityLevelOne', readBoolean), 'user-agent': store('userAgent', text),
  hostcheck: () => 'applied', 'check-virtual-desktop': () => 'applied', pinentry: () => 'applied',
};
const VALUE_WARNED_IN_FILE = new Set(['otp-delay', 'persistent']);
const IGNORED_IN_FILE = new Set(['ppp-system', 'use-resolvconf']);

const COMMAND_LINE_ONLY: Readonly<Record<string, Apply>> = { ifname: store('bindInterface', text), pinentry: () => 'applied', plugin: store('pppdPlugin', text) };

const FLAGS: Readonly<Record<string, Partial<VpnConfig>>> = {
  'no-ftm-push': { noFtmPush: true }, 'no-routes': { setRoutes: false }, 'no-dns': { setDns: false }, 'use-syslog': { useSyslog: true },
  'insecure-ssl': { insecureSsl: true }, 'seclevel-1': { securityLevelOne: true }, 'pppd-no-peerdns': { usePeerDns: false },
};

const SHORT_WITH_VALUE: Readonly<Record<string, string>> = { c: 'config', u: 'username', p: 'password', o: 'otp' };
const LONG_WITH_VALUE = [...Object.keys(SETTINGS).filter((name) => name !== 'no-ftm-push'), ...Object.keys(COMMAND_LINE_ONLY), 'config'];
const LONG_NAMES = [...LONG_WITH_VALUE, ...Object.keys(FLAGS), 'help', 'version'];

export type CommandLine =
  | { readonly kind: 'help' | 'version' }
  | { readonly kind: 'usage'; readonly complaint: string | null }
  | { readonly kind: 'run'; readonly options: Partial<VpnConfig>; readonly configFile: string; readonly gateway: string | null };

function longNamed(typed: string): string | 'ambiguous' | null {
  if (LONG_NAMES.includes(typed)) return typed;
  const candidates = LONG_NAMES.filter((name) => name.startsWith(typed));
  return candidates.length === 1 ? candidates[0] : candidates.length === 0 ? null : 'ambiguous';
}

export function parseCommandLine(program: string, args: readonly string[], log: OpenFortiVpnLog): CommandLine {
  const options: Partial<VpnConfig> = {};
  const operands: string[] = [];
  let configFile = OPENFORTIVPN_CONFIG_PATH;
  const usage = (complaint: string | null): CommandLine => ({ kind: 'usage', complaint: complaint === null ? null : `${program}: ${complaint}` });
  const apply = (name: string, value: string): void => {
    if (name === 'config') { configFile = value; return; }
    if ((SETTINGS[name] ?? COMMAND_LINE_ONLY[name])(options, value) === 'invalid') log.warn(`Bad ${name} option: "${value}"`);
  };
  for (let at = 0; at < args.length; at++) {
    const word = args[at];
    if (word === '--') { operands.push(...args.slice(at + 1)); break; }
    if (word.startsWith('--')) {
      const equals = word.indexOf('=');
      const typed = word.slice(2, equals < 0 ? undefined : equals);
      const name = longNamed(typed);
      if (name === null) return usage(`unrecognized option '--${typed}'`);
      if (name === 'ambiguous') {
        return usage(`option '--${typed}' is ambiguous; possibilities:${LONG_NAMES.filter((known) => known.startsWith(typed)).map((known) => ` '--${known}'`).join('')}`);
      }
      if (!LONG_WITH_VALUE.includes(name)) {
        if (equals >= 0) return usage(`option '--${name}' doesn't allow an argument`);
        if (name === 'help' || name === 'version') return { kind: name };
        Object.assign(options, FLAGS[name]);
        continue;
      }
      const value = equals >= 0 ? word.slice(equals + 1) : args[++at];
      if (value === undefined) return usage(`option '--${name}' requires an argument`);
      apply(name, value);
      continue;
    }
    if (!word.startsWith('-') || word === '-') { operands.push(word); continue; }
    for (let position = 1; position < word.length; position++) {
      const letter = word[position];
      if (letter === 'h') return { kind: 'help' };
      if (letter === 'v') { log.louder(); continue; }
      if (letter === 'q') { log.quieter(); continue; }
      const name = SHORT_WITH_VALUE[letter];
      if (name === undefined) return usage(`invalid option -- '${letter}'`);
      const value = position + 1 < word.length ? word.slice(position + 1) : args[++at];
      if (value === undefined) return usage(`option requires an argument -- '${letter}'`);
      apply(name, value);
      break;
    }
  }
  return operands.length > 1 ? usage(null) : { kind: 'run', options, configFile, gateway: operands[0] ?? null };
}

export type ConfigFileOutcome = { readonly problem: string | null; readonly settings: Partial<VpnConfig> };

export function readConfigFile(content: string | null, log: OpenFortiVpnLog): ConfigFileOutcome {
  const settings: Partial<VpnConfig> = {};
  if (content === null) return { problem: 'No such file or directory', settings };
  if (content === '') return { problem: 'Empty file', settings };
  for (const line of content.split('\n').filter((candidate) => candidate !== '' && !candidate.startsWith('#'))) {
    const equals = line.indexOf('=');
    if (equals < 0) { log.warn(`Bad line in configuration file: "${line}".`); continue; }
    const key = line.slice(0, equals).trim();
    const value = line.slice(equals + 1).trim();
    if (IGNORED_IN_FILE.has(key)) { log.warn(`Ignoring option "${key}".`); continue; }
    if (key === 'port') {
      const port = Number.parseInt(value, 10) || 0;
      if (port <= 0 || port > 65535) log.warn(`Bad port in configuration file: "${port}".`);
      else settings.port = port;
      continue;
    }
    if (key === 'trusted-cert' && value.length !== SHA256_HEX_LENGTH) {
      log.warn(`Bad certificate sha256 digest in configuration file: "${value}".`);
      continue;
    }
    const apply = SETTINGS[key] ?? FILE_ONLY[key];
    if (apply === undefined) {
      log.warn(`Bad key in configuration file: "${key}".`);
      return { problem: 'unknown', settings };
    }
    if (apply(settings, value) === 'invalid') {
      log.warn(`Bad ${VALUE_WARNED_IN_FILE.has(key) ? 'value for ' : ''}${key} in configuration file: "${value}".`);
    }
  }
  return { problem: null, settings };
}

export function mergeConfig(fromFile: Partial<VpnConfig>, fromCommandLine: Partial<VpnConfig>): VpnConfig {
  return {
    ...DEFAULTS, ...fromFile, ...fromCommandLine,
    trustedCertificates: fromCommandLine.trustedCertificates ?? fromFile.trustedCertificates ?? [],
  };
}
