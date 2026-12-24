/**
 * LinuxServiceManager — systemd-style service supervisor for the sandbox.
 *
 * Loads unit files from /lib/systemd/system and /etc/systemd/system in the
 * VFS, tracks service state, spawns/kills processes via LinuxProcessManager,
 * and persists enable/disable state through symlinks under
 * /etc/systemd/system/multi-user.target.wants/.
 *
 * The implementation is intentionally faithful to systemd semantics where
 * it matters for the simulator (ordering of override paths, drop-in dirs,
 * Wants vs Active state) so users can drop new .service files in /etc and
 * have them recognized after `systemctl daemon-reload`.
 */

import { installedVersionIn } from './packages/PackageState';
import type { Signal } from './LinuxProcessManager';
import { simulationNowMs } from '../../core/SystemClock';
import type { VirtualFileSystem } from './VirtualFileSystem';
import { tokenizeCommand, type LinuxProcessManager } from './LinuxProcessManager';
import type { LinuxProcess } from './process/LinuxProcess';
import type { DaemonDescription, WorkerProcess } from './service/DaemonProcesses';
import { APACHE2_UNIT_FILE, DAEMON_DEFAULTS_FILES, DISTRIBUTION_UNIT_FILES, DISTRIBUTION_WANTS, NGINX_UNIT_FILE } from './service/PackagedUnitFiles';
import type { IEventBus } from '@/events/EventBus';
import { LinuxService } from './service/LinuxService';
import { ownedDirectoriesOf } from './systemd/UnitConfinement';
import { orderUnits } from './systemd/UnitOrdering';
import { DependencyGraph, fullUnitName, jobFailedMessage, unitSuffix, type UnitNode } from './systemd/DependencyGraph';
import { SystemdJobEngine } from './systemd/SystemdJobEngine';
import { TimerScheduler, type TimerEntry, type TriggeredUnitTimes } from './systemd/TimerScheduler';
import { TIMER_STAMP_DIRECTORY, timerRandomDelayMs, timerStampPath } from './systemd/TimerStamps';
import { INSTALLED_TIMERS, PERIODIC_UNIT_FILES } from './service/TimerUnitFiles';
import { assignCondition, unmetConditions, type ConditionHost, type UnitCondition } from './systemd/UnitConditions';
import { assignTimerSetting, defaultTimerSettings, type TimerSettings } from './systemd/TimerSettings';
import { EXIT_EXEC, isCleanExit } from './systemd/ExitStatus';
import { parseSec } from './systemd/SystemdTime';
import { assignmentsOf } from './systemd/ConfigFiles';
import { inSequence, whenReady, type Eventual } from '@/events/Eventual';
import {
  identifierOf, neverEnds, processOf, sleepSecondsOf, spawnFailureOf, unitEnvironment, type ProgramOutcome, type UnitProgramHost,
} from './systemd/UnitPrograms';
import { argvWithEnvironment, execCommandsOf, type ExecCommand } from './systemd/ExecCommand';

import { unitSpecifiers, type SpecifierHost } from './systemd/UnitSpecifiers';
import { canonicalBinPath, SHIPPED_STUB_CONTENT } from './service/CriticalFiles';
import {
  runtimeArtifactsFor, runtimeDirectoryFor, UNIT_PIDFILE_DIRECTIVE, UNIT_RUNTIME_DIRECTORY,
} from './service/RuntimeArtifacts';
import type { DynamicUserTable } from './nss/DynamicUserTable';
import type { PortSpec } from '../../core/ports/PortNumber';
import { md5Hex } from '../../../crypto/hash';
import { stampUnitTransition, type UnitTimestamps } from './systemd/UnitTimestamps';
import { documentationUrlIsValid } from './systemd/WebUtil';

import { kernelHostname } from './KernelHostname';
import type { ServiceState } from '../os/OSService';
export type { ServiceState };

/** Whether the unit is enabled at boot via Wants symlinks. */
import { ManagerEnvironment } from './systemd/ManagerEnvironment';
import { DEFAULT_TARGET_LINK } from './systemd/UnitFileInstaller';

export type EnabledState = 'enabled' | 'disabled' | 'static' | 'masked' | 'indirect' | 'alias';

/** systemd Type= directive: how the supervisor tracks the main process. */
export type ServiceType = 'simple' | 'forking' | 'oneshot' | 'notify' | 'idle' | 'dbus';

/** Restart= directive: when to restart the service automatically. */
export type RestartPolicy = 'no' | 'on-failure' | 'on-success' | 'always' | 'on-abnormal' | 'on-abort' | 'on-watchdog';

export type UnitCommandKind = 'condition' | 'startPre' | 'start' | 'startPost' | 'reload' | 'stop' | 'stopPost';
export type UnitCommands = Readonly<Partial<Record<UnitCommandKind, readonly ExecCommand[]>>>;
export type UnitSettings = Readonly<Record<string, readonly string[]>>;

export interface UnitInstall {
  readonly wantedBy?: readonly string[];
  readonly requiredBy?: readonly string[];
  readonly aliases?: readonly string[];
}

const COMMAND_KINDS: Readonly<Record<string, UnitCommandKind>> = {
  ExecCondition: 'condition', ExecStartPre: 'startPre', ExecStart: 'start', ExecStartPost: 'startPost',
  ExecReload: 'reload', ExecStop: 'stop', ExecStopPost: 'stopPost',
};

/** A loaded systemd unit file with parsed directives and runtime state. */
export interface ServiceUnit {
  name: string;
  description: string;
  type: ServiceType;
  remainAfterExit?: boolean;
  execStart: string;
  execStop?: string;
  execReload?: string;
  exec?: UnitCommands;
  settings?: UnitSettings;
  dropIns?: readonly string[];
  user: string;
  group: string;
  dynamicUser?: boolean;
  wantedBy: string[];
  install?: UnitInstall;
  wants: string[];
  after: string[];
  before: string[];
  requires: string[];
  bindsTo: string[];
  partOf: string[];
  conflicts: string[];
  allowIsolate?: boolean;
  defaultDependencies?: boolean;
  restart: RestartPolicy;
  restartSec?: number;
  startLimitBurst?: number;
  startLimitIntervalSec?: number;
  logRateLimitIntervalUsec?: number;
  logRateLimitBurst?: number;
  listenStream?: number;
  timer?: TimerSettings;
  conditions?: UnitCondition[];
  asserts?: UnitCondition[];
  activates?: string;
  /** Source file the unit was loaded from. */
  loadedFrom: string;
  // ── Runtime state (mutated by start/stop/etc.) ────────────────
  state: ServiceState;
  enabled: EnabledState;
  mainPid?: number;
  readonly activeSince?: Date;
  timestamps?: UnitTimestamps;
  documentation?: readonly string[];
  lastExit?: { code?: number; signal?: string; pid?: number };
  failedReason?: string;
  startLimitHit?: boolean;
  autoRestartPending?: boolean;
  restartEpochs?: number[];
  /** Runtime resource-control overrides set via `systemctl set-property`. */
  props?: Record<string, string>;
  readinessDelayMs?: number;
  portOverride?: { port: number; source: 'cli' | 'env' | 'config-reload'; cliArg?: string };
}

export interface ServiceManagerOptions {
  isServer: boolean;
}

export interface OperationResult {
  ok: boolean;
  error?: string;
  /**
   * `error` is already a complete systemctl message and must be printed
   * as-is. systemd has two shapes — `Failed to start X: <reason>` when the
   * job could not even be queued, and `Job for X failed because …` when the
   * job ran and the process died — and `systemctl` prints the second one
   * alone. Without this flag the caller's prefix produced both at once.
   */
  verbatim?: boolean;
  controlExit?: { readonly tag: string; readonly exitCode: number; readonly output: readonly string[] };
  changes?: readonly UnitFileChange[];
  carriesInstallInfo?: boolean;
  noSuchUnit?: boolean;
  notice?: string;
}

export type UnitFileChange =
  | { readonly type: 'symlink'; readonly path: string; readonly source: string }
  | { readonly type: 'unlink'; readonly path: string };

export interface ListFilter {
  state?: ServiceState;
  enabled?: EnabledState;
}

const SYSTEM_UNIT_DIR = '/usr/lib/systemd/system';
/** Directory where local administrator overrides live (highest precedence). */
const ETC_UNIT_DIR = '/etc/systemd/system';
const SERVICE_TYPES_ACTIVE_ONCE_FORKED: ReadonlySet<string> = new Set(['simple', 'idle']);
const BOOT_TARGETS: ReadonlySet<string> = new Set(['multi-user.target', 'graphical.target']);
const UNIT_FILE_NAME = /\.(service|target|socket|timer)$/;
const MASKING_DIRS: readonly string[] = [ETC_UNIT_DIR, '/run/systemd/system'];
const UNIT_SEARCH_PATH: readonly string[] = [
  ETC_UNIT_DIR, '/run/systemd/system', '/usr/local/lib/systemd/system', '/lib/systemd/system', SYSTEM_UNIT_DIR,
];
/** multi-user.target.wants — Wants symlinks for the default boot target. */
const WANTS_DIR = '/etc/systemd/system/multi-user.target.wants';
const INSTALL_RULE_KEYS: ReadonlySet<string> = new Set(['WantedBy', 'RequiredBy', 'Alias', 'Also']);
const MASK_TARGET = '/dev/null';

const DIRECTIVE_OF_KIND = Object.fromEntries(Object.entries(COMMAND_KINDS).map(([directive, kind]) => [kind, directive])) as Record<UnitCommandKind, string>;

const ERROR_PRIORITY = 3;

const settled = (result: Eventual<OperationResult>): OperationResult => (result instanceof Promise ? { ok: true } : result);

const lastSetting = (values: readonly string[] | undefined): string | undefined => values?.[values.length - 1];

interface UnitDropIn {
  readonly path: string;
  readonly content: string;
  readonly mtime: number;
}

interface UnitSource extends UnitDropIn {
  readonly dropIns: readonly UnitDropIn[];
}

const sourceText = (source: UnitSource): string => [source.content, ...source.dropIns.map((dropIn) => dropIn.content)].join('\n');

const isTemplateName = (name: string): boolean => /@(\.(target|socket|timer))?$/.test(name);

function templateOf(name: string): string | null {
  const instance = /^([^@]+@)[^@]+?(\.(?:target|socket|timer))?$/.exec(name);
  return instance === null ? null : `${instance[1]}${instance[2] ?? ''}`;
}

interface DefaultTarget {
  name: string;
  description: string;
  unitLines?: string[];
}

const DEFAULT_TARGETS: readonly DefaultTarget[] = [
  { name: 'graphical.target', description: 'Graphical Interface', unitLines: ['Requires=multi-user.target', 'After=multi-user.target', 'AllowIsolate=yes'] },
  { name: 'multi-user.target', description: 'Multi-User System', unitLines: ['Requires=basic.target', 'After=basic.target', 'AllowIsolate=yes'] },
  { name: 'rescue.target', description: 'Rescue Mode', unitLines: ['Requires=sysinit.target', 'After=sysinit.target', 'AllowIsolate=yes'] },
  { name: 'poweroff.target', description: 'System Power Off', unitLines: ['DefaultDependencies=no', 'AllowIsolate=yes'] },
  { name: 'halt.target', description: 'System Halt', unitLines: ['DefaultDependencies=no', 'AllowIsolate=yes'] },
  { name: 'basic.target', description: 'Basic System', unitLines: ['Requires=sysinit.target', 'Wants=sockets.target timers.target', 'After=sysinit.target sockets.target'] },
  { name: 'sockets.target', description: 'Socket Units' },
  { name: 'sysinit.target', description: 'System Initialization', unitLines: ['Requires=local-fs.target', 'After=local-fs.target'] },
  { name: 'local-fs.target', description: 'Local File Systems' },
  { name: 'remote-fs.target', description: 'Remote File Systems' },
  { name: 'network-pre.target', description: 'Preparation for Network' },
  { name: 'network.target', description: 'Network', unitLines: ['After=network-pre.target'] },
  { name: 'timers.target', description: 'Timer Units', unitLines: ['DefaultDependencies=no'] },
];

const ACTIVATING_SUFFIXES: ReadonlySet<string> = new Set(['socket', 'timer']);

// ─── Default unit definitions ─────────────────────────────────────────

/** A default unit to be installed at first boot. */
interface DefaultUnit {
  name: string;
  description: string;
  type: ServiceType;
  remainAfterExit?: boolean;
  execStart: string;
  execReload?: string;
  user?: string;
  after?: string[];
  enabledByDefault: boolean;
  verbatim?: string;
}

/** Vendor unit set installed in /lib/systemd/system on every machine. */
const BASE_UNITS: DefaultUnit[] = [
  {
    name: 'ssh',
    description: 'OpenBSD Secure Shell server',
    type: 'notify',
    execStart: '/usr/sbin/sshd -D',
    execReload: '/bin/kill -HUP $MAINPID',
    after: ['network.target', 'auditd.service'],
    enabledByDefault: true,
  },
  {
    name: 'telnet',
    description: 'Telnet server',
    type: 'forking',
    execStart: '/usr/sbin/in.telnetd',
    after: ['network.target'],
    enabledByDefault: false,
  },
  {
    // chrony (`docs/PRD-NTP-Tutoriel.md` §4). L'unite s'appelle `chrony`
    // sur Debian et `chronyd` sur RHEL ; le tutoriel montre les deux, et
    // un lecteur qui suit la colonne RHEL ne doit pas tomber sur un
    // `Unit could not be found` qui ne lui apprendrait rien — l'alias
    // est resolu par le gestionnaire.
    name: 'chrony',
    description: 'chrony, an NTP client/server',
    type: 'forking',
    execStart: '/usr/sbin/chronyd -F 1',
    execReload: '/bin/kill -HUP $MAINPID',
    after: ['network.target'],
    enabledByDefault: true,
  },
  {
    name: 'cron',
    description: 'Regular background program processing daemon',
    type: 'forking',
    execStart: '/usr/sbin/cron -f',
    after: ['network.target'],
    enabledByDefault: true,
  },
  {
    name: 'rsyslog',
    description: 'System Logging Service',
    type: 'notify',
    execStart: '/usr/sbin/rsyslogd -n -iNONE',
    after: ['network.target'],
    enabledByDefault: true,
  },
  {
    name: 'atd',
    description: 'Deferred execution scheduler',
    type: 'forking',
    execStart: '/usr/sbin/atd -f',
    after: ['network.target'],
    enabledByDefault: true,
  },
  {
    name: 'systemd-resolved',
    description: 'Network Name Resolution',
    type: 'notify',
    execStart: '/lib/systemd/systemd-resolved',
    user: 'systemd-resolve',
    enabledByDefault: true,
  },
  {
    name: 'systemd-journald',
    description: 'Journal Service',
    type: 'notify',
    execStart: '/lib/systemd/systemd-journald',
    enabledByDefault: true,
  },
  {
    name: 'auditd',
    description: 'Security Auditing Service',
    type: 'forking',
    execStart: '/sbin/auditd',
    execReload: '/sbin/auditctl -R /etc/audit/audit.rules',
    after: ['local-fs.target'],
    enabledByDefault: true,
  },
  {
    name: 'systemd-logind',
    description: 'User Login Management',
    type: 'dbus',
    execStart: '/lib/systemd/systemd-logind',
    enabledByDefault: true,
  },
  {
    name: 'dbus',
    description: 'D-Bus System Message Bus',
    type: 'dbus',
    execStart: '/usr/bin/dbus-daemon --system --address=systemd: --nofork --nopidfile --systemd-activation --syslog-only',
    user: 'messagebus',
    enabledByDefault: true,
  },
  {
    name: 'lldpd',
    description: 'LLDP daemon',
    type: 'notify',
    execStart: '/usr/sbin/lldpd',
    user: 'root',
    after: ['network-online.target'],
    enabledByDefault: false,
  },
  {
    name: 'named',
    description: 'BIND Domain Name Server',
    type: 'forking',
    execStart: '/usr/sbin/named -u bind',
    execReload: '/usr/sbin/rndc reload',
    user: 'bind',
    after: ['network.target'],
    enabledByDefault: false,
  },
  {
    name: 'snmpd',
    description: 'Simple Network Management Protocol (SNMP) daemon.',
    type: 'simple',
    execStart: '/usr/sbin/snmpd -f',
    after: ['syslog.target', 'network.target'],
    enabledByDefault: false,
  },
  {
    name: 'snmptrapd',
    description: 'Simple Network Management Protocol (SNMP) Trap daemon.',
    type: 'simple',
    execStart: '/usr/sbin/snmptrapd -f',
    execReload: '/bin/kill -HUP $MAINPID',
    after: ['network.target'],
    enabledByDefault: false,
  },
  {
    name: 'networking',
    description: 'Raise network interfaces',
    type: 'oneshot',
    remainAfterExit: true,
    execStart: '/sbin/ifup -a --read-environment',
    after: ['network-pre.target'],
    enabledByDefault: true,
  },
  {
    name: 'systemd-networkd',
    description: 'Network Configuration',
    type: 'notify',
    execStart: '/lib/systemd/systemd-networkd',
    execReload: '/bin/kill -HUP $MAINPID',
    user: 'systemd-network',
    after: ['network-pre.target'],
    enabledByDefault: true,
  },
  {
    name: 'NetworkManager',
    description: 'Network Manager',
    type: 'dbus',
    execStart: '/usr/sbin/NetworkManager --no-daemon',
    after: ['dbus.service', 'network-pre.target'],
    enabledByDefault: false,
  },
  {
    name: 'ufw',
    description: 'Uncomplicated firewall',
    type: 'oneshot',
    remainAfterExit: true,
    execStart: '/lib/ufw/ufw-init start quiet',
    after: ['local-fs.target'],
    enabledByDefault: true,
  },
  {
    name: 'apparmor',
    description: 'Load AppArmor profiles',
    type: 'oneshot',
    remainAfterExit: true,
    execStart: '/lib/apparmor/apparmor.systemd reload',
    enabledByDefault: true,
  },
];

