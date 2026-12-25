import { getoptDiagnostic, shortOptions, type LongOption } from '../../commands/Getopt';

export const PROGRAM = 'start-stop-daemon';
export type DaemonAction = 'start' | 'stop' | 'status';

export type ScheduleItem =
  | { readonly kind: 'signal'; readonly signal: number }
  | { readonly kind: 'timeout'; readonly seconds: number }
  | { readonly kind: 'goto'; readonly position: number };

export interface DaemonRequest {
  readonly action: DaemonAction;
  readonly values: ReadonlyMap<string, string>;
  readonly flags: ReadonlySet<string>;
  readonly signal: number;
  readonly schedule: readonly ScheduleItem[];
  readonly startas: string | null;
  readonly operands: readonly string[];
}

export class DaemonUsageError extends Error {
  constructor(message: string | null, readonly action: DaemonAction | null) {
    super(message ?? '');
  }
}

const flag = (name: string, letter: string): LongOption => ({ name, letter, takesArgument: false });
const valued = (name: string, letter: string): LongOption => ({ name, letter, takesArgument: true });
const SHORT_OPTIONS = 'HKSVTa:n:op:qr:s:tu:vx:c:N:P:I:k:bCO:mR:g:d:';
const LONG_OPTIONS: readonly LongOption[] = [
  flag('help', 'H'), flag('stop', 'K'), flag('start', 'S'), flag('status', 'T'), flag('version', 'V'), valued('startas', 'a'), valued('name', 'n'),
  flag('oknodo', 'o'), valued('pid', 'pid'), valued('ppid', 'ppid'), valued('pidfile', 'p'), flag('quiet', 'q'), valued('signal', 's'),
  flag('test', 't'), valued('user', 'u'), valued('group', 'g'), valued('chroot', 'r'), flag('verbose', 'v'), valued('exec', 'x'),
  valued('chuid', 'c'), valued('nicelevel', 'N'), valued('procsched', 'P'), valued('iosched', 'I'), valued('umask', 'k'), flag('background', 'b'),
  flag('notify-await', 'notify-await'), valued('notify-timeout', 'notify-timeout'), flag('no-close', 'C'), valued('output', 'O'),
  flag('make-pidfile', 'm'), flag('remove-pidfile', 'remove-pidfile'), valued('retry', 'R'), valued('chdir', 'd'),
];
const ACTIONS: Readonly<Record<string, DaemonAction>> = { K: 'stop', S: 'start', T: 'status' };
const MATCHES = ['x', 'pid', 'ppid', 'p', 'u', 'n'];
const SIGNALS: Readonly<Record<string, number>> = {
  ABRT: 6, ALRM: 14, FPE: 8, HUP: 1, ILL: 4, INT: 2, KILL: 9, PIPE: 13, QUIT: 3, SEGV: 11, TERM: 15, USR1: 10, USR2: 12, CHLD: 17, CONT: 18,
  STOP: 19, TSTP: 20, TTIN: 21, TTOU: 22,
};

const signalOf = (text: string): number | null => (/^\d+$/.test(text) ? Number(text) : SIGNALS[text] ?? null);

