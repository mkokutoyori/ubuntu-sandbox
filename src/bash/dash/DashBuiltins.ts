import { requoteSingle } from './DashQuoting';
import { dashTestComplaint } from './DashTest';
import { decodeBackslashEscapes } from '@/bash/runtime/EscapeSequences';
import { ArithmeticError } from '@/bash/errors/BashError';
import { BASH_KEYWORDS } from '@/bash/lexer/Token';
import { signalName } from '@/bash/runtime/Signals';
import { DASH_OPTION_LETTERS, DASH_OPTION_NAMES } from './DashOptions';

export type DashBuiltinKind = 'special' | 'regular';

const SPECIAL = ['break', 'continue', '.', 'eval', 'exec', 'exit', 'export', 'readonly', 'local', 'return', 'set', 'shift', 'times', 'trap', ':', 'unset'];
const REGULAR = [
  'bg', 'fg', 'cd', 'chdir', 'command', 'echo', 'false', 'getopts', 'hash', 'jobs', 'printf', 'pwd', 'read', 'true', 'type',
  'umask', 'unalias', 'wait', 'alias', 'ulimit', 'test', '[', 'kill',
];

const DASH_BUILTINS: ReadonlyMap<string, DashBuiltinKind> = new Map([
  ...SPECIAL.map((name) => [name, 'special'] as const),
  ...REGULAR.map((name) => [name, 'regular'] as const),
]);

const OPTION_STRINGS: Readonly<Record<string, string>> = {
  alias: '', unalias: 'a', cd: 'LP', chdir: 'LP', pwd: 'LP', hash: 'r', command: 'pvV', jobs: 'lp', fg: '', bg: '', wait: '', read: 'p:r',
  umask: 'S', ulimit: 'HSatfdscmlpnvwr', export: 'p', readonly: 'p', local: '', unset: 'vf', printf: '', trap: '', '.': '',
};
const PARSES_NO_OPTIONS: ReadonlySet<string> = new Set(['alias']);
const NAME = /^[A-Za-z_][A-Za-z0-9_]*$/;
const NUMBER = /^[0-9]+$/;

export interface DashAnswer {
  readonly output: string;
  readonly stderr: string;
  readonly exitCode: number;
}

export interface SharedAnswer {
  readonly output: string;
  readonly stderr?: string;
  readonly exitCode: number;
}

export interface DashShell {
  readonly aliases: { get(name: string): { readonly value: string } | undefined; list(): ReadonlyArray<{ readonly name: string; readonly value: string }> };
  readonly positionalCount: number;
  readonly insideFunction: boolean;
  isReadonly(name: string): boolean;
  optionEnabled(name: string): boolean;
}

export function dashBuiltinKind(name: string): DashBuiltinKind | undefined {
  return DASH_BUILTINS.get(name);
}

const said = (output: string, exitCode = 0): DashAnswer => ({ output, stderr: '', exitCode });
const refused = (name: string, message: string, exitCode = 2): DashAnswer => ({ output: '', stderr: `bash: ${name}: ${message}\n`, exitCode });
const illegalNumber = (name: string, word: string): DashAnswer => refused(name, `Illegal number: ${word}`);

interface ParsedOptions {
  readonly letters: ReadonlySet<string>;
  readonly operands: readonly string[];
  readonly complaint?: string;
}

export function dashOptions(name: string, args: readonly string[]): ParsedOptions {
  const allowed = OPTION_STRINGS[name];
  const letters = new Set<string>();
  if (allowed === undefined || PARSES_NO_OPTIONS.has(name)) return { letters, operands: args };
  let index = 0;
  while (index < args.length && args[index].length > 1 && args[index].startsWith('-')) {
    const word = args[index++];
    if (word === '--') break;
    for (let at = 1; at < word.length; at++) {
      const letter = word[at];
      const place = letter === ':' ? -1 : allowed.indexOf(letter);
      if (place < 0) return { letters, operands: [], complaint: `Illegal option -${letter}` };
      letters.add(letter);
      if (allowed[place + 1] !== ':') continue;
      if (at === word.length - 1 && index++ >= args.length) return { letters, operands: [], complaint: `No arg for -${letter} option` };
      break;
    }
  }
  return { letters, operands: args.slice(index) };
}