const PACKAGED_UNITS: DefaultUnit[] = [
  {
    name: 'netfilter-persistent',
    description: 'netfilter persistent configuration',
    type: 'oneshot',
    remainAfterExit: true,
    execStart: '/usr/sbin/netfilter-persistent start',
    after: ['systemd-modules-load.service', 'local-fs.target'],
    enabledByDefault: true,
    verbatim: [
      '[Unit]',
      'Description=netfilter persistent configuration',
      'DefaultDependencies=no',
      'Wants=network-pre.target systemd-modules-load.service local-fs.target',
      'Before=network-pre.target shutdown.target',
      'After=systemd-modules-load.service local-fs.target',
      'Conflicts=shutdown.target',
      'Documentation=man:netfilter-persistent(8)',
      '',
      '[Service]',
      'Type=oneshot',
      'RemainAfterExit=yes',
      'ExecStart=/usr/sbin/netfilter-persistent start',
      'ExecStop=/usr/sbin/netfilter-persistent stop',
      '',
      '[Install]',
      'WantedBy=multi-user.target',
      '',
    ].join('\n'),
  },
  {
    name: 'fail2ban',
    description: 'Fail2Ban Service',
    type: 'forking',
    execStart: '/usr/bin/fail2ban-server -xf start',
    after: ['network.target', 'iptables.service'],
    enabledByDefault: true,
  },
  {
    name: 'strongswan-starter',
    description: 'strongSwan IPsec IKEv1/IKEv2 daemon using ipsec.conf',
    type: 'simple',
    execStart: '/usr/sbin/ipsec start --nofork',
    execReload: '/usr/sbin/ipsec reload',
    after: ['network-online.target'],
    enabledByDefault: true,
    verbatim: [
      '[Unit]',
      'Description=strongSwan IPsec IKEv1/IKEv2 daemon using ipsec.conf',
      'After=network-online.target',
      '',
      '[Service]',
      'ExecStart=/usr/sbin/ipsec start --nofork',
      'ExecReload=/usr/sbin/ipsec reload',
      'Restart=on-abnormal',
      '',
      '[Install]',
      'WantedBy=multi-user.target',
      '',
    ].join('\n'),
  },
  {
    name: 'radvd',
    description: 'Router advertisement daemon for IPv6',
    type: 'forking',
    execStart: '/usr/sbin/radvd --logmethod stderr_clean',
    execReload: '/bin/kill -HUP $MAINPID',
    after: ['network.target'],
    enabledByDefault: true,
  },
  {
    name: 'tftpd-hpa',
    description: 'LSB: HPA\'s tftp server',
    type: 'forking',
    execStart: '/usr/sbin/in.tftpd --listen --user tftp --address :69 --secure /srv/tftp',
    after: ['network.target'],
    enabledByDefault: false,
  },
  {
    name: 'vsftpd',
    description: 'vsftpd FTP server',
    type: 'simple',
    execStart: '/usr/sbin/vsftpd /etc/vsftpd.conf',
    execReload: '/bin/kill -HUP $MAINPID',
    after: ['network.target'],
    enabledByDefault: false,
  },
];

/** Extra units only installed on machines flagged as servers. */
const SERVER_UNITS: DefaultUnit[] = [
  {
    name: 'smbd',
    description: 'Samba SMB Daemon',
    type: 'notify',
    execStart: '/usr/sbin/smbd --foreground --no-process-group $SMBDOPTIONS',
    execReload: '/bin/kill -HUP $MAINPID',
    after: ['network.target'],
    enabledByDefault: false,
  },
  {
    name: 'apache2',
    description: 'The Apache HTTP Server',
    type: 'forking',
    execStart: '/usr/sbin/apachectl start',
    enabledByDefault: false,
    verbatim: APACHE2_UNIT_FILE,
  },
  {
    name: 'isc-dhcp-server',
    description: 'ISC DHCP IPv4 server',
    type: 'forking',
    execStart: '/usr/sbin/dhcpd -4 -q -cf /etc/dhcp/dhcpd.conf',
    user: 'root',
    after: ['network-online.target'],
    enabledByDefault: false,
  },
  {
    name: 'isc-dhcp-server6',
    description: 'ISC DHCP IPv6 server',
    type: 'forking',
    execStart: '/usr/sbin/dhcpd -6 -q -cf /etc/dhcp/dhcpd6.conf',
    user: 'root',
    after: ['network-online.target'],
    enabledByDefault: false,
  },
  {
    name: 'rpcbind',
    description: 'RPC bind portmap service',
    type: 'forking',
    execStart: '/sbin/rpcbind -f -w',
    user: '_rpc',
    after: ['network.target'],
    enabledByDefault: false,
  },
  {
    name: 'nfs-kernel-server',
    description: 'NFS server and services',
    type: 'oneshot',
    remainAfterExit: true,
    execStart: '/usr/sbin/rpc.nfsd',
    execReload: '/usr/sbin/exportfs -r',
    user: 'root',
    after: ['network.target', 'rpcbind.service'],
    enabledByDefault: false,
  },
  {
    name: 'postfix',
    description: 'Postfix Mail Transport Agent',
    type: 'forking',
    execStart: '/usr/sbin/postfix start',
    execReload: '/usr/sbin/postfix reload',
    user: 'root',
    after: ['network.target'],
    enabledByDefault: false,
  },
  {
    name: 'node_exporter',
    description: 'Prometheus Node Exporter',
    type: 'simple',
    execStart: '/usr/local/bin/node_exporter',
    user: 'root',
    after: ['network.target'],
    enabledByDefault: false,
  },
  {
    name: 'otelcol',
    description: 'OpenTelemetry Collector',
    type: 'simple',
    execStart: '/usr/bin/otelcol --config=/etc/otelcol/config.yaml',
    user: 'root',
    after: ['network.target'],
    enabledByDefault: false,
  },
  {
    name: 'envoy',
    description: 'Envoy proxy',
    type: 'simple',
    execStart: '/usr/local/bin/envoy -c /etc/envoy/envoy.yaml',
    user: 'root',
    after: ['network.target'],
    enabledByDefault: false,
  },
  {
    name: 'prometheus',
    description: 'Prometheus monitoring system and time series database',
    type: 'simple',
    execStart: '/usr/local/bin/prometheus --config.file=/etc/prometheus/prometheus.yml',
    user: 'root',
    after: ['network.target'],
    enabledByDefault: false,
  },
  {
    name: 'alertmanager',
    description: 'Prometheus Alertmanager',
    type: 'simple',
    execStart: '/usr/local/bin/alertmanager',
    user: 'root',
    after: ['network.target'],
    enabledByDefault: false,
  },
  {
    name: 'nginx',
    description: 'A high performance web server and a reverse proxy server',
    type: 'forking',
    execStart: '/usr/sbin/nginx',
    enabledByDefault: false,
    verbatim: NGINX_UNIT_FILE,
  },
  {
    name: 'mysql',
    description: 'MySQL Community Server',
    type: 'notify',
    execStart: '/usr/sbin/mysqld',
    user: 'mysql',
    after: ['network.target'],
    enabledByDefault: false,
  },
  {
    name: 'postgresql',
    description: 'PostgreSQL RDBMS',
    type: 'oneshot',
    remainAfterExit: true,
    execStart: '/bin/true',
    user: 'postgres',
    after: ['network.target'],
    enabledByDefault: false,
  },
  {
    name: 'oracle-ohasd',
    description: 'Oracle High Availability Services',
    type: 'simple',
    execStart: '/etc/init.d/init.ohasd run',
    enabledByDefault: true,
  },
  {
    name: 'freeradius',
    description: 'FreeRADIUS multi-protocol policy server',
    type: 'forking',
    execStart: '/usr/sbin/freeradius',
    execReload: '/usr/sbin/freeradius -Cm -lstdout',
    user: 'freerad',
    after: ['network.target'],
    // Active out of the box, like oracle-ohasd — the RADIUS engine has
    // been reachable unconditionally on LinuxServer since PRD-RADIUS
    // Phase 8; this unit adds real `systemctl stop/start/restart/reload`
    // control (and clients.conf/users-driven config) on top of that,
    // without changing the default-on behaviour existing labs rely on.
    enabledByDefault: true,
  },
];

/**
 * The listening sockets a daemon opens once active — the well-known
 * daemon→port mapping a real host carries. `processName` is the argv[0]
 * basename `netstat -p` / `ss -p` shows (it differs from the unit name for
 * several daemons, e.g. the `mysql` unit runs `mysqld`).
 */
export interface ServiceListenerSpec {
  processName: string;
  sockets: PortSpec[];
  /**
   * Long-running process the unit leaves behind, when it differs from
   * ExecStart — e.g. `lsnrctl start` is a launcher that exits while the
   * daemon it forks is `tnslsnr LISTENER -inherit`. `ps` shows the
   * daemon, not the launcher.
   */
  daemonCommand?: string;
}

/**
 * Default daemon→listener mapping. The reactive {@link ServicePortProjection}
 * consults this so a `systemctl start <unit>` genuinely opens the port and
 * `systemctl stop` closes it — port/service/process coherence.
 */
export const SERVICE_LISTENERS: Readonly<Record<string, ServiceListenerSpec>> = {
  ssh: { processName: 'sshd', sockets: [{ port: 22, protocol: 'tcp' }] },
  telnet: { processName: 'in.telnetd', sockets: [{ port: 23, protocol: 'tcp' }] },
  'systemd-resolved': {
    processName: 'systemd-resolved',
    sockets: [
      { port: 53, protocol: 'udp', address: '127.0.0.53' },
      { port: 53, protocol: 'tcp', address: '127.0.0.53' },
    ],
  },
  apache2: {
    processName: 'apache2',
    sockets: [{ port: 80, protocol: 'tcp' }, { port: 443, protocol: 'tcp' }],
  },
  chrony: { processName: 'chronyd', sockets: [{ port: 123, protocol: 'udp' }] },
  lldpd: { processName: 'lldpd', sockets: [] },
  radvd: { processName: 'radvd', sockets: [] },
  'strongswan-starter': { processName: 'starter', sockets: [] },
  snmptrapd: { processName: 'snmptrapd', sockets: [] },
  snmpd: { processName: 'snmpd', sockets: [] },
  'tftpd-hpa': { processName: 'in.tftpd', sockets: [] },
  postfix: {
    processName: 'master',
    sockets: [{ port: 25, protocol: 'tcp' }, { port: 587, protocol: 'tcp' }, { port: 465, protocol: 'tcp' }],
  },
  node_exporter: { processName: 'node_exporter', sockets: [{ port: 9100, protocol: 'tcp' }] },
  envoy: { processName: 'envoy', sockets: [{ port: 15000, protocol: 'tcp' }] },
  otelcol: { processName: 'otelcol', sockets: [{ port: 4317, protocol: 'tcp' }, { port: 4318, protocol: 'tcp' }] },
  prometheus: { processName: 'prometheus', sockets: [{ port: 9090, protocol: 'tcp' }] },
  alertmanager: { processName: 'alertmanager', sockets: [{ port: 9093, protocol: 'tcp' }] },
  nginx: {
    processName: 'nginx',
    sockets: [{ port: 80, protocol: 'tcp' }, { port: 443, protocol: 'tcp' }],
  },
  'isc-dhcp-server': {
    processName: 'dhcpd',
    sockets: [{ port: 67, protocol: 'udp' }],
  },
  'isc-dhcp-server6': {
    processName: 'dhcpd',
    sockets: [{ port: 547, protocol: 'udp' }],
  },
  mysql: { processName: 'mysqld', sockets: [{ port: 3306, protocol: 'tcp' }] },
  postgresql: { processName: 'postgres', sockets: [{ port: 5432, protocol: 'tcp' }] },
  rpcbind: { processName: 'rpcbind', sockets: [{ port: 111, protocol: 'tcp' }] },
  'nfs-kernel-server': {
    processName: 'nfsd',
    sockets: [{ port: 2049, protocol: 'tcp' }, { port: 20048, protocol: 'tcp' }],
  },
  'oracle-ohasd': { processName: 'tnslsnr', sockets: [{ port: 1521, protocol: 'tcp' }] },
  vsftpd: { processName: 'vsftpd', sockets: [{ port: 21, protocol: 'tcp' }] },
  smbd: { processName: 'smbd', sockets: [{ port: 445, protocol: 'tcp' }, { port: 139, protocol: 'tcp' }] },
};

/** A service plus the runtime data the port projection needs to bind it. */
export interface ServicePortBinding {
  name: string;
  mainPid?: number;
  processName: string;
  sockets: PortSpec[];
}

export interface UnitMachine {
  isMountPoint(path: string): boolean;
  virtualization(): ReturnType<ConditionHost['virtualization']>;
}

export type ServiceLifecycleEvent = 'start' | 'stop' | 'restart' | 'reload';
export type ServiceLifecycleListener = (
  event: ServiceLifecycleEvent,
  serviceName: string,
) => void;

const simulatedUnits = [...BASE_UNITS, ...SERVER_UNITS, ...PACKAGED_UNITS];
const SIMULATED_UNITS: ReadonlySet<string> = new Set(simulatedUnits.map((unit) => unit.name));
export const DAEMON_PROGRAMS: ReadonlySet<string> = new Set([...BASE_UNITS, ...SERVER_UNITS, ...PACKAGED_UNITS]
  .filter((unit) => unit.type !== 'oneshot').map((unit) => executablePathOf(unit.execStart)?.split('/').pop() ?? ''));

const DEFAULT_TASKS_MAX_PERCENT = 15;
const LISTEN_DIRECTIVES = ['ListenStream', 'ListenDatagram', 'ListenSequentialPacket', 'ListenFIFO', 'ListenNetlink', 'ListenSpecial'] as const;
const DROPS_PRIVILEGES_TO: Readonly<Record<string, string>> = { chrony: '_chrony', atd: 'daemon', dbus: 'messagebus', named: 'bind' };

function processUserOf(u: { readonly name: string; readonly user: string }): string {
  return DROPS_PRIVILEGES_TO[u.name] ?? (u.user || 'root');
}

const delayUntil = (atMs: number, nowMs: number): number => (atMs <= nowMs ? 0 : Math.max(1, Math.ceil(atMs - nowMs)));

