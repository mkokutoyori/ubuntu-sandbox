import { getoptDiagnostic, shortOptions, type LongOption } from '../commands/Getopt';
import { Streams, type CoreutilsRun } from '../coreutils/CoreutilsKit';
import { INTERACTIVE_AUTHENTICATION_REQUIRED } from '../polkit/Polkit';
import type { SystemdClock } from '../systemd/SystemdTime';
import type { PowerAction, PowerChange, ShutdownCaller, ShutdownScheduler } from './ShutdownScheduler';

export interface LoggedInUser {
  readonly uid: number;
  readonly user: string;
  readonly tty: string | null;
}

export interface PowerCommandHost {
  readonly uid: number;
  readonly caller: ShutdownCaller;
  readonly onTerminal: boolean;
  readonly inActiveLocalSession: boolean;
  readonly scheduler: ShutdownScheduler;
  readonly clock: SystemdClock;
  nowMs(): number;
  timestamp(atMs: number): string;
  loggedInUsers(): readonly LoggedInUser[];
  setRebootParameter(value: string | null): void;
  begin(change: PowerChange): void;
}

const MINUTE_MS = 60_000;
const DAY_MS = 24 * 60 * MINUTE_MS;

const HALT_OPTIONS: readonly LongOption[] = [
  { name: 'help', letter: 'help', takesArgument: false },
  { name: 'halt', letter: 'halt', takesArgument: false },
  { name: 'poweroff', letter: 'p', takesArgument: false },
  { name: 'reboot', letter: 'reboot', takesArgument: false },
  { name: 'force', letter: 'f', takesArgument: false },
  { name: 'wtmp-only', letter: 'w', takesArgument: false },
  { name: 'no-wtmp', letter: 'd', takesArgument: false },
  { name: 'no-sync', letter: 'n', takesArgument: false },
  { name: 'no-wall', letter: 'no-wall', takesArgument: false },
];

const SHUTDOWN_OPTIONS: readonly LongOption[] = [
  { name: 'help', letter: 'help', takesArgument: false },
  { name: 'halt', letter: 'H', takesArgument: false },
  { name: 'poweroff', letter: 'P', takesArgument: false },
  { name: 'reboot', letter: 'r', takesArgument: false },
  { name: 'kexec', letter: 'K', takesArgument: false },
  { name: 'no-wall', letter: 'no-wall', takesArgument: false },
];

const DESCRIPTIONS: Readonly<Record<PowerAction, string>> = {
  poweroff: 'power off system',
  reboot: 'reboot system',
  halt: 'halt system',
};

const HELP_VERBS: Readonly<Record<PowerAction, string>> = { reboot: 'Reboot', poweroff: 'Power off', halt: 'Halt' };

const highlighted = (text: string, colored: boolean): string => (colored ? `\x1b[0;1;39m${text}\x1b[0m` : text);

function haltHelp(program: string, action: PowerAction, colored: boolean): string {
  return [
    `${program} [OPTIONS...]${action === 'reboot' ? ' [ARG]' : ''}`,
    '',
    highlighted(`${HELP_VERBS[action]} the system.`, colored),
    '',
    'Options:',
    '     --help      Show this help',
    '     --halt      Halt the machine',
    '  -p --poweroff  Switch off the machine',
    '     --reboot    Reboot the machine',
    '  -f --force     Force immediate halt/power-off/reboot',
    "  -w --wtmp-only Don't halt/power-off/reboot, just write wtmp record",
    "  -d --no-wtmp   Don't write wtmp record",
    "     --no-wall   Don't send wall message before halt/power-off/reboot",
    '',
    'See the halt(8) man page for details.',
    '',
  ].join('\n');
}

function shutdownHelp(colored: boolean): string {
  return [
    'shutdown [OPTIONS...] [TIME] [WALL...]',
    '',
    highlighted('Shut down the system.', colored),
    '',
    'Options:',
    '     --help      Show this help',
    '  -H --halt      Halt the machine',
    '  -P --poweroff  Power-off the machine',
    '  -r --reboot    Reboot the machine',
    '  -h             Equivalent to --poweroff, overridden by --halt',
    "  -k             Don't halt/power-off/reboot, just send warnings",
    "     --no-wall   Don't send wall message before halt/power-off/reboot",
    '  -c             Cancel a pending shutdown',
    '',
    'See the shutdown(8) man page for details.',
    '',
  ].join('\n');
}

export class PowerRequest {
  readonly streams = new Streams();

  constructor(private readonly host: PowerCommandHost) {}

  fail(...lines: string[]): CoreutilsRun {
    for (const line of lines) this.streams.diagnostic(line);
    this.streams.exitCode = 1;
    return this.streams.result();
  }

  done(): CoreutilsRun {
    return this.streams.result();
  }

  setWallMessage(message: string, enabled: boolean): void {
    if (this.host.scheduler.hasWallSettings(message, enabled)) return;
    if (this.host.uid === 0) this.host.scheduler.setWall(message, enabled);
    else this.streams.diagnostic(`Failed to set wall message, ignoring: ${INTERACTIVE_AUTHENTICATION_REQUIRED}`);
  }