function dashEcho(args: readonly string[]): DashAnswer {
  const silent = args[0] === '-n';
  const { text, stopped } = decodeBackslashEscapes(args.slice(silent ? 1 : 0).join(' '), 'dash');
  return said(text + (silent || stopped ? '' : '\n'));
}

function printfComplaint(args: readonly string[]): string | null {
  const format = args[0];
  if (format === undefined) return 'usage: printf format [arg ...]';
  for (const [whole, letter] of format.matchAll(/%[#\-+ 0]*(?:\*|[*0-9]*)(?:\.(?:\*|[*0-9]*))?(%|.|$)/gs)) {
    if (letter === '') return 'missing format character';
    if (!'%bcsdiouxXaAeEfFgG'.includes(letter)) return `${whole}: invalid directive`;
  }
  return null;
}

function printfWording(line: string): string {
  const match = /^(?:bash: )?printf: (.*): invalid number\n?$/s.exec(line);
  if (match === null) return line;
  return `bash: printf: ${match[1]}: ${/^[-+]?\.?[0-9]/.test(match[1]) ? 'not completely converted' : 'expected numeric value'}\n`;
}

function trapsShown(output: string): string {
  return output.replace(/ SIG([A-Z0-9+-]+)$/gm, ' $1');
}

function dashTrap(args: readonly string[]): DashAnswer | null {
  if (args.length === 0) return null;
  const signals = args.length === 1 || NUMBER.test(args[0]) ? args : args.slice(1);
  const unknown = signals.find((word) => /^SIG/i.test(word) || signalName(word) === null);
  return unknown === undefined ? null : { output: '', stderr: `trap: ${unknown}: bad trap\n`, exitCode: 1 };
}

function dashAlias(args: readonly string[], shell: DashShell): DashAnswer | null {
  const shown = (name: string, value: string): string => `${name}=${requoteSingle(value)}\n`;
  if (args.length === 0) return said(shell.aliases.list().map(({ name, value }) => shown(name, value)).join(''));
  if (args.every((word) => word.indexOf('=', 1) > 0)) return null;
  const answers = args.filter((word) => word.indexOf('=', 1) < 0).map((name) => ({ name, alias: shell.aliases.get(name) }));
  return {
    output: answers.map(({ name, alias }) => (alias === undefined ? '' : shown(name, alias.value))).join(''),
    stderr: answers.map(({ name, alias }) => (alias === undefined ? `alias: ${name} not found\n` : '')).join(''),
    exitCode: answers.some(({ alias }) => alias === undefined) ? 1 : 0,
  };
}

function dashSet(args: readonly string[], shell: DashShell): DashAnswer | null {
  for (let index = 0; index < args.length; index++) {
    const word = args[index];
    if (!/^[-+]./.test(word) || word === '--') return null;
    for (const letter of word.slice(1)) {
      if (letter !== 'o') {
        if (!(letter in DASH_OPTION_LETTERS)) return refused('set', `Illegal option -${letter}`);
        continue;
      }
      const name = args[++index];
      if (name === undefined) return said(optionListing(word[0] === '-', shell));
      if (!DASH_OPTION_NAMES.includes(name)) return refused('set', `Illegal option -o ${name}`);
    }
  }
  return null;
}

function optionListing(readable: boolean, shell: DashShell): string {
  const states = DASH_OPTION_NAMES.map((name) => [name, shell.optionEnabled(name)] as const);
  if (readable) return `Current option settings\n${states.map(([name, on]) => `${name.padEnd(16)}${on ? 'on' : 'off'}\n`).join('')}`;
  return states.map(([name, on]) => `set ${on ? '-o' : '+o'} ${name}\n`).join('');
}

function declarationComplaint(name: string, operands: readonly string[], shell: DashShell): DashAnswer | null {
  if (name === 'local' && !shell.insideFunction) return refused(name, 'not in a function');
  for (const word of operands) {
    const variable = word.split('=', 1)[0];
    if (name === 'local' && word === '-') continue;
    if (!NAME.test(variable)) return refused(name, `${variable}: bad variable name`);
    if (word.includes('=') && shell.isReadonly(variable)) return refused(name, `${variable}: is read only`);
  }
  return null;
}

function numericComplaint(name: string, word: string | undefined): DashAnswer | null {
  return word === undefined || NUMBER.test(word) ? null : illegalNumber(name, word);
}

const LAST_SIGNAL = 64;

function dashSignalName(number: number): string {
  if (number === 0) return '0';
  return signalName(String(number))?.replace(/^SIG/, '') ?? String(number);
}

function killListing(status: string | undefined): DashAnswer {
  if (status === undefined) return said(Array.from({ length: LAST_SIGNAL + 1 }, (_, number) => `${dashSignalName(number)}\n`).join(''));
  const illegal = numericComplaint('kill', status);
  if (illegal !== null) return illegal;
  const number = Number(status) > 128 ? Number(status) - 128 : Number(status);
  if (number < 1 || number > LAST_SIGNAL) return refused('kill', `invalid signal number or exit status: ${status}`);
  return said(`${dashSignalName(number)}\n`);
}

const LIMIT_ROWS: ReadonlyArray<readonly [label: string, letter: string]> = [
  ['time(seconds)', 't'], ['file(blocks)', 'f'], ['data(kbytes)', 'd'], ['stack(kbytes)', 's'], ['coredump(blocks)', 'c'], ['memory(kbytes)', 'm'],
  ['locked memory(kbytes)', 'l'], ['process', 'u'], ['nofiles', 'n'], ['vmemory(kbytes)', 'v'], ['locks', 'x'], ['rtprio', 'r'],
];

function limitListing(shared: string): string {
  const values = new Map([...shared.matchAll(/-(\w)\) (\S+)$/gm)].map(([, letter, value]) => [letter, value]));
  return LIMIT_ROWS.map(([label, letter]) => `${label.padEnd(20)} ${values.get(letter) ?? 'unlimited'}\n`).join('');
}

export function dashArguments(name: string, args: readonly string[], valueOf: (variable: string) => string | undefined): string[] {
  if (name === 'trap') {
    const words = args[0] === '--' ? args.slice(1) : args;
    return words.length > 1 && NUMBER.test(words[0]) ? ['-', ...words] : [...args];
  }
  if (name !== 'local') return [...args];
  return args.map((word) => {
    const value = word.includes('=') ? undefined : valueOf(word);
    return value === undefined ? word : `${word}=${value}`;
  });
}

function killComplaint(args: readonly string[]): DashAnswer | null {
  const usage = refused('kill', 'Usage: kill [-s sigspec | -signum | -sigspec] [pid | job]... or\nkill -l [exitstatus]');
  if (args.length === 0) return usage;
  if (args[0] === '-l') return killListing(args[1]);
  let operands = args;
  if (args[0] === '-s') {
    if (args[1] === undefined) return refused('kill', 'No arg for -s option');
    if (signalName(args[1]) === null) return refused('kill', `invalid signal number or name: ${args[1]}`);
    operands = args.slice(2);
  } else if (/^-./.test(args[0])) {
    if (args[0] !== '--' && signalName(args[0].slice(1)) === null) return refused('kill', `Illegal option -${args[0][1]}`);
    operands = args.slice(1);
  }
  if (operands.length === 0) return usage;
  const wrong = operands.find((word) => !word.startsWith('%') && !/^-?[0-9]+$/.test(word));
  return wrong === undefined ? null : illegalNumber('kill', wrong.replace(/^-/, ''));
}

export function dashAnswer(name: string, args: readonly string[], shell: DashShell): DashAnswer | null {
  const { operands, complaint } = dashOptions(name, args);
  if (complaint !== undefined) return refused(name, complaint);
  switch (name) {
    case 'echo': return dashEcho(args);
    case 'alias': return dashAlias(args, shell);
    case 'set': return dashSet(args, shell);
    case 'trap': return dashTrap(operands);
    case 'kill': return killComplaint(args);
    case 'printf': {
      const message = printfComplaint(operands);
      return message === null ? null : refused(name, message);
    }
    case 'test': case '[': {
      const message = dashTestComplaint(name, args);
      return message === null ? null : refused(name, message);
    }
    case 'exit': case 'return': return numericComplaint(name, args[0]);
    case 'break': case 'continue': return args[0] === '0' ? illegalNumber(name, '0') : numericComplaint(name, args[0]);
    case 'shift':
      return numericComplaint(name, args[0])
        ?? (Number(args[0] ?? 1) > shell.positionalCount ? refused(name, "can't shift that many") : null);
    case 'export': case 'readonly': case 'local': return declarationComplaint(name, operands, shell);
    case 'unset': {
      const wrong = operands.find((word) => !NAME.test(word));
      if (wrong !== undefined) return refused(name, `${wrong}: bad variable name`);
      const locked = operands.find((word) => shell.isReadonly(word));
      return locked === undefined ? null : refused(name, `${locked}: is read only`);
    }
    case 'read': {
      if (operands.length === 0) return refused(name, 'arg count');
      const wrong = operands.find((word) => !NAME.test(word));
      return wrong === undefined ? null : refused(name, `${wrong}: bad variable name`);
    }
    case 'getopts': return args.length < 2 ? refused(name, 'Usage: getopts optstring var [arg...]') : null;
    case 'umask': return operands[0] !== undefined && /^[0-9]/.test(operands[0]) && !/^[0-7]+$/.test(operands[0]) ? illegalNumber(name, operands[0]) : null;
    case 'ulimit':
      if (operands.length > 1) return refused(name, 'too many arguments');
      return operands[0] !== undefined && operands[0] !== 'unlimited' && !NUMBER.test(operands[0]) ? refused(name, 'bad number') : null;
    case 'wait': {
      const wrong = operands.find((word) => !word.startsWith('%') && !NUMBER.test(word));
      return wrong === undefined ? null : illegalNumber(name, wrong);
    }
    default: return null;
  }
}

const NO_SUCH_JOB = /(?:bash: )?(?:wait|jobs|fg|bg|kill): [`']?(%?[^':]+)'?: (?:no such job|not a pid or valid job spec)/;

export function dashWording(name: string, args: readonly string[], shared: SharedAnswer): DashAnswer {
  const stderr = shared.stderr ?? '';
  if (name === 'ulimit' && dashOptions(name, args).letters.has('a')) return said(limitListing(shared.output));
  const { operands } = dashOptions(name, args);
  const plain = { output: shared.output, stderr, exitCode: shared.exitCode };
  switch (name) {
    case 'cd': case 'chdir': return shared.exitCode === 0 ? plain : refused('cd', `can't cd to ${operands[0] ?? ''}`);
    case 'printf': return { ...plain, stderr: stderr.split(/(?<=\n)/).map(printfWording).join('') };
    case 'trap': return { ...plain, output: trapsShown(shared.output) };
    case 'unalias': return { ...plain, stderr: stderr.replace(/^(?:bash: )?unalias: (.*): not found$/gm, 'unalias: $1 not found') };
    case 'read': return { ...plain, stderr: '' };
    case 'umask': return /invalid symbolic mode/.test(stderr) ? refused(name, `Illegal mode: ${operands[0]}`) : plain;
    case 'getopts':
      return {
        ...plain,
        stderr: stderr.replace(/^.*illegal option -- (.)$/gm, 'Illegal option -$1').replace(/^.*option requires an argument -- (.)$/gm, 'No arg for -$1 option'),
      };
    case 'export': case 'readonly': case 'set': return { ...plain, output: listingAsAssignments(name, shared.output) };
    case 'kill': return { ...plain, stderr: stderr.replace(/^.*(No such process|Operation not permitted)$/gm, 'bash: kill: $1\n') };
    case 'wait': case 'jobs': case 'fg': case 'bg': {
      const told = stderr === '' ? shared.output : stderr;
      if (/current: no such job|no current job/.test(told) || (/command not found/.test(told) && operands.length === 0)) return refused(name, 'No current job');
      const job = /command not found/.test(told) ? operands[0] : NO_SUCH_JOB.exec(told)?.[1];
      return job === undefined ? plain : refused(name, `No such job: ${job}`);
    }
    default: return plain;
  }
}