export class LinuxServiceManager {
  private nowMs: () => number = simulationNowMs;

  setClock(now: () => number): void { this.nowMs = now; }

  private journalMark: () => number | undefined = () => undefined;

  setJournalMark(mark: () => number): void { this.journalMark = mark; }

  private readonly unitsLeavingInactive = new Set<string>();

  /** Loaded units indexed by short name (without .service suffix). */
  private units = new Map<string, LinuxService>();
  /** Lifecycle listeners (BRD SSH-07-R6: sshd reloads its config on restart). */
  private listeners: ServiceLifecycleListener[] = [];
  /**
   * Per-service configuration pre-checks, run before a `reload` is applied —
   * the simulator's analogue of systemd's `ExecReload=/usr/sbin/sshd -t`.
   * A failing check aborts the reload and surfaces the error to the caller.
   */
  private configChecks = new Map<string, (job: 'start' | 'reload') => OperationResult>();
  private startOnlyChecks = new Set<string>();
  /**
   * Listener specs registered at runtime for units that are not part of
   * the static {@link SERVICE_LISTENERS} table — units with dynamic
   * names, e.g. `oracle-listener-<SID>` installed by OracleSystemdSync.
   * Consulted with priority over the static table.
   */
  private dynamicListeners = new Map<string, ServiceListenerSpec>();
  /** Reactive sink — null until a device attaches its bus. */
  private bus: IEventBus | null = null;
  private deviceId = '';

  constructor(
    readonly vfs: VirtualFileSystem,
    private readonly processMgr: LinuxProcessManager,
    private readonly opts: ServiceManagerOptions,
    private readonly dynamicUsers?: DynamicUserTable,
  ) {
    this.bootstrapDefaultUnits();
    this.daemonReload();
    this.startEnabledServices();
  }

  /**
   * Attach the owning device's bus so service transitions become
   * observable by supervisors / UI / telemetry (Dependency Inversion).
   */
  attachBus(bus: IEventBus, deviceId: string): void {
    this.bus = bus;
    this.deviceId = deviceId;
  }

  /**
   * Register a configuration pre-check for a service. Invoked before every
   * `reload` so an invalid on-disk config is rejected exactly as `sshd -t`
   * would reject it, instead of being silently applied.
   */
  registerConfigCheck(name: string, check: (job: 'start' | 'reload') => OperationResult, options: { checksOnReload: boolean } = { checksOnReload: true }): void {
    const unitName = name.replace(/\.service$/, '');
    this.configChecks.set(unitName, check);
    if (!options.checksOnReload) this.startOnlyChecks.add(unitName);
    this.reconcileAlreadyActive(unitName, check);
  }

  /**
   * Les unites activees au demarrage sont demarrees a la CONSTRUCTION du
   * gestionnaire, alors que chaque demon n'enregistre son controle de
   * configuration que plus tard, quand la machine le cable. L'unite
   * etait donc marquee active sans que le demon soit jamais passe par sa
   * propre sequence de demarrage : `systemctl is-active chrony` repondait
   * `active` pendant que `timedatectl` annoncait `NTP service: inactive`.
   *
   * Un controle enregistre pour une unite DEJA active est donc joue tout
   * de suite. Il echoue exactement comme il aurait echoue au demarrage,
   * et l'unite tombe alors en `failed` — ce que systemd aurait fait.
   */
  private reconcileAlreadyActive(unitName: string, check: (job: 'start' | 'reload') => OperationResult): void {
    if (!this.isActive(unitName)) return;
    const verdict = check('start');
    if (!verdict.ok) this.markFailed(unitName, verdict.error ?? 'configuration check failed');
  }

  /** Subscribe to service lifecycle changes. Returns an unsubscribe handle. */
  onLifecycle(listener: ServiceLifecycleListener): () => void {
    this.listeners.push(listener);
    return () => {
      this.listeners = this.listeners.filter((l) => l !== listener);
    };
  }

  private static readonly LIFECYCLE_TOPIC = {
    start: 'linux.service.started',
    stop: 'linux.service.stopped',
    restart: 'linux.service.restarted',
    reload: 'linux.service.reloaded',
  } as const;

  private emitLifecycle(event: ServiceLifecycleEvent, name: string): void {
    for (const l of this.listeners) l(event, name);
    const u = this.units.get(name);
    this.bus?.publish({
      topic: LinuxServiceManager.LIFECYCLE_TOPIC[event],
      payload: {
        deviceId: this.deviceId,
        name,
        state: u?.state ?? 'inactive',
        mainPid: u?.mainPid,
        type: u?.type ?? 'simple',
      },
    });
  }

  private controlCommandVerdict(name: string, job: 'start' | 'reload', verdict: OperationResult): OperationResult {
    if (verdict.ok || verdict.controlExit === undefined) return verdict;
    this.bus?.publish({
      topic: 'linux.service.control-exited',
      payload: { deviceId: this.deviceId, name, job, ...verdict.controlExit },
    });
    return { ok: false, verbatim: true, error: jobFailedMessage(name, job === 'reload' ? undefined : 'exit-code') };
  }

  private emitJob(topic: 'linux.service.starting' | 'linux.service.stopping' | 'linux.service.reloading', name: string): void {
    this.bus?.publish({ topic, payload: { deviceId: this.deviceId, name } });
  }

  private emitEnablement(
    topic: 'linux.service.enabled' | 'linux.service.disabled'
      | 'linux.service.masked' | 'linux.service.unmasked',
    name: string,
    enabled: EnabledState,
  ): void {
    this.bus?.publish({ topic, payload: { deviceId: this.deviceId, name, enabled } });
  }

  private emitStateChanged(name: string, from: ServiceState, to: ServiceState): void {
    if (from === to) return;
    const unit = this.units.get(name);
    if (unit) stampUnitTransition(unit.timestamps, from, to, this.nowUsec(), this.journalMark(), this.unitsLeavingInactive.has(name));
    this.timerScheduler.triggeredUnitChanged(name, this.clockDate());
    this.wakeForNextTimer();
    this.bus?.publish({
      topic: 'linux.service.state-changed',
      payload: { deviceId: this.deviceId, name, from, to },
    });
  }

  // ─── Public API ───────────────────────────────────────────────────

  /**
   * Start a service and its dependencies. Resolves the Requires/Wants/
   * BindsTo activation closure, orders it by After/Before, and activates
   * each unit in turn (systemd's job transaction). A unit with no
   * dependencies yields a single-job transaction — same result as before.
   */
  start(name: string): OperationResult {
    const unit = this.requireUnit(name);
    if (!unit.ok) return unit;
    return this.maskRefusal(unit.unit) ?? settled(this.jobEngine().start(unit.unit.name));
  }

  patiently(verb: 'start' | 'stop' | 'restart' | 'reload', name: string): Eventual<OperationResult> {
    const unit = this.requireUnit(name);
    if (!unit.ok) return unit;
    if (verb !== 'stop') {
      const refused = this.maskRefusal(unit.unit);
      if (refused !== null) return refused;
    }
    if (verb === 'reload') return this.reloadUnit(unit.unit, true);
    const engine = this.jobEngine(true);
    if (verb !== 'restart') return engine[verb](unit.unit.name);
    return whenReady(engine.stop(unit.unit.name), () => whenReady(engine.start(unit.unit.name), (started) => {
      if (started.ok) this.emitLifecycle('restart', unit.unit.name);
      return started;
    }));
  }

  runsOwnPrograms(name: string): boolean {
    const unit = this.unitNamed(name);
    return unit !== undefined && this.executesPrograms(unit);
  }

  private maskRefusal(u: LinuxService): OperationResult | null {
    return u.enabled === 'masked' ? { ok: false, error: `Unit ${fullUnitName(u.name)} is masked.` } : null;
  }

  private jobEngine(patient = false): SystemdJobEngine {
    return new SystemdJobEngine({
      graph: () => this.dependencyGraph(),
      isActive: (n) => this.isActive(n),
      exists: (n) => this.units.has(n),
      activate: (n) => this.startOne(n, patient),
      deactivate: (n) => this.stopOne(n, patient),
    });
  }

  dependencyGraph(): DependencyGraph {
    return new DependencyGraph(this.list().map((u) => this.graphNode(u)));
  }

  private graphNode(u: LinuxService): UnitNode {
    if (!u.name.endsWith('.target')) return u;
    const entries = [ETC_UNIT_DIR, SYSTEM_UNIT_DIR].flatMap((directory) => this.vfs.listDirectory(`${directory}/${u.name}.wants`) ?? []);
    const linked = entries.map((e) => e.name.replace(/\.service$/, '')).filter((name) => this.units.has(name));
    const wants = [...new Set([...u.wants, ...linked])];
    return {
      name: u.name,
      requires: u.requires,
      wants,
      bindsTo: u.bindsTo,
      partOf: u.partOf,
      conflicts: u.conflicts,
      after: [...new Set([...u.after, ...u.requires, ...wants, ...u.bindsTo])],
      before: u.before,
    };
  }

  isolate(name: string): OperationResult {
    const unit = this.requireUnit(name);
    if (!unit.ok) return unit;
    if (!unit.unit.allowIsolate) {
      return {
        ok: false,
        error: `Operation refused, unit ${fullUnitName(unit.unit.name)} may be requested by dependency only (it is configured to refuse manual start/stop).`,
      };
    }
    return settled(this.jobEngine().isolate(unit.unit.name));
  }

  private zoneName: () => string | undefined = () => undefined;
  setZone(zone: () => string | undefined): void { this.zoneName = zone; }
  zone(): string | undefined { return this.zoneName(); }
  clockDate(): Date { return new Date(this.nowMs()); }

  private bootTimeMs: (() => number) | null = null;

  setBootTime(bootTimeMs: () => number): void { this.bootTimeMs = bootTimeMs; }

  bootedUsec(): number { return Math.floor((this.bootTimeMs?.() ?? this.nowMs()) * 1000); }

  hostname(): string { return kernelHostname(this.vfs); }

  nowUsec(): number { return Math.floor(this.nowMs() * 1000); }

  installedPackageVersion(name: string): string | undefined {
    return installedVersionIn(this.vfs, name);
  }
  clockStepped(deltaMs: number): void {
    this.startTriggered(this.timerScheduler.clockStepped(deltaMs, this.clockDate()));
    this.timerTick();
  }

  zoneChanged(): void {
    this.startTriggered(this.timerScheduler.zoneChanged(this.clockDate()));
  }

  private readonly timerScheduler = new TimerScheduler({
    zone: () => this.zoneName(),
    bootedAtMs: () => this.bootTimeMs?.() ?? this.nowMs(),
    triggeredUnit: (name) => this.triggeredUnitTimes(name),
    readStamp: (unit) => this.vfs.resolveInode(timerStampPath(unit))?.mtime ?? null,
    writeStamp: (unit, atMs) => this.touchTimerStamp(unit, atMs),
    randomDelayMs: (unit, rangeMs, drawnFor) => timerRandomDelayMs(this.vfs.readFile('/etc/machine-id')?.trim() ?? '', unit, rangeMs, drawnFor),
  });

  timerTick(now: Date = new Date(this.nowMs())): void {
    this.startTriggered(this.timerScheduler.due(now), now);
  }

  private startTriggered(names: readonly string[], now: Date = this.clockDate()): void {
    for (const name of names) {
      const { ok } = this.start(name);
      if (!ok || this.triggeredUnitTimes(name).inactive) this.timerScheduler.triggeredUnitChanged(name, now);
    }
    this.stopFinishedTimers();
    this.wakeForNextTimer();
  }

  private scheduleWake: ((callback: () => void, delayMs: number) => () => void) | null = null;
  private timerWake: { readonly atMs: number; readonly cancel: () => void } | null = null;

  attachTimerWakes(schedule: (callback: () => void, delayMs: number) => () => void): void {
    this.timerWake?.cancel();
    this.timerWake = null;
    this.scheduleWake = schedule;
    this.wakeForNextTimer();
  }

  private wakeForNextTimer(): void {
    const next = this.timerScheduler.nextElapseMs();
    if (this.scheduleWake === null || next === (this.timerWake?.atMs ?? null)) return;
    this.timerWake?.cancel();
    this.timerWake = next === null ? null : {
      atMs: next,
      cancel: this.scheduleWake(() => {
        this.timerWake = null;
        this.timerTick();
      }, delayUntil(next, this.nowMs())),
    };
  }

  private stopFinishedTimers(): void {
    for (const name of this.timerScheduler.finished()) {
      this.timerScheduler.disarm(name);
      this.deactivateAfterExit(name);
    }
  }

  private triggeredUnitTimes(name: string): TriggeredUnitTimes {
    const unit = this.units.get(name);
    return {
      startedAtMs: (unit?.timestamps.inactiveExitUsec ?? 0) / 1000,
      stoppedAtMs: (unit?.timestamps.inactiveEnterUsec ?? 0) / 1000,
      inactive: unit === undefined || unit.state === 'inactive' || unit.state === 'failed',
    };
  }

  private touchTimerStamp(unit: string, atMs: number): void {
    const path = timerStampPath(unit);
    if (!this.vfs.exists(path)) {
      this.vfs.mkdirp(TIMER_STAMP_DIRECTORY, 0o755, 0, 0);
      this.vfs.writeFile(path, '', 0, 0, 0o022);
    }
    this.vfs.setTimes(path, { atime: atMs, mtime: atMs });
  }

  timerEntries(): TimerEntry[] {
    return this.timerScheduler.entries();
  }

  activationPortOf(name: string): number | undefined {
    const unit = this.units.get(name);
    return unit?.state === 'active' ? unit.listenStream : undefined;
  }

  socketEntries(): Array<{ unit: string; listen: string; service: string }> {
    return this.list().filter((u) => unitSuffix(u.name) === 'socket' && u.state === 'active').flatMap((u) => {
      const service = this.unitNamed(this.activatedUnit(u))?.name ?? this.activatedUnit(u);
      const addresses = LISTEN_DIRECTIVES.flatMap((directive) => u.settings[directive] ?? []);
      return addresses.map((address) => ({ unit: u.name, listen: /^\d+$/.test(address) ? `[::]:${address}` : address, service }));
    }).sort((a, b) => (a.listen < b.listen ? -1 : a.listen > b.listen ? 1 : 0));
  }

  triggerSocket(name: string): OperationResult {
    const unit = this.units.get(name);
    if (!unit || unit.state !== 'active') {
      return { ok: false, error: `Socket unit ${fullUnitName(name)} is not listening.` };
    }
    return this.start(this.activatedUnit(unit));
  }

  activatedUnit(u: LinuxService): string {
    const raw = u.activates ?? u.name.replace(/\.(socket|timer)$/, '');
    return raw.replace(/\.service$/, '');
  }

  private conditionHost(): ConditionHost {
    const { vfs } = this;
    return {
      readFile: (path) => vfs.readFile(path),
      exists: (path) => vfs.exists(path),
      globExists: (pattern) => vfs.globExpand(pattern, '/').some((path) => vfs.existsNoFollow(path)),
      kindOf: (path, followsLink) => vfs.getType(path, followsLink),
      sizeOf: (path) => vfs.resolveInode(path)?.size ?? 0,
      modeOf: (path) => vfs.resolveInode(path)?.permissions ?? 0,
      modifiedAt: (path) => vfs.lstat(path)?.mtime ?? 0,
      isDirectoryEmpty: (path) => (vfs.listDirectory(path) ?? []).every(({ name }) => name === '.' || name === '..'),
      isMountPoint: (path) => this.unitMachine?.isMountPoint(path) ?? false,
      isReadOnly: (path) => vfs.exists(path) && vfs.isReadOnly(path),
      hostName: () => this.hostname(),
      machineId: () => vfs.readFile('/etc/machine-id')?.trim() ?? '',
      kernelRelease: () => this.specifierHost?.kernelRelease() ?? '',
      virtualization: () => this.unitMachine?.virtualization() ?? { name: 'none', kind: 'none' },
      environment: () => new Map(Object.entries(this.environment.entries())),
    };
  }

  private unitMachine: UnitMachine | null = null;

  setUnitMachine(machine: UnitMachine): void { this.unitMachine = machine; }

