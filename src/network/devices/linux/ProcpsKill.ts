import { shortOptions, type LongOption } from './commands/Getopt';
import { signalName } from '@/bash/runtime/Signals';
import { SIGNAL_NUMBERS, type Signal } from './LinuxProcessManager';
import type { KillResult, ProcessCmdContext } from './LinuxProcessCommands';

const PROCPS_VERSION = 'kill from procps-ng 3.3.17';
const SIGRTMIN = 34;
const LAST_SIGNAL = 127;
const LINE_LIMIT = 73;
const TABLE_COLUMNS = 7;
const TABLE_CELL = 11;

const USAGE = [
  '', 'Usage:', ' kill [options] <pid> [...]', '', 'Options:',
  ' <pid> [...]            send signal to every <pid> listed',
  ' -<signal>, -s, --signal <signal>', '                        specify the <signal> to be sent',
  ' -q, --queue <value>    integer value to be sent with the signal',
  ' -l, --list=[<signal>]  list all signal names, or convert one to a name',
  ' -L, --table            list all signal names in a nice table', '',
  ' -h, --help     display this help and exit', ' -V, --version  output version information and exit', '', 'For more details see kill(1).',
].join('\n');

const LONG_OPTIONS: readonly LongOption[] = [
  { name: 'list', letter: 'l', takesArgument: false, optionalArgument: true }, { name: 'table', letter: 'L', takesArgument: false },
  { name: 'signal', letter: 's', takesArgument: true }, { name: 'help', letter: 'h', takesArgument: false },
  { name: 'version', letter: 'V', takesArgument: false }, { name: 'queue', letter: 'q', takesArgument: true },
];

const STANDARD_SIGNALS = 31;
const NAMES = new Map(Array.from({ length: STANDARD_SIGNALS }, (_, index) => index + 1)
  .map((number) => [number, (signalName(String(number)) ?? '').replace(/^IO$/, 'POLL')]));
const NUMBERS = new Map([...NAMES].map(([number, name]) => [name, number]));
const ALIASES: Readonly<Record<string, string>> = { CLD: 'CHLD', IO: 'POLL', IOT: 'ABRT' };

const nameOf = (number: number): string => NAMES.get(number) ?? '';

function numberOf(given: string): number | null {
  const name = given.replace(/^SIG/i, '').toUpperCase();
  const known = NUMBERS.get(ALIASES[name] ?? name);
  if (known !== undefined) return known;
  if (name === 'RTMIN') return SIGRTMIN;
  if (name === 'EXIT' || name === 'NULL') return 0;
  const isRealTime = name.startsWith('RTMIN+');
  const digits = isRealTime ? name.slice('RTMIN+'.length) : name;
  if (!/^\s*[+-]?\d+$/.test(digits)) return null;
  const value = Number(digits);
  return value < 0 || value + SIGRTMIN > LAST_SIGNAL ? null : value + (isRealTime ? SIGRTMIN : 0);
}

function converted(given: string): string | null {
  const name = given.toUpperCase().replace(/^SIG/, '');
  if (/^\d/.test(name)) return /^\d+$/.test(given) ? NAMES.get(Number(given)) ?? null : null;
  return NUMBERS.get(name)?.toString() ?? null;
}

function signalList(): string {
  const lines = [''];
  for (const number of NAMES.keys()) {
    const last = lines.length - 1;
    if (lines[last] === '') lines[last] = nameOf(number);
    else if (lines[last].length > LINE_LIMIT) lines.push(nameOf(number));
    else lines[last] += ` ${nameOf(number)}`;
  }
  return lines.join('\n');
}

function signalTable(): string {
  let table = '';
  for (let number = 1; number <= NAMES.size; number++) {
    const cell = `${String(number).padStart(2)} ${nameOf(number)}`;
    table += number % TABLE_COLUMNS === 0 ? `${cell}\n` : cell.padEnd(TABLE_CELL);
  }
  return table;
}

type Asked = { readonly signal: number; readonly pids: readonly string[] };

export function runProcpsKill(given: readonly string[], ctx: ProcessCmdContext): KillResult {
  const answer = (output: string): KillResult => ({ output, exitCode: 0 });
  const refuse = (message: string): KillResult => ({ output: '', stderr: `kill: ${message}\n`, exitCode: 1 });
  const misused = (complaint = ''): KillResult => ({ output: '', stderr: `${complaint}${USAGE}\n`, exitCode: 1 });
  if (given.length === 0) return misused();
  const at = given.findIndex((word) => word.startsWith('-') && numberOf(word.slice(1)) !== null);
  const args = given.filter((_, index) => index !== at);
  const asked: { signal: number; pids: string[] } = { signal: at < 0 ? SIGNAL_NUMBERS.SIGTERM : numberOf(given[at].slice(1))!, pids: [] };

  for (const option of shortOptions(args, 'l::Ls:hVq:', LONG_OPTIONS)) {
    if (option.kind === 'operand') {
      asked.pids.push(option.value);
      continue;
    }
    if (option.kind !== 'option') {
      const negative = option.kind === 'invalid' && /\d/.test(option.letter) ? args.find((word) => /^-\d+$/.test(word)) : undefined;
      if (negative !== undefined) return { ...signalled({ signal: asked.signal, pids: [negative] }, ctx), stderr: '' };
      const letter = option.kind === 'invalid' || (option.kind === 'missing-argument' && option.long === undefined) ? option.letter : '';
      return misused(`kill: invalid argument ${letter}\n`);
    }

    switch (option.letter) {
      case 'l': {
        const next = args[option.index + 1];
        const signal = option.argument ?? (next !== undefined && !next.startsWith('-') ? next : undefined);
        if (signal === undefined) return answer(signalList());
        const name = converted(signal);
        return name === null ? { ...refuse(`unknown signal name ${signal}`), exitCode: 0 } : answer(name);
      }
      case 'L': return answer(signalTable());
      case 's': asked.signal = numberOf(option.argument ?? '') ?? -1; break;
      case 'h': return answer(USAGE);
      case 'V': return answer(PROCPS_VERSION);
      default:
        if (!/^\s*[+-]?\d+$/.test(option.argument ?? '')) return refuse(`must be an integer value to be passed with the signal.: '${option.argument}'`);
    }
  }
  return asked.pids.length === 0 ? misused() : signalled(asked, ctx);
}

function signalled({ signal, pids }: Asked, ctx: ProcessCmdContext): KillResult {
  const named = Object.entries(SIGNAL_NUMBERS).find(([, number]) => number === signal)?.[0] as Signal | undefined;
  let stderr = '';
  for (const word of pids) {
    if (!/^\s*[+-]?\d+$/.test(word)) return { output: '', stderr: `${stderr}kill: failed to parse argument: '${word}'\n`, exitCode: 1 };
    const pid = Number(word);
    const problem = signal < 0 ? 'Invalid argument' : !ctx.pm.get(Math.abs(pid)) ? 'No such process'
      : named !== undefined && !ctx.pm.kill(Math.abs(pid), named) ? 'Operation not permitted' : null;
    if (problem !== null) stderr += `kill: (${pid}): ${problem}\n`;
  }
  return { output: '', ...(stderr === '' ? {} : { stderr }), exitCode: stderr === '' ? 0 : 1 };
}
