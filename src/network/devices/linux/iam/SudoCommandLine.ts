import { getoptDiagnostic, shortOptions, type LongOption } from '../commands/Getopt';

const SUDO_SHORT_OPTIONS = '+Aa:BbC:c:D:Eeg:Hh::iKklnPp:R:r:SsT:t:U:u:Vv';
const HOST_LONG_OPTION = 'host';

const SUDO_LONG_OPTIONS: readonly LongOption[] = [
  { name: 'background', letter: 'b', takesArgument: false },
  { name: 'preserve-env', letter: 'E', takesArgument: false, optionalArgument: true },
  { name: 'edit', letter: 'e', takesArgument: false },
  { name: 'set-home', letter: 'H', takesArgument: false },
  { name: 'login', letter: 'i', takesArgument: false },
  { name: 'remove-timestamp', letter: 'K', takesArgument: false },
  { name: 'list', letter: 'l', takesArgument: false },
  { name: 'preserve-groups', letter: 'P', takesArgument: false },
  { name: 'shell', letter: 's', takesArgument: false },
  { name: 'other-user', letter: 'U', takesArgument: true },
  { name: 'validate', letter: 'v', takesArgument: false },
  { name: 'askpass', letter: 'A', takesArgument: false },
  { name: 'auth-type', letter: 'a', takesArgument: true },
  { name: 'bell', letter: 'B', takesArgument: false },
  { name: 'close-from', letter: 'C', takesArgument: true },
  { name: 'login-class', letter: 'c', takesArgument: true },
  { name: 'chdir', letter: 'D', takesArgument: true },
  { name: 'group', letter: 'g', takesArgument: true },
  { name: 'help', letter: 'h', takesArgument: false },
  { name: HOST_LONG_OPTION, letter: '', takesArgument: true },
  { name: 'reset-timestamp', letter: 'k', takesArgument: false },
  { name: 'non-interactive', letter: 'n', takesArgument: false },
  { name: 'prompt', letter: 'p', takesArgument: true },
  { name: 'chroot', letter: 'R', takesArgument: true },
  { name: 'role', letter: 'r', takesArgument: true },
  { name: 'stdin', letter: 'S', takesArgument: false },
  { name: 'command-timeout', letter: 'T', takesArgument: true },
  { name: 'type', letter: 't', takesArgument: true },
  { name: 'user', letter: 'u', takesArgument: true },
  { name: 'version', letter: 'V', takesArgument: false },
];

const SUDO_USAGE_VECTORS: readonly string[] = [
  ' -h | -K | -k | -V',
  ' -v [-ABknS] [-g group] [-h host] [-p prompt] [-u user]',
  ' -l [-ABknS] [-g group] [-h host] [-p prompt] [-U user] [-u user] [command]',
  ' [-ABbEHknPS] [-r role] [-t type] [-C num] [-D directory] [-g group] [-h host] [-p prompt] [-R directory] [-T timeout] [-u user] [VAR=value] [-i|-s] [<command>]',
  ' -e [-ABknS] [-r role] [-t type] [-C num] [-D directory] [-g group] [-h host] [-p prompt] [-R directory] [-T timeout] [-u user] file ...',
];

const SUDO_HELP_OPTIONS: ReadonlyArray<readonly [string, string]> = [
  ['  -A, --askpass                 ', 'use a helper program for password prompting'],
  ['  -b, --background              ', 'run command in the background'],
  ['  -B, --bell                    ', 'ring bell when prompting'],
  ['  -C, --close-from=num          ', 'close all file descriptors >= num'],
  ['  -D, --chdir=directory         ', 'change the working directory before running command'],
  ['  -E, --preserve-env            ', 'preserve user environment when running command'],
  ['      --preserve-env=list       ', 'preserve specific environment variables'],
  ['  -e, --edit                    ', 'edit files instead of running a command'],
  ['  -g, --group=group             ', 'run command as the specified group name or ID'],
  ['  -H, --set-home                ', "set HOME variable to target user's home dir"],
  ['  -h, --help                    ', 'display help message and exit'],
  ['  -h, --host=host               ', 'run command on host (if supported by plugin)'],
  ['  -i, --login                   ', 'run login shell as the target user; a command may also be specified'],
  ['  -K, --remove-timestamp        ', 'remove timestamp file completely'],
  ['  -k, --reset-timestamp         ', 'invalidate timestamp file'],
  ['  -l, --list                    ', "list user's privileges or check a specific command; use twice for longer format"],
  ['  -n, --non-interactive         ', 'non-interactive mode, no prompts are used'],
  ['  -P, --preserve-groups         ', "preserve group vector instead of setting to target's"],
  ['  -p, --prompt=prompt           ', 'use the specified password prompt'],
  ['  -R, --chroot=directory        ', 'change the root directory before running command'],
  ['  -r, --role=role               ', 'create SELinux security context with specified role'],
  ['  -S, --stdin                   ', 'read password from standard input'],
  ['  -s, --shell                   ', 'run shell as the target user; a command may also be specified'],
  ['  -t, --type=type               ', 'create SELinux security context with specified type'],
  ['  -T, --command-timeout=timeout ', 'terminate command after the specified time limit'],
  ['  -U, --other-user=user         ', 'in list mode, display privileges for user'],
  ['  -u, --user=user               ', 'run command (or edit file) as specified user name or ID'],
  ['  -V, --version                 ', 'display version information and exit'],
  ['  -v, --validate                ', "update user's timestamp without running a command"],
  ['  --                            ', 'stop processing command line arguments'],
];