  private unmetRequirement(u: LinuxService): OperationResult | null {
    if (u.conditions.length === 0 && u.asserts.length === 0) return null;
    const host = this.conditionHost();
    const conditions = unmetConditions(u.conditions, host);
    u.failedCondition = conditions.length === 0 ? null : { atUsec: this.nowUsec(), unmet: conditions };
    if (conditions.length > 0) {
      this.bus?.publish({ topic: 'linux.service.condition-unmet', payload: { deviceId: this.deviceId, name: u.name, kind: 'condition' } });
      return { ok: true };
    }
    const asserts = unmetConditions(u.asserts, host);
    u.failedAssert = asserts.length === 0 ? null : { atUsec: this.nowUsec(), unmet: asserts };
    if (asserts.length === 0) return null;
    this.bus?.publish({ topic: 'linux.service.condition-unmet', payload: { deviceId: this.deviceId, name: u.name, kind: 'assert' } });
    return { ok: false, verbatim: true, error: `Assertion failed on job for ${fullUnitName(u.name)}.` };
  }

  private startOne(name: string, patient = false): Eventual<OperationResult> {
    const unit = this.requireUnit(name);
    if (!unit.ok) return unit;
    const u = unit.unit;
    if (u.state === 'active') return { ok: true };
    if (u.startLimitHit) {
      return { ok: false, error: `Unit ${u.name}.service has a start-limit-hit.` };
    }
    const refused = this.unmetRequirement(u);
    if (refused !== null) return refused;
    stampUnitTransition(u.timestamps, u.state, 'activating', this.nowUsec(), this.journalMark());
    this.unitsLeavingInactive.add(u.name);
    const left = <T>(result: T): T => { this.unitsLeavingInactive.delete(u.name); return result; };
    return whenReady(this.runStartJob(u, patient), left);
  }

  private runStartJob(u: LinuxService, patient: boolean): Eventual<OperationResult> {
    if (unitSuffix(u.name) === 'service' && !SERVICE_TYPES_ACTIVE_ONCE_FORKED.has(u.type)) this.emitJob('linux.service.starting', u.name);
    if (this.executesPrograms(u)) return this.startPrograms(u, patient);
    // systemd execs the binary; if it is gone the child dies before it
    // ever runs and the unit fails with 203/EXEC. This is what makes
    // `rm /usr/sbin/sshd` bite at the NEXT start while the already-running
    // process carries on (docs/PRD-Pannes.md §F5.10).
    const exe = unitSuffix(u.name) === 'service'
      ? canonicalBinPath(executablePathOf(u.execStart) ?? '')
      : '';
    if (exe && !this.vfs.exists(exe)) {
      // The forked child IS the main process for Type=simple, so its failure
      // to exec is a main-process exit — that event is what puts the
      // `status=203/EXEC` line in the journal, next to the same string
      // `systemctl status` shows. The unit's own result stays `exit-code`,
      // systemd's keyword for "the process exited non-zero".
      this.noteMainExited(u.name, {
        code: EXIT_EXEC,
        diagnostic: `Failed to locate executable ${exe}: No such file or directory`,
      });
      this.markFailed(u.name, 'exit-code');
      // The unit file itself is fine — it is the exec that failed — so
      // this is systemd's control-process wording, not the "bad unit file
      // setting" it reserves for a unit it could not even load.
      return { ok: false, verbatim: true, error: jobFailedMessage(u.name, 'exit-code') };
    }
    const check = this.configChecks.get(u.name);
    if (check) {
      const verdict = this.controlCommandVerdict(u.name, 'start', check('start'));
      if (!verdict.ok) {
        this.markFailed(u.name, verdict.verbatim ? 'exit-code' : (verdict.error ?? 'configuration check failed'));
        return verdict;
      }
    }
    if (u.readinessDelayMs && u.readinessDelayMs > 0) {
      const r = this.beginActivation(u);
      if (!r.ok) return r;
      const pending = { name: u.name, complete: () => this.completeDelayedActivation(u.name) };
      this.pendingReadiness.set(u.name, pending);
      const timer = setTimeout(() => {
        if (this.pendingReadiness.get(u.name) === pending) pending.complete();
      }, u.readinessDelayMs);
      if (typeof (timer as unknown as { unref?: () => void }).unref === 'function') {
        (timer as unknown as { unref: () => void }).unref();
      }
      return { ok: true };
    }
    const r = this.activate(u);
    return r.ok ? this.announceStarted(u) : r;
  }

  private announceStarted(u: LinuxService): OperationResult {
    const forkedIsEnough = SERVICE_TYPES_ACTIVE_ONCE_FORKED.has(u.type);
    if (!forkedIsEnough && this.oomKillIfOverMemoryMax(u, serviceMemoryProfile(u.name).rss)) {
      return { ok: false, verbatim: true, error: jobFailedMessage(u.name) };
    }
    this.emitLifecycle('start', u.name);
    if (forkedIsEnough) this.oomKillIfOverMemoryMax(u, serviceMemoryProfile(u.name).rss);
    return { ok: true };
  }

  private programs: UnitProgramHost | null = null;

  setUnitPrograms(host: UnitProgramHost): void {
    this.programs = host;
    for (const u of this.units.values()) {
      this.refreshMainCommand(u);
      const account = u.mainPid === undefined || u.dynamicUser || processUserOf(u) === 'root' ? null : host.account(processUserOf(u));
      if (account !== null && u.mainPid !== undefined) this.processMgr.setCredentials(u.mainPid, processUserOf(u), account.uid, account.gid);
    }
  }

  private startCommandLine(u: LinuxService): string {
    const main = u.exec.start?.[0];
    if (main === undefined) return u.execStart;
    return argvWithEnvironment(main, this.programs === null ? {} : unitEnvironment(u, this.programs, {})).join(' ');
  }

  private refreshMainCommand(u: LinuxService): void {
    if (u.mainPid === undefined || this.programs === null) return;
    const daemon = this.daemonProcesses.get(u.name)?.(this.startCommandLine(u));
    if (daemon?.title !== undefined) this.processMgr.setTitle(u.mainPid, daemon.title, tokenizeCommand(daemon.command));
    else if (this.listenerSpecFor(u.name)?.daemonCommand === undefined) this.processMgr.setCommand(u.mainPid, daemon?.command ?? this.startCommandLine(u), daemon?.comm);
  }

  private executesPrograms(u: LinuxService): boolean {
    if (this.programs === null || unitSuffix(u.name) !== 'service' || this.dynamicListeners.has(u.name) || SERVICE_LISTENERS[u.name] !== undefined) return false;
    return !SIMULATED_UNITS.has(u.name);
  }

  private createOwnedDirectories(u: LinuxService, programs: UnitProgramHost): void {
    const account = programs.account(u.user);
    for (const { path, permissions } of ownedDirectoriesOf(u)) {
      if (this.vfs.exists(path)) this.vfs.chmod(path, permissions);
      else this.vfs.mkdirp(path, permissions, 0, 0);
      const uid = account?.uid ?? 0;
      const gid = account?.gid ?? 0;
      const directory = this.vfs.resolveInode(path);
      if (directory !== null && directory.uid === uid && directory.gid === gid) continue;
      this.vfs.chownRecursive(path, uid, gid);
    }
  }

  private releaseOwnedDirectories(u: LinuxService): void {
    if (u.state !== 'inactive' && u.state !== 'failed') return;
    this.programs?.forget(fullUnitName(u.name));
    if ((lastSetting(u.settings.RuntimeDirectoryPreserve) ?? 'no') !== 'no') return;
    for (const { path } of ownedDirectoriesOf(u)) if (path.startsWith('/run/')) this.vfs.rmrf(path);
  }

  private startPrograms(u: LinuxService, patient: boolean): Eventual<OperationResult> {
    const programs = this.programs!;
    u.exited = [];
    this.createOwnedDirectories(u, programs);
    u.state = 'activating';
    const failed = (): Eventual<OperationResult> => whenReady(this.controlCommands(u, 'stopPost', patient, programs), () => {
      this.markFailed(u.name, 'exit-code');
      this.releaseOwnedDirectories(u);
      return { ok: false, verbatim: true, error: jobFailedMessage(u.name, 'exit-code') };
    });
    const running = (): Eventual<OperationResult> => {
      u.state = 'inactive';
      const started = this.activate(u);
      if (!started.ok) return started;
      return whenReady(this.controlCommands(u, 'startPost', patient, programs), (posted) => {
        if (!posted) return whenReady(this.stopOne(u.name, patient), failed);
        const announced = this.announceStarted(u);
        if (u.state === 'active') this.runMainProgram(u, programs);
        return announced;
      });
    };
    return whenReady(this.controlCommands(u, 'startPre', patient, programs), (prepared) => {
      if (!prepared) return failed();
      if (u.type === 'oneshot') {
        return whenReady(this.oneshotCommands(u, patient, programs), (done) => (done ? whenReady(this.controlCommands(u, 'startPost', patient, programs), (posted) => {
          if (!posted) return failed();
          this.settleOneshot(u);
          this.emitLifecycle('start', u.name);
          return { ok: true };
        }) : failed()));
      }
      const [main] = u.exec.start ?? [];
      const failure = main === undefined ? null : spawnFailureOf(u, main, programs);
      if (main === undefined || failure === null) return running();
      const pid = this.spawnProgram(u, main.argv.join(' '));
      this.reportSpawnFailure(u, failure.lines, pid, programs);
      this.processMgr.exit(pid, failure.exitCode);
      u.mainPid = pid;
      this.noteMainExited(u.name, { code: failure.exitCode });
      if (u.type !== 'simple' && u.type !== 'idle') return failed();
      return whenReady(failed(), () => { this.emitLifecycle('start', u.name); return { ok: true }; });
    });
  }

  private spawnProgram(u: LinuxService, command: string): number {
    const account = this.programs?.account(u.user) ?? null;
    return this.processMgr.spawn({
      command, user: u.user, uid: account?.uid ?? 0, gid: account?.gid ?? 0, serviceName: u.name, environ: this.serviceEnviron(u.name),
    }).pid;
  }

  private reportSpawnFailure(u: LinuxService, lines: readonly string[], pid: number, programs: UnitProgramHost): void {
    const unit = fullUnitName(u.name);
    for (const line of lines) programs.journal(unit, 'systemd', `${unit}: ${line}`, pid, ERROR_PRIORITY);
  }

  private runProgram(
    u: LinuxService, command: ExecCommand, extra: Readonly<Record<string, string>>, patient: boolean, programs: UnitProgramHost,
  ): { pid: number; argv: readonly string[]; outcome: Eventual<ProgramOutcome> } {
    const failure = spawnFailureOf(u, command, programs);
    const argv = processOf(u, command, programs, extra, 0).argv;
    const pid = this.spawnProgram(u, argv.join(' '));
    if (failure !== null) {
      this.reportSpawnFailure(u, failure.lines, pid, programs);
      return { pid, argv, outcome: { output: '', exitCode: failure.exitCode } };
    }
    return { pid, argv, outcome: this.outcomeOf(u, command, extra, pid, patient, programs) };
  }

  private outcomeOf(
    u: LinuxService, command: ExecCommand, extra: Readonly<Record<string, string>>, pid: number, patient: boolean, programs: UnitProgramHost,
    holdsNobody = false,
  ): Eventual<ProgramOutcome> {
    if (programs.natureOf(command.path, u.user) === 'daemon') return { output: '', exitCode: 0 };
    const target = lastSetting(u.settings.StandardOutput) ?? 'journal';
    return whenReady(programs.run({ ...processOf(u, command, programs, extra, pid), holdsNobody }, patient), (outcome) => {
      const file = /^(append|file|truncate):(.+)$/.exec(target);
      if (file !== null) this.vfs.writeFile(file[2], outcome.output, 0, 0, 0o022, file[1] === 'append');
      else if (target !== 'null') {
        for (const line of outcome.output.split('\n')) if (line !== '') programs.journal(fullUnitName(u.name), identifierOf(u, command), line, pid);
      }
      return outcome;
    });
  }

  private controlCommands(u: LinuxService, kind: UnitCommandKind, patient: boolean, programs: UnitProgramHost): Eventual<boolean> {
    const extra: Record<string, string> = u.mainPid === undefined ? {} : { MAINPID: String(u.mainPid) };
    if (kind === 'stop' || kind === 'stopPost') extra.SERVICE_RESULT = u.lastExit?.code ? 'exit-code' : 'success';
    return inSequence(u.exec[kind] ?? [], (command) => {
      const { pid, argv, outcome } = this.runProgram(u, command, extra, patient, programs);
      return whenReady(outcome, ({ exitCode }) => {
        this.processMgr.exit(pid, exitCode);
        u.exited.push({ directive: DIRECTIVE_OF_KIND[kind], argv, pid, exitCode });
        if (exitCode === 0 || command.ignoreFailure) return true;
        this.bus?.publish({
          topic: 'linux.service.control-exited',
          payload: { deviceId: this.deviceId, name: u.name, job: kind === 'reload' ? 'reload' : 'start', tag: '', exitCode, output: [] },
        });
        return false;
      });
    });
  }

  private oneshotCommands(u: LinuxService, patient: boolean, programs: UnitProgramHost): Eventual<boolean> {
    return inSequence(u.exec.start ?? [], (command) => {
      const { pid, argv, outcome } = this.runProgram(u, command, {}, patient, programs);
      u.mainPid = pid;
      u.execStart = argv.join(' ');
      this.emitStateChanged(u.name, 'inactive', 'activating');
      return whenReady(outcome, ({ exitCode }) => {
        this.processMgr.exit(pid, exitCode);
        u.lastExit = { code: exitCode, pid };
        if (command.ignoreFailure || isCleanExit({ code: exitCode }, u.settings.SuccessExitStatus)) return true;
        this.noteMainExited(u.name, { code: exitCode });
        return false;
      });
    });
  }

  private settleOneshot(u: LinuxService): void {
    if (u.remainAfterExit) {
      u.mainPid = undefined;
      u.state = 'active';
      this.emitStateChanged(u.name, 'activating', 'active');
      return;
    }
    const exit = u.lastExit;
    this.noteMainExited(u.name, { code: 0 });
    u.lastExit = exit ?? u.lastExit;
    u.state = 'inactive';
    this.releaseOwnedDirectories(u);
    this.emitStateChanged(u.name, 'activating', 'inactive');
  }

  private runMainProgram(u: LinuxService, programs: UnitProgramHost): void {
    const [command] = u.exec.start ?? [];
    const pid = u.mainPid;
    if (command === undefined || pid === undefined || programs.natureOf(command.path, u.user) === 'daemon') return;
    const { argv } = processOf(u, command, programs, {}, pid);
    if (neverEnds(argv) || programs.loops(command.path, argv)) return;
    const seconds = sleepSecondsOf(argv);
    const ends = (exitCode: number): void => {
      if (this.units.get(u.name)?.mainPid !== pid) return;
      this.processMgr.exit(pid, command.ignoreFailure ? 0 : exitCode);
      this.releaseOwnedDirectories(u);
    };
    if (seconds !== null) { programs.after(seconds * 1000, () => ends(0)); return; }
    programs.after(0, () => {
      void Promise.resolve(this.outcomeOf(u, command, {}, pid, false, programs, true)).then(({ exitCode, elapsedMs = 0 }) => {
        if (elapsedMs > 0) programs.after(elapsedMs, () => ends(exitCode));
        else ends(exitCode);
      });
    });
  }

  setReadinessDelay(name: string, delayMs: number): OperationResult {
    const unit = this.requireUnit(name);
    if (!unit.ok) return unit;
    unit.unit.readinessDelayMs = delayMs;
    return { ok: true };
  }

  setPortOverride(
    name: string,
    port: number,
    source: 'cli' | 'env' | 'config-reload',
    cliArg?: string,
  ): OperationResult {
    const unit = this.requireUnit(name);
    if (!unit.ok) return unit;
    const u = unit.unit;
    u.portOverride = { port, source, cliArg };
    return { ok: true };
  }

  getPortOverride(name: string): { port: number; source: string; cliArg?: string } | undefined {
    return this.units.get(name)?.portOverride;
  }

