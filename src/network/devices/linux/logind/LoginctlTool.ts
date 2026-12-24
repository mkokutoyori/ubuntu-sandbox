import { INTERACTIVE_AUTHENTICATION_REQUIRED, refusalReason } from '../polkit/Polkit';
import { ATTACH_DEVICE, FLUSH_DEVICES, SET_SELF_LINGER, SET_USER_LINGER } from '../polkit/PolkitPolicies';
import type { Authorizer } from '../systemd/BusError';
import { getoptDiagnostic, shortOptions, type LongOption } from '../commands/Getopt';
import { emit, outputOf, type ToolOutput } from '../kerberos/Krb5ToolOutput';
import { JOURNALCTL_VERSION, SYSTEMD_FEATURES } from '../journal/JournalctlTool';
import { OUTPUT_MODES, isJsonMode, type OutputMode } from '../journal/JournalOutput';
import { formatTimespan, formatTimestamp, formatTimestampRelative, systemdClock, USEC_PER_SEC } from '../systemd/SystemdTime';
import { resolveVerb, type SystemdVerb } from '../commands/system/SystemdVerbs';
import { SIGNAL_NUMBERS, type Signal } from '../LinuxProcessManager';
import type { SystemdPalette } from '../systemd/SystemdColors';
import {
  logindSeats, logindUsers, type LogindAccount, type LogindSession, type LogindSeat, type LogindUser,
} from './LogindModel';
import {
  renderTable, renderTableJson, renderVerticalTable, sortedRows, type TableCell, type TableColumn,
} from '../systemd/SystemdTable';

export interface ScopeProcess {
  readonly pid: number;
  readonly text: string;
}

export interface LoginctlHost {
  readonly authorize: Authorizer;
  readonly palette: SystemdPalette;
  readonly zone: string;
  sessions(): LogindSession[];
  lingering(): ReadonlySet<string>;
  lingerSinceMs(name: string): number;
  accountByName(name: string): LogindAccount | null;
  accountByUid(uid: number): LogindAccount | null;
  callerUid(): number;
  callerSessionId(): string | null;
  nowMs(): number;
  bootMs(): number;
  physicalMemoryBytes(): number;
  setLinger(name: string, enabled: boolean): void;
  endSession(sessionId: string): void;
  isLocked(sessionId: string): boolean;
  setLocked(sessionIds: readonly string[], locked: boolean): void;
  killSession(sessionId: string, who: 'leader' | 'all', signal: Signal | null): void;
  commOf(pid: number): string | null;
  scopeProcesses(session: LogindSession): ScopeProcess[];
}

const HELP = [
  'loginctl [OPTIONS...] COMMAND ...',
  '',
  'Send control commands to or query the login manager.',
  '',
  'Session Commands:',
  '  list-sessions            List sessions',
  '  session-status [ID...]   Show session status',
  '  show-session [ID...]     Show properties of sessions or the manager',
  '  activate [ID]            Activate a session',
  '  lock-session [ID...]     Screen lock one or more sessions',
  '  unlock-session [ID...]   Screen unlock one or more sessions',
  '  lock-sessions            Screen lock all current sessions',
  '  unlock-sessions          Screen unlock all current sessions',
  '  terminate-session ID...  Terminate one or more sessions',
  '  kill-session ID...       Send signal to processes of a session',
  '',
  'User Commands:',
  '  list-users               List users',
  '  user-status [USER...]    Show user status',
  '  show-user [USER...]      Show properties of users or the manager',
  '  enable-linger [USER...]  Enable linger state of one or more users',
  '  disable-linger [USER...] Disable linger state of one or more users',
  '  terminate-user USER...   Terminate all sessions of one or more users',
  '  kill-user USER...        Send signal to processes of a user',
  '',
  'Seat Commands:',
  '  list-seats               List seats',
  '  seat-status [NAME...]    Show seat status',
  '  show-seat [NAME...]      Show properties of seats or the manager',
  '  attach NAME DEVICE...    Attach one or more devices to a seat',
  '  flush-devices            Flush all device associations',
  '  terminate-seat NAME...   Terminate all sessions on one or more seats',
  '',
  'Options:',
  '  -h --help                Show this help',
  '     --version             Show package version',
  '     --no-pager            Do not pipe output into a pager',
  '     --no-legend           Do not show the headers and footers',
  '     --no-ask-password     Don\'t prompt for password',
  '  -H --host=[USER@]HOST    Operate on remote host',
  '  -M --machine=CONTAINER   Operate on local container',
  '  -p --property=NAME       Show only properties by this name',
  '  -P NAME                  Equivalent to --value --property=NAME',
  '  -a --all                 Show all properties, including empty ones',
  '     --value               When showing properties, only print the value',
  '  -l --full                Do not ellipsize output',
  '     --kill-whom=WHOM      Whom to send signal to',
  '  -s --signal=SIGNAL       Which signal to send',
  '  -n --lines=INTEGER       Number of journal entries to show',
  '  -o --output=STRING       Change journal output mode (short, short-precise,',
  '                             short-iso, short-iso-precise, short-full,',
  '                             short-monotonic, short-unix, short-delta,',
  '                             json, json-pretty, json-sse, json-seq, cat,',
  '                             verbose, export, with-unit)',
  '',
  'See the loginctl(1) man page for details.',
  '',
].join('\n');