function scheduleOf(text: string, signal: number, refuse: (message: string) => never): ScheduleItem[] {
  const item = (word: string): ScheduleItem | 'forever' => {
    if (word === 'forever') return 'forever';
    if (/^\d/.test(word)) return /^\d+$/.test(word) ? { kind: 'timeout', seconds: Number(word) } : refuse('invalid timeout value in schedule');
    const named = signalOf(word.replace(/^-/, ''));
    return named === null ? refuse("invalid schedule item (must be [-]<signal-name>, -<signal-number>, <timeout> or 'forever'") : { kind: 'signal', signal: named };
  };
  if (!text.includes('/')) {
    const timeout = item(text);
    if (timeout === 'forever' || timeout.kind !== 'timeout') return refuse('--retry takes timeout, or schedule list of at least two items');
    return [{ kind: 'signal', signal }, timeout, { kind: 'signal', signal: SIGNALS.KILL }, timeout];
  }
  const schedule: ScheduleItem[] = [];
  let repeat: number | null = null;
  for (const word of text.replace(/\/$/, '').split('/')) {
    if (word.length >= 20) refuse('invalid schedule item: far too long (you must delimit items with slashes)');
    const parsed = item(word);
    if (parsed !== 'forever') { schedule.push(parsed); continue; }
    if (repeat !== null) refuse("invalid schedule: 'forever' appears more than once");
    repeat = schedule.length;
  }
  if (repeat === schedule.length) refuse("invalid schedule: 'forever' appears last, nothing to repeat");
  return repeat === null ? schedule : [...schedule, { kind: 'goto', position: repeat }];
}

export function parseDaemonOptions(args: readonly string[]): DaemonRequest | 'help' | 'version' {
  const values = new Map<string, string>();
  const flags = new Set<string>();
  let operands: readonly string[] = [];
  let action: DaemonAction | null = null;
  const refuse = (message: string | null): never => { throw new DaemonUsageError(message, action); };
  for (const item of shortOptions(args, SHORT_OPTIONS, LONG_OPTIONS)) {
    if (item.kind === 'operand') { operands = [...operands, item.value]; continue; }
    if (item.kind !== 'option') return refuse(getoptDiagnostic(PROGRAM, item));
    if (item.letter === 'H') return 'help';
    if (item.letter === 'V') return 'version';
    const chosen = ACTIONS[item.letter];
    if (chosen !== undefined) {
      if (action !== null && action !== chosen) refuse(`${PROGRAM}: only one command can be specified`);
      action = chosen;
    } else if (item.argument === undefined) flags.add(item.letter);
    else if (item.letter === 'c' && item.argument.includes(':')) {
      const [account, group] = item.argument.split(/:(.*)/);
      values.set('c', account).set('g', group);
    } else values.set(item.letter, item.argument);
  }
  const usage = (message: string): never => refuse(`${PROGRAM}: ${message}`);
  for (const [key, name] of [['pid', 'pid'], ['ppid', 'ppid']]) {
    const value = values.get(key);
    if (value !== undefined && !/^0*[1-9]\d*$/.test(value)) usage(`${name} value must be a number greater than 0`);
  }
  const signal = values.has('s') ? signalOf(values.get('s')!) : SIGNALS.TERM;
  if (signal === null) return usage('signal value must be numeric or name of signal (KILL, INT, ...)');
  const retry = values.get('R');
  const schedule = retry === undefined ? [] : scheduleOf(retry, signal, usage);
  if (values.has('k') && !/^[0-7]+$/.test(values.get('k')!)) usage('umask value must be a positive number');
  if (values.has('O') && !values.get('O')!.startsWith('/')) usage('--output file needs to be an absolute filename');
  if (action === null) return usage('need one of --start or --stop or --status');
  if (!MATCHES.some((letter) => values.has(letter))) usage('need at least one of --exec, --pid, --ppid, --pidfile, --user or --name');
  const startas = values.get('a') ?? values.get('x') ?? null;
  if (action === 'start' && startas === null) usage('--start needs --exec or --startas');
  if (flags.has('m') && !values.has('p')) usage('--make-pidfile requires --pidfile');
  if (flags.has('remove-pidfile') && !values.has('p')) usage('--remove-pidfile requires --pidfile');
  if (values.has('pid') && values.has('p')) usage('need either --pid or --pidfile, not both');
  if (flags.has('b') && action !== 'start') usage('--background is only relevant with --start');
  if (flags.has('C') && !flags.has('b')) usage('--no-close is only relevant with --background');
  if (values.has('O') && !flags.has('b')) usage('--output is only relevant with --background');
  return { action, values, flags, signal, schedule, startas, operands };
}