  flushReadiness(name?: string): void {
    if (name) {
      const p = this.pendingReadiness.get(name);
      if (p) p.complete();
      return;
    }
    for (const p of Array.from(this.pendingReadiness.values())) p.complete();
  }

  private readonly pendingReadiness = new Map<string, { name: string; complete: () => void }>();

  private readonly daemonProcesses = new Map<string, DaemonDescription>();
  private readonly workerProcesses = new Map<string, Map<number, WorkerProcess>>();

  describeDaemon(name: string, processes: DaemonDescription): void {
    this.daemonProcesses.set(name, processes);
    const unit = this.units.get(name);
    if (unit?.mainPid === undefined) return;
    this.refreshMainCommand(unit);
  }

  tasksMaxOf(u: LinuxService): string {
    if (u.tasksMax !== undefined) return u.tasksMax;
    const limitIn = (file: string): number => Number(this.vfs.readFile(`/proc/sys/kernel/${file}`)?.trim() ?? NaN);
    const limits = [limitIn('threads-max'), limitIn('pid_max') - 1].filter((limit) => limit > 0);
    return limits.length === 0 ? 'infinity' : String(Math.floor(Math.min(...limits) * DEFAULT_TASKS_MAX_PERCENT / 100));
  }

  processesOf(name: string): LinuxProcess[] {
    return this.processMgr.list({ serviceName: name });
  }

  workersOfMain(pid: number): number[] {
    const unit = this.findByMainPid(pid);
    return unit === null ? [] : [...this.workerProcesses.get(unit.name)?.keys() ?? []];
  }

  mainOfWorker(pid: number): number | undefined {
    for (const [name, workers] of this.workerProcesses) if (workers.has(pid)) return this.units.get(name)?.mainPid;
    return undefined;
  }

  noteWorkerExited(pid: number): void {
    for (const [name, workers] of this.workerProcesses) {
      const worker = workers.get(pid);
      const unit = this.units.get(name);
      if (worker === undefined || unit === undefined) continue;
      workers.delete(pid);
      if (unit.state === 'active') this.spawnWorker(unit, worker);
      return;
    }
  }

  reloadDaemon(name: string): void {
    if (this.configChecks.get(name)?.('reload').ok === false) return;
    for (const listener of this.listeners) listener('reload', name);
    this.replaceWorkers(name);
  }

  replaceWorkers(name: string): void {
    const unit = this.units.get(name);
    const daemon = unit === undefined ? undefined : this.daemonProcesses.get(name)?.(this.startCommandLine(unit));
    if (unit?.mainPid === undefined || daemon === undefined) return;
    const former = this.workerProcesses.get(name);
    this.workerProcesses.set(name, new Map());
    for (const worker of daemon.workers) this.spawnWorker(unit, worker);
    for (const pid of former?.keys() ?? []) this.processMgr.exit(pid, 0);
  }

  private releaseWorkers(u: LinuxService): void {
    const workers = this.workerProcesses.get(u.name);
    this.workerProcesses.delete(u.name);
    for (const pid of workers?.keys() ?? []) this.processMgr.exit(pid, 0);
  }

  private spawnWorker(u: LinuxService, worker: WorkerProcess): void {
    const main = u.mainPid === undefined ? undefined : this.processMgr.get(u.mainPid);
    if (main === undefined) return;
    const account = this.programs?.account(worker.user) ?? null;
    const profile = serviceMemoryProfile(u.name);
    const child = this.processMgr.spawn({
      command: worker.command ?? main.command, comm: worker.comm ?? main.comm, exe: main.exe,
      user: worker.user, uid: account?.uid ?? main.uid, gid: account?.gid ?? main.gid,
      ppid: main.pid, serviceName: u.name, vsize: profile.vsize, rss: profile.rss, threads: worker.threads,
    });
    if (worker.title !== undefined) this.processMgr.setTitle(child.pid, worker.title, tokenizeCommand(this.daemonProcesses.get(u.name)?.(this.startCommandLine(u)).command ?? ''));
    const workers = this.workerProcesses.get(u.name) ?? new Map<number, WorkerProcess>();
    workers.set(child.pid, worker);
    this.workerProcesses.set(u.name, workers);
  }

  private runLaunchers(u: LinuxService): void {
    u.exited = [];
    const launchers: readonly UnitCommandKind[] = u.type === 'forking' ? ['startPre', 'start'] : ['startPre'];
    for (const kind of launchers) {
      for (const { argv } of u.exec[kind] ?? []) {
        const pid = this.spawnProgram(u, argv.join(' '));
        this.processMgr.exit(pid, 0);
        u.exited.push({ directive: DIRECTIVE_OF_KIND[kind], argv, pid, exitCode: 0 });
      }
    }
  }

  private spawnMain(u: LinuxService): void {
    const intended = processUserOf(u);
    const user = this.programs !== null && intended !== u.user && this.programs.account(intended) === null ? u.user || 'root' : intended;
    const daemon = this.daemonProcesses.get(u.name)?.(this.startCommandLine(u));
    if (daemon !== undefined) this.runLaunchers(u);
    const account = u.dynamicUser && this.dynamicUsers ? this.dynamicUsers.allocate(user) : this.programs?.account(user) ?? null;
    const fallback = user === 'root' ? 0 : 1;
    const command = (daemon?.command ?? this.listenerSpecFor(u.name)?.daemonCommand ?? this.startCommandLine(u)).replace(/\$MAINPID/g, '');
    const overriding = u.portOverride?.cliArg ? ` ${u.portOverride.cliArg}` : '';
    const profile = serviceMemoryProfile(u.name);
    const main = this.processMgr.spawn({
      command: `${command}${overriding}`,
      comm: daemon?.comm, exe: daemon === undefined && this.listenerSpecFor(u.name)?.daemonCommand === undefined ? u.exec.start?.[0]?.path : undefined, user, uid: account?.uid ?? fallback, gid: account?.gid ?? fallback,
      serviceName: u.name, vsize: profile.vsize, rss: profile.rss, environ: this.serviceEnviron(u.name),
    });
    if (daemon?.title !== undefined) this.processMgr.setTitle(main.pid, `${daemon.title}${overriding}`, tokenizeCommand(daemon.command));
    u.mainPid = main.pid;
    for (const worker of daemon?.workers ?? []) this.spawnWorker(u, worker);
  }

  private beginActivation(u: LinuxService): OperationResult {
    const prev = u.state;
    u.state = 'activating';
    this.spawnMain(u);
    this.emitStateChanged(u.name, prev, 'activating');
    return { ok: true };
  }

  private completeDelayedActivation(name: string): void {
    const u = this.units.get(name);
    if (!u || u.state !== 'activating') { this.pendingReadiness.delete(name); return; }
    u.state = 'active';
    this.pendingReadiness.delete(name);
    this.emitStateChanged(u.name, 'activating', 'active');
    this.emitLifecycle('start', u.name);
    // Un `Type=notify` passe par ici et non par `activate()` : le contrôle
    // mémoire doit être aux DEUX endroits où une unité devient active,
    // sinon la panne dépend du type de l'unité (§F5.9).
    this.oomKillIfOverMemoryMax(u, serviceMemoryProfile(u.name).rss);
  }

  /**
   * Stop a service and the units that depend on it. Propagates through
   * the reverse Requires/BindsTo/PartOf edges (systemd's stop job),
   * deactivating dependents before the target. A unit nothing depends on
   * yields a single-job transaction — same result as before.
   */
  stop(name: string): OperationResult {
    const unit = this.requireUnit(name);
    if (!unit.ok) return unit;
    return settled(this.jobEngine().stop(unit.unit.name));
  }

  private stopOne(name: string, patient = false): Eventual<OperationResult> {
    const unit = this.requireUnit(name);
    if (!unit.ok) return unit;
    const u = unit.unit;
    if (u.state !== 'active' && u.state !== 'activating') {
      return { ok: true };
    }
    this.emitJob('linux.service.stopping', u.name);
    return whenReady(this.executesPrograms(u) && this.programs !== null ? this.controlCommands(u, 'stop', patient, this.programs) : true, () => {
      const r = this.deactivate(u);
      return whenReady(this.executesPrograms(u) && this.programs !== null ? this.controlCommands(u, 'stopPost', patient, this.programs) : true, () => {
        this.releaseOwnedDirectories(u);
        if (r.ok) this.emitLifecycle('stop', u.name);
        return r;
      });
    });
  }

  /** Stop then start a service in a single operation. */
  restart(name: string): OperationResult {
    const unit = this.requireUnit(name);
    if (!unit.ok) return unit;
    const refused = this.maskRefusal(unit.unit);
    if (refused !== null) return refused;
    const stopRes = this.stop(name);
    if (!stopRes.ok) return stopRes;
    const start = this.start(name);
    if (start.ok) this.emitLifecycle('restart', name);
    return start;
  }

  /** Send SIGHUP (or run ExecReload) to the main process. */
  reload(name: string): OperationResult {
    const unit = this.requireUnit(name);
    if (!unit.ok) return unit;
    return settled(this.reloadUnit(unit.unit, false));
  }

  private reloadUnit(u: LinuxService, patient: boolean): Eventual<OperationResult> {
    if (!u.execReload) {
      return { ok: false, error: `Job type reload is not applicable for unit ${fullUnitName(u.name)}.` };
    }
    if (u.state !== 'active' || u.mainPid === undefined) {
      return { ok: false, verbatim: true, error: `${fullUnitName(u.name)} is not active, cannot reload.` };
    }
    const check = this.startOnlyChecks.has(u.name) ? undefined : this.configChecks.get(u.name);
    if (check) {
      const verdict = this.controlCommandVerdict(u.name, 'reload', check('reload'));
      if (!verdict.ok) return verdict;
    }
    this.emitJob('linux.service.reloading', u.name);
    const program = u.exec.reload?.[0]?.path ?? '';
    if (this.programs !== null && this.executesPrograms(u) && !/(^|\/)kill$/.test(program)) {
      return whenReady(this.controlCommands(u, 'reload', patient, this.programs), (reloaded): OperationResult => {
        if (!reloaded) return { ok: false, verbatim: true, error: jobFailedMessage(u.name) };
        this.emitLifecycle('reload', u.name);
        return { ok: true };
      });
    }
    this.processMgr.deliverSignal(u.mainPid, 'SIGHUP');
    this.emitLifecycle('reload', u.name);
    this.replaceWorkers(u.name);
    return { ok: true };
  }

  reloadOrRestart(name: string): OperationResult {
    const unit = this.requireUnit(name);
    if (!unit.ok) return unit;
    return unit.unit.execReload && unit.unit.state === 'active' ? this.reload(name) : this.restart(name);
  }

  tryRestart(name: string): OperationResult {
    const unit = this.requireUnit(name);
    if (!unit.ok) return unit;
    return unit.unit.state === 'active' ? this.restart(name) : { ok: true };
  }

  tryReloadOrRestart(name: string): OperationResult {
    const unit = this.requireUnit(name);
    if (!unit.ok) return unit;
    return unit.unit.state === 'active' ? this.reloadOrRestart(name) : { ok: true };
  }

  kill(name: string, signal: Signal): OperationResult {
    const unit = this.requireUnit(name);
    if (!unit.ok) return unit;
    const u = unit.unit;
    if (u.state !== 'active' || u.mainPid === undefined || !this.processMgr.kill(u.mainPid, signal)) {
      return { ok: false, error: `Failed to kill unit ${fullUnitName(u.name)}: No such process`, verbatim: true };
    }
    return { ok: true };
  }

  /** Mark service as enabled and create the Wants symlink. */
  enable(name: string): OperationResult {
    const unit = this.requireUnit(name);
    if (!unit.ok) return unit;
    const u = unit.unit;
    if (u.enabled === 'enabled') return { ok: true, changes: [] };
    if (u.enabled === 'static') return { ok: true, changes: [], carriesInstallInfo: false };
    const changes: UnitFileChange[] = [];
    for (const linkPath of this.installLinksOf(u)) {
      if (this.vfs.existsNoFollow(linkPath)) continue;
      this.vfs.mkdirp(linkPath.slice(0, linkPath.lastIndexOf('/')), 0o755, 0, 0);
      this.vfs.createSymlink(linkPath, u.loadedFrom, 0, 0);
      changes.push({ type: 'symlink', path: linkPath, source: u.loadedFrom });
    }
    u.enabled = 'enabled';
    this.emitEnablement('linux.service.enabled', u.name, 'enabled');
    return { ok: true, changes };
  }

  /** Mark service as disabled and remove the Wants symlink. */
  disable(name: string): OperationResult {
    const unit = this.requireUnit(name);
    if (!unit.ok) return unit;
    const u = unit.unit;
    const changes: UnitFileChange[] = [];
    const links = [...this.installDirectories().map((dir) => `${dir}/${fullUnitName(u.name)}`), ...this.installLinksOf(u)];
    for (const linkPath of new Set(links)) {
      if (this.vfs.resolveInode(linkPath, false)?.type !== 'symlink') continue;
      this.vfs.deleteFile(linkPath);
      changes.push({ type: 'unlink', path: linkPath });
    }
    u.enabled = this.computeEnabledState(u.name, this.vfs.readFile(u.loadedFrom));
    this.emitEnablement('linux.service.disabled', u.name, u.enabled);
    return { ok: true, changes };
  }

  private absenceNotice(id: string): Pick<OperationResult, 'notice'> {
    return UNIT_SEARCH_PATH.some((dir) => this.vfs.existsNoFollow(`${dir}/${id}`)) ? {} : { notice: `Unit ${id} does not exist, proceeding anyway.` };
  }

  mask(name: string): OperationResult {
    const u = this.unitNamed(name);
    const id = fullUnitName(u?.name ?? name);
    const absence = this.absenceNotice(id);
    const linkPath = `${ETC_UNIT_DIR}/${id}`;
    const existing = this.vfs.resolveInode(linkPath, false);
    const changes: UnitFileChange[] = [];
    if (existing === null) {
      this.vfs.mkdirp(ETC_UNIT_DIR, 0o755, 0, 0);
      this.vfs.createSymlink(linkPath, MASK_TARGET, 0, 0);
      changes.push({ type: 'symlink', path: linkPath, source: MASK_TARGET });
    } else if (existing.type !== 'symlink') {
      return { ok: false, error: `Failed to mask unit, file ${linkPath} already exists.`, verbatim: true };
    } else if (existing.target !== MASK_TARGET) {
      return { ok: false, error: `Failed to mask unit, file ${linkPath} already exists and is a symlink to ${existing.target}.`, verbatim: true };
    }
    if (u !== undefined) u.enabled = 'masked';
    this.emitEnablement('linux.service.masked', u?.name ?? name, 'masked');
    return { ok: true, changes, ...absence };
  }

  unmask(name: string): OperationResult {
    const id = fullUnitName(name);
    const absence = this.absenceNotice(id);
    const changes: UnitFileChange[] = [];
    for (const dir of MASKING_DIRS) {
      const linkPath = `${dir}/${id}`;
      if (!this.masksUnit(linkPath)) continue;
      this.vfs.deleteFile(linkPath);
      changes.push({ type: 'unlink', path: linkPath });
    }
    const u = this.unitNamed(name);
    if (u !== undefined) {
      u.enabled = this.computeEnabledState(u.name, this.vfs.readFile(u.loadedFrom));
      this.emitEnablement('linux.service.unmasked', u.name, u.enabled);
    }
    return { ok: true, changes, ...absence };
  }

  private masksUnit(path: string): boolean {
    const inode = this.vfs.resolveInode(path, false);
    return inode !== null && (inode.type === 'symlink' ? inode.target === MASK_TARGET : inode.type === 'file' && this.vfs.readFile(path) === '');
  }

  /** systemd default boot target (graphical for PC, multi-user for server). */
  defaultTarget(): string {
    const link = this.vfs.resolveInode(DEFAULT_TARGET_LINK, false);
    if (link?.type === 'symlink') return link.target.split('/').pop()!;
    return this.opts.isServer ? 'multi-user.target' : 'graphical.target';
  }