const LONG_OPTIONS: readonly LongOption[] = [
  { name: 'help', letter: 'h', takesArgument: false },
  { name: 'version', letter: 'Ā', takesArgument: false },
  { name: 'property', letter: 'p', takesArgument: true },
  { name: 'all', letter: 'a', takesArgument: false },
  { name: 'value', letter: 'ă', takesArgument: false },
  { name: 'full', letter: 'l', takesArgument: false },
  { name: 'no-pager', letter: 'Ą', takesArgument: false },
  { name: 'no-legend', letter: 'ą', takesArgument: false },
  { name: 'kill-whom', letter: 'Ć', takesArgument: true },
  { name: 'signal', letter: 's', takesArgument: true },
  { name: 'host', letter: 'H', takesArgument: true },
  { name: 'machine', letter: 'M', takesArgument: true },
  { name: 'no-ask-password', letter: 'ć', takesArgument: false },
  { name: 'lines', letter: 'n', takesArgument: true },
  { name: 'output', letter: 'o', takesArgument: true },
];

const SESSION_COLUMNS: readonly TableColumn[] = [
  { header: 'session', align: 'right' }, { header: 'uid', align: 'right' }, { header: 'user', align: 'left' },
  { header: 'seat', align: 'left' }, { header: 'tty', align: 'left' }, { header: 'state', align: 'left' },
  { header: 'idle', align: 'left' }, { header: 'since', align: 'left' },
];
const USER_COLUMNS: readonly TableColumn[] = [
  { header: 'uid', align: 'right' }, { header: 'user', align: 'left' }, { header: 'linger', align: 'left' }, { header: 'state', align: 'left' },
];
const SEAT_COLUMNS: readonly TableColumn[] = [{ header: 'seat', align: 'left' }];

const MAX_UINT64 = '18446744073709551615';
const SIGNAL_MAX = 64;

interface Verb extends SystemdVerb {
  readonly minArguments: number | null;
}

type PropertyValue =
  | { readonly kind: 'string'; readonly value: string }
  | { readonly kind: 'boolean'; readonly value: boolean }
  | { readonly kind: 'u32'; readonly value: number }
  | { readonly kind: 'u64'; readonly value: string }
  | { readonly kind: 'timestamp'; readonly valueMs: number }
  | { readonly kind: 'timespan'; readonly valueUsec: number }
  | { readonly kind: 'strv'; readonly value: readonly string[] }
  | { readonly kind: 'unprintable' };

type Property = readonly [name: string, value: PropertyValue];

const text = (value: string): PropertyValue => ({ kind: 'string', value });
const yesNo = (value: boolean): PropertyValue => ({ kind: 'boolean', value });
const u64 = (value: number | string): PropertyValue => ({ kind: 'u64', value: String(value) });

export function signalFromName(argument: string): { readonly number: number; readonly name: Signal | null } | null {
  if (/^\d+$/.test(argument)) {
    const number = Number(argument);
    if (number < 1 || number > SIGNAL_MAX) return null;
    const known = (Object.entries(SIGNAL_NUMBERS) as Array<[Signal, number]>).find(([, value]) => value === number);
    return { number, name: known === undefined ? null : known[0] };
  }
  const upper = argument.toUpperCase();
  const name = (upper.startsWith('SIG') ? upper : `SIG${upper}`) as Signal;
  const number = (SIGNAL_NUMBERS as Record<string, number | undefined>)[name];
  return number === undefined ? null : { number, name };
}

