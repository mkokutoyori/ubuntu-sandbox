import { FREERDP_OPTIONS, type FreeRdpOption, type FreeRdpReport } from './FreeRdpOptions';

const COMMAND_LINE_ERROR = -1000;
const COMMAND_LINE_ERROR_NO_KEYWORD = -1001;
const COMMAND_LINE_ERROR_UNEXPECTED_VALUE = -1002;
const COMMAND_LINE_ERROR_MISSING_VALUE = -1003;

const HIGHEST_PORT = 65535;
const DEFAULT_PORT = 3389;
const DEFAULT_COLOR_DEPTH = 16;

export interface FreeRdpSettings {
  host: string | null;
  port: number;
  username: string | null;
  domain: string | null;
  password: string | null;
  nla: boolean;
  tls: boolean;
  rdp: boolean;
  authenticationOnly: boolean;
  credentialsFromStdin: boolean;
  promptBeforeConnection: boolean;
  ignoreCertificate: boolean;
  denyCertificate: boolean;
  acceptOnFirstUse: boolean;
  certificateName: string | null;
  acceptedFingerprints: string[];
  colorDepth: number;
  connectionFile: string | null;
}

export type FreeRdpCommandLine =
  | { readonly kind: 'settings'; readonly settings: FreeRdpSettings; readonly unknownSecurity?: string }
  | { readonly kind: 'report'; readonly report: FreeRdpReport; readonly argument: string }
  | { readonly kind: 'error'; readonly status: number; readonly message: string | null };

interface GivenOption {
  readonly option: FreeRdpOption;
  readonly value: string | null;
  readonly enabled: boolean;
}

type ParsedOptions =
  | { readonly kind: 'given'; readonly given: ReadonlyMap<string, GivenOption>; readonly connectionFile: string | null }
  | Exclude<FreeRdpCommandLine, { kind: 'settings' }>;

type Syntax = 'windows' | 'posix';

const failure = (status: number, message: string | null = null): FreeRdpCommandLine & { kind: 'error' } => ({ kind: 'error', status, message });

function keywordOf(argument: string, syntax: Syntax): string | null {
  if (syntax === 'windows') return /^[/+-]/.test(argument) ? argument.slice(1) : null;
  if (argument.length > 2 && argument.startsWith('--')) return argument.slice(2);
  return argument.startsWith('-') ? argument.slice(1) : null;
}

function parseOptions(args: readonly string[], syntax: Syntax, ignoreUnknown: boolean): ParsedOptions {
  const given = new Map<string, GivenOption>();
  let connectionFile: string | null = null;
  if (args.length === 0 && !ignoreUnknown) return { kind: 'report', report: 'help', argument: '' };
  for (let index = 0; index < args.length; index++) {
    const argument = args[index];
    const position = index + 1;
    if (index === 0 && /.\.rdp$/i.test(argument)) {
      connectionFile = argument;
      continue;
    }
    const typed = keywordOf(argument, syntax);
    if (typed === null) return failure(COMMAND_LINE_ERROR, `Failed at index ${position} [${argument}]: Invalid sigil`);
    if (typed === '') {
      if (ignoreUnknown) continue;
      return failure(COMMAND_LINE_ERROR_NO_KEYWORD);
    }
    let keyword = typed;
    let enabled = syntax === 'windows' ? !argument.startsWith('-') : true;
    let value: string | null = null;
    if (syntax === 'windows') {
      const colon = typed.indexOf(':');
      if (colon >= 0) {
        keyword = typed.slice(0, colon);
        value = typed.slice(colon + 1);
      }
    } else {
      const toggled = /^(enable|disable)-(.*)$/.exec(typed);
      if (toggled !== null) {
        enabled = toggled[1] === 'enable';
        keyword = toggled[2];
      }
    }
    const option = FREERDP_OPTIONS.find((candidate) => candidate.name === keyword || candidate.alias === keyword);
    if (option === undefined) {
      if (ignoreUnknown) continue;
      return failure(COMMAND_LINE_ERROR_NO_KEYWORD, `Failed at index ${position} [${argument}]: Unexpected keyword`);
    }
    const takesValue = option.kinds.includes('required') || option.kinds.includes('optional');
    if (syntax === 'posix' && takesValue && index + 1 < args.length) {
      if (!args[index + 1].startsWith('-')) value = args[++index];
      else if (!option.kinds.includes('optional')) return failure(COMMAND_LINE_ERROR, `Failed at index ${position} [${argument}]: Argument required`);
    }
    if (value !== null && value !== '' && !takesValue) {
      return failure(COMMAND_LINE_ERROR_UNEXPECTED_VALUE, `Failed at index ${position} [${argument}]: Unexpected value`);
    }
    if (value === null && option.kinds.includes('required')) {
      return failure(COMMAND_LINE_ERROR_MISSING_VALUE, `Failed at index ${position} [${argument}]: Missing value`);
    }
    given.set(option.name, { option, value, enabled });
    if (option.report !== undefined) return { kind: 'report', report: option.report, argument: option.name };
  }
  return { kind: 'given', given, connectionFile };
}

function detectSyntax(args: readonly string[]): Syntax {
  const count = (syntax: Syntax): number => {
    const parsed = parseOptions(args, syntax, true);
    if (parsed.kind === 'report') return Infinity;
    return parsed.kind === 'given' ? parsed.given.size : 0;
  };
  const posix = count('posix');
  if (posix === Infinity) return 'posix';
  const windows = count('windows');
  return windows > 0 && windows >= posix ? 'windows' : 'posix';
}

