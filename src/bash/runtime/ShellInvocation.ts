import { SET_OPTIONS, SHOPT_OPTIONS, DEFAULT_SET_OPTIONS, defaultShellOptionNames } from './ShellOptions';
import { builtinUsage } from './HelpBuiltin';
import { optionColumn, reusableOptionLine } from './OptionBuiltins';
import { BASH_VERSION, MACHTYPE, seedWithShellOnly, shellOnlyNames, type VariableSeed } from './Environment';
import type { StringDump } from '@/bash/parser/TranslatableStrings';

export type ShellProgram = 'bash' | 'dash';

export type OptionSetting = readonly [name: string, enabled: boolean];

export interface ShellInvocation {
  readonly login: boolean;
  readonly interactive: boolean;
  readonly restricted: boolean;
  readonly readFromStdin: boolean;
  readonly noProfile: boolean;
  readonly noRc: boolean;
  readonly rcFile: string | null;
  readonly longOptions: ReadonlySet<string>;
  readonly setOptions: readonly OptionSetting[];
  readonly shellOptions: readonly OptionSetting[];
  readonly commandString: string | null;
  readonly operands: readonly string[];
  readonly listing: string;
}

export type InvocationOutcome =
  | { readonly kind: 'run'; readonly invocation: ShellInvocation }
  | { readonly kind: 'exit'; readonly output: string; readonly stderr: string; readonly exitCode: number };

const EX_BADUSAGE = 2;

export const DEFAULT_PRIMARY_PROMPT = '\\s-\\v\\$ ';

const BASH_LONG_OPTIONS: ReadonlyArray<{ readonly name: string; readonly takesArgument: boolean }> = [
  'debug', 'debugger', 'dump-po-strings', 'dump-strings', 'help', 'init-file', 'login', 'noediting', 'noprofile', 'norc',
  'posix', 'pretty-print', 'rcfile', 'restricted', 'verbose', 'version',
].map((name) => ({ name, takesArgument: name === 'init-file' || name === 'rcfile' }));

const BASH_FLAG_LETTERS = new Map<string, string | null>([
  ...SET_OPTIONS.filter((option) => option.letter !== undefined).map((option) => [option.letter as string, option.name] as const),
  ['i', null], ['r', null],
]);

const DASH_FLAG_LETTERS = new Map<string, string | null>([
  ['a', 'allexport'], ['b', 'notify'], ['e', 'errexit'], ['f', 'noglob'], ['i', null], ['m', 'monitor'], ['n', 'noexec'],
  ['p', 'privileged'], ['u', 'nounset'], ['v', 'verbose'], ['x', 'xtrace'], ['C', 'noclobber'], ['E', 'emacs'],
  ['I', 'ignoreeof'], ['V', 'vi'],
]);

const DASH_OPTION_NAMES = new Set([
  'allexport', 'emacs', 'errexit', 'ignoreeof', 'monitor', 'noclobber', 'noexec', 'noglob', 'nolog', 'notify', 'nounset',
  'privileged', 'verbose', 'vi', 'xtrace', 'interactive', 'stdin', 'debug',
]);

export function bashVersionText(): string {
  return [
    `GNU bash, version ${BASH_VERSION} (${MACHTYPE})`,
    'Copyright (C) 2022 Free Software Foundation, Inc.',
    'License GPLv3+: GNU GPL version 3 or later <http://gnu.org/licenses/gpl.html>',
    '',
    'This is free software; you are free to change and redistribute it.',
    'There is NO WARRANTY, to the extent permitted by law.',
    '',
  ].join('\n');
}

