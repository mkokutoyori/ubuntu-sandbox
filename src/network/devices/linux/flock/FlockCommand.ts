import { getoptDiagnostic, shortOptions, type LongOption } from '../commands/Getopt';
import { FileLocks, type LockMode } from './FileLocks';

const EX_USAGE = 64;
const EX_DATAERR = 65;
const EX_NOINPUT = 66;
const EX_UNAVAILABLE = 69;
const VERSION = 'flock from util-linux 2.37.2\n';
const TRY_HELP = "Try 'flock --help' for more information.\n";
const VERBOSE = 'v';

const USAGE = [
  '',
  'Usage:',
  ' flock [options] <file>|<directory> <command> [<argument>...]',
  ' flock [options] <file>|<directory> -c <command>',
  ' flock [options] <file descriptor number>',
  '',
  'Manage file locks from shell scripts.',
  '',
  'Options:',
  ' -s, --shared             get a shared lock',
  ' -x, --exclusive          get an exclusive lock (default)',
  ' -u, --unlock             remove a lock',
  ' -n, --nonblock           fail rather than wait',
  ' -w, --timeout <secs>     wait for a limited amount of time',
  ' -E, --conflict-exit-code <number>  exit code after conflict or timeout',
  ' -o, --close              close file descriptor before running command',
  ' -c, --command <command>  run a single command string through the shell',
  ' -F, --no-fork            execute command without forking',
  '     --verbose            increase verbosity',
  '',
  ' -h, --help                display this help',
  ' -V, --version             display version',
  '',
  'For more details see flock(1).',
  '',
].join('\n');

const LONG_OPTIONS: readonly LongOption[] = [
  { name: 'shared', letter: 's', takesArgument: false }, { name: 'exclusive', letter: 'x', takesArgument: false }, { name: 'unlock', letter: 'u', takesArgument: false },
  { name: 'nonblocking', letter: 'n', takesArgument: false }, { name: 'nb', letter: 'n', takesArgument: false }, { name: 'timeout', letter: 'w', takesArgument: true },
  { name: 'wait', letter: 'w', takesArgument: true }, { name: 'conflict-exit-code', letter: 'E', takesArgument: true }, { name: 'close', letter: 'o', takesArgument: false },
  { name: 'no-fork', letter: 'F', takesArgument: false }, { name: 'verbose', letter: VERBOSE, takesArgument: false }, { name: 'help', letter: 'h', takesArgument: false },
  { name: 'version', letter: 'V', takesArgument: false },
];

export interface FlockResult {
  output: string;
  exitCode: number;
  stderr?: string;
  interleaved?: string;
}

export interface FlockHost {
  readonly locks: FileLocks;
  now(): number;
  wait(milliseconds: number): void;
  shell(): string;
  openLockFile(path: string): { readonly inode: number } | { readonly failure: string };
  descriptor(fd: number): { readonly inode: number; readonly key: string; readonly releasedAt: () => number } | null;
  canRun(program: string): string | null;
  nextHolderKey(): string;
}

export interface FlockInvocation {
  readonly mode: LockMode | 'unlock';
  readonly nonBlocking: boolean;
  readonly timeoutMs: number | null;
  readonly conflictExitCode: number;
  readonly verbose: boolean;
  readonly file: string;
  readonly command: string[] | null;
}

const failure = (text: string, exitCode: number): FlockResult => ({ output: '', stderr: text, interleaved: text, exitCode });
const usageError = (message: string): FlockResult => failure(`flock: ${message}\n`, EX_USAGE);