  authorized(action: PowerAction): boolean {
    return this.host.uid === 0 || (this.host.inActiveLocalSession && action !== 'halt');
  }

  askLogind(action: PowerAction, message: string, wall: boolean): boolean {
    this.setWallMessage(message, wall);
    if (this.authorized(action)) {
      this.host.scheduler.begin(action);
      return true;
    }
    this.streams.diagnostic(`Failed to ${DESCRIPTIONS[action]} via logind: ${INTERACTIVE_AUTHENTICATION_REQUIRED}`);
    return false;
  }

  otherUsersStandInTheWay(action: PowerAction): boolean {
    const others = this.host.loggedInUsers().filter((session) => session.uid !== this.host.uid);
    for (const session of others) this.streams.diagnostic(`User ${session.user} is logged in on ${session.tty ?? 'sshd'}.`);
    if (others.length === 0) return false;
    this.streams.diagnostic('Please retry operation after closing inhibitors and logging out other users.');
    this.streams.diagnostic(`Alternatively, ignore inhibitors and users with 'systemctl ${action} -i'.`);
    return true;
  }
}

interface LegacyRequest {
  readonly action: PowerAction;
  readonly when: number | null;
  readonly force: boolean;
  readonly dryRun: boolean;
  readonly wall: boolean;
  readonly message: string;
}

function runLegacy(asked: LegacyRequest, request: PowerRequest, host: PowerCommandHost): CoreutilsRun {
  if (asked.when === null && !asked.force && host.uid !== 0 && host.onTerminal && request.otherUsersStandInTheWay(asked.action)) return request.fail();
  if (asked.when !== null) {
    if (!asked.dryRun) request.setWallMessage(asked.message, asked.wall);
    if (request.authorized(asked.action)) {
      host.scheduler.scheduleAt(asked.action, asked.when, asked.dryRun, host.caller);
      request.streams.diagnostic(`${asked.action === 'reboot' ? 'Reboot' : 'Shutdown'} scheduled for ${host.timestamp(asked.when)}, use 'shutdown -c' to cancel.`);
      return request.done();
    }
    request.streams.diagnostic(`Failed to call ScheduleShutdown in logind, proceeding with immediate shutdown: ${INTERACTIVE_AUTHENTICATION_REQUIRED}`);
  }
  if (host.uid !== 0) {
    if (asked.dryRun || asked.force) return request.fail('Need to be root.');
    if (request.askLogind(asked.action, asked.message, asked.wall)) return request.done();
    return request.fail('Failed to open initctl fifo: Permission denied', 'Failed to talk to init daemon.');
  }
  if (asked.dryRun) return request.done();
  host.begin({ action: asked.action, manner: asked.force ? 'abrupt' : 'orderly' });
  return request.done();
}

export function runHalt(program: PowerAction, args: readonly string[], host: PowerCommandHost): CoreutilsRun {
  const request = new PowerRequest(host);
  const operands: string[] = [];
  let action = program;
  let force = false;
  let dryRun = false;
  let wall = true;
  for (const option of shortOptions(args, 'pfwdnih', HALT_OPTIONS)) {
    if (option.kind === 'operand') { operands.push(option.value); continue; }
    if (option.kind !== 'option') return request.fail(getoptDiagnostic(program, option));
    switch (option.letter) {
      case 'help':
        request.streams.stdout(haltHelp(program, action, host.onTerminal));
        return request.done();
      case 'halt': action = 'halt'; break;
      case 'p': if (action !== 'reboot') action = 'poweroff'; break;
      case 'reboot': action = 'reboot'; break;
      case 'f': force = true; break;
      case 'w': dryRun = true; break;
      case 'no-wall': wall = false; break;
    }
  }
  if (action === 'reboot' && operands.length <= 1) {
    if (host.uid === 0) host.setRebootParameter(operands[0] ?? null);
    else if (operands.length === 1) return request.fail('Failed to write reboot parameter file: Permission denied');
  } else if (operands.length > 0) return request.fail('Too many arguments.');
  return runLegacy({ action, when: null, force, dryRun, wall, message: '' }, request, host);
}

export function parseShutdownTime(text: string, nowMs: number, clock: SystemdClock): number | 'now' | null {
  if (text === 'now') return 'now';
  if (!text.includes(':')) return /^\s*\+?\d+$/.test(text) ? nowMs + MINUTE_MS * Number(text) : null;
  const parts = /^\s*\+?(\d+):\s*\+?(\d+)$/.exec(text);
  if (parts === null) return null;
  const hour = Number(parts[1]);
  const minute = Number(parts[2]);
  if (hour > 23 || minute > 59) return null;
  const today = clock.local.localTime(Math.floor(nowMs / 1000));
  let at = clock.local.mktime({ ...today, hour, min: minute, sec: 0 }) * 1000;
  while (at <= nowMs) at += DAY_MS;
  return at;
}

