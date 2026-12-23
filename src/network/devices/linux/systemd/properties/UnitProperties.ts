import { signalNumber } from '@/bash/runtime/Signals';
import type { FinishedCommand, LinuxService } from '../../service/LinuxService';
import { CAPABILITY_NAMES } from '../../pam/PamLinuxHost';
import { defaultRlimits } from '../../pam/PamRlimitDefaults';
import { normalizeCalendar } from '../CalendarSpec';
import type { ExecCommand } from '../ExecCommand';
import { formatTimespan, parseSec, type SystemdClock, type TimestampStyle } from '../SystemdTime';
import type { UnitTimestamps } from '../UnitTimestamps';
import type { ExecPhase, ExitStatusSet } from '../ServiceSettings';
import { vendorPresetOf } from '../UnitFileList';
import { parseSize } from '../ParseSize';
import type { PropertyDeclaration } from './PropertyTables';
import { timestampOrNotAvailable, UNPRINTABLE_STRUCTURE, yesNo, type PropertyValue } from './PropertyPrinter';
import type { MachineLimits, ResourceControl } from './ResourceControl';
import type { FilterList, UnitSettingReader } from './UnitSettingReader';

export type UnitType = 'service' | 'timer' | 'socket' | 'target';
export type UnitLoadState = 'loaded' | 'not-found' | 'masked' | 'bad-setting';
export type UnitRelation =
  | 'Requires' | 'Requisite' | 'Wants' | 'BindsTo' | 'PartOf' | 'RequiredBy' | 'RequisiteOf' | 'WantedBy' | 'BoundBy' | 'ConsistsOf'
  | 'Conflicts' | 'ConflictedBy' | 'Before' | 'After' | 'OnFailure' | 'OnFailureOf' | 'OnSuccess' | 'OnSuccessOf' | 'Triggers' | 'TriggeredBy';

export interface UnitUsage {
  readonly memoryBytes: number;
  readonly tasks: number;
  readonly cpuUsec: number;
}

export interface UnitFacts {
  readonly id: string;
  readonly type: UnitType;
  readonly names: readonly string[];
  readonly loadState: UnitLoadState;
  readonly unit: LinuxService | null;
  readonly settings: UnitSettingReader;
  readonly resources: ResourceControl;
  readonly limits: MachineLimits;
  readonly dropInPaths: readonly string[];
  readonly needsDaemonReload: boolean;
  readonly usage: UnitUsage | null;
  readonly controlGroup: string;
  readonly slice: string;
  readonly invocationId: string;
  readonly bootUsec: number;
  readonly triggered: UnitTimestamps | null;
  readonly timer: { readonly nextUsec: number; readonly lastUsec: number } | null;
  readonly timestampStyle: TimestampStyle;
  readonly clock: SystemdClock;
  relations(kind: UnitRelation): readonly string[];
  accountId(kind: 'user' | 'group', name: string): number | null;
}

type Reading = (facts: UnitFacts, name: string) => PropertyValue;

const USEC_PER_SEC = 1_000_000;
const DEFAULT_TIMEOUT_USEC = 90 * USEC_PER_SEC;
const CODE_EXITED = 1;
const CODE_KILLED = 2;
const DEFAULT_DIRECTORY_MODE = 0o755;
const SOMAXCONN = 4096;
const SERVICE_NOFILE_HARD_LIMIT = 524_288;
const SECCOMP_ERROR_NUMBER_KILL = 2 ** 31 - 2;
const DEFAULT_TIMER_SLACK_NSEC = 50_000;
const DAEMON_FACILITY = 3;
const INFO_LEVEL = 6;
const DEFAULT_COREDUMP_FILTER = 0x33;

const EXEC_PHASES: Readonly<Record<string, ExecPhase>> = {
  ExecCondition: 'condition', ExecStartPre: 'startPre', ExecStart: 'start', ExecStartPost: 'startPost', ExecReload: 'reload', ExecStop: 'stop', ExecStopPost: 'stopPost',
};
const EXEC_DIRECTORIES: ReadonlyArray<readonly [string, string]> = [
  ['RuntimeDirectory', 'runtime'], ['StateDirectory', 'state'], ['CacheDirectory', 'cache'], ['LogsDirectory', 'logs'], ['ConfigurationDirectory', 'configuration'],
];
const EMERGENCY_ACTIONS = ['none', 'reboot', 'reboot-force', 'reboot-immediate', 'poweroff', 'poweroff-force', 'poweroff-immediate', 'exit', 'exit-force'];
const JOB_MODES = ['fail', 'replace', 'replace-irreversibly', 'isolate', 'flush', 'ignore-dependencies', 'ignore-requirements', 'triggering'];
const FAILURE_MODES = ['terminate', 'abort', 'kill'];
const OUTPUTS = ['inherit', 'null', 'tty', 'kmsg', 'kmsg+console', 'journal', 'journal+console', 'socket', 'fd', 'file', 'append', 'truncate'];
const FAILURE_RESULTS: ReadonlySet<string> = new Set([
  'resources', 'protocol', 'timeout', 'exit-code', 'signal', 'core-dump', 'watchdog', 'start-limit-hit', 'oom-kill', 'exec-condition',
]);
const NAMESPACES = ['cgroup', 'ipc', 'net', 'mnt', 'pid', 'user', 'uts'];
const LOG_LEVELS = ['emerg', 'alert', 'crit', 'err', 'warning', 'notice', 'info', 'debug'];
const LOG_FACILITIES = ['kern', 'user', 'mail', 'daemon', 'auth', 'syslog', 'lpr', 'news', 'uucp', 'cron', 'authpriv', 'ftp'];