  /** Clear the `failed` state so the unit can be started again. */
  resetFailed(name?: string): void {
    const units = name ? [this.units.get(name)].filter(Boolean) as LinuxService[]
      : [...this.units.values()];
    for (const u of units) {
      u.startLimitHit = false;
      u.restartEpochs = [];
      u.failedReason = undefined;
      if (u.state === 'failed') {
        const from = u.state;
        u.state = 'inactive';
        this.emitStateChanged(u.name, from, 'inactive');
      }
    }
  }

  noteMainExited(
    name: string,
    exit: { code?: number; signal?: string; diagnostic?: string },
  ): void {
    const u = this.units.get(name);
    if (!u) return;
    u.lastExit = { code: exit.code, signal: exit.signal, pid: u.mainPid };
    u.mainPid = undefined;
    this.releaseWorkers(u);
    // The single point that records "the main process is gone", whatever
    // killed it — so it is the single place systemd's own cleanup belongs.
    // Spreading it over `markFailed`/`scheduleAutoRestart`/… would let the
    // paths drift, and one of them forgetting is a residue that outlives
    // what a real box would have wiped.
    this.clearRuntimeDirectory(u);
    this.bus?.publish({
      topic: 'linux.service.main-exited',
      payload: {
        deviceId: this.deviceId, name,
        exitCode: exit.code, signal: exit.signal, diagnostic: exit.diagnostic,
      },
    });
  }

  deactivateAfterExit(name: string): void {
    const u = this.units.get(name);
    if (!u) return;
    const from = u.state;
    u.state = 'inactive';
    // Only reached for a CLEAN exit — the daemon ran its own cleanup on the
    // way out, so its runtime files go with it. A death by signal never
    // comes here, and that is what leaves the residue behind (§F5.2).
    this.clearRuntimeArtifacts(u);
    this.emitStateChanged(name, from, 'inactive');
  }

  scheduleAutoRestart(name: string, counter: number, delayMs: number): void {
    const u = this.units.get(name);
    if (!u) return;
    const from = u.state;
    u.state = 'activating';
    u.autoRestartPending = true;
    this.emitStateChanged(name, from, 'activating');
    this.bus?.publish({
      topic: 'linux.service.restart-scheduled',
      payload: { deviceId: this.deviceId, name, counter, delayMs },
    });
  }

  completeAutoRestart(name: string): void {
    const u = this.units.get(name);
    if (!u || !u.autoRestartPending || u.state !== 'activating') return;
    u.autoRestartPending = false;
    u.state = 'inactive';
    const r = this.start(name);
    if (r.ok) this.emitLifecycle('restart', name);
  }

  hitStartLimit(name: string): void {
    const u = this.units.get(name);
    if (!u) return;
    u.startLimitHit = true;
    u.autoRestartPending = false;
    this.bus?.publish({
      topic: 'linux.service.start-limited',
      payload: { deviceId: this.deviceId, name },
    });
    this.markFailed(name, 'start-limit-hit');
  }

  readonly environment = new ManagerEnvironment();

  private serviceEnviron(unitName: string): Readonly<Record<string, string>> {
    return { ...this.environment.entries(), INVOCATION_ID: md5Hex(unitName) };
  }

  systemState(): 'maintenance' | 'degraded' | 'running' {
    if (this.isActive('rescue.target') || this.isActive('emergency.target')) return 'maintenance';
    return [...this.units.values()].some(({ state }) => state === 'failed') ? 'degraded' : 'running';
  }

  unitPath(name: string): string | null {
    const short = name.replace(/\.service$/, '');
    return (isTemplateName(short) ? this.fragmentOf(short) : this.sourceOnDisk(short))?.path ?? null;
  }

  private aliasTarget(name: string): string | null {
    for (const dir of UNIT_SEARCH_PATH) {
      const target = this.aliasedAt(`${dir}/${fullUnitName(name)}`);
      if (target !== null) return target;
    }
    return null;
  }

  private aliasedAt(path: string): string | null {
    const link = this.vfs.resolveInode(path, false);
    if (link?.type !== 'symlink' || link.target === MASK_TARGET) return null;
    const id = path.split('/').pop()!;
    const target = link.target.split('/').pop()!;
    return target === id || templateOf(id.replace(/\.service$/, '')) !== null ? null : target.replace(/\.service$/, '');
  }

  rebootCycle(whileDown: () => void = () => undefined): void {
    this.environment.clear();
    this.stopEveryUnit();
    whileDown();
    this.daemonReload();
    this.startEnabledServices();
  }

  bootUnitsThatWereRunning(keptRunning: ReadonlySet<string>, whileDown: () => void): void {
    const running = this.stopEveryUnit(keptRunning);
    whileDown();
    this.daemonReload();
    this.reachTargetsBelowDefault();
    for (const u of this.unitsInBootOrder(running.flatMap((name) => this.units.get(name) ?? []))) {
      if (!u.name.endsWith('.target') && u.state !== 'active' && u.enabled !== 'masked') this.startOne(u.name);
    }
    this.activateDefaultTarget();
  }

  private stopEveryUnit(keptRunning: ReadonlySet<string> = new Set()): string[] {
    const running: string[] = [];
    for (const u of [...this.units.values()]) {
      if (keptRunning.has(u.name)) continue;
      u.autoRestartPending = false;
      u.startLimitHit = false;
      u.restartEpochs = [];
      u.failedReason = undefined;
      u.lastExit = undefined;
      if (u.state === 'active' || u.state === 'activating') {
        if (u.state === 'active' || u.enabled === 'enabled') running.push(u.name);
        this.stopOne(u.name);
      } else if (u.state === 'failed') {
        u.state = 'inactive';
      }
      u.timestamps = {};
    }
    return running;
  }

  /** Return the unit, or null if not loaded. */
  status(name: string): LinuxService | null {
    return this.unitNamed(name) ?? null;
  }

  /** Find the unit whose main process is `pid` (used by the supervisor). */
  findByMainPid(pid: number): LinuxService | null {
    for (const u of this.units.values()) {
      if (u.mainPid === pid) return u;
    }
    return null;
  }

  /** Transition a unit to `failed` and publish the failure event. */
  markFailed(name: string, reason: string): void {
    const u = this.units.get(name);
    if (!u) return;
    const from = u.state;
    u.state = 'failed';
    u.failedReason = reason;
    u.mainPid = undefined;
    this.emitStateChanged(name, from, 'failed');
    this.bus?.publish({
      topic: 'linux.service.failed',
      payload: { deviceId: this.deviceId, name, reason },
    });
    this.jobEngine().stop(name);
  }

  /** True if the service is currently active. */
  isActive(name: string): boolean {
    return this.units.get(name)?.state === 'active';
  }

  /** True if the service is enabled at boot. */
  isEnabled(name: string): boolean {
    return this.units.get(name)?.enabled === 'enabled';
  }

  /** List units, optionally filtered by state or enabled flag. */
  list(filter: ListFilter = {}): LinuxService[] {
    const out: LinuxService[] = [];
    for (const u of this.units.values()) {
      if (templateOf(u.name) !== null && u.state === 'inactive' && u.enabled !== 'enabled') continue;
      if (filter.state !== undefined && u.state !== filter.state) continue;
      if (filter.enabled !== undefined && u.enabled !== filter.enabled) continue;
      out.push(u);
    }
    return out.sort((a, b) => a.name.localeCompare(b.name));
  }

  /**
   * Re-scan unit files from /etc/systemd/system (overrides) and
   * /lib/systemd/system. Preserves runtime state of already-loaded units.
   */
  hasUnitFile(name: string): boolean {
    return this.vfs.exists(`${SYSTEM_UNIT_DIR}/${name}.service`)
      || this.vfs.exists(`${ETC_UNIT_DIR}/${name}.service`);
  }

  installPackagedUnit(name: string): boolean {
    const vendor = [...BASE_UNITS, ...SERVER_UNITS, ...PACKAGED_UNITS].find((u) => u.name === name);
    const path = `${SYSTEM_UNIT_DIR}/${name}.service`;
    if (vendor && !this.vfs.exists(path)) this.vfs.writeFile(path, renderUnitFile(vendor), 0, 0, 0o022);
    return this.hasUnitFile(name);
  }

  removePackagedUnit(name: string): void {
    const path = `${SYSTEM_UNIT_DIR}/${name}.service`;
    if (this.vfs.exists(path)) this.vfs.deleteFile(path);
  }

  daemonReload(): void {
    const merged = new Map<string, UnitSource>();
    for (const dir of UNIT_SEARCH_PATH) {
      for (const { name, ...file } of this.scanDir(dir)) {
        if (!isTemplateName(name) && !merged.has(name)) merged.set(name, { ...file, dropIns: this.dropInsOf(name) });
      }
    }
    for (const name of [...this.units.keys(), ...this.linkedInstances()]) {
      const source = merged.has(name) ? null : this.instanceSource(name);
      if (source !== null) merged.set(name, source);
    }

    for (const [name, src] of merged) this.loadUnit(name, src);

    // Drop units that no longer have a backing file (and stop them).
    for (const name of Array.from(this.units.keys())) {
      if (!merged.has(name)) {
        const u = this.units.get(name)!;
        if (u.mainPid !== undefined) this.processMgr.kill(u.mainPid, 'SIGKILL');
        this.timerScheduler.disarm(name);
        this.forget(name);
      }
    }
  }

  private readonly loadedSources = new Map<string, UnitSource>();
  private specifierHost: SpecifierHost | null = null;

  setSpecifierHost(host: SpecifierHost): void { this.specifierHost = host; }

  specifierSource(): SpecifierHost | null { return this.specifierHost; }

  private dropInsOf(name: string): UnitDropIn[] {
    const paths = new Map<string, string>();
    const template = templateOf(name);
    for (const owner of template === null ? [name] : [name, template]) {
      for (const dir of UNIT_SEARCH_PATH) {
        const dropInDir = `${dir}/${fullUnitName(owner)}.d`;
        for (const entry of this.vfs.exists(dropInDir) ? this.vfs.listDirectory(dropInDir) ?? [] : []) {
          if (entry.name.endsWith('.conf') && !paths.has(entry.name)) paths.set(entry.name, `${dropInDir}/${entry.name}`);
        }
      }
    }
    return [...paths.keys()].sort().map((key) => ({ path: paths.get(key)!, content: '', mtime: 0, ...this.readUnitFile(paths.get(key)!) }));
  }

  private linkedInstances(): string[] {
    return this.installDirectories().flatMap((dir) => (this.vfs.listDirectory(dir) ?? []).map((entry) => entry.name.replace(/\.service$/, '')))
      .filter((name) => templateOf(name) !== null);
  }

  private installLinksOf(u: LinuxService): string[] {
    const { wantedBy, requiredBy, aliases } = u.install;
    const id = fullUnitName(u.name);
    return [
      ...(aliases ?? []).map((alias) => `${ETC_UNIT_DIR}/${alias}`),
      ...(wantedBy ?? []).map((target) => `${ETC_UNIT_DIR}/${target}.wants/${id}`),
      ...(requiredBy ?? []).map((target) => `${ETC_UNIT_DIR}/${target}.requires/${id}`),
    ];
  }

  private installDirectories(): string[] {
    return (this.vfs.listDirectory(ETC_UNIT_DIR) ?? []).filter((entry) => /\.(wants|requires)$/.test(entry.name)).map((entry) => `${ETC_UNIT_DIR}/${entry.name}`);
  }

  private instanceSource(name: string): UnitSource | null {
    const template = templateOf(name);
    const file = template === null ? null : this.fragmentOf(template);
    return file === null ? null : { ...file, dropIns: this.dropInsOf(name) };
  }

  private readUnitFile(path: string): { content: string; mtime: number } | null {
    const content = this.vfs.readFile(path);
    return content === null ? null : { content, mtime: this.vfs.resolveInode(path)?.mtime ?? 0 };
  }

  private fragmentOf(name: string): UnitDropIn | null {
    for (const dir of UNIT_SEARCH_PATH) {
      const path = `${dir}/${fullUnitName(name)}`;
      const file = this.masksUnit(path) ? null : this.readUnitFile(path);
      if (file !== null) return { path, ...file };
    }
    return null;
  }

  private sourceOnDisk(name: string): UnitSource | null {
    const file = isTemplateName(name) ? null : this.fragmentOf(name);
    return file === null ? this.instanceSource(name) : { ...file, dropIns: this.dropInsOf(name) };
  }

  needsDaemonReload(name: string): boolean {
    const short = name.replace(/\.service$/, '');
    const loaded = this.loadedSources.get(short);
    if (loaded === undefined) return false;
    const changed = (file: UnitDropIn): boolean => {
      const now = this.readUnitFile(file.path);
      return now === null || now.mtime > file.mtime || now.content !== file.content;
    };
    const paths = (files: readonly UnitDropIn[]): string => files.map(({ path }) => path).join('\n');
    return changed(loaded) || paths(this.dropInsOf(short)) !== paths(loaded.dropIns) || loaded.dropIns.some(changed);
  }

  private isUnloadable(unit: LinuxService): boolean {
    if (unit.state !== 'inactive' || unit.enabled === 'enabled') return false;
    const id = fullUnitName(unit.name);
    return ![...this.units.values()].some((other) => other !== unit
      && [other.wants, other.requires, other.bindsTo, other.partOf, other.conflicts, other.after, other.before, [ACTIVATING_SUFFIXES.has(unitSuffix(other.name)) ? this.activatedUnit(other) : '']]
        .some((references) => references.some((reference) => reference !== '' && fullUnitName(reference) === id)));
  }

  unitsTriggering(unit: string): LinuxService[] {
    return [...this.units.values()].filter((each) => ACTIVATING_SUFFIXES.has(unitSuffix(each.name)) && fullUnitName(this.activatedUnit(each)) === fullUnitName(unit));
  }

  socketsTriggering(unit: string): string[] {
    return this.unitsTriggering(unit).filter((each) => unitSuffix(each.name) === 'socket').map(({ name }) => name);
  }

  unloadStaleUnits(): void {
    for (const unit of [...this.units.values()]) {
      if (!this.isUnloadable(unit) || !this.needsDaemonReload(unit.name)) continue;
      this.forget(unit.name);
      this.unitNamed(unit.name);
    }
  }

  private forget(name: string): void {
    this.units.delete(name);
    this.loadedSources.delete(name);
  }

  private unitNamed(name: string): LinuxService | undefined {
    const short = name.replace(/\.service$/, '');
    const loaded = this.units.get(short);
    if (loaded !== undefined) return loaded;
    const alias = this.aliasTarget(short);
    if (alias !== null) return this.unitNamed(alias);
    const source = this.sourceOnDisk(short);
    return source === null ? undefined : this.loadUnit(short, source);
  }