const BASH_ONLY_LISTED = /^(?:BASH\w*|SHELLOPTS|DIRSTACK|EUID|UID|GROUPS|HOSTTYPE|MACHTYPE|OSTYPE|PIPESTATUS|_|SECONDS|EPOCH\w+|RANDOM|SRANDOM|HOSTNAME|SHLVL|COMP_\w+)$/;

function listingAsAssignments(name: string, output: string): string {
  if (output === '') return output;
  const lines: string[] = [];
  for (const [, , variable, quoted] of output.matchAll(/^(declare -\S+ )?([A-Za-z_]\w*)(?:=("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|\$'(?:[^'\\]|\\.)*'|[^\n]*))?$/gms)) {
    if (name === 'set' && BASH_ONLY_LISTED.test(variable)) continue;
    const prefix = name === 'set' ? '' : `${name} `;
    lines.push(quoted === undefined ? `${prefix}${variable}` : `${prefix}${variable}=${requoteSingle(unquoted(quoted))}`);
  }
  return lines.length === 0 ? '' : `${lines.join('\n')}\n`;
}

function unquoted(text: string): string {
  if (text.startsWith('"')) return text.slice(1, -1).replace(/\\(["\\$`])/g, '$1');
  if (text.startsWith("$'")) return decodeBackslashEscapes(text.slice(2, -1), 'ansi-c').text;
  if (text.startsWith("'")) return text.slice(1, -1);
  return text;
}

const DASH_KEYWORDS: ReadonlySet<string> = new Set([...[...BASH_KEYWORDS].filter((word) => !['function', 'select', 'time'].includes(word)), '!', '{', '}']);

interface NamedCommand {
  readonly alias: string | undefined;
  readonly isFunction: boolean;
  readonly path: string | null;
}

export function describeForDash(word: string, verbose: boolean, found: NamedCommand): { readonly text: string; readonly known: boolean } {
  const told = (long: string, short = word): { text: string; known: boolean } => ({ text: verbose ? `${word}${long}\n` : `${short}\n`, known: true });
  if (DASH_KEYWORDS.has(word)) return told(' is a shell keyword');
  if (found.alias !== undefined) return told(` is an alias for ${found.alias}`, `alias ${word}=${requoteSingle(found.alias)}`);
  const kind = dashBuiltinKind(word);
  if (kind === 'special') return told(' is a special shell builtin');
  if (found.isFunction) return told(' is a shell function');
  if (kind === 'regular') return told(' is a shell builtin');
  if (found.path === null) return { text: verbose ? `${word}: not found\n` : '', known: false };
  return told(` is ${found.path}`, found.path);
}

export function dashExecOperands(words: readonly string[]): { readonly kind: 'options'; readonly options: []; readonly operands: string[] } {
  return { kind: 'options', options: [], operands: words[0] === '--' ? words.slice(1) : [...words] };
}

export function dashChunks(answer: DashAnswer): DashAnswer & { readonly chunks: ReadonlyArray<{ readonly fd: 1 | 2; readonly text: string }> } {
  const errors = answer.stderr === '' || answer.stderr.endsWith('\n') ? answer.stderr : `${answer.stderr}\n`;
  return { ...answer, chunks: [{ fd: 2 as const, text: errors }, { fd: 1 as const, text: answer.output }].filter(({ text }) => text !== '') };
}

export function dashDiagnostic(text: string, runsCommand: boolean): string {
  const named = text.replace(/: (?:[^:\n]+: )?bad interpreter: No such file or directory$/gm, ': not found').replace(/: command not found$/gm, ': not found');
  return runsCommand ? named.replace(/: No such file or directory$/gm, ': not found').replace(/: Is a directory$/gm, ': Permission denied') : named;
}

const ARITHMETIC_REASONS: ReadonlyArray<readonly [RegExp, string]> = [
  [/^division by 0/, 'division by zero'], [/^missing/, "expecting ')'"], [/^expression expected/, "expecting ':'"],
  [/^(?:syntax error in expression|unbalanced|value too great|invalid number|bad array)/, 'expecting EOF'], [/./, 'expecting primary'],
];

export function dashFailure(error: Error): string {
  if (error instanceof ArithmeticError && error.fault !== undefined) {
    const { expression, reason } = error.fault;
    const told = ARITHMETIC_REASONS.find(([pattern]) => pattern.test(reason))?.[1] ?? 'expecting primary';
    return `arithmetic expression: ${told}: "${expression.trim()}"`;
  }
  const text = error.message.replace(/^bash: /, '');
  if (/: bad substitution$/.test(text)) return 'Bad substitution';
  return text
    .replace(/: unbound variable$/, ': parameter not set')
    .replace(/: parameter null or not set$/, ': parameter not set or null')
    .replace(/: readonly variable$/, ': is read only');
}