const CHOICES: Readonly<Record<string, readonly [fallback: string, choices: readonly string[]]>> = {
  TimeoutStartFailureMode: ['terminate', FAILURE_MODES],
  TimeoutStopFailureMode: ['terminate', FAILURE_MODES],
  DevicePolicy: ['auto', ['auto', 'closed', 'strict']],
  ManagedOOMSwap: ['auto', ['auto', 'kill']],
  ManagedOOMMemoryPressure: ['auto', ['auto', 'kill']],
  ManagedOOMPreference: ['none', ['none', 'avoid', 'omit']],
  UtmpMode: ['init', ['init', 'login', 'user']],
  RuntimeDirectoryPreserve: ['no', ['no', 'yes', 'restart']],
  KeyringMode: ['private', ['inherit', 'private', 'shared']],
  ProtectProc: ['default', ['default', 'noaccess', 'invisible', 'ptraceable']],
  ProcSubset: ['all', ['all', 'pid']],
  KillMode: ['control-group', ['control-group', 'process', 'mixed', 'none']],
  JobTimeoutAction: ['none', EMERGENCY_ACTIONS],
  StartLimitAction: ['none', EMERGENCY_ACTIONS],
  FailureAction: ['none', EMERGENCY_ACTIONS],
  SuccessAction: ['none', EMERGENCY_ACTIONS],
  CollectMode: ['inactive', ['inactive', 'inactive-or-failed']],
  OnFailureJobMode: ['replace', JOB_MODES],
  BindIPv6Only: ['default', ['default', 'both', 'ipv6-only']],
  Timestamping: ['off', ['off', 'us', 'ns']],
};

const TRUE_BY_DEFAULT: ReadonlySet<string> = new Set([
  'GuessMainPID', 'CPUAccounting', 'MemoryAccounting', 'TasksAccounting', 'SyslogLevelPrefix', 'IgnoreSIGPIPE', 'SendSIGKILL', 'DefaultDependencies', 'RemainAfterElapse',
]);

const NUMBERS: Readonly<Record<string, number>> = {
  Backlog: SOMAXCONN, MaxConnections: 64, Priority: -1, IPTOS: -1, IPTTL: -1, Mark: -1, TriggerLimitBurst: 20, StartLimitBurst: 5,
  FailureActionExitStatus: -1, SuccessActionExitStatus: -1,
};

const SPANS: Readonly<Record<string, number>> = {
  RestartUSec: 100_000, TimeoutUSec: DEFAULT_TIMEOUT_USEC, TimeoutCleanUSec: Infinity, AccuracyUSec: 60 * USEC_PER_SEC,
  TriggerLimitIntervalUSec: 2 * USEC_PER_SEC, StartLimitIntervalUSec: 10 * USEC_PER_SEC, JobTimeoutUSec: Infinity, JobRunningTimeoutUSec: Infinity,
  CPUQuotaPeriodUSec: Infinity,
};

const always = (value: PropertyValue): Reading => () => value;
const text = (value: string): PropertyValue => ({ text: value });

const isInactive = ({ unit }: UnitFacts): boolean => unit === null || unit.state === 'inactive' || unit.state === 'failed';
const hasStarted = ({ unit }: UnitFacts): boolean => unit?.timestamps.inactiveExitUsec !== undefined;
const isDynamic = ({ settings }: UnitFacts): boolean => settings.boolean('DynamicUser', false);
const secondsToUsec = (seconds: number | undefined, fallback: number): number => (seconds === undefined ? fallback : seconds * USEC_PER_SEC);

const stamp = (usecOf: (facts: UnitFacts) => number | undefined): Reading => (facts, name) => {
  const usec = usecOf(facts);
  if (usec === undefined || usec <= 0) return 0;
  return name.endsWith('Monotonic') ? Math.max(0, usec - facts.bootUsec) : usec;
};

const dual = (name: string, usecOf: (facts: UnitFacts) => number | undefined): Record<string, Reading> => {
  const read = stamp(usecOf);
  return { [name]: read, [`${name}Monotonic`]: read };
};

function exitStatusText(statuses: ExitStatusSet | undefined): PropertyValue {
  const codes = [...(statuses?.codes ?? [])].sort((a, b) => a - b).map(String);
  const signals = [...(statuses?.signals ?? [])].map((name) => name.replace(/^SIG/, '')).sort((a, b) => signalNumber(a) - signalNumber(b));
  return text([...codes, ...signals].join(' '));
}

function mainExit({ unit }: UnitFacts): { code: number; status: number } {
  const exit = unit?.mainPid === undefined ? unit?.lastExit : undefined;
  if (exit === undefined) return { code: 0, status: 0 };
  return exit.signal === undefined ? { code: CODE_EXITED, status: exit.code ?? 0 } : { code: CODE_KILLED, status: signalNumber(exit.signal.replace(/^SIG/, '')) };
}

function commandFlags(command: ExecCommand): string {
  return [
    command.ignoreFailure ? 'ignore-failure' : '', command.keepsPrivileges ? 'privileged' : '', command.expandsEnvironment ? '' : 'no-env-expand',
  ].filter(Boolean).join(' ');
}

interface CommandRun {
  readonly pid: number;
  readonly startUsec: number;
  readonly exitUsec: number;
  readonly end: string;
}

const NOT_RUN: CommandRun = { pid: 0, startUsec: 0, exitUsec: 0, end: 'code=(null) ; status=0/0' };