export function bashUsage(shellName: string, extra: boolean): string {
  const setLetters = /\[-+([^\]]*)\]/.exec(builtinUsage('set'))?.[1] ?? '';
  const lines = [
    ...(extra ? [`GNU bash, version ${BASH_VERSION}-(${MACHTYPE})`] : []),
    `Usage:\t${shellName} [GNU long option] [option] ...`,
    `\t${shellName} [GNU long option] [option] script-file ...`,
    'GNU long options:',
    ...BASH_LONG_OPTIONS.map((option) => `\t--${option.name}`),
    'Shell options:',
    '\t-ilrsD or -c command or -O shopt_option\t\t(invocation only)',
    `\t-${setLetters} or -o option`,
    ...(extra ? [
      `Type \`${shellName} -c "help set"' for more information about shell options.`,
      `Type \`${shellName} -c help' for more information about shell builtin commands.`,
      "Use the `bashbug' command to report bugs.",
      '',
      'bash home page: <http://www.gnu.org/software/bash>',
      'General help using GNU software: <http://www.gnu.org/gethelp/>',
    ] : []),
  ];
  return `${lines.join('\n')}\n`;
}

function exit(output: string, stderr: string, exitCode: number): InvocationOutcome {
  return { kind: 'exit', output, stderr, exitCode };
}

function setOptionListing(settings: readonly OptionSetting[], reusable: boolean): string {
  const enabled = new Set([...DEFAULT_SET_OPTIONS, 'emacs']);
  for (const [name, on] of settings) {
    if (on) enabled.add(name);
    else enabled.delete(name);
  }
  return SET_OPTIONS.map((option) => (reusable ? reusableOptionLine(option.name, enabled.has(option.name), true) : optionColumn(option.name, enabled.has(option.name)))).join('');
}

function shellOptionListing(reusable: boolean): string {
  return SHOPT_OPTIONS.map((option) => (reusable ? reusableOptionLine(option.name, option.enabled, false) : optionColumn(option.name, option.enabled))).join('');
}

interface Grammar {
  readonly flagLetters: ReadonlyMap<string, string | null>;
  readonly invocationLetters: string;
  isOptionName(name: string): boolean;
  invalidLetter(shellName: string, sign: string, letter: string): string;
  invalidOptionName(shellName: string, sign: string, name: string): string;
  missingCommand(shellName: string): string;
}

const BASH_GRAMMAR: Grammar = {
  flagLetters: BASH_FLAG_LETTERS,
  invocationLetters: 'clsoOD',
  isOptionName: (name) => SET_OPTIONS.some((option) => option.name === name),
  invalidLetter: (shellName, sign, letter) => `${shellName}: ${sign}${letter}: invalid option\n${bashUsage(shellName, false)}`,
  invalidOptionName: (shellName, _sign, name) => `${shellName}: line 0: ${shellName}: ${name}: invalid option name\n`,
  missingCommand: (shellName) => `${shellName}: -c: option requires an argument\n`,
};

const DASH_GRAMMAR: Grammar = {
  flagLetters: DASH_FLAG_LETTERS,
  invocationLetters: 'clso',
  isOptionName: (name) => DASH_OPTION_NAMES.has(name),
  invalidLetter: (shellName, sign, letter) => `${shellName}: 0: Illegal option ${sign}${letter}\n`,
  invalidOptionName: (shellName, sign, name) => `${shellName}: 0: Illegal option ${sign}o ${name}\n`,
  missingCommand: (shellName) => `${shellName}: 0: -c requires an argument\n`,
};

export function dashSetRefusal(args: readonly string[]): string | null {
  for (let index = 0; index < args.length; index++) {
    const word = args[index];
    if (word === '--' || word === '-' || !/^[-+]./.test(word)) return null;
    for (const letter of word.slice(1)) {
      if (letter !== 'o') {
        if (!DASH_FLAG_LETTERS.has(letter)) return `Illegal option ${word[0]}${letter}`;
        continue;
      }
      const name = args[index + 1];
      if (name === undefined) continue;
      if (!DASH_OPTION_NAMES.has(name)) return `Illegal option ${word[0]}o ${name}`;
      index++;
    }
  }
  return null;
}

