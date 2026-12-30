import { fail, type OpenSslResult } from './OpenSslHost';

export type OptionEntry =
  | { readonly kind: 'header'; readonly text: string }
  | { readonly kind: 'section'; readonly text: string }
  | { readonly kind: 'parameters' }
  | { readonly kind: 'more'; readonly help: string }
  | { readonly kind: 'option'; readonly name: string; readonly valtype: string; readonly help: string };

export interface OptionTable {
  readonly prog: string;
  readonly entries: readonly OptionEntry[];
}

const MAX_OPT_HELP_WIDTH = 30;

const VALTYPE_PARAMETERS: Readonly<Record<string, string>> = {
  '': '', '-': '', ':': 'uri', s: 'val', '/': 'dir', '<': 'infile', '>': 'outfile', p: '+int', n: 'int', l: 'long',
  u: 'ulong', E: 'PEM|DER|ENGINE', F: 'PEM|DER', f: 'format', M: 'intmax', N: 'nonneg', U: 'uintmax',
};

type FormatName = 'PEM/DER' | 'pkcs12' | 'smime' | 'engine' | 'msblob' | 'nss' | 'text' | 'http' | 'pvk';

const EVERY_FORMAT: readonly FormatName[] = ['PEM/DER', 'pkcs12', 'smime', 'engine', 'msblob', 'nss', 'text', 'http', 'pvk'];

const ACCEPTED_FORMATS: Readonly<Record<string, readonly FormatName[]>> = {
  c: ['PEM/DER', 'smime'], F: ['PEM/DER'], E: ['PEM/DER', 'engine'], f: EVERY_FORMAT,
};

const FORMAT_SPELLINGS: readonly (readonly [FormatName, RegExp, RegExp])[] = [
  ['PEM/DER', /^[dD]/, /^/], ['text', /^[tT]/, /^/], ['nss', /^[nN]/, /^(NSS|nss)$/], ['smime', /^[sS]/, /^/], ['msblob', /^[mM]/, /^/],
  ['engine', /^[eE]/, /^/], ['http', /^[hH]/, /^/], ['pkcs12', /^(1|P12$|p12$|PKCS12$|pkcs12$)/, /^/], ['pvk', /^(PVK|pvk)$/, /^/], ['PEM/DER', /^([pP]|PEM|pem)$/, /^/],
];

export function formatRefusal(prog: string, value: string, accepted: readonly FormatName[]): string | null {
  const [name, , exact] = FORMAT_SPELLINGS.find(([, initial]) => initial.test(value)) ?? [];
  if (name === undefined || exact === undefined) return `${prog}: Bad format "${value}"`;
  if (accepted.includes(name) && exact.test(value)) return null;
  if (accepted.length === 1 && accepted[0] === 'PEM/DER') return `${prog}: Bad format "${value}"; must be pem or der`;
  return [`${prog}: Bad format "${value}"; must be one of:`, ...EVERY_FORMAT.filter((format) => accepted.includes(format)).map((format) => `   ${format}`)].join('\n');
}

export const section = (text: string): OptionEntry => ({ kind: 'section', text: `${text} options:\n` });
export const header = (text: string): OptionEntry => ({ kind: 'header', text });
export const option = (name: string, valtype: string, help: string): OptionEntry => ({ kind: 'option', name, valtype, help });
export const parameters: OptionEntry = { kind: 'parameters' };
export const more = (help: string): OptionEntry => ({ kind: 'more', help });

export const HELP_OPTION = option('help', '-', 'Display this summary');

export const CONFIG_OPTION = option('config', '<', 'Load a configuration file (this may load modules)');

export const RANDOM_OPTIONS: readonly OptionEntry[] = [
  section('Random state'),
  option('rand', 's', 'Load the given file(s) into the random number generator'),
  option('writerand', '>', 'Write random data to the specified file'),
];

export const PROVIDER_OPTIONS: readonly OptionEntry[] = [
  section('Provider'),
  option('provider-path', 's', "Provider load path (must be before 'provider' argument if required)"),
  option('provider', 's', 'Provider to load (can be specified multiple times)'),
  option('propquery', 's', 'Property query used when fetching algorithms'),
];

type NamedOption = Extract<OptionEntry, { kind: 'option' }>;

function parameterWidth(entry: NamedOption): number {
  return entry.valtype === '-' ? 0 : 1 + (VALTYPE_PARAMETERS[entry.valtype] ?? 'parm').length;
}

export function optionHelp(table: OptionTable): string {
  const named = table.entries.filter((entry): entry is NamedOption => entry.kind === 'option');
  const width = named.reduce((widest, entry) => {
    const size = 2 + entry.name.length + parameterWidth(entry);
    return size < MAX_OPT_HELP_WIDTH && size > widest ? size : widest;
  }, 5);
  let text = table.entries[0].kind === 'header' ? '' : `Usage: ${table.prog} [options]\n`;
  let doingParameters = false;
  for (const entry of table.entries) {
    if (entry.kind === 'header') { text += entry.text.replace('%s', table.prog); continue; }
    if (entry.kind === 'section') { text += `\n${entry.text}`; continue; }
    if (entry.kind === 'more') { text += `${' '.repeat(width)}  ${entry.help}\n`; continue; }
    if (entry.kind === 'parameters') { doingParameters = true; text += '\nParameters:\n'; continue; }
    const value = entry.valtype === '-' ? '' : ` ${VALTYPE_PARAMETERS[entry.valtype] ?? 'parm'}`;
    const flag = ` ${doingParameters ? '' : '-'}${entry.name === '' ? '*' : entry.name}${value}`;
    if (flag.length >= MAX_OPT_HELP_WIDTH) text += `${flag}\n${' '.repeat(width)}  ${entry.help}\n`;
    else text += `${flag.padEnd(width).slice(0, width)}  ${entry.help}\n`;
  }
  return text;
}