function finishedRun(finished: FinishedCommand): CommandRun {
  const name = finished.signal?.replace(/^SIG/, '');
  return {
    pid: finished.pid, startUsec: finished.startUsec ?? 0, exitUsec: finished.exitUsec ?? 0,
    end: name === undefined ? `code=exited ; status=${finished.code ?? 0}` : `code=killed ; status=${signalNumber(name)}/${name}`,
  };
}

function runOf({ unit }: UnitFacts, key: string, index: number): CommandRun {
  const finished = unit?.finishedCommands?.filter((command) => command.key === key)[index];
  if (finished !== undefined) return finishedRun(finished);
  if (key !== 'ExecStart' || index > 0) return NOT_RUN;
  if (unit?.mainPid !== undefined) return { ...NOT_RUN, pid: unit.mainPid, startUsec: mainStartOf(unit) ?? 0 };
  if (unit?.lastExit?.pid === undefined) return NOT_RUN;
  return finishedRun({ key, argv: '', pid: unit.lastExit.pid, code: unit.lastExit.code, signal: unit.lastExit.signal, startUsec: mainStartOf(unit), exitUsec: mainExitOf(unit) });
}

const mainStartOf = (unit: LinuxService | null): number | undefined => unit?.mainStartUsec;
const mainExitOf = (unit: LinuxService | null): number | undefined => (unit?.mainPid === undefined ? unit?.mainExitUsec : undefined);

const execRows: Reading = (facts, name) => {
  const extended = name.endsWith('Ex');
  const key = extended ? name.slice(0, -2) : name;
  const commands = facts.type === 'service' ? facts.unit?.settings?.commands[EXEC_PHASES[key]] ?? [] : [];
  return {
    rows: commands.map((command, index) => {
      const run = runOf(facts, key, index);
      const manner = extended ? `flags=${commandFlags(command)}` : `ignore_errors=${yesNo(command.ignoreFailure)}`;
      return `{ path=${command.path} ; argv[]=${command.argv.join(' ')} ; ${manner} ; start_time=[${timestampOrNotAvailable(run.startUsec, facts)}] ; `
        + `stop_time=[${timestampOrNotAvailable(run.exitUsec, facts)}] ; pid=${run.pid} ; ${run.end} }`;
    }),
  };
};

const filterText = ({ allowList, names }: FilterList): PropertyValue => ({
  text: `${allowList ? '' : '~'}${names.join(' ')}`, shownOnlyWhenAsked: !allowList && names.length === 0,
});

const labelText = (key: string): Reading => ({ settings }) => text(settings.text(key));
const pathRows = (key: string): Reading => ({ settings }) => ({ rows: settings.lines(key) });

const deviceRows = (key: string, amount: (value: string) => string | null): Reading => ({ settings }) => ({
  rows: settings.lines(key).flatMap((line) => {
    const [path, value] = line.split(/\s+/);
    const printed = value === undefined ? null : amount(value);
    return printed === null ? [] : [`${path} ${printed}`];
  }),
});

const bandwidth = (value: string): string | null => (value === 'infinity' ? '18446744073709551615' : parseSize(value, 1000)?.toString() ?? null);
const plainWeight = (value: string): string | null => (/^\d+$/.test(value) ? value : null);
const latency = (value: string): string | null => {
  const span = parseSec(value);
  return span.ok ? formatTimespan(span.usec, 1) : null;
};

const signalSetting = (key: string, fallback: number): Reading => ({ settings }) => {
  const named = settings.text(key).replace(/^SIG/, '');
  const number = /^\d+$/.test(named) ? Number(named) : named === '' ? 0 : signalNumber(named);
  return number > 0 ? number : fallback;
};

const levelSetting = ({ settings }: UnitFacts): number => {
  const level = LOG_LEVELS.indexOf(settings.text('SyslogLevel'));
  return level < 0 ? INFO_LEVEL : level;
};
const facilitySetting = ({ settings }: UnitFacts): number => {
  const facility = LOG_FACILITIES.indexOf(settings.text('SyslogFacility'));
  return facility < 0 ? DAEMON_FACILITY : facility;
};

const streamName = (key: string, fallback: string): Reading => ({ settings }) => {
  const kind = settings.text(key).split(':')[0].replace(/^syslog/, 'journal');
  return OUTPUTS.includes(kind) ? kind : fallback;
};

const descriptorName = (key: string, fallback: string): Reading => ({ settings }) => {
  const value = settings.text(key);
  return value === 'fd' || value.startsWith('fd:') ? value.slice(3) || fallback : '';
};

function boundingCapabilities({ settings }: UnitFacts): PropertyValue {
  const dropped = new Set([
    ...(settings.boolean('PrivateDevices', false) ? ['cap_mknod', 'cap_sys_rawio'] : []),
    ...(settings.boolean('ProtectKernelModules', false) ? ['cap_sys_module'] : []),
    ...(settings.boolean('ProtectKernelLogs', false) ? ['cap_syslog'] : []),
    ...(settings.boolean('ProtectClock', false) ? ['cap_sys_time', 'cap_wake_alarm'] : []),
  ]);
  return text(settings.capabilities('CapabilityBoundingSet', CAPABILITY_NAMES).filter((name) => !dropped.has(name)).join(' '));
}

function restrictedNamespaces({ settings }: UnitFacts): PropertyValue {
  const value = settings.text('RestrictNamespaces', 'no');
  if (/^(no|false|0|off|n|f)$/i.test(value)) return text('no');
  if (/^(yes|true|1|on|y|t)$/i.test(value)) return text('yes');
  const inverted = value.startsWith('~');
  const named = value.replace(/^~/, '').split(/\s+/);
  const kept = NAMESPACES.filter((name) => named.includes(name) !== inverted);
  return text(kept.length === 0 ? 'yes' : kept.length === NAMESPACES.length ? 'no' : kept.join(' '));
}