function parseLongOptions(shellName: string, args: readonly string[]): { at: number; long: Set<string>; rcFile: string | null } | InvocationOutcome {
  const long = new Set<string>();
  let rcFile: string | null = null;
  let at = 0;
  while (at < args.length && args[at].startsWith('-')) {
    const word = args[at];
    const isLong = word[1] === '-' && word.length > 2;
    const option = BASH_LONG_OPTIONS.find((candidate) => candidate.name === word.slice(isLong ? 2 : 1));
    if (option === undefined) {
      if (isLong) return exit('', `${shellName}: ${word}: invalid option\n${bashUsage(shellName, false)}`, EX_BADUSAGE);
      break;
    }
    if (option.takesArgument) {
      at++;
      if (at >= args.length) return exit('', `${shellName}: ${option.name}: option requires an argument\n`, EX_BADUSAGE);
      rcFile = args[at];
    } else {
      long.add(option.name);
    }
    at++;
  }
  return { at, long, rcFile };
}

export function parseShellInvocation(program: ShellProgram, shellName: string, args: readonly string[]): InvocationOutcome {
  const grammar = program === 'bash' ? BASH_GRAMMAR : DASH_GRAMMAR;
  let at = 0;
  let long = new Set<string>();
  let rcFile: string | null = null;
  if (program === 'bash') {
    const parsed = parseLongOptions(shellName, args);
    if ('kind' in parsed) return parsed;
    ({ at, long, rcFile } = parsed);
    if (long.has('help')) return exit(bashUsage(shellName, true), '', 0);
    if (long.has('version')) return exit(bashVersionText(), '', 0);
  }
  const setOptions: OptionSetting[] = [];
  const shellOptions: OptionSetting[] = [];
  if (long.has('verbose')) setOptions.push(['verbose', true]);
  if (long.has('posix')) setOptions.push(['posix', true]);
  let commandWanted = false;
  let login = long.has('login');
  let interactive = false;
  let restricted = long.has('restricted');
  let readFromStdin = false;
  let listing = '';
  while (at < args.length && (args[at].startsWith('-') || args[at].startsWith('+'))) {
    const word = args[at];
    let next = at + 1;
    if (word === '-' || word === '--') {
      at = next;
      break;
    }
    const sign = word[0];
    const on = sign === '-';
    for (const letter of word.slice(1)) {
      if (grammar.invocationLetters.includes(letter)) {
        if (letter === 'c') commandWanted = true;
        else if (letter === 'l') login = true;
        else if (letter === 's') readFromStdin = true;
        else if (letter === 'D') long.add('dump-strings');
        else if (letter === 'o') {
          const name = args[next];
          if (name === undefined && program === 'bash') {
            listing += setOptionListing(setOptions, !on);
            continue;
          }
          if (name === undefined || !grammar.isOptionName(name)) return exit('', grammar.invalidOptionName(shellName, sign, name ?? ''), EX_BADUSAGE);
          if (name === 'interactive') interactive = on;
          else if (name === 'stdin') readFromStdin = on;
          else if (SET_OPTIONS.some((option) => option.name === name)) setOptions.push([name, on]);
          next++;
        } else {
          const name = args[next];
          if (name === undefined) {
            listing += shellOptionListing(!on);
            continue;
          }
          if (!SHOPT_OPTIONS.some((option) => option.name === name)) return exit('', `${shellName}: line 0: ${name}: invalid shell option name\n`, EX_BADUSAGE);
          shellOptions.push([name, on]);
          next++;
        }
        continue;
      }
      if (!grammar.flagLetters.has(letter)) return exit('', grammar.invalidLetter(shellName, sign, letter), EX_BADUSAGE);
      if (letter === 'i') interactive = on;
      else if (letter === 'r') restricted = restricted || on;
      else setOptions.push([grammar.flagLetters.get(letter) as string, on]);
    }
    at = next;
  }
  let commandString: string | null = null;
  if (commandWanted) {
    if (at >= args.length) return exit('', grammar.missingCommand(shellName), EX_BADUSAGE);
    commandString = args[at];
    at++;
  }
  return {
    kind: 'run',
    invocation: {
      login, interactive, restricted, readFromStdin,
      noProfile: long.has('noprofile'), noRc: long.has('norc'), rcFile,
      longOptions: long, setOptions, shellOptions, commandString,
      operands: args.slice(at), listing,
    },
  };
}

export const DEBUGGER_START_FILE = '/usr/share/bashdb/bashdb-main.inc';