  private loadUnit(name: string, src: UnitSource): LinuxService {
    const parsed = parseUnitFile(sourceText(src), unitSpecifiers(fullUnitName(name), this.specifierHost));
    const previous = this.units.get(name);
    const unit = new LinuxService({
      name,
      description: parsed.description || fullUnitName(name),
      documentation: parsed.documentation,
      type: parsed.type ?? 'simple',
      remainAfterExit: parsed.remainAfterExit ?? false,
      execStart: parsed.execStart ?? '/bin/true',
      execStop: parsed.execStop,
      execReload: parsed.execReload,
      exec: parsed.exec,
      settings: parsed.settings,
      dropIns: src.dropIns.map((dropIn) => dropIn.path),
      props: previous?.props,
      user: parsed.user ?? (parsed.dynamicUser ? name : 'root'),
      group: parsed.group ?? (parsed.dynamicUser ? name : 'root'),
      dynamicUser: parsed.dynamicUser ?? false,
      wantedBy: parsed.wantedBy ?? [],
      install: { wantedBy: parsed.wantedBy, requiredBy: parsed.requiredBy, aliases: parsed.aliases },
      wants: parsed.wants ?? [],
      after: parsed.after ?? [],
      before: parsed.before ?? [],
      requires: parsed.requires ?? [],
      bindsTo: parsed.bindsTo ?? [],
      partOf: parsed.partOf ?? [],
      conflicts: parsed.conflicts ?? [],
      allowIsolate: parsed.allowIsolate ?? false,
      defaultDependencies: parsed.defaultDependencies ?? true,
      restart: parsed.restart ?? 'no',
      restartSec: parsed.restartSec,
      startLimitBurst: parsed.startLimitBurst,
      logRateLimitIntervalUsec: parsed.logRateLimitIntervalUsec,
      logRateLimitBurst: parsed.logRateLimitBurst,
      startLimitIntervalSec: parsed.startLimitIntervalSec,
      listenStream: parsed.listenStream,
      timer: unitSuffix(name) === 'timer' ? parsed.timer ?? defaultTimerSettings() : undefined,
      activates: parsed.activates,
      conditions: parsed.conditions,
      asserts: parsed.asserts,
      loadedFrom: src.path,
      // Preserve previous runtime state if the unit already existed.
      state: previous?.state ?? 'inactive',
      enabled: this.computeEnabledState(name, sourceText(src)),
      mainPid: previous?.mainPid,
      lastExit: previous?.lastExit,
      timestamps: previous?.timestamps,
    });
    // Stamp the daemon's well-known listening sockets onto the unit so the
    // model carries them and the port projection can keep them coherent.
    unit.listenSockets = (this.listenerSpecFor(name)?.sockets ?? []).map((s) => ({ ...s }));
    if (unitSuffix(name) === 'socket') unit.observeTriggeredUnit(() => (this.unitNamed(this.activatedUnit(unit))?.state === 'active' ? 'running' : 'listening'));
    if (unitSuffix(name) === 'timer') unit.observeTriggeredUnit(() => this.timerScheduler.stateOf(name) ?? 'waiting');
    this.units.set(name, unit);
    this.loadedSources.set(name, src);
    if (!src.path.startsWith(`${ETC_UNIT_DIR}/`) || SIMULATED_UNITS.has(name) || this.dynamicListeners.has(name)) this.seedUnitBinaries([unit]);
    return unit;
  }

  // ─── Port projection support ──────────────────────────────────────

  /**
   * The listening-port binding for a single unit — its main PID, the
   * `netstat`-visible process name, and the sockets it opens. Returns
   * `undefined` when the unit is unknown or opens no ports.
   */
  /**
   * Declare the listener identity of a dynamically-named unit (which
   * sockets it opens and which daemon process it leaves behind). Must be
   * called before the unit is installed/started so daemon-reload stamps
   * the sockets and the port projection can bind/unbind them.
   */
  registerServiceListener(name: string, spec: ServiceListenerSpec): void {
    this.dynamicListeners.set(name.replace(/\.service$/, ''), {
      ...spec,
      sockets: spec.sockets.map((s) => ({ ...s })),
    });
  }

  unitFiles(name: string): { masked: boolean; files: Array<{ path: string; content: string }> } | null {
    const unit = this.unitNamed(name);
    if (unit === undefined) return null;
    if (unit.enabled === 'masked') return { masked: true, files: [] };
    const fragment = this.vfs.readFile(unit.loadedFrom);
    const files = [...(fragment === null ? [] : [{ path: unit.loadedFrom, content: fragment }]), ...this.dropInsOf(unit.name)];
    return files.length === 0 ? null : { masked: false, files };
  }

  /** Listener spec for a unit — runtime registrations win over the static table. */
  private listenerSpecFor(name: string): ServiceListenerSpec | undefined {
    return this.dynamicListeners.get(name) ?? SERVICE_LISTENERS[name];
  }

  getPortBinding(name: string): ServicePortBinding | undefined {
    const unit = this.units.get(name);
    if (unit && unitSuffix(unit.name) === 'socket' && unit.listenStream !== undefined) {
      return {
        name,
        mainPid: 1,
        processName: 'systemd',
        sockets: [{ port: unit.listenStream, protocol: 'tcp' }],
      };
    }
    const listener = this.listenerSpecFor(name);
    if (!unit || !listener || listener.sockets.length === 0) return undefined;
    const override = unit.portOverride;
    const sockets = override
      ? [{ port: override.port, protocol: listener.sockets[0].protocol }]
      : listener.sockets.map((s) => ({ ...s }));
    return {
      name,
      mainPid: unit.mainPid,
      processName: listener.processName,
      sockets,
    };
  }

  /** Port bindings for every unit currently `active` that opens a port. */
  activePortBindings(): ServicePortBinding[] {
    const out: ServicePortBinding[] = [];
    for (const unit of this.units.values()) {
      if (unit.state !== 'active') continue;
      const binding = this.getPortBinding(unit.name);
      if (binding) out.push(binding);
    }
    return out;
  }

  // ─── Private helpers ──────────────────────────────────────────────

  private requireUnit(
    name: string,
  ): { ok: true; unit: LinuxService } | { ok: false; error: string; noSuchUnit?: boolean } {
    const short = name.replace(/\.service$/, '');
    const u = this.unitNamed(short);
    if (!u) {
      if (this.isMasked(short)) return { ok: false, error: `Unit ${fullUnitName(short)} is masked.` };
      return { ok: false, error: `Unit ${fullUnitName(short)} not found.`, noSuchUnit: true };
    }
    return { ok: true, unit: u };
  }

  private activate(u: LinuxService): OperationResult {
    const prev = u.state;
    if (unitSuffix(u.name) !== 'service') {
      const activatedAt = new Date(this.nowMs());
      u.state = 'active';
      if (unitSuffix(u.name) === 'timer') {
        this.timerScheduler.arm({
          unit: u.name,
          activates: this.activatedUnit(u),
          ...(u.timer ?? defaultTimerSettings()),
        }, activatedAt);
        this.wakeForNextTimer();
      }
      this.emitStateChanged(u.name, prev, 'active');
      return { ok: true };
    }
    u.state = 'activating';
    this.spawnMain(u);
    if (u.type === 'oneshot') return this.completeOneshot(u, prev);
    u.state = 'active';
    this.writeRuntimeArtifacts(u);
    this.emitStateChanged(u.name, prev, 'active');
    return { ok: true };
  }

  private completeOneshot(u: LinuxService, prev: ServiceState): OperationResult {
    const pid = u.mainPid;
    if (pid !== undefined) this.processMgr.exit(pid, 0);
    if (u.remainAfterExit) {
      u.lastExit = { code: 0, pid };
      u.mainPid = undefined;
      u.state = 'active';
      this.emitStateChanged(u.name, prev, 'active');
      return { ok: true };
    }
    this.noteMainExited(u.name, { code: 0 });
    u.state = 'inactive';
    this.emitStateChanged(u.name, 'activating', 'inactive');
    return { ok: true };
  }

  /**
   * `MemoryMax=` dépassé ⇒ le OOM killer emporte le processus
   * (docs/PRD-Pannes.md §F5.9).
   *
   * Le PRD borne lui-même le modèle : « pas de comptabilité mémoire
   * réelle ». Ce qui est comparé est donc le RSS que le service déclare
   * déjà — celui que `systemctl status` affiche et que `ps` montre — au
   * plafond qu'un opérateur a posé avec `systemctl set-property`. Aucune
   * allocation n'est simulée : on abaisse le plafond sous la taille connue
   * du démon, et la panne se produit.
   *
   * Le résultat systemd est `oom-kill`, pas `exit-code` : c'est un
   * mot-clé distinct parce que la cause est distincte, et c'est lui qui
   * dit à l'opérateur de regarder la mémoire plutôt que la configuration.
   */
  private oomKillIfOverMemoryMax(u: LinuxService, rssKib: number): boolean {
    // Lu sur le champ, pas via un accesseur optionnel : `u.getProperty?.()`
    // n'existait pas et l'appel se réduisait silencieusement à `undefined`,
    // donc le contrôle ne s'exécutait jamais.
    const max = parseMemoryMax(u.memoryMax);
    if (max === null || rssKib <= max || u.mainPid === undefined) return false;
    const pid = u.mainPid;
    this.noteMainExited(u.name, {
      signal: 'SIGKILL',
      diagnostic: `Out of memory: Killed process ${pid} (${u.name}) `
        + `total-vm:${rssKib * 3}kB, anon-rss:${rssKib}kB, file-rss:0kB, `
        + 'shmem-rss:0kB, UID:0 pgtables:64kB oom_score_adj:0',
    });
    this.processMgr.kill(pid, 'SIGKILL');
    this.markFailed(u.name, 'oom-kill');
    return true;
  }

  /**
   * Create the files the daemon creates while it runs (§F5.2). Written here
   * and removed in `deactivate` only — never on the exit path — because
   * that IS the panne: a clean stop lets the daemon clean up, a `kill -9`
   * gives it no chance and the files outlive it.
   */
  private writeRuntimeArtifacts(u: LinuxService): void {
    const runtimeDir = runtimeDirectoryFor(u.name);
    if (runtimeDir) this.vfs.mkdirp(runtimeDir, 0o755, 0, 0);
    for (const a of runtimeArtifactsFor(u.name)) {
      const dir = a.path.slice(0, a.path.lastIndexOf('/'));
      if (dir) this.vfs.mkdirp(dir, 0o755, 0, 0);
      // A pid file holds the main pid and a newline; a socket holds
      // nothing readable — what matters about it is that it exists.
      this.vfs.writeFile(a.path, a.kind === 'pidfile' ? `${u.mainPid}\n` : '', 0, 0, 0o022);
    }
  }

  /** Remove them — the cleanup a daemon runs when it is asked to stop. */
  private clearRuntimeArtifacts(u: LinuxService): void {
    for (const a of runtimeArtifactsFor(u.name)) this.vfs.deleteFile(a.path);
  }

  /**
   * systemd's own cleanup, not the daemon's: `RuntimeDirectory=` is
   * removed as soon as the unit leaves the active state, **failure
   * included**, because `RuntimeDirectoryPreserve=` defaults to `no`.
   *
   * This is why two daemons on one machine survive the same `kill -9`
   * differently: sshd writes straight into `/run` and its pid file is
   * still there afterwards, fail2ban writes into a directory systemd owns
   * and nothing of its remains. Skipping this would make every residue
   * look permanent, which is the opposite of what a real box does.
   */
  private clearRuntimeDirectory(u: LinuxService): void {
    const pidFile = u.settings.PIDFile?.at(-1);
    if (pidFile) this.vfs.deleteFile(pidFile);
    const dir = runtimeDirectoryFor(u.name);
    if (dir) this.vfs.rmrf(dir);
  }

  private deactivate(u: LinuxService): OperationResult {
    const prev = u.state;
    u.state = 'deactivating';
    if (unitSuffix(u.name) === 'timer') this.timerScheduler.disarm(u.name);
    if (u.mainPid !== undefined) {
      // SIGTERM: the daemon gets to run its handler, and that is what
      // removes the pid file. A SIGKILL never reaches this path.
      this.releaseWorkers(u);
      this.processMgr.kill(u.mainPid, 'SIGTERM');
      this.clearRuntimeArtifacts(u);
      u.mainPid = undefined;
    }
    this.clearRuntimeDirectory(u);
    if (u.dynamicUser && this.dynamicUsers) {
      this.dynamicUsers.release(u.user || u.name);
    }
    u.state = 'inactive';
    this.emitStateChanged(u.name, prev, 'inactive');
    return { ok: true };
  }

  private computeEnabledState(name: string, unitFile: string | null): EnabledState {
    if (this.isMasked(name)) return 'masked';
    if (name.endsWith('.target')) return 'static';
    if (this.installDirectories().some((dir) => this.vfs.existsNoFollow(`${dir}/${fullUnitName(name)}`))) return 'enabled';
    return unitFile !== null && parseUnitFile(unitFile).installRules !== true ? 'static' : 'disabled';
  }

  private isMasked(name: string): boolean {
    return MASKING_DIRS.some((dir) => this.masksUnit(`${dir}/${fullUnitName(name)}`));
  }

  private linksToTemplate(id: string): boolean {
    return [ETC_UNIT_DIR, ...this.installDirectories()].some((dir) => (this.vfs.listDirectory(dir) ?? []).some((entry) => {
      const link = this.vfs.resolveInode(`${dir}/${entry.name}`, false);
      return link?.type === 'symlink' && link.target.split('/').pop() === id;
    }));
  }

  unitFileState(name: string): EnabledState | null {
    const short = name.replace(/\.service$/, '');
    if (this.isMasked(short)) return 'masked';
    if (this.aliasTarget(short) !== null) return 'alias';
    const source = isTemplateName(short) ? this.fragmentOf(short) : this.sourceOnDisk(short);
    if (source === null) return null;
    const state = this.computeEnabledState(short, source.content);
    return isTemplateName(short) && state !== 'enabled' && this.linksToTemplate(fullUnitName(short)) ? 'indirect' : state;
  }

  unitFilesOnDisk(): Array<{ id: string; state: EnabledState }> {
    const states = new Map<string, EnabledState>();
    for (const dir of UNIT_SEARCH_PATH) {
      for (const { name: id } of this.vfs.listDirectory(dir) ?? []) {
        if (!UNIT_FILE_NAME.test(id) || states.has(id)) continue;
        const state = this.aliasedAt(`${dir}/${id}`) !== null ? 'alias' : this.unitFileState(id);
        if (state !== null) states.set(id, state);
      }
    }
    return [...states].map(([id, state]) => ({ id, state }));
  }

  private scanDir(dir: string): Array<UnitDropIn & { name: string }> {
    if (!this.vfs.exists(dir)) return [];
    const entries = this.vfs.listDirectory(dir) ?? [];
    const out: Array<UnitDropIn & { name: string }> = [];
    for (const entry of entries) {
      if (entry.name === '.' || entry.name === '..') continue;
      if (!UNIT_FILE_NAME.test(entry.name)) continue;
      const path = `${dir}/${entry.name}`;
      if (this.masksUnit(path) || this.aliasedAt(path) !== null) continue;
      const file = this.readUnitFile(path);
      if (file === null) continue;
      const name = entry.name.replace(/\.service$/, '');
      out.push({ name, path, ...file });
    }
    return out;
  }

  /**
   * Lay down the executable each unit's `ExecStart=` names.
   *
   * Nothing put daemon binaries on disk: `/usr/sbin/sshd` simply did not
   * exist, so `rm /usr/sbin/sshd` answered "No such file or directory"
   * and docs/PRD-Pannes.md §F5.10 — the process keeps running, the
   * restart fails — could not even be staged.
   *
   * They are seeded from the units themselves rather than from a second
   * list, so the file that exists is exactly the one the unit will try to
   * exec; a list kept alongside could name a path no unit uses, or miss
   * one a unit does. Called from `daemonReload` for EVERY unit as it is
   * loaded — a unit an operator writes later has an `ExecStart=` too, and
   * seeding only the vendor set at boot made §F5.10's check condemn it.
   */
  private seedUnitBinaries(units: readonly { name: string; execStart: string }[]): void {
    for (const u of units) {
      // A `.timer` or `.socket` has no `ExecStart=` — the default stamped
      // in at load time is a placeholder, not a binary anybody execs.
      if (unitSuffix(u.name) !== 'service') continue;
      const declared = executablePathOf(u.execStart);
      if (!declared) continue;
      // The image ships the real merged-/usr layout, so `/bin/x` and
      // `/usr/bin/x` are one file; writing to the un-normalised spelling
      // would leave the path the unit actually execs still missing.
      const exe = canonicalBinPath(declared);
      if (this.vfs.exists(exe)) continue;
      const dir = exe.slice(0, exe.lastIndexOf('/'));
      if (dir) this.vfs.mkdirp(dir, 0o755, 0, 0);
      this.vfs.writeFile(exe, SHIPPED_STUB_CONTENT, 0, 0, 0o022);
      this.vfs.chmod(exe, 0o755);
    }
  }

  /** Install the vendor unit file set in /lib/systemd/system. */
  private linkUnit(link: string, target: string): void {
    if (this.vfs.existsNoFollow(link)) return;
    this.vfs.mkdirp(link.slice(0, link.lastIndexOf('/')), 0o755, 0, 0);
    this.vfs.createSymlink(link, target, 0, 0);
  }

