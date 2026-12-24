import { builtinCall } from '@/bash/runtime/BuiltinOptions';

interface ResourceLimit {
  readonly letter: string;
  readonly description: string;
  readonly units?: string;
}

const LIMITS: readonly ResourceLimit[] = [
  { letter: 'R', description: 'real-time non-blocking time', units: 'microseconds' },
  { letter: 'c', description: 'core file size', units: 'blocks' },
  { letter: 'd', description: 'data seg size', units: 'kbytes' },
  { letter: 'e', description: 'scheduling priority' },
  { letter: 'f', description: 'file size', units: 'blocks' },
  { letter: 'i', description: 'pending signals' },
  { letter: 'l', description: 'max locked memory', units: 'kbytes' },
  { letter: 'm', description: 'max memory size', units: 'kbytes' },
  { letter: 'n', description: 'open files' },
  { letter: 'p', description: 'pipe size', units: '512 bytes' },
  { letter: 'q', description: 'POSIX message queues', units: 'bytes' },
  { letter: 'r', description: 'real-time priority' },
  { letter: 's', description: 'stack size', units: 'kbytes' },
  { letter: 't', description: 'cpu time', units: 'seconds' },
  { letter: 'u', description: 'max user processes' },
  { letter: 'v', description: 'virtual memory', units: 'kbytes' },
  { letter: 'x', description: 'file locks' },
];

const FIXED_LIMITS: Readonly<Record<string, number>> = {
  c: 0, e: 0, i: 15730, l: 67108864, p: 8, q: 819200, r: 0, s: 8192,
};

export interface LimitHost {
  readonly privileged: boolean;
  read(letter: 'n' | 'u', hard: boolean): number;
  write(letter: 'n' | 'u', limit: number): void;
}

export interface UlimitOutcome {
  readonly output: string;
  readonly stderr: string;
  readonly exitCode: number;
}

const UNLIMITED = Number.MAX_SAFE_INTEGER;

function isEnforced(letter: string): letter is 'n' | 'u' {
  return letter === 'n' || letter === 'u';
}

function current(letter: string, hard: boolean, host: LimitHost): number {
  if (isEnforced(letter)) return host.read(letter, hard);
  if (letter === 'c' && hard) return UNLIMITED;
  return FIXED_LIMITS[letter] ?? UNLIMITED;
}

function shown(limit: ResourceLimit, value: number, described: boolean): string {
  const text = value >= UNLIMITED ? 'unlimited' : String(value);
  if (!described) return `${text}\n`;
  const unit = limit.units === undefined ? `(-${limit.letter}) ` : `(${limit.units}, -${limit.letter}) `;
  return `${limit.description.padEnd(20)} ${unit.padStart(20)}${text}\n`;
}

export function runUlimit(args: readonly string[], host: LimitHost): UlimitOutcome {
  const { options, operands, letters } = builtinCall('ulimit', args);
  const hard = letters.has('H') && !letters.has('S');
  if (letters.has('a')) {
    return { output: LIMITS.map((limit) => shown(limit, current(limit.letter, hard, host), true)).join(''), stderr: '', exitCode: 0 };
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
    if (argument === null) {
      output += shown(limit, current(letter, hard, host), requests.length > 1);
      continue;
    }
    const ceiling = current(letter, true, host);
    const wanted = argument === 'hard' ? ceiling : argument === 'soft' ? current(letter, false, host)
      : argument === 'unlimited' ? UNLIMITED : /^\d+$/.test(argument) ? Number(argument) : null;
    if (wanted === null) return refused(`${argument}: invalid number`);
    if (wanted > ceiling && !host.privileged) return refused(`${limit.description}: cannot modify limit: Operation not permitted`);
    if (isEnforced(letter)) host.write(letter, wanted);
  }
  return { output, stderr: '', exitCode: 0 };
}