function portOf(text: string): number | null {
  if (!/^\d+$/.test(text)) return null;
  const port = Number(text);
  return port >= 1 && port <= HIGHEST_PORT ? port : null;
}

function applyServer(settings: FreeRdpSettings, value: string): boolean {
  const bracketed = /^\[([^\]]*)\](?::(.*))?$/.exec(value);
  const colon = value.indexOf(':');
  const host = bracketed?.[1] ?? (colon < 0 ? value : value.slice(0, colon));
  const port = bracketed === null ? (colon < 0 ? undefined : value.slice(colon + 1)) : bracketed[2];
  settings.host = host;
  if (port === undefined) return true;
  const parsed = portOf(port);
  if (parsed === null) return false;
  settings.port = parsed;
  return true;
}

const SECURITY: Readonly<Record<string, Pick<FreeRdpSettings, 'nla' | 'tls' | 'rdp'>>> = {
  rdp: { nla: false, tls: false, rdp: true },
  tls: { nla: false, tls: true, rdp: false },
  nla: { nla: true, tls: false, rdp: false },
  ext: { nla: true, tls: false, rdp: false },
};

function applyCertificate(settings: FreeRdpSettings, value: string): boolean {
  for (const item of value.split(',')) {
    const word = item.toLowerCase();
    if (word === 'deny') settings.denyCertificate = true;
    else if (word === 'ignore') settings.ignoreCertificate = true;
    else if (word.startsWith('tofu')) settings.acceptOnFirstUse = true;
    else if (word.startsWith('name:')) settings.certificateName = item.slice('name:'.length);
    else if (word.startsWith('fingerprint:')) settings.acceptedFingerprints.push(item.slice('fingerprint:'.length));
    else return false;
  }
  return true;
}

export function applyUserName(settings: FreeRdpSettings, typed: string): void {
  const backslash = typed.indexOf('\\');
  if (settings.domain !== null) {
    settings.username = typed;
    return;
  }
  settings.username = backslash < 0 ? typed : typed.slice(backslash + 1);
  settings.domain = backslash < 0 ? '' : typed.slice(0, backslash);
}

export function parseFreeRdpCommandLine(args: readonly string[]): FreeRdpCommandLine {
  const parsed = parseOptions(args, detectSyntax(args), false);
  if (parsed.kind !== 'given') return parsed;
  const settings: FreeRdpSettings = {
    host: null, port: DEFAULT_PORT, username: null, domain: null, password: null, nla: true, tls: true, rdp: true,
    authenticationOnly: false, credentialsFromStdin: false, promptBeforeConnection: false,
    ignoreCertificate: false, denyCertificate: false, acceptOnFirstUse: false, certificateName: null, acceptedFingerprints: [],
    colorDepth: DEFAULT_COLOR_DEPTH, connectionFile: parsed.connectionFile,
  };
  const { given } = parsed;
  const valueOf = (name: string): string | null => given.get(name)?.value ?? null;
  const toggle = (name: string, apply: (enabled: boolean) => void): void => {
    const option = given.get(name);
    if (option !== undefined) apply(option.enabled);
  };
  const server = valueOf('v');
  if (server !== null && !applyServer(settings, server)) return failure(COMMAND_LINE_ERROR_UNEXPECTED_VALUE);
  settings.domain = valueOf('d');
  settings.password = valueOf('p');
  settings.certificateName = valueOf('cert-name');
  const security = valueOf('sec');
  if (security !== null) Object.assign(settings, SECURITY[security] ?? {});
  toggle('sec-nla', (enabled) => { settings.nla = enabled; });
  toggle('sec-tls', (enabled) => { settings.tls = enabled; });
  toggle('sec-rdp', (enabled) => { settings.rdp = enabled; });
  toggle('auth-only', (enabled) => { settings.authenticationOnly = enabled; });
  toggle('cert-ignore', (enabled) => { settings.ignoreCertificate = enabled; });
  toggle('cert-tofu', (enabled) => { settings.acceptOnFirstUse = enabled; });
  toggle('cert-deny', (enabled) => { settings.denyCertificate = enabled; });
  const certificate = valueOf('cert');
  if (certificate !== null && !applyCertificate(settings, certificate)) return failure(COMMAND_LINE_ERROR_UNEXPECTED_VALUE);
  const fromStdin = given.get('from-stdin');
  if (fromStdin !== undefined) {
    settings.credentialsFromStdin = true;
    settings.promptBeforeConnection = fromStdin.value?.toLowerCase().startsWith('force') ?? false;
    if (fromStdin.value !== null && !settings.promptBeforeConnection) return failure(COMMAND_LINE_ERROR);
  }
  const depth = valueOf('bpp');
  if (depth !== null) {
    if (!/^\d+$/.test(depth)) return failure(COMMAND_LINE_ERROR_UNEXPECTED_VALUE);
    settings.colorDepth = Number(depth);
  }
  const user = valueOf('u');
  if (user !== null) applyUserName(settings, user);
  const port = valueOf('port');
  if (port !== null) {
    const parsedPort = portOf(port);
    if (parsedPort === null) return failure(COMMAND_LINE_ERROR_UNEXPECTED_VALUE);
    settings.port = parsedPort;
  }
  return { kind: 'settings', settings, ...(security !== null && !(security in SECURITY) ? { unknownSecurity: security } : {}) };
}