export function parseFlock(args: readonly string[], shell: string): FlockInvocation | FlockResult {
  if (args.length === 0) return failure(`flock: not enough arguments\n${TRY_HELP}`, EX_USAGE);
  let mode: FlockInvocation['mode'] = 'exclusive';
  let nonBlocking = false;
  let timeoutMs: number | null = null;
  let conflictExitCode = 1;
  let verbose = false;
  let closes = false;
  let forks = true;
  const operands: string[] = [];
  for (const item of shortOptions(args, '+sexnoFuw:E:hV', LONG_OPTIONS)) {
    if (item.kind === 'operand') { operands.push(item.value); continue; }
    if (item.kind !== 'option') return failure(`${getoptDiagnostic('flock', item)}\n${TRY_HELP}`, EX_USAGE);
    const value = item.argument ?? '';
    switch (item.letter) {
      case 's': mode = 'shared'; break;
      case 'e':
      case 'x': mode = 'exclusive'; break;
      case 'u': mode = 'unlock'; break;
      case 'n': nonBlocking = true; break;
      case 'o': closes = true; break;
      case 'F': forks = false; break;
      case VERBOSE: verbose = true; break;
      case 'w':
        if (!/^\d+(\.\d*)?$|^\.\d+$/.test(value)) return usageError(`invalid timeout value: '${value}'`);
        timeoutMs = Number(value) * 1000;
        break;
      case 'E':
        if (!/^[+-]?\d+$/.test(value)) return usageError(`invalid exit code: '${value}'`);
        conflictExitCode = Number(value);
        if (conflictExitCode < 0 || conflictExitCode > 255) return usageError('exit code out of range (expected 0 to 255)');
        break;
      case 'h': return { output: USAGE, exitCode: 0 };
      case 'V': return { output: VERSION, exitCode: 0 };
    }
  }
  if (!forks && closes) return usageError('the --no-fork and --close options are incompatible');
  if (operands.length === 0) return usageError('requires file descriptor, file or directory');
  const [file, ...rest] = operands;
  let command: string[] | null = rest.length === 0 ? null : rest;
  if (rest[0] === '-c' || rest[0] === '--command') {
    if (rest.length !== 2) return usageError(`${rest[0]} requires exactly one command argument`);
    command = [shell, '-c', rest[1]];
  }
  if (timeoutMs === 0) { timeoutMs = null; nonBlocking = true; }
  return { mode, nonBlocking, timeoutMs, conflictExitCode, verbose, file, command };
}

interface Lockable {
  readonly inode: number;
  readonly key: string;
  readonly releasedAt: () => number;
}

function acquire(host: FlockHost, target: Lockable, invocation: FlockInvocation): FlockResult {
  if (invocation.mode === 'unlock') {
    host.locks.release(target.inode, target.key);
    return { output: '', exitCode: 0 };
  }
  const startedAt = host.now();
  const refusal = (message: string): FlockResult => failure(invocation.verbose ? `flock: ${message}\n` : '', invocation.conflictExitCode);
  const waited = host.locks.availableAt(target.inode, invocation.mode, target.key, startedAt) - startedAt;
  if (waited > 0 && invocation.nonBlocking) return refusal('failed to get lock');
  if (invocation.timeoutMs !== null && waited > invocation.timeoutMs) {
    host.wait(invocation.timeoutMs);
    return refusal('timeout while waiting to get lock');
  }
  if (!Number.isFinite(waited)) return failure('', 130);
  if (waited > 0) host.wait(waited);
  host.locks.take(target.inode, invocation.mode, target, host.now());
  const took = `flock: getting lock took ${(waited / 1000).toFixed(6)} seconds\n`;
  return { output: invocation.verbose ? took : '', exitCode: 0 };
}

export function lockDescriptor(host: FlockHost, invocation: FlockInvocation): FlockResult {
  if (!/^[+-]?\d+$/.test(invocation.file)) return usageError(`bad file descriptor: '${invocation.file}'`);
  const target = host.descriptor(Number(invocation.file));
  if (target === null) return failure(`flock: ${Number(invocation.file)}: Bad file descriptor\n`, EX_DATAERR);
  return acquire(host, target, invocation);
}

export interface HeldFileLock {
  readonly before: string;
  finish(result: FlockResult): FlockResult;
}

export function lockFile(host: FlockHost, invocation: FlockInvocation, command: readonly string[]): HeldFileLock | FlockResult {
  const opened = host.openLockFile(invocation.file);
  if ('failure' in opened) return failure(`flock: cannot open lock file ${invocation.file}: ${opened.failure}\n`, EX_NOINPUT);
  let releasedAt = Number.POSITIVE_INFINITY;
  const target: Lockable = { inode: opened.inode, key: host.nextHolderKey(), releasedAt: () => releasedAt };
  const acquired = acquire(host, target, invocation);
  if (acquired.exitCode !== 0) return acquired;
  const refused = host.canRun(command[0]);
  const before = invocation.verbose ? `${acquired.output}flock: executing ${command[0]}\n` : '';
  if (refused !== null) {
    host.locks.release(target.inode, target.key);
    const line = `flock: failed to execute ${command[0]}: ${refused}\n`;
    return { output: before, stderr: line, interleaved: before + line, exitCode: EX_UNAVAILABLE };
  }
  return {
    before,
    finish: (result) => {
      releasedAt = host.now();
      if (before === '') return result;
      return { ...result, output: before + result.output, ...(result.interleaved === undefined ? {} : { interleaved: before + result.interleaved }) };
    },
  };
}