export function stringDumpOf(invocation: ShellInvocation): StringDump | null {
  if (invocation.longOptions.has('dump-po-strings')) return 'po';
  return invocation.longOptions.has('dump-strings') ? 'plain' : null;
}

export function isPosixInvocation(invocation: ShellInvocation): boolean {
  return invocation.setOptions.reduce((posix, [name, on]) => (name === 'posix' ? on : posix), false);
}

function applySettings(enabled: readonly string[], settings: readonly OptionSetting[]): string {
  const result = new Set(enabled);
  for (const [name, on] of settings) {
    if (on) result.add(name);
    else result.delete(name);
  }
  return [...result].sort().join(':');
}

export function invocationVariables(program: ShellProgram, variables: Record<string, string>, invocation: ShellInvocation): Record<string, string> {
  const result = seedWithShellOnly({ ...variables }, shellOnlyNames(variables));
  if (invocation.setOptions.length > 0) {
    result.SHELLOPTS = applySettings((variables.SHELLOPTS ?? DEFAULT_SET_OPTIONS.join(':')).split(':').filter(Boolean), invocation.setOptions);
  }
  const shellOptions: readonly OptionSetting[] = program === 'bash' && invocation.login ? [...invocation.shellOptions, ['login_shell', true]] : invocation.shellOptions;
  if (shellOptions.length > 0) {
    result.BASHOPTS = applySettings(defaultShellOptionNames(invocation.interactive), shellOptions);
  }
  return result;
}

export interface ShellStartupFacts {
  readonly name: string;
  readonly cwd: string;
  readonly hostname: string;
  readonly uid: number;
  readonly euid: number;
  readonly passwdShell: string;
  readonly passwdHome: string;
  readonly login: boolean;
  readonly namesCwd: (path: string) => boolean;
}

export interface ShellStartup {
  readonly variables: VariableSeed;
  readonly warning: string;
}

const BASH_DEFAULT_PATH = '/usr/local/bin:/usr/local/sbin:/usr/bin:/usr/sbin:/bin:/sbin:.';
const DASH_DEFAULT_PATH = '/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin';
const SHELL_LEVEL_LIMIT = 1000;
const LEGAL_NUMBER = /^[ \t\n\v\f\r]*[-+]?\d+[ \t]*$/;

function shellLevel(imported: string | undefined): { level: number; warning: string | null } {
  const old = imported !== undefined && LEGAL_NUMBER.test(imported) ? Number.parseInt(imported.trim(), 10) : 0;
  const level = old + 1;
  if (level < 0) return { level: 0, warning: null };
  if (level >= SHELL_LEVEL_LIMIT) return { level: 1, warning: `shell level (${level}) too high, resetting to 1` };
  return { level, warning: null };
}

export function shellStartupVariables(program: ShellProgram, environment: Readonly<Record<string, string>>, facts: ShellStartupFacts): ShellStartup {
  const variables: Record<string, string> = { ...environment };
  const shellOnly = new Set<string>();
  const setIfNot = (name: string, value: string): void => {
    if (name in variables) return;
    variables[name] = value;
    shellOnly.add(name);
  };
  if (program === 'dash') {
    setIfNot('PATH', DASH_DEFAULT_PATH);
    return { variables: seedWithShellOnly(variables, shellOnly), warning: '' };
  }
  const pwd = variables.PWD;
  if (pwd === undefined || !pwd.startsWith('/') || !facts.namesCwd(pwd)) variables.PWD = facts.cwd;
  setIfNot('PATH', BASH_DEFAULT_PATH);
  setIfNot('TERM', 'dumb');
  setIfNot('HOSTNAME', facts.hostname);
  const { level, warning } = shellLevel(variables.SHLVL);
  variables.SHLVL = String(level);
  if (facts.login) setIfNot('HOME', facts.passwdHome);
  setIfNot('SHELL', facts.passwdShell);
  variables.UID = String(facts.uid);
  variables.EUID = String(facts.euid);
  return { variables: seedWithShellOnly(variables, shellOnly), warning: warning === null ? '' : `${facts.name}: warning: ${warning}\n` };
}
