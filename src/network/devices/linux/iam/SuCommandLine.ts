import { getoptDiagnostic, shortOptions, type LongOption } from '../commands/Getopt';

export type SuProgram = 'su' | 'runuser';

export interface SuRequest {
  readonly program: SuProgram;
  readonly loginShell: boolean;
  readonly targetUser: string;
  readonly command: string | null;
  readonly operands: readonly string[];
  readonly direct: boolean;
  readonly shell: string | null;
  readonly sameSession: boolean;
  readonly preservesEnvironment: boolean;
  readonly keptVariables: readonly string[];
  readonly group: string | null;
  readonly supplementaryGroups: readonly string[];
}

export type SuCommandLine =
  | { readonly kind: 'request'; readonly request: SuRequest; readonly warnings: readonly string[] }
  | { readonly kind: 'answer'; readonly output: string }
  | { readonly kind: 'refusal'; readonly message: string };

const LONG_OPTIONS: readonly LongOption[] = [
  { name: 'command', letter: 'c', takesArgument: true }, { name: 'session-command', letter: 'C', takesArgument: true },
  { name: 'fast', letter: 'f', takesArgument: false }, { name: 'login', letter: 'l', takesArgument: false },
  { name: 'preserve-environment', letter: 'p', takesArgument: false }, { name: 'pty', letter: 'P', takesArgument: false },
  { name: 'shell', letter: 's', takesArgument: true }, { name: 'group', letter: 'g', takesArgument: true },
  { name: 'supp-group', letter: 'G', takesArgument: true }, { name: 'user', letter: 'u', takesArgument: true },
  { name: 'whitelist-environment', letter: 'w', takesArgument: true }, { name: 'help', letter: 'h', takesArgument: false },
  { name: 'version', letter: 'V', takesArgument: false },
];

const COMMON_HELP = [
  ' -m, -p, --preserve-environment      do not reset environment variables',
  " -w, --whitelist-environment <list>  don't reset specified variables", '',
  ' -g, --group <group>             specify the primary group', ' -G, --supp-group <group>        specify a supplemental group', '',
  ' -, -l, --login                  make the shell a login shell', ' -c, --command <command>         pass a single command to the shell with -c',
  ' --session-command <command>     pass a single command to the shell with -c', '                                   and do not create a new session',
  ' -f, --fast                      pass -f to the shell (for csh or tcsh)', ' -s, --shell <shell>             run <shell> if /etc/shells allows it',
  ' -P, --pty                       create a new pseudo-terminal', '',
  ' -h, --help                      display this help', ' -V, --version                   display version',
];

const HELP: Readonly<Record<SuProgram, string>> = {
  su: [
    '', 'Usage:', ' su [options] [-] [<user> [<argument>...]]', '', 'Change the effective user ID and group ID to that of <user>.',
    'A mere - implies -l.  If <user> is not given, root is assumed.', '', 'Options:', ...COMMON_HELP, '', 'For more details see su(1).', '',
  ].join('\n'),
  runuser: [
    '', 'Usage:', ' runuser [options] -u <user> [[--] <command>]', ' runuser [options] [-] [<user> [<argument>...]]', '',
    'Run <command> with the effective user ID and group ID of <user>.  If -u is', 'not given, fall back to su(1)-compatible semantics and execute standard shell.',
    'The options -c, -f, -l, and -s are mutually exclusive with -u.', '', 'Options:', ' -u, --user <user>               username', ...COMMON_HELP, '', '',
    'For more details see runuser(1).', '',
  ].join('\n'),
};

export function parseSuCommandLine(program: SuProgram, args: readonly string[]): SuCommandLine {
  const refuse = (reason: string): SuCommandLine => ({ kind: 'refusal', message: `${program}: ${reason}` });
  const tryHelp = `Try '${program} --help' for more information.`;
  const operands: string[] = [];
  const supplementaryGroups: string[] = [];
  const keptVariables: string[] = [];
  let command: string | null = null;
  let shell: string | null = null;
  let user: string | null = null;
  let group: string | null = null;
  let sameSession = false;
  let loginShell = false;
  let fast = false;
  let preservesEnvironment = false;
  for (const option of shortOptions(args, 'c:fg:G:lmpPs:u:hVw:', LONG_OPTIONS)) {
    if (option.kind === 'operand') { operands.push(option.value); continue; }
    if (option.kind !== 'option') return { kind: 'refusal', message: `${getoptDiagnostic(program, option)}\n${tryHelp}` };
    const value = option.argument ?? '';
    switch (option.letter) {
      case 'c': command = value; break;
      case 'C': command = value; sameSession = true; break;
      case 'f': fast = true; break;
      case 'g': group = value; break;
      case 'G': supplementaryGroups.push(value); break;
      case 'l': loginShell = true; break;
      case 'm': case 'p': preservesEnvironment = true; break;
      case 'w': keptVariables.push(...value.split(',')); break;
      case 'P': sameSession = true; break;
      case 's': shell = value; break;
      case 'u':
        if (program === 'su') return { kind: 'refusal', message: tryHelp };
        user = value;
        break;
      case 'h': return { kind: 'answer', output: HELP[program] };
      case 'V': return { kind: 'answer', output: `${program} from util-linux 2.37.2` };
    }
  }
  if (preservesEnvironment && keptVariables.length > 0) return refuse('options --preserve-environment and --whitelist-environment are mutually exclusive');
  if (operands[0] === '-') { loginShell = true; operands.shift(); }
  const warnings: string[] = [];
  if (loginShell && preservesEnvironment) {
    warnings.push(`${program}: ignoring --preserve-environment, it's mutually exclusive with --login`);
    preservesEnvironment = false;
  }
  if (user !== null && (shell !== null || fast || command !== null || loginShell)) {
    return refuse('options --{shell,fast,command,session-command,login} and --user are mutually exclusive');
  }
  if (user !== null && operands.length === 0) return refuse('no command was specified');
  const targetUser = user ?? operands.shift() ?? 'root';
  return {
    kind: 'request', warnings,
    request: {
      program, loginShell, targetUser, command, operands, direct: user !== null, shell, sameSession, preservesEnvironment, keptVariables, group, supplementaryGroups,
    },
  };
}