  private bootstrapDefaultUnits(): void {
    this.vfs.mkdirp(SYSTEM_UNIT_DIR, 0o755, 0, 0);
    this.vfs.mkdirp(ETC_UNIT_DIR, 0o755, 0, 0);
    this.vfs.mkdirp(WANTS_DIR, 0o755, 0, 0);

    const units = [...BASE_UNITS, ...(this.opts.isServer ? SERVER_UNITS : [])];
    for (const u of units) {
      const path = `${SYSTEM_UNIT_DIR}/${u.name}.service`;
      if (!this.vfs.exists(path)) {
        this.vfs.writeFile(path, renderUnitFile(u), 0, 0, 0o022);
      }
      const { installRules, wantedBy, aliases } = parseUnitFile(this.vfs.readFile(path) ?? '');
      if (installRules !== true) continue;
      const wants = u.enabledByDefault ? (wantedBy ?? ['multi-user.target']).map((target) => `${target}.wants/${u.name}.service`) : [];
      const links = [...wants, ...aliases ?? []].map((link) => `${ETC_UNIT_DIR}/${link}`);
      for (const link of links) this.linkUnit(link, path.replace(/^\/usr\/lib\//, '/lib/'));
    }

    for (const [path, content] of Object.entries(DAEMON_DEFAULTS_FILES)) {
      if (!this.vfs.exists(path)) this.vfs.writeFile(path, content, 0, 0, 0o022, true);
    }
    for (const [target, names] of Object.entries(DISTRIBUTION_WANTS)) {
      for (const name of names) this.linkUnit(`${SYSTEM_UNIT_DIR}/${target}.wants/${name}`, `../${name}`);
    }
    for (const [name, content] of Object.entries(DISTRIBUTION_UNIT_FILES)) {
      if (!name.endsWith('.socket') || this.vfs.exists(`${SYSTEM_UNIT_DIR}/${name}`)) continue;
      this.vfs.writeFile(`${SYSTEM_UNIT_DIR}/${name}`, content, 0, 0, 0o022);
    }

    for (const t of DEFAULT_TARGETS) {
      const path = `${SYSTEM_UNIT_DIR}/${t.name}`;
      if (!this.vfs.exists(path)) {
        this.vfs.writeFile(path, renderTargetFile(t), 0, 0, 0o022);
      }
    }

    for (const [name, content] of Object.entries(PERIODIC_UNIT_FILES)) {
      const path = `${SYSTEM_UNIT_DIR}/${name}`;
      if (!this.vfs.exists(path)) this.vfs.writeFile(path, content, 0, 0, 0o022);
    }
    for (const name of INSTALLED_TIMERS) this.linkUnit(`${ETC_UNIT_DIR}/timers.target.wants/${name}`, `/lib/systemd/system/${name}`);
  }

  /** Start every enabled unit — the boot-time multi-user.target job. */
  private isWantedAtBoot(unit: LinuxService, reached: ReadonlySet<string>): boolean {
    const wantedBy = this.installDirectories().filter((dir) => this.vfs.existsNoFollow(`${dir}/${fullUnitName(unit.name)}`))
      .map((dir) => dir.slice(dir.lastIndexOf('/') + 1).replace(/\.(wants|requires)$/, ''));
    return wantedBy.length === 0 || wantedBy.some((target) => !BOOT_TARGETS.has(target) || reached.has(target));
  }

  private isWantedByDistribution(unit: LinuxService, reached: ReadonlySet<string>): boolean {
    return [...reached].some((target) => this.vfs.existsNoFollow(`${SYSTEM_UNIT_DIR}/${target}.wants/${fullUnitName(unit.name)}`));
  }

  private startSocketsOf(u: LinuxService): void {
    for (const name of [...u.requires, ...u.wants]) {
      if (unitSuffix(name) === 'socket' && this.units.get(name)?.state === 'inactive') this.startOne(name);
    }
  }

  private unitsInBootOrder(units: Iterable<LinuxService> = this.units.values()): LinuxService[] {
    const early: LinuxService[] = [];
    const usual: LinuxService[] = [];
    for (const unit of units) (unit.before.includes('sysinit.target') ? early : usual).push(unit);
    return [...early, ...usual];
  }

  private startEnabledServices(): void {
    this.reachTargetsBelowDefault();
    const reached = new Set(this.dependencyGraph().activationClosure(this.defaultTarget()));
    for (const u of this.unitsInBootOrder()) {
      const wanted = u.enabled === 'enabled' ? this.isWantedAtBoot(u, reached) : u.enabled === 'static' && this.isWantedByDistribution(u, reached);
      if (wanted && u.state !== 'active' && !u.name.endsWith('.target')) {
        this.startSocketsOf(u);
        this.startOne(u.name);
      }
    }
    this.activateDefaultTarget();
  }

  private activateDefaultTarget(): void {
    for (const name of this.dependencyGraph().activationClosure(this.defaultTarget())) {
      const u = this.units.get(name);
      if (u && u.name.endsWith('.target') && u.state !== 'active') {
        this.activate(u);
      }
    }
  }

  private reachTargetsBelowDefault(): void {
    const defaultTarget = this.defaultTarget();
    const graph = this.dependencyGraph();
    const ordering = orderUnits([...graph.activationClosure(defaultTarget)].reverse(), graph);
    for (const name of ordering.order) {
      const u = this.units.get(name);
      if (u && name !== defaultTarget && name.endsWith('.target') && u.state !== 'active') this.activate(u);
    }
  }
}

// ─── Unit file rendering and parsing ──────────────────────────────────

/**
 * `MemoryMax=` en kibioctets. `infinity` (le défaut systemd) et une valeur
 * absente rendent null : aucun plafond, donc rien à faire respecter.
 */
export function parseMemoryMax(value: string | undefined): number | null {
  if (!value || value === 'infinity') return null;
  const m = value.trim().match(/^(\d+)([KMG]?)$/);
  if (!m) return null;
  const n = Number(m[1]);
  const mult = m[2] === 'G' ? 1024 * 1024 : m[2] === 'M' ? 1024 : 1;
  return n * mult;
}

/**
 * The executable an `ExecStart=` line runs — its first word, with
 * systemd's own prefix characters (`-` ignore failure, `@` argv[0]
 * override, `+`/`!` privilege modifiers) stripped. A relative or empty
 * first word yields null: there is no file to talk about.
 */
export function executablePathOf(execStart: string | undefined): string | null {
  const first = (execStart ?? '').trim().split(/\s+/)[0] ?? '';
  const path = first.replace(/^[-@+!]+/, '');
  return path.startsWith('/') ? path : null;
}

function renderTargetFile(t: DefaultTarget): string {
  return ['[Unit]', `Description=${t.description}`, ...(t.unitLines ?? []), ''].join('\n');
}

/** Serialize a default unit definition into ini-format unit file content. */
function renderUnitFile(u: DefaultUnit): string {
  const shipped = u.verbatim ?? DISTRIBUTION_UNIT_FILES[`${u.name}.service`];
  if (shipped !== undefined) return shipped;
  const lines: string[] = [];
  lines.push('[Unit]');
  lines.push(`Description=${u.description}`);
  if (u.after && u.after.length) lines.push(`After=${u.after.join(' ')}`);
  lines.push('');
  lines.push('[Service]');
  lines.push(`Type=${u.type}`);
  if (u.remainAfterExit) lines.push('RemainAfterExit=yes');
  lines.push(`ExecStart=${u.execStart}`);
  // Only the units Debian really gives the directive to. systemd is told
  // where the pid lives when it cannot follow the fork itself; a
  // `Type=simple` unit like cron never says, even though cron does write
  // one (see service/RuntimeArtifacts.ts).
  const pidFile = UNIT_PIDFILE_DIRECTIVE[u.name];
  if (pidFile) lines.push(`PIDFile=${pidFile}`);
  // The directive that decides whether this unit's residue survives a
  // `kill -9` — systemd removes the directory the moment the unit stops
  // OR fails (see service/RuntimeArtifacts.ts).
  const runtimeDir = UNIT_RUNTIME_DIRECTORY[u.name];
  if (runtimeDir) lines.push(`RuntimeDirectory=${runtimeDir}`);
  if (u.execReload) lines.push(`ExecReload=${u.execReload}`);
  if (u.user) lines.push(`User=${u.user}`);
  lines.push('Restart=on-failure');
  lines.push('');
  lines.push('[Install]');
  lines.push('WantedBy=multi-user.target');
  lines.push('');
  return lines.join('\n');
}

/** Parsed directives from a unit file (all fields optional). */
interface ParsedUnit {
  description?: string;
  documentation?: string[];
  type?: ServiceType;
  remainAfterExit?: boolean;
  execStart?: string;
  execStop?: string;
  execReload?: string;
  exec: Partial<Record<UnitCommandKind, ExecCommand[]>>;
  settings: Record<string, string[]>;
  user?: string;
  group?: string;
  dynamicUser?: boolean;
  wantedBy?: string[];
  requiredBy?: string[];
  aliases?: string[];
  installRules?: boolean;
  wants?: string[];
  after?: string[];
  before?: string[];
  requires?: string[];
  bindsTo?: string[];
  partOf?: string[];
  conflicts?: string[];
  allowIsolate?: boolean;
  defaultDependencies?: boolean;
  restart?: RestartPolicy;
  restartSec?: number;
  startLimitBurst?: number;
  startLimitIntervalSec?: number;
  logRateLimitIntervalUsec?: number;
  logRateLimitBurst?: number;
  listenStream?: number;
  timer?: TimerSettings;
  conditions?: UnitCondition[];
  asserts?: UnitCondition[];
  activates?: string;
}

/** Minimal ini-style parser for systemd unit files. */
export function parseUnitFile(content: string, expand: (text: string) => string = (text) => text): ParsedUnit {
  const out: ParsedUnit = { exec: {}, settings: {} };
  const listed = (current: string[] | undefined, value: string): string[] => (value.trim() === '' ? [] : [...(current ?? []), ...value.trim().split(/\s+/)]);
  for (const { section, key, value: raw } of assignmentsOf(content)) {
    const val = expand(raw);
    if (section === 'Service') {
      out.settings[key] = raw === '' ? [] : [...(out.settings[key] ?? []), val];
      const kind = COMMAND_KINDS[key];
      if (kind !== undefined) out.exec[kind] = raw === '' ? [] : [...(out.exec[kind] ?? []), ...execCommandsOf(raw, expand)];
    }
    if (section === 'Unit') {
      const gate = /^(Condition|Assert)(\w+)$/.exec(key);
      if (gate?.[1] === 'Condition') out.conditions = assignCondition(out.conditions ?? [], gate[2], val);
      else if (gate?.[1] === 'Assert') out.asserts = assignCondition(out.asserts ?? [], gate[2], val);
      else if (key === 'Description') out.description = val;
      else if (key === 'Documentation') out.documentation = val === '' ? [] : [...(out.documentation ?? []), ...val.split(/\s+/).filter(documentationUrlIsValid)];
      else if (key === 'After') out.after = listed(out.after, val);
      else if (key === 'Before') out.before = listed(out.before, val);
      else if (key === 'Requires') out.requires = listed(out.requires, val);
      else if (key === 'Wants') out.wants = listed(out.wants, val);
      else if (key === 'BindsTo') out.bindsTo = listed(out.bindsTo, val);
      else if (key === 'PartOf') out.partOf = listed(out.partOf, val);
      else if (key === 'Conflicts') out.conflicts = listed(out.conflicts, val);
      else if (key === 'DefaultDependencies') out.defaultDependencies = /^(yes|true|1|on)$/i.test(val);
      else if (key === 'AllowIsolate') out.allowIsolate = /^(yes|true|1|on)$/i.test(val);
      else if (key === 'StartLimitBurst') out.startLimitBurst = parseInt(val, 10);
      else if (key === 'StartLimitIntervalSec') out.startLimitIntervalSec = parseFloat(val);
    } else if (section === 'Service') {
      if (key === 'Type') out.type = val as ServiceType;
      else if (key === 'RemainAfterExit') out.remainAfterExit = /^(yes|true|1|on)$/i.test(val);
      else if (key === 'ExecStart') out.execStart = val === '' ? undefined : val;
      else if (key === 'ExecStop') out.execStop = val === '' ? undefined : val;
      else if (key === 'ExecReload') out.execReload = val === '' ? undefined : val;
      else if (key === 'User') out.user = val;
      else if (key === 'Group') out.group = val;
      else if (key === 'DynamicUser') out.dynamicUser = /^(yes|true|1|on)$/i.test(val);
      else if (key === 'Restart') out.restart = val as RestartPolicy;
      else if (key === 'RestartSec') out.restartSec = parseFloat(val);
      else if (key === 'StartLimitBurst') out.startLimitBurst = parseInt(val, 10);
      else if (key === 'StartLimitIntervalSec') out.startLimitIntervalSec = parseFloat(val);
      else if (key === 'LogRateLimitIntervalSec') {
        const interval = parseSec(val);
        if (interval.ok) out.logRateLimitIntervalUsec = interval.usec;
      }
      else if (key === 'LogRateLimitBurst' && /^\d+$/.test(val)) out.logRateLimitBurst = Number(val);
    } else if (section === 'Socket') {
      out.settings[key] = raw === '' ? [] : [...(out.settings[key] ?? []), val];
      if (key === 'ListenStream' && /^\d+$/.test(val)) out.listenStream = parseInt(val, 10);
      else if (key === 'Service') out.activates = val;
    } else if (section === 'Timer') {
      if (key === 'Unit') out.activates = val;
      else assignTimerSetting(out.timer ??= defaultTimerSettings(), key, val);
    } else if (section === 'Install') {
      if (key === 'RequiredBy') out.requiredBy = listed(out.requiredBy, val);
      else if (key === 'Alias') out.aliases = listed(out.aliases, val);
      if (key === 'WantedBy') out.wantedBy = listed(out.wantedBy, val);
      if (INSTALL_RULE_KEYS.has(key) && val.trim() !== '') out.installRules = true;
    }
  }
  return out;
}

/** Plausible VSZ/RSS (in KiB) for each well-known systemd unit, with
 *  small ±10% jitter so two daemons of the same family don't look like
 *  pixel-perfect clones in `ps aux` / `top`. Falls back to a generic
 *  middleweight daemon footprint. */
function serviceMemoryProfile(name: string): { vsize: number; rss: number } {
  const table: Record<string, [number, number]> = {
    'systemd':              [169000, 13000],
    'systemd-journald':     [55000,  5400],
    'systemd-logind':       [82000,  3900],
    'systemd-resolved':     [98000,  6800],
    'systemd-timesyncd':    [85000,  3000],
    'systemd-networkd':     [89000,  4900],
    'systemd-udevd':        [25000,  4400],
    'sshd':                 [15000,  6200],
    'cron':                 [10000,  2400],
    'atd':                  [8200,   1600],
    'rsyslog':              [223000, 4700],
    'dbus':                 [9500,   3500],
    'dbus-daemon':          [9500,   3500],
    'auditd':               [82000,  4200],
    'apparmor':             [3500,   200],
    'NetworkManager':       [310000, 11000],
    'polkit':               [185000, 8800],
    'polkitd':              [185000, 8800],
    'getty':                [5400,   1700],
    'agetty':               [5400,   1700],
    'snapd':                [820000, 35000],
    'unattended-upgrade':   [126000, 16000],
    'nginx':                [55000,  4900],
    'isc-dhcp-server':      [12000,  1400],
    'isc-dhcp-server6':     [12000,  1400],
    'apache2':              [220000, 12000],
    'mariadbd':             [1180000, 130000],
    'mysqld':               [1180000, 130000],
    'postgres':             [355000, 26000],
    'redis-server':         [62000,  9700],
    'docker':               [1450000, 70000],
    'containerd':           [1450000, 65000],
  };
  const base = table[name] ?? [48000, 4300];
  // Deterministic jitter so a given service name always renders the
  // same numbers across calls (otherwise `ps` and `top` would disagree).
  let seed = 0;
  for (let i = 0; i < name.length; i++) seed = (seed * 31 + name.charCodeAt(i)) >>> 0;
  const jitter = (((seed % 2000) - 1000) / 10000); // ±10 %
  return {
    vsize: Math.max(1024, Math.round(base[0] * (1 + jitter))),
    rss:   Math.max(256,  Math.round(base[1] * (1 + jitter * 0.7))),
  };
}