const SUDO_HELP_INDENT = 32;
const PROGRAM = 'sudo';

export type SudoMode = 'run' | 'edit' | 'help' | 'version' | 'kill' | 'invalidate' | 'list' | 'check' | 'validate';

export type SudoModeFlag =
  | 'background' | 'preserve-env' | 'reset-home' | 'login-shell' | 'shell' | 'implied-shell'
  | 'non-interactive' | 'preserve-groups' | 'long-list';

export interface SudoSettings {
  readonly runasUser: string | null;
  readonly runasGroup: string | null;
  readonly listUser: string | null;
  readonly prompt: string | null;
  readonly chdir: string | null;
  readonly chroot: string | null;
  readonly closeFrom: string | null;
  readonly timeout: string | null;
  readonly role: string | null;
  readonly type: string | null;
  readonly remoteHost: string | null;
  readonly askpass: boolean;
  readonly bell: boolean;
  readonly stdinPassword: boolean;
  readonly ignoreTicket: boolean;
  readonly preservedVariables: readonly string[];
}

export interface SudoInvocation {
  readonly mode: SudoMode;
  readonly flags: ReadonlySet<SudoModeFlag>;
  readonly settings: SudoSettings;
  readonly environment: Readonly<Record<string, string>>;
  readonly command: readonly string[];
}

export type SudoCommandLine =
  | { readonly ok: true; readonly invocation: SudoInvocation }
  | { readonly ok: false; readonly diagnostic: string };

const DEFAULT_VALID_FLAGS: ReadonlySet<SudoModeFlag> = new Set<SudoModeFlag>([
  'background', 'preserve-env', 'reset-home', 'login-shell', 'non-interactive', 'preserve-groups', 'shell',
]);
const EDIT_VALID_FLAGS: ReadonlySet<SudoModeFlag> = new Set<SudoModeFlag>(['non-interactive']);
const LIST_VALID_FLAGS: ReadonlySet<SudoModeFlag> = new Set<SudoModeFlag>(['non-interactive', 'long-list']);
const VALIDATE_VALID_FLAGS: ReadonlySet<SudoModeFlag> = new Set<SudoModeFlag>(['non-interactive']);
const NO_VALID_FLAGS: ReadonlySet<SudoModeFlag> = new Set<SudoModeFlag>();

const isEnvironmentAssignment = (word: string | undefined): boolean =>
  word !== undefined && !word.startsWith('/') && word.includes('=');

class UsageError extends Error {
  constructor(readonly warnings: readonly string[]) {
    super('sudo usage');
  }
}

function usage(...warnings: string[]): never {
  throw new UsageError(warnings);
}

function usageExclusive(): never {
  return usage(`${PROGRAM}: Only one of the -e, -h, -i, -K, -l, -s, -v or -V options may be specified`);
}

export function sudoLineBuffer(text: string, indent: number, columns: number): string {
  if (text.length === 0) return '';
  if (columns <= indent + 20) return text.endsWith('\n') ? text : `${text}\n`;
  let printed = '';
  let at = 0;
  while (at < text.length) {
    if (text[at] === '\n') {
      printed += '\n';
      at++;
      continue;
    }
    const newline = text.indexOf('\n', at);
    const line = text.slice(at, newline < 0 ? undefined : newline);
    printed += printWrappedLine(line, indent, columns, newline >= 0);
    at = newline < 0 ? text.length : newline + 1;
  }
  return printed;
}

function printWrappedLine(line: string, indent: number, columns: number, followedByNewline: boolean): string {
  const isComment = line[0] === '#' && (line[1] === ' ' || line[1] === '\t');
  const lineIndent = isComment ? 2 : indent;
  const length = line.length;
  let printed = '';
  let cp: number | null = 0;
  let have = columns;
  const more = (position: number): boolean => position < length || (position === length && followedByNewline && position > 0);
  while (cp !== null && more(cp)) {
    let ep: number | null = null;
    let need = length - cp;
    if (need > have) {
      const before = line.lastIndexOf(' ', cp + have - 1);
      ep = before >= cp ? before : null;
      if (ep === null) {
        const after = line.indexOf(' ', cp + have);
        ep = after >= 0 && after < cp + need ? after : null;
      }
      if (ep !== null) need = ep - cp;
    }
    if (cp !== 0) printed += isComment ? '# ' : ' '.repeat(lineIndent);
    printed += line.slice(cp, cp + need);
    cp = ep;
    if (cp !== null) {
      have = columns - lineIndent;
      while (cp < length && (line[cp] === ' ' || line[cp] === '\t')) cp++;
    }
    printed += '\n';
  }
  return printed;
}

