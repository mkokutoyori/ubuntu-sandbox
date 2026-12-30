import { builtinCall } from '@/bash/runtime/BuiltinOptions';
import { strerror, type Errno } from '@/network/core/Errno';
import { RLIM_INFINITY, type Rlimit, type RlimitResource } from './ResourceLimits';

interface ShellLimit {
  readonly letter: string;
  readonly resource: RlimitResource | 'pipe';
  readonly factor: number;
  readonly description: string;
  readonly units?: string;
}

const LIMITS: readonly ShellLimit[] = [
  { letter: 'R', resource: 'rttime', factor: 1, description: 'real-time non-blocking time', units: 'microseconds' },
  { letter: 'c', resource: 'core', factor: 1024, description: 'core file size', units: 'blocks' },
  { letter: 'd', resource: 'data', factor: 1024, description: 'data seg size', units: 'kbytes' },
  { letter: 'e', resource: 'nice', factor: 1, description: 'scheduling priority' },
  { letter: 'f', resource: 'fsize', factor: 1024, description: 'file size', units: 'blocks' },
  { letter: 'i', resource: 'sigpending', factor: 1, description: 'pending signals' },
  { letter: 'l', resource: 'memlock', factor: 1024, description: 'max locked memory', units: 'kbytes' },
  { letter: 'm', resource: 'rss', factor: 1024, description: 'max memory size', units: 'kbytes' },
  { letter: 'n', resource: 'nofile', factor: 1, description: 'open files' },
  { letter: 'p', resource: 'pipe', factor: 512, description: 'pipe size', units: '512 bytes' },
  { letter: 'q', resource: 'msgqueue', factor: 1, description: 'POSIX message queues', units: 'bytes' },
  { letter: 'r', resource: 'rtprio', factor: 1, description: 'real-time priority' },
  { letter: 's', resource: 'stack', factor: 1024, description: 'stack size', units: 'kbytes' },
  { letter: 't', resource: 'cpu', factor: 1, description: 'cpu time', units: 'seconds' },
  { letter: 'u', resource: 'nproc', factor: 1, description: 'max user processes' },
  { letter: 'v', resource: 'as', factor: 1024, description: 'virtual memory', units: 'kbytes' },
  { letter: 'x', resource: 'locks', factor: 1, description: 'file locks' },
];

const PIPE_BUFFER: Rlimit = { soft: 4096, hard: 4096 };

export interface ShellLimitsPort {
  readonly privileged: boolean;
  read(resource: RlimitResource): Rlimit;
  write(resource: RlimitResource, limit: Rlimit): Errno | null;
}

export interface UlimitOutcome {
  readonly output: string;
  readonly stderr: string;
  readonly exitCode: number;
}

interface LimitMode {
  readonly soft: boolean;
  readonly hard: boolean;
}

const current = ({ resource }: ShellLimit, host: ShellLimitsPort): Rlimit => (resource === 'pipe' ? PIPE_BUFFER : host.read(resource));

export function shownLimit(value: number, factor: number): string {
  return value === RLIM_INFINITY ? 'unlimited' : String(Math.floor(value / factor));
}

function shown(limit: ShellLimit, { soft, hard }: Rlimit, mode: LimitMode, described: boolean): string {
  const text = `${shownLimit(mode.hard && !mode.soft ? hard : soft, limit.factor)}\n`;
  if (!described) return text;
  const unit = limit.units === undefined ? `(-${limit.letter}) ` : `(${limit.units}, -${limit.letter}) `;
  return `${limit.description.padEnd(20)} ${unit.padStart(20)}${text}`;
}

function requestedValue(argument: string, { soft, hard }: Rlimit, factor: number): number | null {
  if (argument === 'hard') return hard;
  if (argument === 'soft') return soft;
  if (argument === 'unlimited') return RLIM_INFINITY;
  return /^\d+$/.test(argument) ? Number(argument) * factor : null;
}

function change(limit: ShellLimit, before: Rlimit, wanted: number, mode: LimitMode, host: ShellLimitsPort): Errno | null {
  if (limit.resource === 'pipe') return 'EINVAL';
  const { soft, hard } = mode.soft || mode.hard ? mode : { soft: true, hard: true };
  const value = !host.privileged && wanted === RLIM_INFINITY && !hard ? before.hard : wanted;
  return host.write(limit.resource, { soft: soft ? value : before.soft, hard: hard ? value : before.hard });
}

export function runUlimit(args: readonly string[], host: ShellLimitsPort): UlimitOutcome {
  const { options, operands, letters } = builtinCall('ulimit', args);
  const mode = { soft: letters.has('S'), hard: letters.has('H') };
  if (letters.has('a')) {
    return { output: LIMITS.map((limit) => shown(limit, current(limit, host), mode, true)).join(''), stderr: '', exitCode: 0 };
  }
  const requests = options.filter(({ letter }) => !'SH'.includes(letter)).map(({ letter, argument }) => ({ letter, argument }));
  if (requests.length === 0) requests.push({ letter: 'f', argument: null });
  const last = requests[requests.length - 1];
  if (last.argument === null && operands[0] !== undefined) requests[requests.length - 1] = { letter: last.letter, argument: operands[0] };
  let output = '';
  const refused = (message: string): UlimitOutcome => ({ output, stderr: `bash: ulimit: ${message}\n`, exitCode: 1 });
  for (const { letter, argument } of requests) {
    const limit = LIMITS.find((candidate) => candidate.letter === letter);
    if (limit === undefined) return { output, stderr: `bash: ulimit: \`${letter}': bad command\n`, exitCode: 2 };
    const before = current(limit, host);
    if (argument === null) {
      output += shown(limit, before, mode, requests.length > 1);
      continue;
    }
    const wanted = requestedValue(argument, before, limit.factor);
    if (wanted === null) return refused(`${argument}: invalid number`);
    const errno = change(limit, before, wanted, mode, host);
    if (errno !== null) return refused(`${limit.description}: cannot modify limit: ${strerror(errno)}`);
  }
  return { output, stderr: '', exitCode: 0 };
}