const PROTECT_SYSTEM = ['no', 'yes', 'full', 'strict'];
const PROTECT_HOME = ['no', 'yes', 'read-only', 'tmpfs'];

const dynamicBoolean: Reading = (facts, name) => isDynamic(facts) || facts.settings.boolean(name, false);

function notifyAccess({ settings, unit }: UnitFacts): string {
  const declared = settings.choice('NotifyAccess', 'none', ['none', 'main', 'exec', 'all']);
  const needed = unit?.type === 'notify' || settings.span('WatchdogSec', 0) > 0 || settings.integer('FileDescriptorStoreMax', 0) > 0;
  return declared === 'none' && needed ? 'main' : declared;
}

function unitAccountId(kind: 'user' | 'group'): Reading {
  return (facts) => {
    const named = facts.settings.text(kind === 'user' ? 'User' : 'Group');
    if (isInactive(facts) || (facts.settings.text('User') === '' && !isDynamic(facts))) return -1;
    const user = facts.unit?.user ?? 'root';
    return facts.accountId(kind, kind === 'user' ? user : named === '' ? facts.unit?.group ?? user : named) ?? -1;
  };
}

const accountName = (key: 'User' | 'Group'): Reading => (facts) => (
  facts.unit === null ? '' : isDynamic(facts) ? facts.unit[key === 'User' ? 'user' : 'group'] : facts.settings.text(key));

function resultOf({ unit }: UnitFacts): string {
  const reason = unit?.failedReason;
  return reason !== undefined && FAILURE_RESULTS.has(reason) ? reason : 'success';
}

function cleanableResources({ settings, type }: UnitFacts): string[] {
  if (type === 'timer') return settings.boolean('Persistent', false) ? ['state'] : [];
  return type === 'target' ? [] : EXEC_DIRECTORIES.filter(([key]) => settings.words(key).length > 0).map(([, resource]) => resource);
}

function monotonicTimers({ settings, unit, timer, triggered, bootUsec }: UnitFacts): PropertyValue {
  const sinceBoot = (...stamps: Array<number | undefined>): number => Math.max(0, ...stamps.map((usec) => (usec ? usec - bootUsec : 0)));
  const bases: Readonly<Record<string, number | null>> = {
    OnActiveSec: sinceBoot(unit?.timestamps.inactiveExitUsec),
    OnBootSec: 0,
    OnStartupSec: 0,
    OnUnitActiveSec: sinceBoot(triggered?.inactiveExitUsec, timer?.lastUsec) || null,
    OnUnitInactiveSec: sinceBoot(triggered?.inactiveEnterUsec, timer?.lastUsec) || null,
  };
  return {
    rows: Object.entries(bases).flatMap(([key, base]) => settings.lines(key).flatMap((value) => {
      const span = parseSec(value);
      if (!span.ok) return [];
      const next = unit?.state === 'active' && base !== null ? base + span.usec : 0;
      return [`{ ${key.replace(/Sec$/, 'USec')}=${formatTimespan(span.usec, 0)} ; next_elapse=${formatTimespan(next, 0)} }`];
    })),
  };
}

const calendarTimers: Reading = (facts) => ({
  rows: facts.settings.lines('OnCalendar').flatMap((value) => {
    const spec = normalizeCalendar(value);
    return spec === null ? [] : [`{ OnCalendar=${spec} ; next_elapse=${timestampOrNotAvailable(facts.timer?.nextUsec ?? 0, facts)} }`];
  }),
});

const LISTEN_KEYS: ReadonlyArray<readonly [string, string]> = [
  ['ListenStream', 'Stream'], ['ListenDatagram', 'Datagram'], ['ListenSequentialPacket', 'SequentialPacket'], ['ListenFIFO', 'FIFO'],
  ['ListenSpecial', 'Special'], ['ListenNetlink', 'Netlink'], ['ListenMessageQueue', 'MessageQueue'], ['ListenUSBFunction', 'USBFunction'],
];

export function listenedAddresses(settings: UnitSettingReader): Array<[kind: string, address: string]> {
  return LISTEN_KEYS.flatMap(([key, kind]) => settings.lines(key).map((address): [string, string] => [kind, /^\d+$/.test(address) ? `[::]:${address}` : address]));
}

const listenRows: Reading = ({ settings }) => ({ rows: listenedAddresses(settings).map(([kind, address]) => `${address} (${kind})`) });

export function memoryAvailable({ usage, resources }: UnitFacts): number {
  const limit = Math.min(resources.effectiveMemoryMax, resources.memoryHigh);
  return usage === null || limit === Infinity ? Infinity : Math.max(0, limit - usage.memoryBytes);
}

function loadError({ loadState, id }: UnitFacts): PropertyValue {
  switch (loadState) {
    case 'not-found': return text(`org.freedesktop.systemd1.NoSuchUnit "Unit ${id} not found."`);
    case 'masked': return text(`org.freedesktop.systemd1.UnitMasked "Unit ${id} is masked."`);
    case 'bad-setting': return text(`org.freedesktop.systemd1.BadUnitSetting "Unit ${id} has a bad unit file setting."`);
    default: return text('');
  }
}

const lastStateChange = ({ unit }: UnitFacts): number | undefined => {
  const { inactiveExitUsec, activeEnterUsec, activeExitUsec, inactiveEnterUsec } = unit?.timestamps ?? {};
  return Math.max(0, ...[inactiveExitUsec, activeEnterUsec, activeExitUsec, inactiveEnterUsec].filter((usec) => usec !== undefined)) || undefined;
};