export function runShutdown(args: readonly string[], host: PowerCommandHost): CoreutilsRun {
  const request = new PowerRequest(host);
  const operands: string[] = [];
  let action: PowerAction | 'cancel' = 'poweroff';
  let dryRun = false;
  let wall = true;
  for (const option of shortOptions(args, 'HPrhkKat:fFc', SHUTDOWN_OPTIONS)) {
    if (option.kind === 'operand') { operands.push(option.value); continue; }
    if (option.kind !== 'option') return request.fail(getoptDiagnostic('shutdown', option));
    switch (option.letter) {
      case 'help':
        request.streams.stdout(shutdownHelp(host.onTerminal));
        return request.done();
      case 'H': action = 'halt'; break;
      case 'P': action = 'poweroff'; break;
      case 'r':
      case 'K': action = 'reboot'; break;
      case 'h': if (action !== 'halt') action = 'poweroff'; break;
      case 'k': dryRun = true; break;
      case 'no-wall': wall = false; break;
      case 'c': action = 'cancel'; break;
    }
  }
  if (action === 'cancel') {
    if (!dryRun) request.setWallMessage(operands.join(' '), wall);
    host.scheduler.cancel(host.caller);
    return request.done();
  }
  let when: number | null = host.nowMs() + MINUTE_MS;
  if (operands.length > 0) {
    const parsed = parseShutdownTime(operands[0], host.nowMs(), host.clock);
    if (parsed === null) return request.fail(`Failed to parse time specification: ${operands[0]}`);
    when = parsed === 'now' ? null : parsed;
  }
  return runLegacy({ action, when, force: false, dryRun, wall, message: operands.slice(1).join(' ') }, request, host);
}

const POWER_VERBS: readonly string[] = ['reboot', 'poweroff', 'halt'];
const SYSTEMCTL_VALUE_OPTIONS = new Set(['--message', '--reboot-argument', '--check-inhibitors']);

export interface SystemctlPowerVerb {
  readonly action: PowerAction;
  readonly operands: readonly string[];
  readonly options: readonly string[];
}

export function parseSystemctlPowerVerb(args: readonly string[]): SystemctlPowerVerb | null {
  const operands: string[] = [];
  const options: string[] = [];
  for (let i = 0; i < args.length; i++) {
    if (SYSTEMCTL_VALUE_OPTIONS.has(args[i]) && i + 1 < args.length) options.push(`${args[i]}=${args[++i]}`);
    else if (args[i].startsWith('-') && args[i] !== '-') options.push(args[i]);
    else operands.push(args[i]);
  }
  const [verb, ...rest] = operands;
  return verb !== undefined && POWER_VERBS.includes(verb) ? { action: verb as PowerAction, operands: rest, options } : null;
}

export function runSystemctlPower(asked: SystemctlPowerVerb, host: PowerCommandHost): CoreutilsRun {
  const request = new PowerRequest(host);
  const { action, options } = asked;
  const valuesOf = (name: string): string[] =>
    options.filter((option) => option.startsWith(`--${name}=`)).map((option) => option.slice(name.length + 3));
  const valueOf = (name: string): string | undefined => valuesOf(name).pop();
  const shortLetters = options.filter((option) => /^-[^-]/.test(option)).join('');
  if (asked.operands.length > (action === 'reboot' ? 1 : 0)) return request.fail('Too many arguments.');
  if (options.includes('--user')) return request.fail('Bad action for --user mode.');
  const force = options.filter((option) => option === '--force').length + (shortLetters.match(/f/g) ?? []).length;
  const ignoring = options.includes('--ignore-inhibitors') || shortLetters.includes('i') || valueOf('check-inhibitors') === 'no';
  const insisting = valueOf('check-inhibitors') === 'yes';
  if (!ignoring && force === 0 && (insisting || (host.uid !== 0 && host.onTerminal)) && request.otherUsersStandInTheWay(action)) return request.fail();
  if (force >= 2 && host.uid !== 0) return request.fail('Need to be root.');
  const [positional] = asked.operands;
  if (positional !== undefined) {
    if (valueOf('reboot-argument') !== undefined) return request.fail('Both --reboot-argument= and positional argument passed to reboot command, refusing.');
    request.streams.diagnostic('Positional argument to reboot command is deprecated, please use --reboot-argument= instead. Accepting anyway.');
  }
  const parameter = action === 'reboot' ? positional ?? valueOf('reboot-argument') : undefined;
  if (parameter !== undefined) {
    if (host.uid !== 0) return request.fail('Failed to write reboot parameter file: Permission denied');
    host.setRebootParameter(parameter);
  }
  if (force > 0) {
    if (host.uid !== 0) return request.fail(`Failed to execute operation: ${INTERACTIVE_AUTHENTICATION_REQUIRED}`);
    host.begin({ action, manner: 'abrupt' });
    return request.done();
  }
  if (request.askLogind(action, valuesOf('message').join(' '), !options.includes('--no-wall'))) return request.done();
  return request.fail(
    `Failed to start ${action}.target: ${INTERACTIVE_AUTHENTICATION_REQUIRED}`,
    `See system logs and 'systemctl status ${action}.target' for details.`,
  );
}
