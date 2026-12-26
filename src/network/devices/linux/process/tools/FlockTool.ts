import type { LockKind } from '../../fs/FileLockTable';
import { flagOption, helpTail, HELP_AND_VERSION, ProcessTool, valuedOption, type ToolOutcome } from './ProcessTool';

export const FLOCK_EXIT = { usage: 64, data: 65, noInput: 66, unavailable: 69, cannotCreate: 73 } as const;
const DEFAULT_SHELL = '/bin/sh';
const HIGHEST_STATUS = 255;

const LONG_OPTIONS = [
  flagOption('shared', 's'), flagOption('exclusive', 'x'), flagOption('unlock', 'u'), flagOption('nonblocking', 'n'), flagOption('nb', 'n'),
  valuedOption('timeout', 'w'), valuedOption('wait', 'w'), valuedOption('conflict-exit-code', 'E'), flagOption('close', 'o'),
  flagOption('no-fork', 'F'), flagOption('verbose', 'v'), ...HELP_AND_VERSION,
];

const USAGE = `
Usage:
 flock [options] <file>|<directory> <command> [<argument>...]
 flock [options] <file>|<directory> -c <command>
 flock [options] <file descriptor number>

Manage file locks from shell scripts.

Options:
 -s, --shared             get a shared lock
 -x, --exclusive          get an exclusive lock (default)
 -u, --unlock             remove a lock
 -n, --nonblock           fail rather than wait
 -w, --timeout <secs>     wait for a limited amount of time
 -E, --conflict-exit-code <number>  exit code after conflict or timeout
 -o, --close              close file descriptor before running command
 -c, --command <command>  run a single command string through the shell
 -F, --no-fork            execute command without forking
     --verbose            increase verbosity

${helpTail(26, 'flock(1)')}`;

export interface FlockRequest {
  readonly kind: LockKind | 'unlock';
  readonly target: { readonly path: string } | { readonly descriptor: number };
  readonly command: readonly string[] | null;
  readonly patienceSeconds: number | null;
  readonly conflictStatus: number;
  readonly verbose: boolean;
  readonly closesBeforeRunning: boolean;
}

export type FlockPlan = { readonly request: FlockRequest } | { readonly answer: ToolOutcome };

export function planFlock(args: readonly string[], shell: string | undefined): FlockPlan {
  let request = null as FlockRequest | null;
  const answer = ProcessTool.run('flock', (tool) => {
    if (args.length === 0) {
      tool.warnx('not enough arguments');
      tool.tryHelp(FLOCK_EXIT.usage);
    }
    const { options, operands } = tool.options(args, '+sexnoFuw:E:hV?', LONG_OPTIONS, USAGE, FLOCK_EXIT.usage);
    let kind: FlockRequest['kind'] = 'exclusive';
    let patienceSeconds: number | null = null;
    let conflictStatus = 1;
    let verbose = false;
    let closesBeforeRunning = false;
    let forks = true;
    let refusesToWait = false;
    for (const { letter, argument } of options) {
      switch (letter) {
        case 's': kind = 'shared'; break;
        case 'e':
        case 'x': kind = 'exclusive'; break;
        case 'u': kind = 'unlock'; break;
        case 'o': closesBeforeRunning = true; break;
        case 'F': forks = false; break;
        case 'n': refusesToWait = true; break;
        case 'v': verbose = true; break;
        case 'w': patienceSeconds = tool.seconds(argument, 'invalid timeout value'); break;
        case 'E':
          conflictStatus = tool.int32(argument, 'invalid exit code');
          if (conflictStatus < 0 || conflictStatus > HIGHEST_STATUS) tool.errx('exit code out of range (expected 0 to 255)', FLOCK_EXIT.usage);
          break;
        default: tool.tryHelp(FLOCK_EXIT.usage);
      }
    }
    if (!forks && closesBeforeRunning) tool.errx('the --no-fork and --close options are incompatible', FLOCK_EXIT.usage);
    const [name, first, ...others] = operands;
    if (name === undefined) return tool.errx('requires file descriptor, file or directory', FLOCK_EXIT.usage);
    const throughShell = first === '-c' || first === '--command';
    if (throughShell && others.length !== 1) tool.errx(`${first} requires exactly one command argument`, FLOCK_EXIT.usage);
    request = {
      kind, conflictStatus, verbose, closesBeforeRunning,
      patienceSeconds: refusesToWait ? 0 : patienceSeconds,
      target: first === undefined ? { descriptor: tool.int32(name, 'bad file descriptor') } : { path: name },
      command: first === undefined ? null : throughShell ? [shell || DEFAULT_SHELL, '-c', others[0]] : [first, ...others],
    };
  }, FLOCK_EXIT.usage);
  return request === null ? { answer } : { request };
}