export function sudoUsage(columns: number): string {
  const indent = PROGRAM.length + 8;
  return SUDO_USAGE_VECTORS.map((vector) => sudoLineBuffer(`usage: ${PROGRAM}${vector}`, indent, columns)).join('');
}

export function sudoHelp(columns: number): string {
  const options = SUDO_HELP_OPTIONS.map(([option, text]) => `${option}${text}\n`).join('');
  return [
    sudoLineBuffer(`${PROGRAM} - execute a command as another user\n\n`, SUDO_HELP_INDENT, columns),
    sudoUsage(columns),
    sudoLineBuffer(`\nOptions:\n${options}`, SUDO_HELP_INDENT, columns),
  ].join('');
}

export function sudoShellCommand(command: readonly string[]): string {
  return command.map((word) => word.replace(/[^A-Za-z0-9_$-]/g, (character) => `\\${character}`)).join(' ');
}

export function sudoLoggedArguments(escaped: string): string {
  return escaped.replace(/\\(\S)/g, '$1');
}

type MutableSettings = {
  -readonly [K in keyof SudoSettings]: SudoSettings[K] extends readonly string[] ? string[] : SudoSettings[K];
};

const DEFAULT_COLUMNS = 80;

export function sudoRunInvocation(args: readonly string[]): SudoInvocation | null {
  const parsed = parseSudoCommandLine(args, DEFAULT_COLUMNS);
  return parsed.ok && parsed.invocation.mode === 'run' ? parsed.invocation : null;
}

export function sudoRunCommand(args: readonly string[]): string[] {
  return [...(sudoRunInvocation(args)?.command ?? [])];
}

export function parseSudoCommandLine(args: readonly string[], columns: number): SudoCommandLine {
  try {
    return { ok: true, invocation: parseOrThrow(args) };
  } catch (error) {
    if (!(error instanceof UsageError)) throw error;
    const warnings = error.warnings.map((line) => `${line}\n`).join('');
    return { ok: false, diagnostic: `${warnings}${sudoUsage(columns)}` };
  }
}