export function runLoginctl(args: readonly string[], host: LoginctlHost): ToolOutput {
  const out = outputOf();
  const say = (value: string): void => emit(out, 'stdout', value);
  const complain = (value: string): number => { emit(out, 'stderr', `${value}\n`); return 1; };
  const finish = (status: number): ToolOutput => { out.exitCode = status; return out; };

  let legend = true;
  let showEmpty = false;
  let onlyValue = false;
  let outputMode: OutputMode | null = null;
  let killWhom: string | null = null;
  let askPassword = true;
  let signal: { number: number; name: Signal | null } = { number: 15, name: 'SIGTERM' };
  let remote = false;
  const properties: string[] = [];
  const operands: string[] = [];

  for (const item of shortOptions(args, 'hp:P:als:H:M:n:o:', LONG_OPTIONS)) {
    if (item.kind === 'operand') {
      operands.push(item.value);
    } else if (item.kind === 'option') {
      const argument = item.argument ?? '';
      switch (item.letter) {
        case 'h':
          say(HELP);
          return finish(0);
        case 'Ā':
          say(`${JOURNALCTL_VERSION}\n${SYSTEMD_FEATURES}\n`);
          return finish(0);
        case 'P':
          onlyValue = true;
          properties.push(argument);
          showEmpty = true;
          break;
        case 'p':
          properties.push(argument);
          showEmpty = true;
          break;
        case 'a': showEmpty = true; break;
        case 'ă': onlyValue = true; break;
        case 'n':
          if (!/^\d+$/.test(argument)) return finish(complain(`Failed to parse lines '${argument}'`));
          break;
        case 'o':
          if (argument === 'help') {
            say(`${OUTPUT_MODES.join('\n')}\n`);
            return finish(0);
          }
          if (!OUTPUT_MODES.includes(argument as OutputMode)) return finish(complain(`Unknown output '${argument}'.`));
          outputMode = argument as OutputMode;
          if (isJsonMode(outputMode)) legend = false;
          break;
        case 'ć': askPassword = false; break;
        case 'ą': legend = false; break;
        case 'Ć': killWhom = argument; break;
        case 's': {
          if (argument === 'help') {
            say(`${(Object.keys(SIGNAL_NUMBERS) as Signal[]).map((name) => name.slice(3)).join('\n')}\n`);
            return finish(0);
          }
          const parsed = signalFromName(argument);
          if (parsed === null) return finish(complain(`Failed to parse signal string ${argument}.`));
          signal = parsed;
          break;
        }
        case 'H':
        case 'M':
          remote = true;
          break;
        default: break;
      }
    } else {
      emit(out, 'stderr', `${getoptDiagnostic('loginctl', item)}\n`);
      return finish(1);
    }
  }

  const clock = systemdClock(host.zone);
  const jsonMode = outputMode !== null && isJsonMode(outputMode);
  const nowUsec = host.nowMs() * 1000;
  const sessions = host.sessions();
  const users = (): LogindUser[] => logindUsers(sessions, host.lingering(), (name) => host.accountByName(name), (name) => host.lingerSinceMs(name));
  const seats = (): LogindSeat[] => logindSeats(sessions);
  const timestamp = (valueMs: number): string => formatTimestamp(valueMs * 1000, 'pretty', clock) ?? '';
  const sinceText = (valueMs: number): string => {
    const absolute = formatTimestamp(valueMs * 1000, 'pretty', clock);
    const relative = formatTimestampRelative(nowUsec, valueMs * 1000, false);
    return `${absolute}; ${relative}`;
  };

  const authorized = (ownerUid: number | null): boolean => host.callerUid() === 0 || (ownerUid !== null && host.callerUid() === ownerUid);
  const denied = INTERACTIVE_AUTHENTICATION_REQUIRED;
  const refusalOf = (action: string): string | null => {
    const decision = host.authorize(action, askPassword);
    return decision === 'granted' ? null : refusalReason(decision);
  };

  const showTable = (columns: readonly TableColumn[], rows: readonly (readonly TableCell[])[], word: string): number => {
    if (rows.length > 0 || jsonMode) {
      const sorted = sortedRows(rows);
      say(jsonMode ? renderTableJson(columns, sorted, outputMode as OutputMode) : renderTable(columns, sorted, legend, host.palette));
    }
    if (legend) say(rows.length > 0 ? `\n${rows.length} ${word} listed.\n` : `No ${word}.\n`);
    return 0;
  };

  const resolveSession = (name: string): { session: LogindSession } | { error: string } => {
    if (name === 'self' || name === 'auto') {
      const own = host.callerSessionId();
      const found = sessions.find((session) => session.id === own);
      return found === undefined
        ? { error: name === 'auto' ? "Caller does not belong to any known session and doesn't own any suitable session." : 'Caller does not belong to any known session.' }
        : { session: found };
    }
    const found = sessions.find((session) => session.id === name);
    return found === undefined ? { error: `No session '${name}' known` } : { session: found };
  };

  const lookUpUser = (name: string): LogindAccount | null => {
    if (/^\d+$/.test(name)) return host.accountByUid(Number(name));
    return host.accountByName(name);
  };

  const sessionProperties = (session: LogindSession): Property[] => [
    ['Id', text(session.id)],
    ['User', { kind: 'u32', value: session.uid }],
    ['Name', text(session.user)],
    ['Timestamp', { kind: 'timestamp', valueMs: session.loginAtMs }],
    ['TimestampMonotonic', u64(Math.max(0, (session.loginAtMs - host.bootMs()) * 1000))],
    ['VTNr', { kind: 'u32', value: session.vtnr }],
    ['Seat', text(session.seat)],
    ['TTY', text(session.tty)],
    ['Display', text('')],
    ['Remote', yesNo(session.remote)],
    ['RemoteHost', text(session.remoteHost)],
    ['RemoteUser', text('')],
    ['Service', text(session.service)],
    ['Desktop', text('')],
    ['Scope', text(session.scope)],
    ['Leader', { kind: 'u32', value: session.leader }],
    ['Audit', { kind: 'u32', value: Number(session.id) }],
    ['Type', text(session.type)],
    ['Class', text(session.sessionClass)],
    ['Active', yesNo(session.state === 'active')],
    ['State', text(session.state)],
    ['IdleHint', yesNo(false)],
    ['IdleSinceHint', u64(0)],
    ['IdleSinceHintMonotonic', u64(0)],
    ['LockedHint', yesNo(host.isLocked(session.id))],
  ];

  const userProperties = (user: LogindUser): Property[] => [
    ['UID', { kind: 'u32', value: user.uid }],
    ['GID', { kind: 'u32', value: user.gid }],
    ['Name', text(user.name)],
    ['Timestamp', { kind: 'timestamp', valueMs: user.sinceMs }],
    ['TimestampMonotonic', u64(Math.max(0, (user.sinceMs - host.bootMs()) * 1000))],
    ['RuntimePath', text(`/run/user/${user.uid}`)],
    ['Service', text(`user@${user.uid}.service`)],
    ['Slice', text(`user-${user.uid}.slice`)],
    ['Display', text(user.display)],
    ['State', text(user.state)],
    ['Sessions', { kind: 'strv', value: user.sessions.map((session) => session.id) }],
    ['IdleHint', yesNo(false)],
    ['IdleSinceHint', u64(0)],
    ['IdleSinceHintMonotonic', u64(0)],
    ['Linger', yesNo(user.lingering)],
  ];

  const seatProperties = (seat: LogindSeat): Property[] => [
    ['Id', text(seat.id)],
    ['ActiveSession', text(seat.activeSession)],
    ['CanMultiSession', yesNo(true)],
    ['CanTTY', yesNo(true)],
    ['CanGraphical', yesNo(false)],
    ['Sessions', { kind: 'strv', value: seat.sessions.map((session) => session.id) }],
    ['IdleHint', yesNo(false)],
    ['IdleSinceHint', u64(0)],
    ['IdleSinceHintMonotonic', u64(0)],
  ];

  const managerProperties = (): Property[] => {
    const memory = host.physicalMemoryBytes();
    const runtimeDirectorySize = Math.floor(memory / 10);
    return [
      ['EnableWallMessages', yesNo(true)],
      ['WallMessage', text('')],
      ['NAutoVTs', { kind: 'u32', value: 6 }],
      ['KillOnlyUsers', { kind: 'strv', value: [] }],
      ['KillExcludeUsers', { kind: 'strv', value: ['root'] }],
      ['KillUserProcesses', yesNo(false)],
      ['RebootParameter', text('')],
      ['RebootToFirmwareSetup', yesNo(false)],
      ['RebootToBootLoaderMenu', u64(MAX_UINT64)],
      ['RebootToBootLoaderEntry', text('')],
      ['BootLoaderEntries', { kind: 'strv', value: [] }],
      ['IdleHint', yesNo(false)],
      ['IdleSinceHint', u64(0)],
      ['IdleSinceHintMonotonic', u64(0)],
      ['BlockInhibited', text('')],
      ['DelayInhibited', text('')],
      ['InhibitDelayMaxUSec', { kind: 'timespan', valueUsec: 5 * USEC_PER_SEC }],
      ['UserStopDelayUSec', { kind: 'timespan', valueUsec: 10 * USEC_PER_SEC }],
      ['HandlePowerKey', text('poweroff')],
      ['HandlePowerKeyLongPress', text('ignore')],
      ['HandleRebootKey', text('reboot')],
      ['HandleRebootKeyLongPress', text('poweroff')],
      ['HandleSuspendKey', text('suspend')],
      ['HandleSuspendKeyLongPress', text('hibernate')],
      ['HandleHibernateKey', text('hibernate')],
      ['HandleHibernateKeyLongPress', text('ignore')],
      ['HandleLidSwitch', text('suspend')],
      ['HandleLidSwitchExternalPower', text('suspend')],
      ['HandleLidSwitchDocked', text('ignore')],
      ['HoldoffTimeoutUSec', { kind: 'timespan', valueUsec: 30 * USEC_PER_SEC }],
      ['IdleAction', text('ignore')],
      ['IdleActionUSec', { kind: 'timespan', valueUsec: 30 * 60 * USEC_PER_SEC }],
      ['PreparingForShutdown', yesNo(false)],
      ['PreparingForSleep', yesNo(false)],
      ['ScheduledShutdown', { kind: 'unprintable' }],
      ['Docked', yesNo(false)],
      ['LidClosed', yesNo(false)],
      ['OnExternalPower', yesNo(true)],
      ['RemoveIPC', yesNo(true)],
      ['RuntimeDirectorySize', u64(runtimeDirectorySize)],
      ['RuntimeDirectoryInodesMax', u64(Math.ceil(runtimeDirectorySize / 4096))],
      ['InhibitorsMax', u64(8192)],
      ['NCurrentInhibitors', u64(0)],
      ['SessionsMax', u64(8192)],
      ['NCurrentSessions', u64(sessions.length)],
      ['UserTasksMax', u64(MAX_UINT64)],
      ['StopIdleSessionUSec', { kind: 'timespan', valueUsec: Number.POSITIVE_INFINITY }],
    ];
  };

  const printValue = (name: string, expected: string | null, value: string | null): void => {
    if (expected !== null && expected !== value) return;
    if (!showEmpty && (value === null || value === '')) return;
    say(onlyValue ? `${value ?? ''}\n` : `${name}=${value ?? ''}\n`);
  };

  const printProperty = (name: string, expected: string | null, value: PropertyValue): void => {
    switch (value.kind) {
      case 'string': printValue(name, expected, value.value); break;
      case 'boolean':
        if (expected !== null && expected !== 'yes' && expected !== 'no' && !['1', '0', 'true', 'false', 'on', 'off'].includes(expected)) break;
        if (expected !== null && ['1', 'true', 'on', 'yes'].includes(expected) !== value.value) break;
        printValue(name, null, value.value ? 'yes' : 'no');
        break;
      case 'u32': printValue(name, expected, String(value.value)); break;
      case 'u64': printValue(name, expected, value.value); break;
      case 'timestamp': printValue(name, expected, formatTimestamp(value.valueMs * 1000, 'pretty', clock)); break;
      case 'timespan': printValue(name, expected, formatTimespan(value.valueUsec, 0)); break;
      case 'strv': {
        if (value.value.length === 0 && !showEmpty) break;
        if (name === 'Sessions') {
          if (!onlyValue) say(`${name}=`);
          say(`${value.value.join(' ')}`);
          if (value.value.length > 0 || !onlyValue) say('\n');
          break;
        }
        if (!onlyValue) say(`${name}=`);
        say(`${value.value.join(' ')}\n`);
        break;
      }
      case 'unprintable':
        if (showEmpty && expected === null) say(`${name}=[unprintable]\n`);
        break;
    }
  };

  let newLine = false;
  const showProperties = (all: readonly Property[]): number => {
    if (newLine) say('\n');
    newLine = true;
    for (const [name, value] of all) {
      if (properties.length === 0) {
        printProperty(name, null, value);
        continue;
      }
      if (properties.includes(name)) {
        printProperty(name, null, value);
        continue;
      }
      const wanted = properties.find((candidate) => candidate.startsWith(`${name}=`));
      if (wanted !== undefined) printProperty(name, wanted.slice(name.length + 1), value);
    }
    return 0;
  };

  const markSessions = (ids: readonly string[], marked: string): string[] => ids.map((id) => (id === marked && marked !== '' ? `*${id}` : id));

  const cgroupTree = (session: LogindSession, prefix: string): string => {
    const members = host.scopeProcesses(session);
    if (members.length === 0) return '';
    const width = Math.max(...members.map((member) => String(member.pid).length));
    return members.map((member, index) => {
      const glyph = index === members.length - 1 ? '└─' : '├─';
      return `${prefix}${glyph}${String(member.pid).padStart(width)} ${member.text}\n`;
    }).join('');
  };

  const printSessionStatus = (session: LogindSession): number => {
    if (newLine) say('\n');
    newLine = true;
    const rows: Array<readonly [string, string]> = [['Since', sinceText(session.loginAtMs)], ['State', session.state]];
    if (session.leader > 0) {
      const comm = host.commOf(session.leader);
      rows.push(['Leader', `${session.leader}${comm === null || comm === '' ? '' : ` (${comm})`}`]);
    }
    if (session.seat !== '') rows.push(['Seat', session.vtnr > 0 ? `${session.seat}; vc${session.vtnr}` : session.seat]);
    if (session.tty !== '') rows.push(['TTY', session.tty]);
    rows.push(['Remote', session.remoteHost !== '' ? session.remoteHost : session.remote ? 'yes' : 'no']);
    rows.push(['Service', session.service], ['Type', session.type], ['Class', session.sessionClass], ['Idle', 'no'], ['Unit', session.scope]);
    say(`${session.id} - ${session.user} (${session.uid})\n`);
    say(renderVerticalTable(rows, 'Display'.length));
    say(cgroupTree(session, ' '.repeat('Display: '.length)));
    return 0;
  };

  const printUserStatus = (user: LogindUser): number => {
    if (newLine) say('\n');
    newLine = true;
    const rows: Array<readonly [string, string]> = [['Since', sinceText(user.sinceMs)], ['State', user.state]];
    if (user.sessions.length > 0) rows.push(['Sessions', markSessions(user.sessions.map((session) => session.id), user.display).join(' ')]);
    rows.push(['Linger', user.lingering ? 'yes' : 'no'], ['Unit', `user-${user.uid}.slice`]);
    say(`${user.name} (${user.uid})\n`);
    say(renderVerticalTable(rows, 'Sessions'.length));
    return 0;
  };

  const printSeatStatus = (seat: LogindSeat): number => {
    if (newLine) say('\n');
    newLine = true;
    const rows: Array<readonly [string, string]> = [];
    if (seat.sessions.length > 0) rows.push(['Sessions', markSessions(seat.sessions.map((session) => session.id), seat.activeSession).join(' ')]);
    rows.push(['Devices', 'n/a']);
    say(`${seat.id}\n`);
    say(renderVerticalTable(rows, 'Sessions'.length));
    return 0;
  };

  const failCaller = (message: string): number => complain(`Could not get properties: ${message}`);

  const listSessions = (): number => showTable(SESSION_COLUMNS, sessions.map((session): TableCell[] => [
    { kind: 'string', value: session.id }, { kind: 'uid', value: session.uid }, { kind: 'string', value: session.user },
    { kind: 'string', value: session.seat === '' ? null : session.seat }, { kind: 'string', value: session.tty === '' ? null : session.tty },
    { kind: 'string', value: session.state }, { kind: 'boolean', value: false }, { kind: 'empty' },
  ]), 'sessions');

  const listUsers = (): number => showTable(USER_COLUMNS, users().map((user): TableCell[] => [
    { kind: 'uid', value: user.uid }, { kind: 'string', value: user.name }, { kind: 'boolean', value: user.lingering }, { kind: 'string', value: user.state },
  ]), 'users');

  const listSeats = (): number => showTable(SEAT_COLUMNS, seats().map((seat): TableCell[] => [{ kind: 'string', value: seat.id }]), 'seats');

  const showSession = (words: readonly string[]): number => {
    const status = words[0].includes('status');
    if (words.length <= 1) {
      if (!status) return showProperties(managerProperties());
      const found = resolveSession('auto');
      return 'error' in found ? failCaller(found.error) : printSessionStatus(found.session);
    }
    for (const name of words.slice(1)) {
      const found = resolveSession(name);
      if ('error' in found) return complain(`Failed to get session path: ${found.error}`);
      const result = status ? printSessionStatus(found.session) : showProperties(sessionProperties(found.session));
      if (result !== 0) return result;
    }
    return 0;
  };

  const showUser = (words: readonly string[]): number => {
    const status = words[0].includes('status');
    if (words.length <= 1) {
      if (!status) return showProperties(managerProperties());
      const own = users().find((user) => user.uid === host.callerUid());
      return own === undefined ? failCaller('Caller does not belong to any logged in or lingering user') : printUserStatus(own);
    }
    for (const name of words.slice(1)) {
      const account = lookUpUser(name);
      if (account === null) return complain(`Failed to look up user ${name}: No such process`);
      const found = users().find((user) => user.uid === account.uid);
      if (found === undefined) return complain(`Failed to get user: User ID ${account.uid} is not logged in or lingering`);
      const result = status ? printUserStatus(found) : showProperties(userProperties(found));
      if (result !== 0) return result;
    }
    return 0;
  };

  const showSeat = (words: readonly string[]): number => {
    const status = words[0].includes('status');
    if (words.length <= 1) {
      if (!status) return showProperties(managerProperties());
      const found = resolveSession('auto');
      if ('error' in found) return failCaller(found.error);
      if (found.session.seat === '') return failCaller(`Session '${found.session.id}' has no seat.`);
      return printSeatStatus(seats()[0]);
    }
    for (const name of words.slice(1)) {
      let seat: LogindSeat | undefined;
      if (name === 'self' || name === 'auto') {
        const found = resolveSession(name);
        if ('error' in found) return complain(`Failed to get seat: ${found.error}`);
        if (found.session.seat === '') return complain(`Failed to get seat: Session '${found.session.id}' has no seat.`);
        seat = seats().find((candidate) => candidate.id === found.session.seat);
      } else {
        seat = seats().find((candidate) => candidate.id === name);
        if (seat === undefined) return complain(`Failed to get seat: No seat '${name}' known`);
      }
      const result = status ? printSeatStatus(seat as LogindSeat) : showProperties(seatProperties(seat as LogindSeat));
      if (result !== 0) return result;
    }
    return 0;
  };

  const sessionAction = (words: readonly string[]): number => {
    const verb = words[0];
    if (words.length < 2) {
      const own = resolveSession('auto');
      if ('error' in own) return complain(`Failed to issue method call: ${own.error}`);
      return applySessionAction(verb, own.session);
    }
    for (const name of words.slice(1)) {
      const found = resolveSession(name);
      if ('error' in found) return complain(`Failed to issue method call: ${found.error}`);
      const status = applySessionAction(verb, found.session);
      if (status !== 0) return status;
    }
    return 0;
  };

  const applySessionAction = (verb: string, session: LogindSession): number => {
    if (verb === 'terminate-session') {
      if (!authorized(session.uid)) return complain(`Failed to issue method call: ${denied}`);
      host.endSession(session.id);
      return 0;
    }
    if (verb === 'activate' && session.seat === '') return complain(`Failed to issue method call: Session ${session.id} not on any seat`);
    if (verb !== 'activate' && !authorized(session.uid)) return complain(`Failed to issue method call: ${denied}`);
    if (verb === 'lock-session' || verb === 'unlock-session') host.setLocked([session.id], verb === 'lock-session');
    return 0;
  };

  const lockSessions = (words: readonly string[]): number => {
    if (!authorized(null)) return complain(`Could not lock sessions: ${denied}`);
    host.setLocked(sessions.map((session) => session.id), words[0] === 'lock-sessions');
    return 0;
  };

  const killSession = (words: readonly string[]): number => {
    const whom = killWhom ?? 'all';
    for (const name of words.slice(1)) {
      const found = resolveSession(name);
      if ('error' in found) return complain(`Could not kill session: ${found.error}`);
      if (whom !== '' && whom !== 'leader' && whom !== 'all') return complain(`Could not kill session: Invalid kill parameter '${whom}'`);
      if (!authorized(found.session.uid)) return complain(`Could not kill session: ${denied}`);
      host.killSession(found.session.id, whom === 'leader' ? 'leader' : 'all', signal.name);
    }
    return 0;
  };

  const lingerVerb = (words: readonly string[]): number => {
    const enable = words[0] === 'enable-linger';
    const targets = words.length < 2 ? [''] : words.slice(1);
    for (const name of targets) {
      let account: LogindAccount | null;
      if (name === '') account = host.accountByUid(host.callerUid());
      else {
        account = lookUpUser(name);
        if (account === null) return complain(`Failed to look up user ${name}: No such process`);
      }
      if (account === null) return complain(`Could not enable linger: No such process`);
      const refused = refusalOf(account.uid === host.callerUid() ? SET_SELF_LINGER : SET_USER_LINGER);
      if (refused !== null) return complain(`Could not enable linger: ${refused}`);
      host.setLinger(account.name, enable);
    }
    return 0;
  };

  const userTarget = (name: string): LogindUser | { error: string } => {
    const account = name === '' ? host.accountByUid(host.callerUid()) : lookUpUser(name);
    if (account === null) return { error: `Failed to look up user ${name}: No such process` };
    const found = users().find((user) => user.uid === account.uid);
    return found ?? { error: `User ID ${account.uid} is not logged in or lingering` };
  };

  const terminateUser = (words: readonly string[]): number => {
    for (const name of words.slice(1)) {
      const account = name === '' ? host.accountByUid(host.callerUid()) : lookUpUser(name);
      if (account === null) return complain(`Failed to look up user ${name}: No such process`);
      const target = userTarget(name);
      if ('error' in target) return complain(`Could not terminate user: ${target.error}`);
      if (!authorized(target.uid)) return complain(`Could not terminate user: ${denied}`);
      for (const session of target.sessions) host.endSession(session.id);
    }
    return 0;
  };

  const killUser = (words: readonly string[]): number => {
    for (const name of words.slice(1)) {
      const account = name === '' ? host.accountByUid(host.callerUid()) : lookUpUser(name);
      if (account === null) return complain(`Failed to look up user ${name}: No such process`);
      const target = userTarget(name);
      if ('error' in target) return complain(`Could not kill user: ${target.error}`);
      if (!authorized(target.uid)) return complain(`Could not kill user: ${denied}`);
      for (const session of target.sessions) host.killSession(session.id, 'all', signal.name);
    }
    return 0;
  };

  const attach = (): number => {
    const refused = refusalOf(ATTACH_DEVICE);
    return refused === null ? 0 : complain(`Could not attach device: ${refused}`);
  };
  const flushDevices = (): number => {
    const refused = refusalOf(FLUSH_DEVICES);
    return refused === null ? 0 : complain(`Could not flush devices: ${refused}`);
  };

  const terminateSeat = (words: readonly string[]): number => {
    for (const name of words.slice(1)) {
      let seat: LogindSeat | undefined;
      if (name === 'self' || name === 'auto') {
        const found = resolveSession(name);
        if ('error' in found) return complain(`Could not terminate seat: ${found.error}`);
        if (found.session.seat === '') return complain(`Could not terminate seat: Session '${found.session.id}' has no seat.`);
        seat = seats().find((candidate) => candidate.id === found.session.seat);
      } else {
        seat = seats().find((candidate) => candidate.id === name);
        if (seat === undefined) return complain(`Could not terminate seat: No seat '${name}' known`);
      }
      if (!authorized(null)) return complain(`Could not terminate seat: ${denied}`);
      for (const session of (seat as LogindSeat).sessions) host.endSession(session.id);
    }
    return 0;
  };

  const verbs: readonly (Verb & { readonly run: (words: readonly string[]) => number })[] = [
    { name: 'help', minArguments: null, maxArguments: null, run: () => { say(HELP); return 0; } },
    { name: 'list-sessions', minArguments: null, maxArguments: 1, isDefault: true, run: listSessions },
    { name: 'session-status', minArguments: null, maxArguments: null, run: showSession },
    { name: 'show-session', minArguments: null, maxArguments: null, run: showSession },
    { name: 'activate', minArguments: null, maxArguments: 2, run: sessionAction },
    { name: 'lock-session', minArguments: null, maxArguments: null, run: sessionAction },
    { name: 'unlock-session', minArguments: null, maxArguments: null, run: sessionAction },
    { name: 'lock-sessions', minArguments: null, maxArguments: 1, run: lockSessions },
    { name: 'unlock-sessions', minArguments: null, maxArguments: 1, run: lockSessions },
    { name: 'terminate-session', minArguments: 2, maxArguments: null, run: sessionAction },
    { name: 'kill-session', minArguments: 2, maxArguments: null, run: killSession },
    { name: 'list-users', minArguments: null, maxArguments: 1, run: listUsers },
    { name: 'user-status', minArguments: null, maxArguments: null, run: showUser },
    { name: 'show-user', minArguments: null, maxArguments: null, run: showUser },
    { name: 'enable-linger', minArguments: null, maxArguments: null, run: lingerVerb },
    { name: 'disable-linger', minArguments: null, maxArguments: null, run: lingerVerb },
    { name: 'terminate-user', minArguments: 2, maxArguments: null, run: terminateUser },
    { name: 'kill-user', minArguments: 2, maxArguments: null, run: killUser },
    { name: 'list-seats', minArguments: null, maxArguments: 1, run: listSeats },
    { name: 'seat-status', minArguments: null, maxArguments: null, run: showSeat },
    { name: 'show-seat', minArguments: null, maxArguments: null, run: showSeat },
    { name: 'attach', minArguments: 3, maxArguments: null, run: attach },
    { name: 'flush-devices', minArguments: null, maxArguments: 1, run: flushDevices },
    { name: 'terminate-seat', minArguments: 2, maxArguments: null, run: terminateSeat },
  ];

  if (remote) return finish(complain('Failed to connect to bus: Host is down'));

  const resolution = resolveVerb(operands, verbs);
  if ('error' in resolution) return finish(complain(resolution.error));
  const { verb } = resolution;
  return finish(verb.run(operands.length === 0 ? [verb.name] : operands));
}