const timestampOf = (key: 'inactiveExitUsec' | 'activeEnterUsec' | 'activeExitUsec' | 'inactiveEnterUsec') => ({ unit }: UnitFacts): number | undefined => unit?.timestamps[key];

export function requiredMounts(settings: UnitSettingReader, type: UnitType): string[] {
  if (type !== 'service' && type !== 'socket') return settings.words('RequiresMountsFor');
  const working = settings.text('WorkingDirectory');
  const prefixes: Readonly<Record<string, string>> = { RuntimeDirectory: '/run', StateDirectory: '/var/lib', CacheDirectory: '/var/cache', LogsDirectory: '/var/log', ConfigurationDirectory: '/etc' };
  return [...new Set([
    ...settings.words('RequiresMountsFor'),
    ...(working.startsWith('/') ? [working] : []),
    ...settings.words('RootDirectory'),
    ...EXEC_DIRECTORIES.flatMap(([key]) => settings.words(key).map((name) => `${prefixes[key]}/${name}`)),
    ...(settings.boolean('PrivateTmp', false) || settings.boolean('DynamicUser', false) ? ['/var/tmp'] : []),
  ])];
}

const relation: Reading = (facts, name) => facts.relations(name as UnitRelation);

const READINGS: Readonly<Record<string, Reading>> = {
  Type: ({ loadState, unit }) => (loadState === 'not-found' || loadState === 'masked' ? '' : unit?.type ?? ''),
  Restart: ({ unit }) => unit?.restart ?? 'no',
  PIDFile: ({ unit }) => unit?.settings?.pidFile ?? '',
  NotifyAccess: notifyAccess,
  TimeoutStartUSec: ({ unit }) => secondsToUsec(unit?.settings?.startTimeoutSeconds, DEFAULT_TIMEOUT_USEC),
  TimeoutStopUSec: ({ unit }) => secondsToUsec(unit?.settings?.stopTimeoutSeconds, DEFAULT_TIMEOUT_USEC),
  TimeoutAbortUSec: ({ unit, settings }) => (settings.has('TimeoutAbortSec') ? settings.limitedSpan('TimeoutAbortSec') : secondsToUsec(unit?.settings?.stopTimeoutSeconds, DEFAULT_TIMEOUT_USEC)),
  RuntimeMaxUSec: ({ settings }) => settings.limitedSpan('RuntimeMaxSec'),
  WatchdogUSec: (facts) => (hasStarted(facts) ? facts.settings.span('WatchdogSec', 0) : Infinity),
  ...dual('WatchdogTimestamp', () => undefined),
  RestartPreventExitStatus: ({ unit }) => exitStatusText(unit?.settings?.restartPreventStatus),
  RestartForceExitStatus: ({ unit }) => exitStatusText(unit?.settings?.restartForceStatus),
  SuccessExitStatus: ({ unit }) => exitStatusText(unit?.settings?.successStatus),
  MainPID: ({ unit }) => unit?.mainPid ?? 0,
  ControlPID: ({ unit }) => unit?.controlPid ?? 0,
  NFileDescriptorStore: always(0),
  StatusText: always(''),
  StatusErrno: always(0),
  Result: resultOf,
  ReloadResult: always('success'),
  CleanResult: always('success'),
  UID: unitAccountId('user'),
  GID: unitAccountId('group'),
  NRestarts: ({ unit }) => unit?.nRestarts ?? 0,
  OOMPolicy: ({ settings, loadState }) => settings.choice('OOMPolicy', loadState === 'not-found' ? '' : settings.boolean('Delegate', false) ? 'continue' : 'stop', ['continue', 'stop', 'kill']),
  ...dual('ExecMainStartTimestamp', ({ unit }) => mainStartOf(unit)),
  ...dual('ExecMainExitTimestamp', ({ unit }) => mainExitOf(unit)),
  ExecMainPID: ({ unit }) => unit?.mainPid ?? unit?.lastExit?.pid ?? 0,
  ExecMainCode: (facts) => mainExit(facts).code,
  ExecMainStatus: (facts) => mainExit(facts).status,

  Unit: ({ unit }) => (unit?.activates === undefined ? '' : unit.activates.includes('.') ? unit.activates : `${unit.activates}.service`),
  TimersMonotonic: monotonicTimers,
  TimersCalendar: calendarTimers,
  NextElapseUSecRealtime: ({ timer, settings }) => (settings.has('OnCalendar') && timer !== null ? timer.nextUsec : 0),
  NextElapseUSecMonotonic: ({ timer, settings, bootUsec }) => (!settings.has('OnCalendar') && timer !== null && timer.nextUsec > 0 ? timer.nextUsec - bootUsec : Infinity),
  LastTriggerUSec: ({ timer }) => timer?.lastUsec ?? 0,
  LastTriggerUSecMonotonic: ({ timer, bootUsec }) => (timer === null || timer.lastUsec === 0 ? 0 : timer.lastUsec - bootUsec),

  SocketMode: ({ settings }) => settings.mode('SocketMode', 0o666),
  Listen: listenRows,
  NConnections: always(0),
  NAccepted: always(0),
  NRefused: always(0),
  FileDescriptorName: ({ settings, id }) => settings.text('FileDescriptorName', id),
  ReceiveBuffer: ({ settings }) => settings.size('ReceiveBuffer', 0, 0),
  SendBuffer: ({ settings }) => settings.size('SendBuffer', 0, 0),
  PipeSize: ({ settings }) => settings.size('PipeSize', 0, 0),

  Slice: ({ slice }) => slice,
  ControlGroup: ({ controlGroup }) => controlGroup,
  MemoryCurrent: ({ usage }) => usage?.memoryBytes ?? Infinity,
  MemoryAvailable: memoryAvailable,
  CPUUsageNSec: ({ usage }) => (usage === null ? Infinity : usage.cpuUsec * 1000),
  EffectiveCPUs: ({ settings, controlGroup }) => text(controlGroup === '' ? '' : settings.cpuSet('AllowedCPUs')),
  EffectiveMemoryNodes: ({ settings, controlGroup }) => text(controlGroup === '' ? '' : settings.cpuSet('AllowedMemoryNodes')),
  TasksCurrent: ({ usage }) => usage?.tasks ?? Infinity,
  ...Object.fromEntries([
    'IPIngressBytes', 'IPIngressPackets', 'IPEgressBytes', 'IPEgressPackets', 'IOReadBytes', 'IOReadOperations', 'IOWriteBytes', 'IOWriteOperations',
  ].map((name): [string, Reading] => [name, always(Infinity)])),

  Delegate: ({ settings }) => settings.boolean('Delegate', settings.has('Delegate')),
  DelegateControllers: ({ settings }) => (/^(yes|no|true|false|0|1|on|off)$/i.test(settings.text('Delegate')) ? [] : settings.words('Delegate')),
  ...Object.fromEntries(['CPUWeight', 'StartupCPUWeight', 'IOWeight', 'StartupIOWeight'].map((name): [string, Reading] => [name, ({ settings }) => settings.weight(name, 1, 10_000)])),
  ...Object.fromEntries(['CPUShares', 'StartupCPUShares'].map((name): [string, Reading] => [name, ({ settings }) => settings.weight(name, 2, 262_144)])),
  ...Object.fromEntries(['BlockIOWeight', 'StartupBlockIOWeight'].map((name): [string, Reading] => [name, ({ settings }) => settings.weight(name, 10, 1000)])),
  CPUQuotaPerSecUSec: ({ settings }) => settings.cpuQuota(),
  AllowedCPUs: ({ settings }) => text(settings.cpuSet('AllowedCPUs')),
  AllowedMemoryNodes: ({ settings }) => text(settings.cpuSet('AllowedMemoryNodes')),
  ...Object.fromEntries(['IOReadBandwidthMax', 'IOWriteBandwidthMax', 'IOReadIOPSMax', 'IOWriteIOPSMax', 'BlockIOReadBandwidth', 'BlockIOWriteBandwidth']
    .map((name): [string, Reading] => [name, deviceRows(name, bandwidth)])),
  IODeviceWeight: deviceRows('IODeviceWeight', plainWeight),
  BlockIODeviceWeight: deviceRows('BlockIODeviceWeight', plainWeight),
  IODeviceLatencyTargetUSec: deviceRows('IODeviceLatencyTargetSec', latency),
  DefaultMemoryLow: ({ settings, limits }) => settings.size('DefaultMemoryLow', 0, limits.memoryBytes),
  DefaultMemoryMin: ({ settings, limits }) => settings.size('DefaultMemoryMin', 0, limits.memoryBytes),
  MemoryMin: ({ resources }) => resources.memoryMin,
  MemoryLow: ({ resources }) => resources.memoryLow,
  MemoryHigh: ({ resources }) => resources.memoryHigh,
  MemoryMax: ({ resources }) => resources.memoryMax,
  MemorySwapMax: ({ resources }) => resources.memorySwapMax,
  MemoryLimit: ({ resources }) => resources.memoryLimit,
  TasksMax: ({ resources }) => resources.tasksMax,
  DevicePolicy: ({ settings }) => {
    const policy = settings.choice('DevicePolicy', 'auto', ['auto', 'closed', 'strict']);
    return policy === 'auto' && settings.boolean('PrivateDevices', false) ? 'closed' : policy;
  },
  DeviceAllow: ({ settings }) => ({
    rows: [
      ...settings.lines('DeviceAllow').map((line) => line.split(/\s+/)).map(([path, access]) => `${path} ${access ?? 'rwm'}`),
      ...(settings.boolean('ProtectClock', false) ? ['char-rtc r'] : []),
    ],
  }),
  IPAddressAllow: ({ settings }) => text(settings.words('IPAddressAllow').join(' ')),
  IPAddressDeny: ({ settings }) => text(settings.words('IPAddressDeny').join(' ')),
  ManagedOOMMemoryPressureLimit: always(0),

  EnvironmentFiles: ({ settings }) => ({ rows: settings.lines('EnvironmentFile').map((file) => `${file.replace(/^-/, '')} (ignore_errors=${yesNo(file.startsWith('-'))})`) }),
  UMask: ({ settings }) => settings.mode('UMask', 0o022),
  WorkingDirectory: ({ settings }) => settings.text('WorkingDirectory').replace(/^-/, '!'),
  RootHash: ({ settings }) => text(settings.text('RootHash')),
  RootHashSignature: ({ settings }) => text(settings.text('RootHashSignature').replace(/^base64:/, '')),
  RootImageOptions: always(UNPRINTABLE_STRUCTURE),
  ExtensionImages: ({ settings }) => text(settings.words('ExtensionImages').join(' ')),
  MountImages: ({ settings }) => text(settings.words('MountImages').join(' ')),
  CoredumpFilter: ({ settings }) => text(`0x${(settings.has('CoredumpFilter') ? parseInt(settings.text('CoredumpFilter'), 16) || DEFAULT_COREDUMP_FILTER : DEFAULT_COREDUMP_FILTER).toString(16)}`),
  IOSchedulingClass: ({ settings }) => {
    const named = settings.text('IOSchedulingClass');
    const index = /^[0-3]$/.test(named) ? Number(named) : ['none', 'realtime', 'best-effort', 'idle'].indexOf(named);
    return index >= 0 ? index : settings.has('IOSchedulingPriority') ? 2 : 0;
  },
  CPUSchedulingPolicy: ({ settings }) => Math.max(0, ['other', 'fifo', 'rr', 'batch', '', 'idle'].indexOf(settings.text('CPUSchedulingPolicy', 'other'))),
  CPUAffinity: ({ settings }) => text(settings.text('CPUAffinity') === 'numa' ? '' : settings.cpuSet('CPUAffinity')),
  CPUAffinityFromNUMA: ({ settings }) => settings.text('CPUAffinity') === 'numa',
  NUMAPolicy: ({ settings }) => text(settings.text('NUMAPolicy', 'n/a')),
  NUMAMask: ({ settings }) => text(settings.cpuSet('NUMAMask')),
  TimerSlackNSec: ({ settings }) => {
    const slack = parseSec(settings.text('TimerSlackNSec'));
    return !settings.has('TimerSlackNSec') ? DEFAULT_TIMER_SLACK_NSEC : /^\d+$/.test(settings.text('TimerSlackNSec')) ? Number(settings.text('TimerSlackNSec')) : slack.ok ? slack.usec * 1000 : DEFAULT_TIMER_SLACK_NSEC;
  },
  StandardInput: ({ settings }) => settings.text('StandardInput', 'null').split(':')[0],
  StandardInputFileDescriptorName: descriptorName('StandardInput', 'stdin'),
  StandardInputData: always(text('')),
  StandardOutput: streamName('StandardOutput', 'journal'),
  StandardOutputFileDescriptorName: descriptorName('StandardOutput', 'stdout'),
  StandardError: streamName('StandardError', 'inherit'),
  StandardErrorFileDescriptorName: descriptorName('StandardError', 'stderr'),
  SyslogPriority: (facts) => facilitySetting(facts) * 8 + levelSetting(facts),
  SyslogLevel: levelSetting,
  SyslogFacility: facilitySetting,
  LogLevelMax: ({ settings }) => {
    const value = settings.text('LogLevelMax');
    return /^[0-7]$/.test(value) ? Number(value) : LOG_LEVELS.indexOf(value);
  },
  LogExtraFields: ({ settings }) => text(settings.words('LogExtraFields').join(' ')),
  SecureBits: ({ settings }) => {
    const bits = ['noroot', 'noroot-locked', 'no-setuid-fixup', 'no-setuid-fixup-locked', 'keep-caps', 'keep-caps-locked'];
    return settings.words('SecureBits').reduce((mask, name) => (bits.includes(name) ? mask | (1 << bits.indexOf(name)) : mask), 0);
  },
  CapabilityBoundingSet: boundingCapabilities,
  AmbientCapabilities: ({ settings }) => text(settings.capabilities('AmbientCapabilities', []).join(' ')),
  User: accountName('User'),
  Group: accountName('Group'),
  RemoveIPC: dynamicBoolean,
  PrivateTmp: dynamicBoolean,
  NoNewPrivileges: dynamicBoolean,
  RestrictSUIDSGID: dynamicBoolean,
  ProtectSystem: (facts) => (isDynamic(facts) ? 'strict' : facts.settings.choice('ProtectSystem', 'no', PROTECT_SYSTEM)),
  ProtectHome: (facts) => {
    const home = facts.settings.choice('ProtectHome', 'no', PROTECT_HOME);
    return home === 'no' && isDynamic(facts) ? 'read-only' : home;
  },
  SetCredential: always(UNPRINTABLE_STRUCTURE),
  LoadCredential: always(UNPRINTABLE_STRUCTURE),
  MountFlags: ({ settings }) => text(settings.choice('MountFlags', '', ['shared', 'slave', 'private'])),
  SELinuxContext: labelText('SELinuxContext'),
  AppArmorProfile: labelText('AppArmorProfile'),
  SmackProcessLabel: labelText('SmackProcessLabel'),
  SystemCallFilter: ({ settings }) => filterText(settings.systemCalls('SystemCallFilter')),
  SystemCallLog: ({ settings }) => filterText(settings.systemCalls('SystemCallLog')),
  SystemCallErrorNumber: ({ settings }) => settings.integer('SystemCallErrorNumber', SECCOMP_ERROR_NUMBER_KILL),
  RestrictAddressFamilies: ({ settings }) => filterText(settings.addressFamilies()),
  RestrictNamespaces: restrictedNamespaces,
  BindPaths: ({ settings }) => text(settings.words('BindPaths').join(' ')),
  BindReadOnlyPaths: ({ settings }) => text(settings.words('BindReadOnlyPaths').join(' ')),
  TemporaryFileSystem: ({ settings }) => text(settings.words('TemporaryFileSystem').join(' ')),
  BPFProgram: pathRows('BPFProgram'),
  SocketBindAllow: pathRows('SocketBindAllow'),
  SocketBindDeny: pathRows('SocketBindDeny'),

  KillSignal: signalSetting('KillSignal', 15),
  RestartKillSignal: (facts, name) => signalSetting(name, signalSetting('KillSignal', 15)(facts, name) as number)(facts, name),
  FinalKillSignal: signalSetting('FinalKillSignal', 9),
  WatchdogSignal: signalSetting('WatchdogSignal', 6),

  Id: ({ id }) => id,
  Names: ({ names }) => names,
  Following: always(''),
  ...Object.fromEntries([
    'Requires', 'Requisite', 'Wants', 'BindsTo', 'PartOf', 'RequiredBy', 'RequisiteOf', 'WantedBy', 'BoundBy', 'ConsistsOf', 'Conflicts', 'ConflictedBy',
    'Before', 'After', 'OnFailure', 'OnFailureOf', 'OnSuccess', 'OnSuccessOf', 'Triggers', 'TriggeredBy',
  ].map((name): [string, Reading] => [name, relation])),
  RequiresMountsFor: ({ settings, type }) => requiredMounts(settings, type),
  Documentation: ({ unit }) => unit?.documentation ?? [],
  Description: ({ unit, id, loadState }) => (loadState === 'masked' ? id : unit?.description ?? id),
  LoadState: ({ loadState }) => loadState,
  ActiveState: ({ unit }) => unit?.state ?? 'inactive',
  FreezerState: always('running'),
  SubState: ({ unit }) => unit?.subState() ?? 'dead',
  FragmentPath: ({ unit, loadState }) => (loadState === 'masked' ? '/dev/null' : unit?.loadedFrom ?? ''),
  DropInPaths: ({ dropInPaths }) => dropInPaths,
  UnitFileState: ({ unit }) => unit?.enabled ?? '',
  UnitFilePreset: ({ unit }) => (unit === null ? '' : vendorPresetOf(unit.enabled) ?? 'enabled'),
  ...dual('StateChangeTimestamp', lastStateChange),
  ...dual('InactiveExitTimestamp', timestampOf('inactiveExitUsec')),
  ...dual('ActiveEnterTimestamp', timestampOf('activeEnterUsec')),
  ...dual('ActiveExitTimestamp', timestampOf('activeExitUsec')),
  ...dual('InactiveEnterTimestamp', timestampOf('inactiveEnterUsec')),
  CanStart: ({ loadState, settings }) => loadState === 'loaded' && !settings.boolean('RefuseManualStart', false),
  CanStop: ({ settings }) => !settings.boolean('RefuseManualStop', false),
  CanReload: ({ unit, type }) => type === 'service' && (unit?.settings?.commands.reload.length ?? 0) > 0,
  CanIsolate: ({ loadState, settings }) => loadState === 'loaded' && settings.boolean('AllowIsolate', false) && !settings.boolean('RefuseManualStart', false),
  CanClean: cleanableResources,
  CanFreeze: ({ type }) => type === 'service',
  Job: always(text('')),
  OnSuccesJobMode: ({ settings }) => settings.choice('OnSuccessJobMode', 'fail', JOB_MODES),
  NeedDaemonReload: ({ needsDaemonReload }) => needsDaemonReload,
  Markers: always([]),
  ConditionResult: hasStarted,
  AssertResult: hasStarted,
  ...dual('ConditionTimestamp', timestampOf('inactiveExitUsec')),
  ...dual('AssertTimestamp', timestampOf('inactiveExitUsec')),
  Conditions: always(UNPRINTABLE_STRUCTURE),
  Asserts: always(UNPRINTABLE_STRUCTURE),
  LoadError: loadError,
  Transient: always(false),
  Perpetual: always(false),
  InvocationID: ({ invocationId }) => text(invocationId),
  Refs: always([]),
};