export class CommandLine {
  constructor(
    readonly prog: string,
    private readonly options: readonly (readonly [string, string])[],
    readonly rest: readonly string[],
    readonly unknown: string | null,
  ) {}

  has(name: string): boolean {
    return this.options.some(([given]) => given === name);
  }

  value(name: string): string | undefined {
    for (let i = this.options.length - 1; i >= 0; i--) if (this.options[i][0] === name) return this.options[i][1];
    return undefined;
  }

  values(name: string): string[] {
    return this.options.filter(([given]) => given === name).map(([, value]) => value);
  }

  lastOf(names: readonly string[]): string | undefined {
    for (let i = this.options.length - 1; i >= 0; i--) if (names.includes(this.options[i][0])) return this.options[i][0];
    return undefined;
  }

  inOrder(): readonly (readonly [string, string])[] {
    return this.options;
  }

  wantsDer(name = 'outform'): boolean {
    return /^[dD]/.test(this.value(name) ?? '');
  }

  usageError(message = ''): OpenSslResult {
    return fail(`${message === '' ? '' : `${message}\n`}${this.prog}: Use -help for summary.`);
  }
}

export type CommandLineOutcome =
  | { readonly ok: true; readonly line: CommandLine }
  | { readonly ok: false; readonly result: OpenSslResult };

export function numberError(prog: string, text: string): string {
  const base = /^0[xX]/.test(text) ? 'a hexadecimal' : text.startsWith('0') ? 'an octal' : 'a';
  return `${prog}: Can't parse "${text}" as ${base} number`;
}

export function parseLong(text: string): number | null {
  const match = /^\s*([+-]?)(0[xX][0-9a-fA-F]+|0[0-7]*|[1-9][0-9]*)$/.exec(text);
  if (match === null) return null;
  const digits = match[2];
  const magnitude = /^0[xX]/.test(digits) ? Number.parseInt(digits.slice(2), 16)
    : digits.length > 1 && digits.startsWith('0') ? Number.parseInt(digits, 8) : Number(digits);
  return match[1] === '-' ? -magnitude : magnitude;
}

function valueRefusal(prog: string, entry: NamedOption, value: string): string | null {
  if (entry.valtype === 'p' || entry.valtype === 'n' || entry.valtype === 'N' || entry.valtype === 'M') {
    const parsed = parseLong(value);
    if (parsed === null) return numberError(prog, value);
    if (entry.valtype === 'p' && parsed <= 0) return `${prog}: Non-positive number "${value}" for option -${entry.name}`;
    if (entry.valtype === 'N' && parsed < 0) return `${prog}: Negative number "${value}" for option -${entry.name}`;
    return null;
  }
  const accepted = ACCEPTED_FORMATS[entry.valtype];
  const refusal = accepted === undefined ? null : formatRefusal(prog, value, accepted);
  return refusal === null ? null : `${refusal}\n${prog}: Invalid format "${value}" for option -${entry.name}`;
}

export function parseCommandLine(
  table: OptionTable, argv: readonly string[], isDirectory: (path: string) => boolean = () => true,
): CommandLineOutcome {
  const { prog } = table;
  const known = table.entries.filter((entry): entry is NamedOption => entry.kind === 'option' && entry.name !== '');
  const acceptsUnknown = table.entries.some((entry) => entry.kind === 'option' && entry.name === '');
  const refuse = (message: string): CommandLineOutcome => ({ ok: false, result: fail(`${message}\n${prog}: Use -help for summary.`) });
  const options: [string, string][] = [];
  let unknown: string | null = null;
  let index = 0;
  while (index < argv.length && argv[index].startsWith('-')) {
    const word = argv[index++];
    if (word === '--') break;
    const body = word.replace(/^--?/, '');
    const equals = body.indexOf('=');
    const name = equals < 0 ? body : body.slice(0, equals);
    let value = equals < 0 ? undefined : body.slice(equals + 1);
    const entry = known.find((candidate) => candidate.name === name || (name === 'h' && candidate.name === 'help'));
    if (entry === undefined) {
      if (!acceptsUnknown) return refuse(`${prog}: Unknown option: -${name}`);
      unknown = name;
      options.push(['', name]);
      continue;
    }
    if (entry.valtype === '-' || entry.valtype === '') {
      if (value !== undefined) return refuse(`${prog}: Option -${name} does not take a value`);
      if (entry.name === 'help') return { ok: false, result: { output: '', stderr: optionHelp(table), exitCode: 0 } };
      options.push([entry.name, '']);
      continue;
    }
    if (value === undefined) {
      if (index >= argv.length) return refuse(`${prog}: Option -${entry.name} needs a value`);
      value = argv[index++];
    }
    const refusal = entry.valtype === '/' && !isDirectory(value) ? `${prog}: Not a directory: ${value}` : valueRefusal(prog, entry, value);
    if (refusal !== null) return refuse(refusal);
    options.push([entry.name, value]);
  }
  return { ok: true, line: new CommandLine(prog, options, argv.slice(index), unknown) };
}