function parseOrThrow(args: readonly string[]): SudoInvocation {
  const settings: MutableSettings = {
    runasUser: null, runasGroup: null, listUser: null, prompt: null, chdir: null, chroot: null, closeFrom: null,
    timeout: null, role: null, type: null, remoteHost: null, askpass: false, bell: false, stdinPassword: false,
    ignoreTicket: false, preservedVariables: [],
  };
  const flags = new Set<SudoModeFlag>();
  const environment: Record<string, string> = {};
  let mode: SudoMode | null = null;
  let validFlags = DEFAULT_VALID_FLAGS;
  let operands: readonly string[] = [];
  const setOnce = (key: 'runasUser' | 'runasGroup' | 'chdir' | 'chroot' | 'closeFrom' | 'timeout' | 'role' | 'type' | 'remoteHost' | 'prompt', value: string, allowEmpty = false): void => {
    if (!allowEmpty && value === '') usage();
    if (settings[key] !== null) usage();
    settings[key] = value;
  };

  let position = 0;
  scan: for (;;) {
    const remaining = args.slice(position);
    for (const event of shortOptions(remaining, SUDO_SHORT_OPTIONS, SUDO_LONG_OPTIONS)) {
      if (event.kind === 'operand') {
        const endOfArguments = event.index > 0 && remaining[event.index - 1] === '--';
        if (!endOfArguments && isEnvironmentAssignment(event.value)) {
          const equals = event.value.indexOf('=');
          environment[event.value.slice(0, equals)] = event.value.slice(equals + 1);
          position += event.index + 1;
          continue scan;
        }
        operands = remaining.slice(event.index);
        break scan;
      }
      if (event.kind !== 'option') usage(getoptDiagnostic(PROGRAM, event));
      const argument = event.argument ?? '';
      if (event.long === HOST_LONG_OPTION) {
        setOnce('remoteHost', argument);
        continue;
      }
      switch (event.letter) {
        case 'A': settings.askpass = true; break;
        case 'a': usage(); break;
        case 'b': flags.add('background'); break;
        case 'B': settings.bell = true; break;
        case 'C':
          if (!/^\d+$/.test(argument) || Number(argument) < 3) {
            usage(`${PROGRAM}: the argument to -C must be a number greater than or equal to 3`);
          }
          setOnce('closeFrom', argument);
          break;
        case 'c': usage(); break;
        case 'D': setOnce('chdir', argument); break;
        case 'E':
          if (event.argument === undefined) flags.add('preserve-env');
          else settings.preservedVariables.push(...preservedVariableNames(event.argument));
          break;
        case 'e':
          if (mode !== null && mode !== 'edit') usageExclusive();
          mode = 'edit';
          validFlags = EDIT_VALID_FLAGS;
          break;
        case 'g': setOnce('runasGroup', argument); break;
        case 'H': flags.add('reset-home'); break;
        case 'h': {
          if (event.argument !== undefined) {
            setOnce('remoteHost', argument);
            break;
          }
          const next = remaining[event.index + 1];
          if (event.long === undefined && remaining[event.index] === '-h' && next !== undefined
            && !next.startsWith('-') && !isEnvironmentAssignment(next)) {
            setOnce('remoteHost', next);
            position += event.index + 2;
            continue scan;
          }
          if (mode !== null && mode !== 'help') usageExclusive();
          mode = 'help';
          validFlags = NO_VALID_FLAGS;
          break;
        }
        case 'i': flags.add('login-shell'); break;
        case 'k': settings.ignoreTicket = true; break;
        case 'K':
          settings.ignoreTicket = true;
          if (mode !== null && mode !== 'kill') usageExclusive();
          mode = 'kill';
          validFlags = NO_VALID_FLAGS;
          break;
        case 'l':
          if (mode !== null) {
            if (mode === 'list') flags.add('long-list');
            else usageExclusive();
          }
          mode = 'list';
          validFlags = LIST_VALID_FLAGS;
          break;
        case 'n': flags.add('non-interactive'); break;
        case 'P': flags.add('preserve-groups'); break;
        case 'p': setOnce('prompt', argument, true); break;
        case 'R': setOnce('chroot', argument); break;
        case 'r': setOnce('role', argument); break;
        case 't': setOnce('type', argument); break;
        case 'T': setOnce('timeout', argument, true); break;
        case 'S': settings.stdinPassword = true; break;
        case 's': flags.add('shell'); break;
        case 'U':
          if (settings.listUser !== null || argument === '') usage();
          settings.listUser = argument;
          break;
        case 'u': setOnce('runasUser', argument); break;
        case 'v':
          if (mode !== null && mode !== 'validate') usageExclusive();
          mode = 'validate';
          validFlags = VALIDATE_VALID_FLAGS;
          break;
        case 'V':
          if (mode !== null && mode !== 'version') usageExclusive();
          mode = 'version';
          validFlags = NO_VALID_FLAGS;
          break;
        default: usage();
      }
    }
    break;
  }

  if (mode === null) {
    if (settings.ignoreTicket && operands.length === 0 && !flags.has('shell') && !flags.has('login-shell')) {
      mode = 'invalidate';
      settings.ignoreTicket = false;
      validFlags = NO_VALID_FLAGS;
    }
    mode ??= 'run';
  }
  if (operands.length > 0 && mode === 'list') mode = 'check';
  if (flags.has('login-shell')) {
    if (flags.has('shell')) usage(`${PROGRAM}: you may not specify both the -i and -s options`);
    if (flags.has('preserve-env')) usage(`${PROGRAM}: you may not specify both the -i and -E options`);
    flags.add('shell');
  }
  for (const flag of flags) if (!validFlags.has(flag)) usage();
  if (mode === 'edit' && (flags.has('preserve-env') || Object.keys(environment).length > 0)) {
    usage(...(Object.keys(environment).length > 0 ? [`${PROGRAM}: you may not specify environment variables in edit mode`] : []));
  }
  if ((settings.runasUser !== null || settings.runasGroup !== null)
    && !['edit', 'run', 'check', 'validate'].includes(mode)) usage();
  if (settings.listUser !== null && mode !== 'list' && mode !== 'check') {
    usage(`${PROGRAM}: the -U option may only be used with the -l option`);
  }
  if (settings.stdinPassword && settings.askpass) usage(`${PROGRAM}: the -A and -S options may not be used together`);
  if ((operands.length === 0 && mode === 'edit') || (operands.length > 0 && !['run', 'edit', 'check'].includes(mode))) usage();
  if (operands.length === 0 && mode === 'run' && !flags.has('shell')) {
    flags.add('implied-shell');
    flags.add('shell');
  }
  return { mode, flags, settings, environment, command: operands };
}

function preservedVariableNames(list: string): string[] {
  const names = list.split(',').filter((name) => name !== '');
  for (const name of names) {
    if (name.includes('=')) usage(`${PROGRAM}: invalid environment variable name: ${name}`);
  }
  return names;
}