const RLIMITS = defaultRlimits(new Map([['nofile', { soft: 1024, hard: SERVICE_NOFILE_HARD_LIMIT }]]));

function resourceLimit(settings: UnitSettingReader, name: string): number {
  const soft = name.endsWith('Soft');
  const key = soft ? name.slice(0, -4) : name;
  const fallback = [...RLIMITS].find(([resource]) => resource === key.slice('Limit'.length).toLowerCase())?.[1] ?? { soft: Infinity, hard: Infinity };
  if (!settings.has(key)) return soft ? fallback.soft : fallback.hard;
  const [first, second = first] = settings.text(key).split(':');
  const value = soft ? first : second;
  return value === 'infinity' ? Infinity : parseSize(value, 1024) ?? (soft ? fallback.soft : fallback.hard);
}

export const defaultLimit = (name: string): number => {
  const soft = name.endsWith('Soft');
  const resource = (soft ? name.slice(0, -4) : name).slice('DefaultLimit'.length).toLowerCase();
  const limit = [...RLIMITS].find(([known]) => known === resource)?.[1];
  return (soft ? limit?.soft : limit?.hard) ?? Infinity;
};

function genericValue({ name, signature }: PropertyDeclaration, { settings }: UnitFacts): PropertyValue {
  if (name.startsWith('Limit')) return resourceLimit(settings, name);
  switch (signature) {
    case 'b': return settings.boolean(name, TRUE_BY_DEFAULT.has(name));
    case 's': return CHOICES[name] === undefined ? settings.text(name) : settings.choice(name, ...CHOICES[name]);
    case 'as': return settings.words(name);
    case 'u': return name.endsWith('Mode') ? settings.mode(name, DEFAULT_DIRECTORY_MODE) : settings.integer(name, NUMBERS[name] ?? 0);
    case 'i': case 'x': return settings.integer(name, NUMBERS[name] ?? 0);
    case 't': return settings.span(name.replace(/USec$/, 'Sec'), SPANS[name] ?? 0);
    default: return UNPRINTABLE_STRUCTURE;
  }
}

export function unitPropertyValue(declaration: PropertyDeclaration, facts: UnitFacts): PropertyValue {
  const reading = declaration.name in EXEC_PHASES || declaration.name.replace(/Ex$/, '') in EXEC_PHASES ? execRows : READINGS[declaration.name];
  return reading?.(facts, declaration.name) ?? genericValue(declaration, facts);
}
