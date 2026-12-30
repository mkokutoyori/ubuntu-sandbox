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

import { strerror } from '@/network/core/Errno';
import { LinuxProcess } from './process/LinuxProcess';
import { applyUnitLimits } from './systemd/UnitLimits';
import { applyUnitScheduling, unitScheduling, type SchedulingRefusal } from './systemd/UnitScheduling';
import { INSTALLED_TIMERS, PERIODIC_UNIT_FILES } from './service/TimerUnitFiles';
import { installedVersionIn } from './packages/PackageState';
import type { Signal } from './LinuxProcessManager';
import { simulationNowMs } from '../../core/SystemClock';
import type { VirtualFileSystem } from './VirtualFileSystem';
import { tokenizeCommand, type LinuxProcessManager } from './LinuxProcessManager';
import { inspectedProcess } from './service/InspectedProcesses';
import type { DaemonDescription, WorkerProcess } from './service/DaemonProcesses';
import { installImageInitScripts } from './service/InitScripts';
import { APACHE2_UNIT_FILE, DAEMON_DEFAULTS_FILES, DISTRIBUTION_UNIT_FILES, DISTRIBUTION_UNIT_LINKS, DISTRIBUTION_WANTS, NGINX_UNIT_FILE } from './service/PackagedUnitFiles';
import { POSTGRESQL_UNIT_FILE } from './service/PostgresqlUnitFile';
import type { IEventBus } from '@/events/EventBus';
import type { DomainEvent } from '@/events/types';
import { LinuxService, type UnitCheck } from './service/LinuxService';
import { conditionsHold } from './systemd/conditions/ConditionTests';
import type { ConditionHost } from './systemd/conditions/ConditionHost';
import { conditionsOf, type UnitCondition } from './systemd/conditions/UnitCondition';
import { orderUnits } from './systemd/UnitOrdering';
import { DependencyGraph, fullUnitName, unitName, explainedFailure, jobFailedMessage, unitSuffix, type UnitNode } from './systemd/DependencyGraph';
import { SystemdJobEngine } from './systemd/SystemdJobEngine';
import { PathUnits, pathSettingsOf, type PathSettings, type PathUnitResult, type PathUnitState } from './systemd/PathUnits';
import { pathShapeRefusal, timerShapeRefusal, triggerRefusal } from './systemd/TriggeringUnits';
import { TimerUnits, timerSettingsOf, type TimerSettings, type TimerView } from './systemd/TimerUnits';
import { EXIT_EXEC } from './systemd/ExitStatus';
import { parseSec } from './systemd/SystemdTime';
import { assignmentsOf, discoverDropIns, LOG_ERR, parseBoolean, type Assignment, type ConfigDiagnostic } from './systemd/ConfigFiles';
import { serviceSettings, type ServiceSettings, type SettingSource } from './systemd/ServiceSettings';
import type { RunState, ServiceResult } from './systemd/ServiceRun';
import { startLimitReached, startLimitResult } from './systemd/RestartPolicy';
import type { UnitPrograms } from './systemd/UnitPrograms';
import { ServiceRuns, type UnitTimers } from './systemd/ServiceRuns';
import { expandSpecifiers, type SpecifierHost } from './systemd/UnitSpecifiers';
import { templateOf, unitNameIsValid } from './systemd/UnitName';
import { controlGroupOfUnit } from './systemd/ControlGroups';
import { isTransientFile, TRANSIENT_DIR, UNIT_LOOKUP_PATHS } from './systemd/UnitLookupPaths';
import { inFileOrder, unitFileProblems } from './systemd/UnitFileKeys';
import type { UnitLoadState } from './systemd/properties/UnitProperties';
import { UnitInspector, type InspectedMachine } from './systemd/properties/UnitInspector';
import type { LinkedUnits } from './systemd/properties/UnitRelations';
import { canonicalBinPath } from './service/CriticalFiles';
import {
  runtimeArtifactsFor, runtimeDirectoryFor, UNIT_PIDFILE_DIRECTIVE, UNIT_RUNTIME_DIRECTORY,
} from './service/RuntimeArtifacts';
import type { DynamicUserTable } from './nss/DynamicUserTable';
import type { PortSpec } from '../../core/ports/PortNumber';
import { md5Hex } from '../../../crypto/hash';
import { stampUnitTransition, type UnitTimestamps } from './systemd/UnitTimestamps';
import { documentationUrlIsValid } from './systemd/WebUtil';
import { whenReady, type Eventual } from '@/events/Eventual';
import { remembering } from '@/network/core/Remembered';

import type { EnabledState, ServiceState } from '../os/OSService';
import { DEFAULT_LISTENER } from '@/database/oracle/listener/ListenerConfiguration';
import { INTERFACE_CONFIGURING_UNIT, unitsLeftToTheRestoredDisk } from './systemd/RestoredBoot';
import { listenerUnit } from '@/database/oracle/listener/ListenerUnit';
import { ORACLE_CONFIG } from '@/database/oracle/OracleConfig';
import { renderInstalledUnit } from './service/InstalledUnit';
import { ManagerEnvironment } from './systemd/ManagerEnvironment';
import { GENERATOR_LATE_DIR, SYSV_GENERATOR, SysvGenerator, isGeneratedFile } from './systemd/SysvGenerator';
import { DEFAULT_TARGET_LINK } from './systemd/UnitFileInstaller';
export type { ServiceState };

/** Whether the unit is enabled at boot via Wants symlinks. */
export type { EnabledState };

/** systemd Type= directive: how the supervisor tracks the main process. */
export type ServiceType = 'simple' | 'forking' | 'oneshot' | 'notify' | 'idle' | 'dbus';

/** Restart= directive: when to restart the service automatically. */
export type RestartPolicy = 'no' | 'on-failure' | 'on-success' | 'always' | 'on-abnormal' | 'on-abort' | 'on-watchdog';

export interface UnitInstall {
  readonly wantedBy?: readonly string[];
  readonly requiredBy?: readonly string[];
  readonly aliases?: readonly string[];
}

/** A loaded systemd unit file with parsed directives and runtime state. */
export interface ServiceUnit {
  name: string;
  description: string;
  type: ServiceType;
  remainAfterExit?: boolean;
  execStart: string;
  execStop?: string;
  execReload?: string;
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
  activates?: string;
  fragments?: readonly UnitFileFragment[];
  slice?: string;
  loadSettings?: () => ServiceSettings;
  runState?: RunState;
  ownsAccount?: boolean;
  /** Source file the unit was loaded from. */
  loadedFrom: string;
  // ── Runtime state (mutated by start/stop/etc.) ────────────────
  state: ServiceState;
  enabled: EnabledState;
  mainPid?: number;
  readonly activeSince?: Date;
  timestamps?: UnitTimestamps;
  documentation?: readonly string[];
  sourcePath?: string;
  lastExit?: { code?: number; signal?: string; pid?: number };
  failedReason?: string;
  startLimitHit?: boolean;
  autoRestartPending?: boolean;
  restartEpochs?: number[];
  readinessDelayMs?: number;
  portOverride?: { port: number; source: 'cli' | 'env' | 'config-reload'; cliArg?: string };
}

const SPECIFIER_MARK = '%';

export interface UnitFileFragment {
  readonly path: string;
  readonly content: string;
  readonly mtime: number;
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
  mainExit?: number;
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
const MASKING_DIRS: readonly string[] = [ETC_UNIT_DIR, '/run/systemd/system'];
const BOOT_TARGETS: ReadonlySet<string> = new Set(['multi-user.target', 'graphical.target']);
const UNIT_FILE_NAME = /\.(service|target|socket|timer|path)$/;
const TRANSIENT_UNIT_NAME = /\.(service|target|socket|timer|path|scope)$/;
const INIT_SCOPE = 'init.scope';
const INIT_SCOPE_TEXT = '[Unit]\nDescription=System and Service Manager\nDocumentation=man:systemd(1)\nDefaultDependencies=no\n[Scope]\nSlice=-.slice\n';
const UNIT_SEARCH_PATH = UNIT_LOOKUP_PATHS;
/** multi-user.target.wants — Wants symlinks for the default boot target. */
const WANTS_DIR = '/etc/systemd/system/multi-user.target.wants';
const INSTALL_RULE_KEYS: ReadonlySet<string> = new Set(['WantedBy', 'RequiredBy', 'Alias', 'Also']);
const MASK_TARGET = '/dev/null';

interface DirectoryNames { readonly directory: string; readonly names: ReadonlySet<string> }

export interface VerifiedUnit {
  readonly id: string;
  readonly unit: LinuxService | null;
  readonly state: UnitLoadState;
  readonly messages: readonly string[];
}

const isTemplateName = (name: string): boolean => unitNameIsValid(fullUnitName(name), { template: true });

const settled = (result: Eventual<OperationResult>): OperationResult => (result instanceof Promise ? { ok: true } : result);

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
  { name: 'reboot.target', description: 'System Reboot', unitLines: ['DefaultDependencies=no', 'AllowIsolate=yes'] },
  { name: 'halt.target', description: 'System Halt', unitLines: ['DefaultDependencies=no', 'AllowIsolate=yes'] },
  { name: 'basic.target', description: 'Basic System', unitLines: ['Requires=sysinit.target', 'Wants=sockets.target timers.target paths.target', 'After=sysinit.target sockets.target paths.target'] },
  { name: 'sockets.target', description: 'Socket Units' },
  { name: 'sysinit.target', description: 'System Initialization', unitLines: ['Requires=local-fs.target', 'After=local-fs.target'] },
  { name: 'local-fs.target', description: 'Local File Systems' },
  { name: 'remote-fs.target', description: 'Remote File Systems' },
  { name: 'network-pre.target', description: 'Preparation for Network' },
  { name: 'network.target', description: 'Network', unitLines: ['After=network-pre.target'] },
  { name: 'paths.target', description: 'Path Units' },
  { name: 'timers.target', description: 'Timer Units', unitLines: ['DefaultDependencies=no'] },
];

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
  installedLocally?: boolean;
  verbatim?: string;
}

/** Vendor unit set installed in /lib/systemd/system on every machine. */
const BASE_UNITS: DefaultUnit[] = [
  {
    name: 'rsync',
    description: 'fast remote file copy program daemon',
    type: 'simple',
    execStart: '/usr/bin/rsync --daemon --no-detach',
    enabledByDefault: false,
  },
  {
    name: 'unattended-upgrades',
    description: 'Unattended Upgrades Shutdown',
    type: 'simple',
    execStart: '/usr/share/unattended-upgrades/unattended-upgrade-shutdown --wait-for-signal',
    enabledByDefault: true,
  },
  {
    name: 'lvm2-lvmpolld',
    description: 'LVM2 poll daemon',
    type: 'simple',
    execStart: '/sbin/lvmpolld -t 60 -f',
    enabledByDefault: false,
  },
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
    installedLocally: true,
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
    type: 'simple',
    execStart: '/usr/sbin/cron -f -P $EXTRA_OPTS',
    enabledByDefault: true,
    verbatim: [
      '[Unit]',
      'Description=Regular background program processing daemon',
      'Documentation=man:cron(8)',
      'After=remote-fs.target nss-user-lookup.target',
      '',
      '[Service]',
      'EnvironmentFile=-/etc/default/cron',
      'ExecStart=/usr/sbin/cron -f -P $EXTRA_OPTS',
      'IgnoreSIGPIPE=false',
      'KillMode=process',
      'Restart=on-failure',
      '',
      '[Install]',
      'WantedBy=multi-user.target',
      '',
    ].join('\n'),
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
    name: 'postgresql',
    description: 'PostgreSQL RDBMS',
    type: 'oneshot',
    remainAfterExit: true,
    execStart: '/bin/true',
    enabledByDefault: true,
    verbatim: POSTGRESQL_UNIT_FILE,
  },
  {
    name: 'mysql',
    description: 'MySQL Community Server',
    type: 'notify',
    execStart: '/usr/sbin/mysqld',
    user: 'mysql',
    after: ['network.target'],
    enabledByDefault: true,
  },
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
const BOOT_LISTENER = listenerUnit(ORACLE_CONFIG.SID, DEFAULT_LISTENER, 1521);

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
    name: 'apache-htcacheclean',
    description: 'Disk Cache Cleaning Daemon for Apache HTTP Server',
    type: 'forking',
    execStart: '/usr/bin/htcacheclean -d $HTCACHECLEAN_DAEMON_INTERVAL -p $HTCACHECLEAN_PATH -l $HTCACHECLEAN_SIZE $HTCACHECLEAN_OPTIONS',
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
    installedLocally: true,
  },
  {
    name: 'otelcol',
    description: 'OpenTelemetry Collector',
    type: 'simple',
    execStart: '/usr/bin/otelcol --config=/etc/otelcol/config.yaml',
    user: 'root',
    after: ['network.target'],
    enabledByDefault: false,
    installedLocally: true,
  },
  {
    name: 'envoy',
    description: 'Envoy proxy',
    type: 'simple',
    execStart: '/usr/local/bin/envoy -c /etc/envoy/envoy.yaml',
    user: 'root',
    after: ['network.target'],
    enabledByDefault: false,
    installedLocally: true,
  },
  {
    name: 'prometheus',
    description: 'Prometheus monitoring system and time series database',
    type: 'simple',
    execStart: '/usr/local/bin/prometheus --config.file=/etc/prometheus/prometheus.yml',
    user: 'root',
    after: ['network.target'],
    enabledByDefault: false,
    installedLocally: true,
  },
  {
    name: 'alertmanager',
    description: 'Prometheus Alertmanager',
    type: 'simple',
    execStart: '/usr/local/bin/alertmanager',
    user: 'root',
    after: ['network.target'],
    enabledByDefault: false,
    installedLocally: true,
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
    name: 'oracle-ohasd',
    description: 'Oracle High Availability Services',
    type: 'simple',
    execStart: '/etc/init.d/init.ohasd run',
    enabledByDefault: true,
    installedLocally: true,
  },
  {
    name: BOOT_LISTENER.name,
    description: BOOT_LISTENER.description,
    type: 'simple',
    execStart: BOOT_LISTENER.execStart,
    user: BOOT_LISTENER.user,
    enabledByDefault: true,
    verbatim: renderInstalledUnit(BOOT_LISTENER),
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
  rsync: { processName: 'rsync', sockets: [{ port: 873, protocol: 'tcp' }] },
  mysql: { processName: 'mysqld', sockets: [{ port: 3306, protocol: 'tcp' }] },
  postgresql: { processName: 'postgres', sockets: [{ port: 5432, protocol: 'tcp' }] },
  rpcbind: { processName: 'rpcbind', sockets: [{ port: 111, protocol: 'tcp' }] },
  'nfs-kernel-server': {
    processName: 'nfsd',
    sockets: [{ port: 2049, protocol: 'tcp' }, { port: 20048, protocol: 'tcp' }],
  },
  'oracle-ohasd': { processName: 'init.ohasd', sockets: [] },
  ...(BOOT_LISTENER.listener === undefined ? {} : { [BOOT_LISTENER.name]: BOOT_LISTENER.listener }),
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

export type ServiceLifecycleEvent = 'start' | 'stop' | 'restart' | 'reload';
export type ServiceLifecycleListener = (
  event: ServiceLifecycleEvent,
  serviceName: string,
) => void;


const VENDOR_UNITS: ReadonlySet<string> = new Set([...BASE_UNITS, ...SERVER_UNITS, ...PACKAGED_UNITS].map(({ name }) => name));

const VENDOR_DAEMONS: ReadonlySet<string> = new Set([...BASE_UNITS, ...SERVER_UNITS, ...PACKAGED_UNITS]
  .filter(({ type }) => type !== 'oneshot')
  .map(({ execStart }) => (executablePathOf(execStart) ?? '').split('/').pop() ?? ''));

export function isVendorDaemon(program: string): boolean {
  return VENDOR_DAEMONS.has(program);
}

const UNKNOWN_HOST: SpecifierHost = {
  hostname: () => 'localhost', machineId: () => '', bootId: () => '', kernelRelease: () => '', architecture: () => 'x86-64',
};

const DROPS_PRIVILEGES_TO: Readonly<Record<string, string>> = { chrony: '_chrony', atd: 'daemon', dbus: 'messagebus', named: 'bind' };

function processUserOf(u: { readonly name: string; readonly user: string }): string {
  return DROPS_PRIVILEGES_TO[u.name] ?? (u.user || 'root');
}

const KILL_RECIPIENTS: ReadonlyMap<string, { readonly kind: 'main' | 'control' | 'all'; readonly needsOne: boolean }> = new Map([
  ['main', { kind: 'main', needsOne: false }], ['control', { kind: 'control', needsOne: false }], ['all', { kind: 'all', needsOne: false }],
  ['main-fail', { kind: 'main', needsOne: true }], ['control-fail', { kind: 'control', needsOne: true }], ['all-fail', { kind: 'all', needsOne: true }],
]);

export class LinuxServiceManager {
  private readonly mirroredUnits = new Set<string>();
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
  private runs: ServiceRuns | null = null;
  specifierHost: () => SpecifierHost = () => UNKNOWN_HOST;
  private runsProgram: (path: string) => boolean = () => false;

  private machine: InspectedMachine = this.unattachedMachine();

  setMachine(machine: InspectedMachine): void {
    this.machine = machine;
    this.identifyEarlyProcesses();
    this.timers.restartWaiting();
  }

  private identifyEarlyProcesses(): void {
    for (const u of this.units.values()) {
      for (const pid of [u.mainPid, ...(this.workerProcesses.get(u.name)?.keys() ?? [])]) {
        const process = pid === undefined ? undefined : this.processMgr.get(pid);
        const uid = process === undefined ? null : this.machine.accountId('user', process.user);
        if (process === undefined || uid === null) continue;
        const group = process.pid === u.mainPid ? u.group || process.user : process.user;
        this.processMgr.setCredentials(process.pid, process.user, uid, this.machine.accountId('group', group) ?? process.gid);
      }
    }
  }

  private armTimer(unit: LinuxService): void {
    this.timers.start(unit.name, this.activatedUnit(unit), this.timerSettings(unit));
  }

  private pathSettings(unit: LinuxService): PathSettings {
    return pathSettingsOf(this.inspector().settingsOf(unit));
  }

  private timerSettings(unit: LinuxService): TimerSettings {
    return timerSettingsOf(this.inspector().settingsOf(unit));
  }

  inspector(): UnitInspector { return new UnitInspector(this, this.machine); }

  private unattachedMachine(): InspectedMachine {
    return {
      limits: { memoryBytes: Infinity, tasks: Infinity }, bootUsec: () => 0, quietBoot: true, virtualization: 'none', architecture: '',
      hostname: () => 'localhost', cpuCount: 1, kernelError: () => undefined, accountId: () => null,
      processes: () => this.processMgr.list().map((process) => inspectedProcess(process, process.serviceName ? controlGroupOfUnit(process.serviceName) : '/system.slice')),
    };
  }

  attachPrograms(programs: UnitPrograms, timers: UnitTimers, runsProgram: (path: string) => boolean, host: () => SpecifierHost): void {
    this.runsProgram = runsProgram;
    this.specifierHost = host;
    this.unitTimers = timers;
    this.runs = new ServiceRuns(programs, timers, {
      now: () => this.nowMs(),
      enter: (u, state) => {
        const from = u.state;
        u.state = state;
        this.emitStateChanged(u.name, from, state);
      },
      settled: (u, done, result) => this.startSettled(u, done, result),
      over: (u, result, stopped) => this.runOver(u, result, stopped),
      journal: (u, message, priority) => this.journalUnitMessage(u.name, message, priority),
      startAgain: (u) => {
        this.emitLifecycle('stop', u.name, true);
        u.state = 'inactive';
        if (this.start(u.name).ok) this.emitLifecycle('restart', u.name);
      },
      gone: (u) => this.collectTransient(u.name),
    });
    for (const unit of this.units.values()) this.refreshMainCommand(unit);
  }

  private journalUnitMessage(name: string, message: string, priority: 'info' | 'notice' | 'warning'): void {
    this.announce({ topic: 'linux.service.message', payload: { deviceId: this.deviceId, name, message, priority } });
  }

  mirrorUnit(name: string): void {
    this.mirroredUnits.add(name);
  }

  private isModelled(name: string): boolean {
    return VENDOR_UNITS.has(name) || this.mirroredUnits.has(name);
  }

  runsForReal(u: LinuxService): boolean {
    if (this.runs === null || unitSuffix(u.name) !== 'service' || this.isModelled(u.name) || this.listenerSpecFor(u.name) !== undefined) return false;
    if (this.runs.has(u.name)) return true;
    const commands = Object.values(u.settings?.commands ?? {}).flat();
    return commands.length > 0 && u.settings?.refusal === null && commands.every(({ path }) => this.runsProgram(path));
  }

  commOf(pid: number): string {
    return this.processMgr.get(pid)?.comm ?? '';
  }

  controlGroupOf(name: string): string {
    return controlGroupOfUnit(name, this.units.get(name)?.slice);
  }

  invocationIdOf(u: ServiceUnit): string {
    return this.serviceEnviron(u.name).INVOCATION_ID;
  }

  readonly environment = new ManagerEnvironment();

  managerEnvironment(): Readonly<Record<string, string>> {
    return this.environment.entries();
  }

  private serviceEnviron(unitName: string): Readonly<Record<string, string>> {
    return { ...this.managerEnvironment(), INVOCATION_ID: md5Hex(unitName) };
  }

  unitPath(name: string): string | null {
    const short = unitName(name);
    return (this.unitFileOnDisk(short) ?? this.unitFileOnDisk(templateOf(short) ?? ''))?.path ?? null;
  }

  private aliasTarget(name: string): string | null {
    for (const dir of UNIT_SEARCH_PATH) {
      const target = this.aliasedAt(`${dir}/${fullUnitName(name)}`);
      if (target !== null) return target;
    }
    return null;
  }

  canonicalName(reference: string): string {
    const name = unitName(reference);
    return this.units.has(name) ? name : this.aliasTarget(name) ?? name;
  }

  aliasesOf(name: string): string[] {
    const links = UNIT_SEARCH_PATH.flatMap((dir) => (this.vfs.listDirectory(dir) ?? []).filter((entry) => this.aliasedAt(`${dir}/${entry.name}`) === name));
    return [...new Set(links.map((entry) => entry.name))];
  }

  private aliasedAt(path: string): string | null {
    const link = this.vfs.resolveInode(path, false);
    if (link?.type !== 'symlink' || link.target === MASK_TARGET) return null;
    const id = path.split('/').pop()!;
    const target = link.target.split('/').pop()!;
    return target === id || templateOf(id.replace(/\.service$/, '')) !== null ? null : target.replace(/\.service$/, '');
  }

  private readonly jobs = { installed: 0, failed: 0 };

  jobCounts(): { readonly installed: number; readonly failed: number } {
    return this.jobs;
  }

  fragmentsOnDisk(u: LinuxService): readonly UnitFileFragment[] {
    return this.unitFragments(u.name, u.loadedFrom);
  }

  expandIn(unit: string, text: string): string | null {
    return expandSpecifiers(text, fullUnitName(unit), this.specifierHost());
  }

  triggeredUnit(u: LinuxService): string | null {
    const suffix = unitSuffix(u.name);
    return ['socket', 'timer', 'path'].includes(suffix) ? fullUnitName(this.canonicalName(this.activatedUnit(u))) : null;
  }

  linkedUnits(): (unit: LinuxService) => LinkedUnits {
    const searched = this.directoriesWithNames(UNIT_SEARCH_PATH);
    const linked = (unit: LinuxService, kind: string): string[] => [...new Set(this.namesUnder(searched, `${fullUnitName(unit.name)}.${kind}`).filter((name) => UNIT_FILE_NAME.test(name)))];
    return (unit) => ({ wants: linked(unit, 'wants'), requires: linked(unit, 'requires') });
  }

  private directoriesWithNames(directories: readonly string[]): readonly DirectoryNames[] {
    return directories.map((directory) => ({ directory, names: this.namesIn(directory) }));
  }

  private namesUnder(searched: readonly DirectoryNames[], subdirectory: string): string[] {
    return searched.flatMap(({ directory, names }) => (names.has(subdirectory) ? [...this.namesIn(`${directory}/${subdirectory}`)] : []));
  }

  writeControlDropIn(u: LinuxService, path: string, content: string): void {
    this.vfs.mkdirp(path.slice(0, path.lastIndexOf('/')), 0o755, 0, 0);
    this.vfs.writeFile(path, content, 0, 0, 0o022);
    this.loadUnit(u.name, this.readUnitFile(u.loadedFrom) ?? { path: u.loadedFrom, content: '', mtime: 0 });
    const reloaded = this.units.get(u.name);
    if (reloaded !== undefined) this.oomKillIfOverMemoryMax(reloaded);
  }

  private startSettled(u: LinuxService, done: boolean, result: ServiceResult): void {
    if (done) {
      this.emitLifecycle('start', u.name);
      return;
    }
    u.failedReason = result;
    this.announce({ topic: 'linux.service.failed', payload: { deviceId: this.deviceId, name: u.name, reason: result, resultJournaled: true, startJobFailed: true } });
  }

  private runOver(u: LinuxService, result: ServiceResult, stopped: boolean): void {
    this.clearRuntimeDirectory(u);
    if (u.dynamicUser) this.dynamicUsers?.release(u.user || u.name);
    if (stopped) {
      this.emitLifecycle('stop', u.name, true);
      return;
    }
    if (u.state !== 'failed') {
      this.announce({ topic: 'linux.service.finished', payload: { deviceId: this.deviceId, name: u.name } });
      return;
    }
    const alreadyReported = u.failedReason === result;
    u.failedReason = result;
    if (!alreadyReported) this.announce({ topic: 'linux.service.failed', payload: { deviceId: this.deviceId, name: u.name, reason: result, resultJournaled: true } });
  }

  private reportSettings(u: LinuxService): void {
    for (const { message, priority } of this.unitFileMessages(u)) this.reportUnitFile(u, message, priority);
  }

  private unitFileMessages(u: LinuxService): ConfigDiagnostic[] {
    const ownPrograms = unitSuffix(u.name) === 'service' && this.runs !== null && !this.isModelled(u.name);
    const problems = inFileOrder([...u.settingProblems, ...(ownPrograms ? u.settings?.problems ?? [] : [])], u.fragments);
    const refusal = this.shapeRefusal(u);
    return refusal === null ? problems : [...problems, { priority: LOG_ERR, file: '', line: 0, message: `${fullUnitName(u.name)}: ${refusal}` }];
  }

  loadForVerification(id: string, directories: readonly string[]): VerifiedUnit {
    const searched = [...new Set([...directories, ...UNIT_SEARCH_PATH])];
    const name = unitName(id);
    const absent = { id: fullUnitName(name), unit: null, messages: [] };
    for (const candidate of [name, templateOf(name)]) {
      if (candidate === null) continue;
      for (const directory of searched) {
        const path = `${directory}/${fullUnitName(candidate)}`;
        if (this.masksUnit(path)) return { ...absent, state: 'masked' };
        const file = this.readUnitFile(path);
        if (file === null) continue;
        const unit = this.readUnit(name, file, undefined, searched);
        return { id: absent.id, unit, messages: this.unitFileMessages(unit).map(({ message }) => message), state: this.hasBadSetting(unit) ? 'bad-setting' : 'loaded' };
      }
    }
    return { ...absent, state: 'not-found' };
  }

  private reportUnitFile(u: LinuxService, text: string, priority = LOG_ERR): void {
    this.announce({ topic: 'linux.service.unit-file-problem', payload: { deviceId: this.deviceId, name: u.name, text, priority } });
  }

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
  private announcedBeforeTheBus: DomainEvent[] = [];

  constructor(
    readonly vfs: VirtualFileSystem,
    private readonly processMgr: LinuxProcessManager,
    private readonly opts: ServiceManagerOptions,
    private readonly dynamicUsers?: DynamicUserTable,
  ) {
    this.bootstrapDefaultUnits();
    this.daemonReload();
    const awaited = unitsLeftToTheRestoredDisk();
    if (awaited === null) this.startEnabledServices();
    else this.awaitTheRestoredDisk(awaited);
  }

  private unitsAwaitingBoot: Set<string> | null = null;

  private awaitTheRestoredDisk(awaited: ReadonlySet<string>): void {
    this.startInOrder([...this.units.values()].filter(({ name }) => awaited.has(name) && this.startsBeforeTheDisk(name)));
    for (const unit of this.units.values()) {
      if (awaited.has(unit.name) && unitSuffix(unit.name) === 'timer') this.timers.touchFirstStamp(unit.name, this.timerSettings(unit));
    }
    this.unitsAwaitingBoot = new Set(awaited);
  }

  private startsBeforeTheDisk(name: string): boolean {
    if (name === INTERFACE_CONFIGURING_UNIT) return true;
    const unit = unitSuffix(name) === 'socket' ? this.units.get(name) : undefined;
    return unit !== undefined && this.triggeredUnit(unit) === fullUnitName(INTERFACE_CONFIGURING_UNIT);
  }

  runsOnceBooted(name: string): boolean {
    return this.unitsAwaitingBoot?.has(name) ?? this.isActive(name);
  }

  runningUnits(): string[] {
    return [...this.units.values()].filter((unit) => this.isUp(unit)).map(({ name }) => name);
  }

  private isUp(u: LinuxService): boolean {
    return u.state === 'active' || (u.state === 'activating' && u.enabled === 'enabled');
  }

  /**
   * Attach the owning device's bus so service transitions become
   * observable by supervisors / UI / telemetry (Dependency Inversion).
   */
  attachBus(bus: IEventBus, deviceId: string): void {
    this.bus = bus;
    this.deviceId = deviceId;
  }

  private announce(event: DomainEvent): void {
    if (this.bus === null) this.announcedBeforeTheBus.push(event);
    else this.bus.publish(event);
  }

  takeFirstBootEvents(): readonly DomainEvent[] {
    const events = this.announcedBeforeTheBus.map((event) => ({ ...event, payload: { ...event.payload, deviceId: this.deviceId } }) as unknown as DomainEvent);
    this.announcedBeforeTheBus = [];
    return events;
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

  private emitLifecycle(event: ServiceLifecycleEvent, name: string, resultJournaled = false): void {
    if (event === 'restart' && this.unitNamed(name)?.conditionCheck?.holds === false) return;
    for (const l of this.listeners) l(event, name);
    const u = this.unitNamed(name);
    this.announce({
      topic: LinuxServiceManager.LIFECYCLE_TOPIC[event],
      payload: {
        deviceId: this.deviceId,
        name,
        state: u?.state ?? 'inactive',
        mainPid: u?.mainPid,
        type: u?.type ?? 'simple',
        ...(resultJournaled ? { resultJournaled } : {}),
      },
    });
  }

  private controlCommandVerdict(name: string, job: 'start' | 'reload', verdict: OperationResult): OperationResult {
    if (verdict.ok || verdict.controlExit === undefined) return verdict;
    this.announce({
      topic: 'linux.service.control-exited',
      payload: { deviceId: this.deviceId, name, job, ...verdict.controlExit },
    });
    return { ok: false, verbatim: true, error: jobFailedMessage(name, job === 'reload' ? undefined : 'exit-code') };
  }

  private emitJob(topic: 'linux.service.starting' | 'linux.service.stopping' | 'linux.service.reloading', name: string): void {
    this.jobs.installed++;
    this.announce({ topic, payload: { deviceId: this.deviceId, name } });
  }

  private emitEnablement(
    topic: 'linux.service.enabled' | 'linux.service.disabled'
      | 'linux.service.masked' | 'linux.service.unmasked',
    name: string,
    enabled: EnabledState,
  ): void {
    this.announce({ topic, payload: { deviceId: this.deviceId, name, enabled } });
  }

  private emitStateChanged(name: string, from: ServiceState, to: ServiceState): void {
    if (from === to) return;
    const unit = this.unitNamed(name);
    if (unit) stampUnitTransition(unit.timestamps, from, to, this.nowUsec(), this.journalMark(), this.unitsLeavingInactive.has(name));
    this.announce({
      topic: 'linux.service.state-changed',
      payload: { deviceId: this.deviceId, name, from, to },
    });
    this.timers.unitChanged(name);
    this.paths.unitChanged(name);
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
    const refusal = this.maskRefusal(unit.unit);
    if (refusal !== null) return refusal;
    return settled(this.startJob(unit.unit.name, false));
  }

  private startJob(name: string, patient: boolean): Eventual<OperationResult> {
    return whenReady(this.jobEngine(patient).start(name), (outcome) => {
      if (!outcome.ok) this.jobs.failed++;
      return outcome;
    });
  }

  patiently(verb: 'start' | 'stop' | 'restart' | 'reload', name: string): Eventual<OperationResult> {
    const unit = this.requireUnit(name);
    if (!unit.ok) return unit;
    const refused = verb === 'stop' ? null : this.maskRefusal(unit.unit);
    if (refused !== null) return refused;
    const id = unit.unit.name;
    if (verb === 'reload') return this.reloadUnit(unit.unit, true);
    if (verb === 'start') return this.startJob(id, true);
    const stopped = this.jobEngine(true).stop(id);
    return verb === 'stop' ? stopped : whenReady(stopped, () => whenReady(this.startJob(id, true), (started) => {
      if (started.ok) this.emitLifecycle('restart', id);
      return started;
    }));
  }

  private maskRefusal(u: LinuxService): OperationResult | null {
    return u.enabled === 'masked' ? { ok: false, error: `Unit ${fullUnitName(u.name)} is masked.` } : null;
  }

  private jobEngine(patient = false): SystemdJobEngine {
    const awaited = this.unitsAwaitingBoot;
    const activate = (n: string): Eventual<OperationResult> => this.startOne(n, patient);
    const startAtBoot = (n: string): Eventual<OperationResult> => {
      awaited?.add(n);
      return this.startsBeforeTheDisk(n) ? activate(n) : { ok: true };
    };
    return new SystemdJobEngine({
      graph: () => this.dependencyGraph(),
      isActive: (n) => this.runsOnceBooted(n),
      exists: (n) => this.units.has(n),
      isMasked: (n) => this.units.get(n)?.enabled === 'masked',
      activate: awaited === null ? activate : startAtBoot,
      deactivate: (n) => whenReady(this.stopOne(n, patient), (outcome) => {
        awaited?.delete(n);
        if (unitSuffix(n) !== 'service') this.collectTransient(n);
        return outcome;
      }),
    });
  }

  dependencyGraph(): DependencyGraph {
    const searched = this.directoriesWithNames([ETC_UNIT_DIR, SYSTEM_UNIT_DIR]);
    return new DependencyGraph(this.list().map((u) => this.graphNode(u, searched)));
  }

  private namesIn(directory: string): ReadonlySet<string> {
    return new Set((this.vfs.listDirectory(directory) ?? []).map(({ name }) => name));
  }

  private graphNode(u: LinuxService, searched: readonly DirectoryNames[]): UnitNode {
    const entries = this.namesUnder(searched, `${fullUnitName(u.name)}.wants`);
    const ordersItsWants = u.name.endsWith('.target');
    if (entries.length === 0 && !ordersItsWants) return u;
    const linked = entries.map((name) => name.replace(/\.service$/, '')).filter((name) => this.units.has(name));
    const wants = [...new Set([...u.wants, ...linked])];
    return {
      name: u.name,
      requires: u.requires,
      wants,
      bindsTo: u.bindsTo,
      partOf: u.partOf,
      conflicts: u.conflicts,
      after: ordersItsWants ? [...new Set([...u.after, ...u.requires, ...wants, ...u.bindsTo])] : u.after,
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

  nowUsec(): number { return Math.floor(this.nowMs() * 1000); }

  installedPackageVersion(name: string): string | undefined {
    return installedVersionIn(this.vfs, name);
  }

  rearmTimers(cause: 'clock' | 'timezone' = 'clock'): void {
    this.timers.clockChanged(cause);
  }

  private unitTimers: UnitTimers | null = null;

  private readonly timers = new TimerUnits({
    nowUsec: () => this.nowUsec(),
    zone: () => this.zoneName(),
    bootUsec: () => this.machine.bootUsec(),
    machineId: () => this.specifierHost().machineId(),
    bootId: () => this.specifierHost().bootId(),
    triggered: (name) => {
      const unit = this.unitNamed(name);
      return unit === undefined ? null : { inactive: unit.state === 'inactive' || unit.state === 'failed', ...unit.timestamps };
    },
    start: (name) => { this.start(name); },
    entered: (name, state) => this.timerEntered(name, state),
    stampUsec: (path) => {
      const mtime = this.vfs.resolveInode(path)?.mtime;
      return mtime === undefined ? null : mtime * 1000;
    },
    touchStamp: (path) => {
      this.vfs.mkdirp(path.slice(0, path.lastIndexOf('/')), 0o755, 0, 0);
      if (!this.vfs.exists(path)) this.vfs.writeFile(path, '', 0, 0, 0o022);
      this.vfs.setTimes(path, { atime: this.nowMs(), mtime: this.nowMs() });
    },
    wakeIn: (usec, wake) => this.unitTimers?.wakeIn(usec / 1000, wake) ?? (() => undefined),
  });

  private readonly paths = new PathUnits({
    exists: (path) => this.vfs.exists(path),
    globExists: (pattern) => this.vfs.globExpand(pattern, '/').some((path) => this.vfs.exists(path)),
    isEmptyDirectory: (path) => this.vfs.getType(path) === 'directory' && (this.vfs.listDirectory(path) ?? []).every(({ name }) => name.startsWith('.')),
    inodeOf: (path) => this.vfs.resolveInode(path)?.id ?? null,
    makeDirectory: (path, mode) => (this.vfs.mkdirp(path, mode, 0, 0) ? null : 'No space left on device'),
    warn: (name, message) => this.journalUnitMessage(name, message, 'warning'),
    triggered: (name) => {
      const unit = this.unitNamed(name);
      return unit === undefined ? null : { inactive: unit.state === 'inactive' || unit.state === 'failed', startLimitHit: unit.startLimitHit === true || unit.startRateLimited === true };
    },
    start: (name) => this.startFromPath(name),
    entered: (name, state) => this.pathEntered(name, state),
    died: (name, result) => this.pathDied(name, result),
    observe: (listener) => this.vfs.onChange(listener),
    wakeIn: (usec, wake) => this.unitTimers?.wakeIn(usec / 1000, wake) ?? (() => undefined),
  });

  private startFromPath(name: string): void {
    const unit = this.unitNamed(name);
    if (unit !== undefined && !this.runsForReal(unit) && startLimitReached(unit, this.nowMs())) this.hitStartLimit(name, startLimitResult(unit));
    else this.start(name);
  }

  private pathEntered(name: string, state: PathUnitState): void {
    const unit = this.unitNamed(name);
    if (unit !== undefined) unit.pathState = state;
  }

  private pathDied(name: string, result: PathUnitResult): void {
    const unit = this.unitNamed(name);
    if (unit === undefined) return;
    unit.pathState = undefined;
    this.markFailed(name, result);
  }

  private timerEntered(name: string, state: 'running' | 'waiting' | 'elapsed' | 'dead'): void {
    const unit = this.unitNamed(name);
    if (unit === undefined) return;
    unit.timerState = state === 'dead' ? undefined : state;
    if (state !== 'dead') return;
    const from = unit.state;
    unit.state = 'inactive';
    this.emitStateChanged(name, from, 'inactive');
    this.collectTransient(name);
  }

  hasArmedTimers(): boolean {
    return this.timers.armedCount > 0;
  }

  programsOfArmedTimers(): string[] {
    return this.timers.activatedUnits()
      .flatMap((unit) => Object.values(this.status(unit)?.settings?.commands ?? {}).flat())
      .map(({ argv }) => argv.join(' '));
  }

  timerTick(): void {
    this.timers.dispatch();
  }

  timerView(name: string): TimerView | null {
    return this.timers.view(name);
  }

  activationPortOf(name: string): number | undefined {
    const unit = this.units.get(name);
    return unit?.state === 'active' ? unit.listenStream : undefined;
  }

  triggerSocket(name: string): OperationResult {
    const unit = this.unitNamed(name);
    if (!unit || unit.state !== 'active') {
      return { ok: false, error: `Socket unit ${fullUnitName(name)} is not listening.` };
    }
    return this.start(this.activatedUnit(unit));
  }

  private activatedUnit(u: LinuxService): string {
    const raw = u.activates ?? u.name.replace(/\.(socket|timer|path)$/, '');
    return raw.replace(/\.service$/, '');
  }

  private startOne(name: string, patient = false): Eventual<OperationResult> {
    const unit = this.requireUnit(name);
    if (!unit.ok) return unit;
    const u = unit.unit;
    if (u.state === 'active') return { ok: true };
    const declined = this.declinedByConditions(u);
    if (declined !== null) return declined;
    if (u.startLimitHit) {
      u.startLimitHit = startLimitReached(u, this.nowMs());
      if (u.startLimitHit) {
        const result = startLimitResult(u);
        this.hitStartLimit(name, result);
        return { ok: false, verbatim: true, error: jobFailedMessage(u.name, explainedFailure(result)) };
      }
    }
    stampUnitTransition(u.timestamps, u.state, 'activating', this.nowUsec(), this.journalMark());
    this.unitsLeavingInactive.add(u.name);
    const left = <T>(result: T): T => { this.unitsLeavingInactive.delete(u.name); return result; };
    return whenReady(this.runStartJob(u, patient), left);
  }

  private declinedByConditions(u: LinuxService): OperationResult | null {
    if (u.state === 'activating' || u.enabled === 'masked' || this.hasBadSetting(u)) return null;
    const { conditions, asserts } = u.conditions;
    const check = (list: readonly UnitCondition[]): UnitCheck => ({ holds: list.length === 0 || this.testConditions(u, list), usec: this.nowUsec() });
    u.conditionCheck = check(conditions);
    if (!u.conditionCheck.holds) return this.decline(u, 'condition', { ok: true });
    u.assertCheck = check(asserts);
    if (u.assertCheck.holds) return null;
    return this.decline(u, 'assert', { ok: false, verbatim: true, error: `Assertion failed on job for ${fullUnitName(u.name)}.` });
  }

  private testConditions(u: LinuxService, list: readonly UnitCondition[]): boolean {
    return this.conditionHost === null || conditionsHold(list, this.conditionHost(), (level, message) => { if (level === 'warning') this.journalUnitMessage(u.name, message, 'warning'); });
  }

  startedEarlier(byMs: number): void {
    for (const unit of this.units.values()) unit.startedEarlier(byMs * 1000);
    this.timers.bootedEarlier();
  }

  retestDeclinedUnits(): void {
    for (const u of this.units.values()) if (u.conditionCheck?.holds === false) this.testConditions(u, u.conditions.conditions);
  }

  private withdrawUnitsTheConditionsDecline(): void {
    for (const u of this.units.values()) {
      const { conditions } = u.conditions;
      if (u.state !== 'active' || conditions.length === 0 || this.testConditions(u, conditions)) continue;
      this.deactivate(u);
      for (const stamp of Object.keys(u.timestamps) as (keyof UnitTimestamps)[]) delete u.timestamps[stamp];
      u.conditionCheck = { holds: false, usec: this.nowUsec() };
      const concerns = ({ payload }: DomainEvent): boolean => (payload as { readonly name?: string }).name === u.name;
      const place = this.announcedBeforeTheBus.findIndex(concerns);
      const later = place < 0 ? [] : this.announcedBeforeTheBus.splice(place).filter((event) => !concerns(event));
      this.decline(u, 'condition', { ok: true });
      this.announcedBeforeTheBus.push(...later);
    }
  }

  private decline(u: LinuxService, unmet: 'condition' | 'assert', outcome: OperationResult): OperationResult {
    this.announce({ topic: 'linux.service.start-declined', payload: { deviceId: this.deviceId, name: u.name, unmet } });
    return outcome;
  }

  private conditionHost: (() => ConditionHost) | null = null;

  setConditionHost(host: () => ConditionHost): void {
    const firstBootIsSettled = this.conditionHost !== null;
    this.conditionHost = host;
    if (!firstBootIsSettled) this.withdrawUnitsTheConditionsDecline();
  }

  hasBadSetting(u: LinuxService): boolean {
    return this.shapeRefusal(u) !== null;
  }

  private shapeRefusal(u: LinuxService): string | null {
    const suffix = unitSuffix(u.name);
    if (suffix === 'timer') return timerShapeRefusal(this.timerSettings(u));
    if (suffix === 'path') return pathShapeRefusal(this.pathSettings(u));
    if (suffix !== 'service' || this.runs === null || this.isModelled(u.name)) return null;
    return u.settings?.refusal ?? null;
  }

  private refuseTrigger(u: LinuxService): OperationResult | null {
    if (unitSuffix(u.name) === 'service') return null;
    const triggered = this.activatedUnit(u);
    const refusal = triggerRefusal(u.name, { name: triggered, state: this.unitNamed(triggered)?.state ?? null });
    if (refusal === null) return null;
    this.reportUnitFile(u, `${fullUnitName(u.name)}: ${refusal}`);
    this.announce({ topic: 'linux.service.failed', payload: { deviceId: this.deviceId, name: u.name, reason: 'resources', resultJournaled: true, startJobFailed: true } });
    return { ok: false, verbatim: true, error: jobFailedMessage(u.name) };
  }

  private runStartJob(u: LinuxService, patient: boolean): Eventual<OperationResult> {
    const unitName = fullUnitName(u.name);
    if (unitNameIsValid(unitName, { template: true })) {
      return { ok: false, error: `Unit name ${unitName} is missing the instance name.\nSee system logs and 'systemctl status ${unitName}' for details.` };
    }
    if (unitSuffix(u.name) === 'service' && !SERVICE_TYPES_ACTIVE_ONCE_FORKED.has(u.type)) this.emitJob('linux.service.starting', u.name);
    if (this.hasBadSetting(u)) {
      return { ok: false, error: `Unit ${fullUnitName(u.name)} has a bad unit file setting.\nSee system logs and 'systemctl status ${fullUnitName(u.name)}' for details.` };
    }
    const refused = this.refuseTrigger(u);
    if (refused !== null) return refused;
    if (this.runs !== null && this.runsForReal(u)) {
      const { condition = [], startPre = [], startPost = [] } = u.settings?.commands ?? {};
      if (SERVICE_TYPES_ACTIVE_ONCE_FORKED.has(u.type) && condition.length + startPre.length + startPost.length > 0) this.emitJob('linux.service.starting', u.name);
      if (u.dynamicUser) this.dynamicUsers?.allocate(u.user || u.name);
      return whenReady(this.runs.start(u, patient), ({ ok, result }): OperationResult => {
        if (ok) this.oomKillIfOverMemoryMax(u);
        return ok ? { ok } : { ok, verbatim: true, error: jobFailedMessage(u.name, explainedFailure(result)) };
      });
    }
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
      if (!verdict.ok && verdict.mainExit !== undefined) return this.exitRightAfterFork(u, verdict.mainExit);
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

  private exitRightAfterFork(u: LinuxService, code: number): OperationResult {
    const started = this.activate(u);
    if (!started.ok) return started;
    this.emitLifecycle('start', u.name);
    this.noteMainExited(u.name, { code });
    this.markFailed(u.name, 'exit-code');
    return { ok: true };
  }

  private announceStarted(u: LinuxService): OperationResult {
    const forkedIsEnough = SERVICE_TYPES_ACTIVE_ONCE_FORKED.has(u.type);
    if (!forkedIsEnough && this.oomKillIfOverMemoryMax(u)) {
      this.announce({ topic: 'linux.service.failed', payload: { deviceId: this.deviceId, name: u.name, reason: 'oom-kill', resultJournaled: true } });
      return { ok: false, verbatim: true, error: jobFailedMessage(u.name) };
    }
    this.emitLifecycle('start', u.name);
    if (forkedIsEnough) this.oomKillIfOverMemoryMax(u);
    return { ok: true };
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
    return this.unitNamed(name)?.portOverride;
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

  processesOf(name: string): LinuxProcess[] {
    if (this.runs?.has(name) !== true) return this.processMgr.list({ serviceName: name });
    return this.runs.members(name).map((pid) => this.processMgr.get(pid)).filter((process) => process !== undefined);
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
    const profile = serviceMemoryProfile(u.name);
    const child = this.processMgr.spawn({
      command: worker.command ?? main.command, comm: worker.comm ?? main.comm, exe: main.exe,
      user: worker.user, uid: this.machine.accountId('user', worker.user) ?? main.uid, gid: this.machine.accountId('group', worker.user) ?? main.gid,
      ppid: main.pid, serviceName: u.name, vsize: profile.vsize, rss: profile.rss, threads: worker.threads,
    });
    if (worker.title !== undefined) this.processMgr.setTitle(child.pid, worker.title, tokenizeCommand(this.daemonProcesses.get(u.name)?.(this.startCommandLine(u)).command ?? ''));
    const workers = this.workerProcesses.get(u.name) ?? new Map<number, WorkerProcess>();
    workers.set(child.pid, worker);
    this.workerProcesses.set(u.name, workers);
  }

  private runLaunchers(u: LinuxService): void {
    const launchers = [['ExecStartPre', 'startPre'], ...(u.type === 'forking' ? [['ExecStart', 'start']] as const : [])] as const;
    u.finishedCommands = launchers.flatMap(([key, phase]) => (u.settings?.commands[phase] ?? []).map(({ argv }) => {
      const command = argv.join(' ');
      const startUsec = this.nowUsec();
      const { pid } = this.processMgr.spawn({ command, user: u.user, uid: this.machine.accountId('user', u.user) ?? 0, gid: this.machine.accountId('group', u.group) ?? 0, serviceName: u.name });
      this.processMgr.exit(pid, 0);
      return { key, argv: command, pid, startUsec, exitUsec: startUsec, code: 0 };
    }));
  }

  private accountIsUsable(name: string): boolean {
    return this.runs === null || this.machine.accountId('user', name) !== null;
  }

  private startCommandLine(u: LinuxService): string {
    return this.runs?.startCommandLine(u) ?? u.execStart;
  }

  private refreshMainCommand(u: LinuxService): void {
    if (u.mainPid === undefined || this.runs === null) return;
    const daemon = this.daemonProcesses.get(u.name)?.(this.startCommandLine(u));
    if (daemon?.title !== undefined) this.processMgr.setTitle(u.mainPid, daemon.title, tokenizeCommand(daemon.command));
    else if (this.listenerSpecFor(u.name)?.daemonCommand === undefined) this.processMgr.setCommand(u.mainPid, daemon?.command ?? this.startCommandLine(u), daemon?.comm);
  }

  private spawnMain(u: LinuxService): OperationResult | null {
    const intended = processUserOf(u);
    const user = intended !== u.user && !this.accountIsUsable(intended) ? u.user || 'root' : intended;
    const daemon = this.daemonProcesses.get(u.name)?.(this.startCommandLine(u));
    if (daemon !== undefined) this.runLaunchers(u);
    const dynamic = u.dynamicUser ? this.dynamicUsers?.allocate(user) : undefined;
    const fallback = user === 'root' ? 0 : 1;
    const command = (daemon?.command ?? this.listenerSpecFor(u.name)?.daemonCommand ?? this.startCommandLine(u)).replace(/\s*\$[A-Z_]+/g, '');
    const overriding = u.portOverride?.cliArg ? ` ${u.portOverride.cliArg}` : '';
    const profile = serviceMemoryProfile(u.name);
    const main = this.processMgr.spawn({
      command: `${command}${overriding}`,
      comm: daemon?.comm, exe: daemon === undefined && this.listenerSpecFor(u.name)?.daemonCommand === undefined ? u.settings?.commands.start?.[0]?.path : undefined,
      user, uid: dynamic?.uid ?? this.machine.accountId('user', user) ?? fallback, gid: dynamic?.gid ?? this.machine.accountId('group', u.group || user) ?? fallback,
      serviceName: u.name, vsize: profile.vsize, rss: profile.rss, environ: this.serviceEnviron(u.name),
    });
    if (daemon?.title !== undefined) this.processMgr.setTitle(main.pid, `${daemon.title}${overriding}`, tokenizeCommand(daemon.command));
    u.mainPid = main.pid;
    u.mainStartUsec = this.nowUsec();
    const refused = this.scheduleMainProcess(u);
    if (refused !== null) return refused;
    for (const worker of daemon?.workers ?? []) this.spawnWorker(u, worker);
    return null;
  }

  private beginActivation(u: LinuxService): OperationResult {
    const prev = u.state;
    u.state = 'activating';
    const refused = this.spawnMain(u);
    if (refused !== null) return refused;
    this.emitStateChanged(u.name, prev, 'activating');
    return { ok: true };
  }

  schedule(name: string, pid: number): SchedulingRefusal | null {
    const unit = this.unitNamed(name);
    const process = this.processMgr.get(pid);
    if (unit === undefined || !(process instanceof LinuxProcess)) return null;
    const settings = this.inspector().settingsOf(unit);
    return applyUnitScheduling(process, unitScheduling(settings), this.machine.cpuCount, (id, nice) => this.processMgr.renice(id, nice))
      ?? applyUnitLimits(process, settings);
  }

  private scheduleMainProcess(u: LinuxService): OperationResult | null {
    const pid = u.mainPid as number;
    const refusal = this.schedule(u.name, pid);
    if (refusal === null) return null;
    this.noteMainExited(u.name, { code: refusal.step, diagnostic: `${refusal.explanation}: ${strerror(refusal.errno)}` });
    this.processMgr.exit(pid, refusal.step);
    this.processMgr.reap(pid);
    this.markFailed(u.name, 'exit-code');
    return { ok: false, verbatim: true, error: jobFailedMessage(u.name, 'exit-code') };
  }

  private completeDelayedActivation(name: string): void {
    const u = this.unitNamed(name);
    if (!u || u.state !== 'activating') { this.pendingReadiness.delete(name); return; }
    u.state = 'active';
    this.pendingReadiness.delete(name);
    this.emitStateChanged(u.name, 'activating', 'active');
    this.emitLifecycle('start', u.name);
    // Un `Type=notify` passe par ici et non par `activate()` : le contrôle
    // mémoire doit être aux DEUX endroits où une unité devient active,
    // sinon la panne dépend du type de l'unité (§F5.9).
    this.oomKillIfOverMemoryMax(u);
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
    if (unit.unit.name === INIT_SCOPE) return { ok: false, error: `Job type stop is not applicable for unit ${INIT_SCOPE}.` };
    return settled(this.jobEngine().stop(unit.unit.name));
  }

  private stopOne(name: string, patient = false): Eventual<OperationResult> {
    const unit = this.requireUnit(name);
    if (!unit.ok) return unit;
    const u = unit.unit;
    if (u.state !== 'active' && u.state !== 'activating') {
      return { ok: true };
    }
    if (this.runs?.has(u.name) === true) {
      const waiting = this.runs.awaitsRestart(u.name);
      if (!waiting) this.emitJob('linux.service.stopping', u.name);
      return whenReady(this.runs.stop(u, patient), () => {
        if (waiting) {
          u.autoRestartPending = false;
          u.state = 'inactive';
          this.emitStateChanged(u.name, 'activating', 'inactive');
          this.emitLifecycle('stop', u.name, true);
        }
        return { ok: true };
      });
    }
    this.emitJob('linux.service.stopping', u.name);
    const r = this.deactivate(u);
    if (r.ok) this.emitLifecycle('stop', u.name);
    return r;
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
    if (u.state !== 'active') {
      return { ok: false, verbatim: true, error: `${fullUnitName(u.name)} is not active, cannot reload.` };
    }
    const check = this.startOnlyChecks.has(u.name) ? undefined : this.configChecks.get(u.name);
    if (check) {
      const verdict = this.controlCommandVerdict(u.name, 'reload', check('reload'));
      if (!verdict.ok) return verdict;
    }
    this.emitJob('linux.service.reloading', u.name);
    if (this.runs?.has(u.name) === true) {
      return whenReady(this.runs.reload(u, patient), () => {
        this.emitLifecycle('reload', u.name);
        return { ok: true };
      });
    }
    if (u.mainPid !== undefined) this.processMgr.deliverSignal(u.mainPid, 'SIGHUP');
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

  kill(name: string, signal: Signal, whom = 'all'): OperationResult {
    const u = this.unitNamed(name);
    if (!u) return this.notLoaded(name);
    const recipients = KILL_RECIPIENTS.get(whom);
    if (recipients === undefined) return { ok: false, error: `Invalid who argument ${whom}` };
    const members = this.processesOf(u.name);
    const main = u.state === 'active' ? members.find(({ pid }) => pid === u.mainPid) : undefined;
    if (recipients.kind === 'main' && main === undefined) return { ok: false, error: 'No main process to kill' };
    if (recipients.kind === 'control') return { ok: false, error: 'No control process to kill' };
    const others = recipients.kind === 'all' ? members.filter((process) => process !== main) : [];
    if (recipients.needsOne && main === undefined && others.length === 0) return { ok: false, error: 'No matching processes to kill' };
    if (main !== undefined) {
      this.journalUnitMessage(u.name, `Sent signal ${signal} to main process ${main.pid} (${main.comm}) on client request.`, 'info');
      this.processMgr.kill(main.pid, signal);
    }
    for (const { pid, comm } of others) {
      this.journalUnitMessage(u.name, `Sending signal ${signal} to process ${pid} (${comm}) on client request.`, 'info');
      this.processMgr.kill(pid, signal);
    }
    return { ok: true };
  }

  private notLoaded(name: string): OperationResult {
    return { ok: false, error: `Unit ${fullUnitName(name)} not loaded.`, noSuchUnit: true };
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
  resetFailed(name?: string): OperationResult {
    const named = name === undefined ? undefined : this.unitNamed(name);
    if (name !== undefined && !named) return this.notLoaded(name);
    const units = named ? [named] : [...this.units.values()];
    for (const u of units) {
      u.startLimitHit = false;
      u.restartEpochs = [];
      u.failedReason = undefined;
      u.nRestarts = 0;
      this.runs?.resetFailed(u.name);
      if (u.state === 'failed') {
        const from = u.state;
        u.state = 'inactive';
        this.emitStateChanged(u.name, from, 'inactive');
        this.collectTransient(u.name);
      }
    }
    return { ok: true };
  }

  noteMainExited(
    name: string,
    exit: { code?: number; signal?: string; diagnostic?: string },
  ): void {
    const u = this.unitNamed(name);
    if (!u) return;
    u.lastExit = { code: exit.code, signal: exit.signal, pid: u.mainPid };
    u.mainExitUsec = this.nowUsec();
    u.mainPid = undefined;
    this.releaseWorkers(u);
    // The single point that records "the main process is gone", whatever
    // killed it — so it is the single place systemd's own cleanup belongs.
    // Spreading it over `markFailed`/`scheduleAutoRestart`/… would let the
    // paths drift, and one of them forgetting is a residue that outlives
    // what a real box would have wiped.
    this.clearRuntimeDirectory(u);
    this.announce({
      topic: 'linux.service.main-exited',
      payload: {
        deviceId: this.deviceId, name,
        exitCode: exit.code, signal: exit.signal, diagnostic: exit.diagnostic,
      },
    });
  }

  deactivateAfterExit(name: string): void {
    const u = this.unitNamed(name);
    if (!u) return;
    const from = u.state;
    u.state = 'inactive';
    // Only reached for a CLEAN exit — the daemon ran its own cleanup on the
    // way out, so its runtime files go with it. A death by signal never
    // comes here, and that is what leaves the residue behind (§F5.2).
    this.clearRuntimeArtifacts(u);
    this.emitStateChanged(name, from, 'inactive');
  }

  scheduleAutoRestart(name: string, counter: number, delayMs: number, result: ServiceResult): void {
    const u = this.unitNamed(name);
    if (!u) return;
    if (result !== 'success') this.journalUnitMessage(name, `Failed with result '${result}'.`, 'warning');
    const from = u.state;
    u.state = 'activating';
    u.autoRestartPending = true;
    u.nRestarts = counter;
    u.failedReason = result === 'success' ? undefined : result;
    stampUnitTransition(u.timestamps, from, 'failed', this.nowUsec(), this.journalMark());
    this.emitStateChanged(name, from, 'activating');
    stampUnitTransition(u.timestamps, 'failed', 'activating', this.nowUsec(), this.journalMark());
    this.announce({
      topic: 'linux.service.restart-scheduled',
      payload: { deviceId: this.deviceId, name, counter, delayMs },
    });
  }

  completeAutoRestart(name: string): void {
    const u = this.unitNamed(name);
    if (!u || !u.autoRestartPending || u.state !== 'activating') return;
    u.autoRestartPending = false;
    this.journalUnitMessage(name, `Scheduled restart job, restart counter is at ${(u.restartEpochs ?? []).length}.`, 'info');
    this.emitLifecycle('stop', name, true);
    u.state = 'inactive';
    const restarts = u.nRestarts;
    const r = this.start(name);
    u.nRestarts = restarts;
    if (r.ok) this.emitLifecycle('restart', name);
  }

  hitStartLimit(name: string, result: ServiceResult): void {
    const u = this.unitNamed(name);
    if (!u) return;
    u.startLimitHit = true;
    u.autoRestartPending = false;
    this.announce({
      topic: 'linux.service.start-limited',
      payload: { deviceId: this.deviceId, name },
    });
    this.markFailed(name, result === 'success' ? 'start-limit-hit' : result);
  }

  stopForShutdown(): void {
    this.unitsAwaitingBoot?.clear();
    this.stopEveryUnit();
  }

  bootEnabledUnits(): void {
    this.unitsAwaitingBoot = null;
    this.environment.clear();
    this.daemonReload();
    this.startEnabledServices();
  }

  bootUnitsThatWereRunning(keptRunning: ReadonlySet<string>, whileDown: () => void): void {
    const stopped = this.stopEveryUnit(keptRunning);
    const running = this.unitsAwaitingBoot ?? new Set(stopped);
    this.unitsAwaitingBoot = null;
    whileDown();
    this.environment.clear();
    this.daemonReload();
    const reached = this.dependencyGraph().activationClosure(this.defaultTarget());
    this.startInOrder([...this.units.values()].filter((u) =>
      this.isTargetReached(u, reached) || (running.has(u.name) && u.state !== 'active' && u.enabled !== 'masked')));
  }

  private stopEveryUnit(keptRunning: ReadonlySet<string> = new Set()): string[] {
    const running: string[] = [];
    const kept = new Set([...keptRunning].flatMap((name) => [name, ...this.socketsTriggering(name)]));
    for (const u of [...this.units.values()]) {
      if (kept.has(u.name)) continue;
      if (unitSuffix(u.name) === 'scope') {
        this.loseScope(u);
        continue;
      }
      u.autoRestartPending = false;
      u.startLimitHit = false;
      u.restartEpochs = [];
      u.failedReason = undefined;
      u.lastExit = undefined;
      if (u.state === 'active' || u.state === 'activating') {
        if (this.isUp(u)) running.push(u.name);
        this.stopOne(u.name);
      } else if (u.state === 'failed') {
        u.state = 'inactive';
      }
    }
    return running;
  }

  private loseScope(u: LinuxService): void {
    if (u.name !== INIT_SCOPE) {
      this.units.delete(u.name);
      this.vfs.deleteFile(u.loadedFrom);
    }
    u.state = 'inactive';
    u.timestamps = {};
  }

  /** Return the unit, or null if not loaded. */
  status(name: string): LinuxService | null {
    return this.unitNamed(name) ?? (this.isMasked(unitName(name)) ? this.readUnit(unitName(name), { path: MASK_TARGET, content: '', mtime: 0 }, undefined) : null);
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
    const u = this.unitNamed(name);
    if (!u) return;
    const from = u.state;
    u.state = 'failed';
    u.failedReason = reason;
    u.mainPid = undefined;
    this.emitStateChanged(name, from, 'failed');
    this.announce({
      topic: 'linux.service.failed',
      payload: { deviceId: this.deviceId, name, reason },
    });
    this.jobEngine().stop(name);
  }

  /** True if the service is currently active. */
  isActive(name: string): boolean {
    return this.unitNamed(name)?.state === 'active';
  }

  /** True if the service is enabled at boot. */
  isEnabled(name: string): boolean {
    return this.unitNamed(name)?.enabled === 'enabled';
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
    return [SYSTEM_UNIT_DIR, ETC_UNIT_DIR].map((dir) => `${dir}/${name}.service`).some((path) => this.vfs.exists(path) && !this.masksUnit(path));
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

  journalGenerator: (program: string, messages: readonly string[]) => void = () => undefined;

  private runGenerators(): void {
    const warnings: string[] = [];
    new SysvGenerator(this.vfs, UNIT_SEARCH_PATH, (message) => warnings.push(message)).run();
    if (warnings.length > 0) this.journalGenerator(SYSV_GENERATOR, warnings);
  }

  daemonReload(): void {
    this.runGenerators();
    const merged = new Map<string, UnitFileFragment>();
    for (const dir of UNIT_SEARCH_PATH) {
      for (const { name, ...file } of this.scanDir(dir)) if (!isTemplateName(name) && !merged.has(name)) merged.set(name, file);
    }
    for (const name of this.instancesToLoad()) {
      const source = merged.has(name) ? null : this.unitFileOnDisk(templateOf(name) ?? '');
      if (source !== null) merged.set(name, source);
    }

    this.reloadView = this.viewOfUnitDirectories();
    try {
      for (const [name, src] of merged) this.loadUnit(name, src);
    } finally {
      this.reloadView = null;
    }

    this.loadInitScope();
    // Drop units that no longer have a backing file (and stop them).
    for (const name of Array.from(this.units.keys())) {
      if (!merged.has(name) && name !== INIT_SCOPE && !this.isRunningScope(name)) {
        const u = this.unitNamed(name)!;
        this.runs?.forget(name);
        if (u.mainPid !== undefined) this.processMgr.kill(u.mainPid, 'SIGKILL');
        this.timers.disarm(name);
        this.paths.disarm(name);
        this.units.delete(name);
      }
    }
  }

  private isRunningScope(name: string): boolean {
    return unitSuffix(name) === 'scope' && this.units.get(name)?.state === 'active';
  }

  private reloadView: { readonly namesByDirectory: ReadonlyMap<string, ReadonlySet<string>>; readonly installDirectories: readonly string[]; readonly dropInDirectories: ReadonlySet<string> } | null = null;

  private isUnitIn(directory: string, name: string): boolean {
    const names = this.reloadView?.namesByDirectory.get(directory);
    return names === undefined ? this.vfs.existsNoFollow(`${directory}/${fullUnitName(name)}`) : names.has(fullUnitName(name));
  }

  private viewOfUnitDirectories(): NonNullable<typeof this.reloadView> {
    const installDirectories = this.installDirectories();
    const namesByDirectory = new Map([...UNIT_SEARCH_PATH, ...installDirectories, TRANSIENT_DIR].map((dir) => [dir, this.namesIn(dir)]));
    const dropIns = UNIT_SEARCH_PATH.flatMap((dir) => [...namesByDirectory.get(dir)!].filter((name) => name.endsWith('.d')).map((name) => `${dir}/${name}`));
    return { namesByDirectory, installDirectories, dropInDirectories: new Set(dropIns) };
  }

  private unitNamed(reference: string): LinuxService | undefined {
    const name = unitName(reference);
    const known = this.units.get(name);
    if (known !== undefined) return known;
    const alias = this.aliasTarget(name);
    if (alias !== null) return this.unitNamed(alias);
    const source = this.unitFileOnDisk(name) ?? this.unitFileOnDisk(templateOf(name) ?? '');
    return source === null ? undefined : this.loadUnit(name, source);
  }

  collectIfUnreferenced(name: string): void {
    const u = this.units.get(name);
    if (u === undefined || u.state !== 'inactive') return;
    const inspector = this.inspector();
    if (!inspector.changedOnDisk(u) || inspector.isReferenced(u)) return;
    this.units.delete(name);
    const source = this.unitFileOnDisk(name) ?? this.unitFileOnDisk(templateOf(name) ?? '');
    if (source !== null) this.loadUnit(name, source, u);
  }

  private readonly heldTransients = new Set<string>();

  createTransientUnit(id: string, text: string): string | null {
    if (!TRANSIENT_UNIT_NAME.test(id)) return `Unit type ${id.slice(id.lastIndexOf('.') + 1)} does not support transient units.`;
    const name = unitName(id);
    if (this.unitNamed(name) !== undefined) return `Unit ${id} already exists.`;
    const path = `${TRANSIENT_DIR}/${id}`;
    this.vfs.mkdirp(TRANSIENT_DIR, 0o755, 0, 0);
    this.vfs.writeFile(path, text, 0, 0, 0o022);
    this.heldTransients.add(name);
    this.loadUnit(name, this.readUnitFile(path)!);
    return null;
  }

  startScope(id: string, text: string): string | null {
    const refusal = this.createTransientUnit(id, text);
    if (refusal !== null) return refusal;
    this.enterScopeState(this.units.get(id)!, 'active');
    this.emitLifecycle('start', id);
    return null;
  }

  endScope(id: string): void {
    const unit = this.units.get(id);
    this.heldTransients.delete(id);
    if (unit?.state !== 'active') return;
    this.enterScopeState(unit, 'inactive');
    this.journalUnitMessage(id, 'Deactivated successfully.', 'info');
    this.collectTransient(id);
  }

  private enterScopeState(unit: LinuxService, state: 'active' | 'inactive'): void {
    const from = unit.state;
    unit.state = state;
    this.emitStateChanged(unit.name, from, state);
  }

  onScopeStop: (id: string) => boolean = () => false;

  private killScope(unit: LinuxService): void {
    if (this.onScopeStop(unit.name)) return;
    const group = this.controlGroupOf(unit.name);
    for (const { pid } of this.machine.processes().filter((process) => process.group === group)) this.processMgr.kill(pid, 'SIGTERM');
  }

  private loadInitScope(): void {
    const loaded = this.units.get(INIT_SCOPE) ?? this.loadUnit(INIT_SCOPE, { path: '', content: INIT_SCOPE_TEXT, mtime: 0 });
    if (loaded.state !== 'active') this.enterScopeState(loaded, 'active');
  }

  releaseTransientUnit(id: string): void {
    this.heldTransients.delete(unitName(id));
    this.collectTransient(unitName(id));
  }

  untilOver(id: string, patient: boolean): Eventual<void> {
    return this.runs?.untilOver(unitName(id), patient);
  }

  private collectTransient(name: string): void {
    const unit = this.units.get(name);
    if (unit === undefined || !isTransientFile(unit.loadedFrom) || this.heldTransients.has(name)) return;
    const collectsFailures = unit.state === 'failed' && this.inspector().settingsOf(unit).text('CollectMode') === 'inactive-or-failed';
    if ((unit.state !== 'inactive' && !collectsFailures) || this.hasActiveTrigger(name)) return;
    const triggered = this.triggeredUnit(unit);
    this.units.delete(name);
    this.vfs.deleteFile(unit.loadedFrom);
    if (triggered !== null) this.collectTransient(unitName(triggered));
  }

  private hasActiveTrigger(name: string): boolean {
    return [...this.units.values()].some((each) => each.name !== name && each.state === 'active' && this.triggeredUnit(each) === fullUnitName(name));
  }

  private unitFileOnDisk(name: string): UnitFileFragment | null {
    if (name === '' || name.includes('/')) return null;
    for (const dir of UNIT_SEARCH_PATH) {
      const path = `${dir}/${fullUnitName(name)}`;
      if (!UNIT_FILE_NAME.test(path) || !this.isUnitIn(dir, name) || this.masksUnit(path)) continue;
      const file = this.readUnitFile(path);
      if (file !== null) return file;
    }
    return null;
  }

  private readUnitFile(path: string): UnitFileFragment | null {
    const content = this.vfs.readFile(path);
    return content === null ? null : { path, content, mtime: this.vfs.resolveInode(path)?.mtime ?? 0 };
  }

  runsOwnPrograms(name: string): boolean {
    const unit = this.unitNamed(name);
    return unit !== undefined && this.runsForReal(unit);
  }

  socketsTriggering(unit: string): string[] {
    return [...this.units.values()].filter((each) => unitSuffix(each.name) === 'socket' && this.triggeredUnit(each) === fullUnitName(unit)).map(({ name }) => name);
  }

  private installDirectories(): string[] {
    return (this.vfs.listDirectory(ETC_UNIT_DIR) ?? []).filter((entry) => /\.(wants|requires)$/.test(entry.name)).map((entry) => `${ETC_UNIT_DIR}/${entry.name}`);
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

  private instancesToLoad(): string[] {
    const running = [...this.units.values()].filter((unit) => templateOf(unit.name) !== null && unit.state !== 'inactive').map((unit) => unit.name);
    const enabled = this.installDirectories().flatMap((dir) => this.vfs.listDirectory(dir) ?? [])
      .map((entry) => entry.name.replace(/\.service$/, '')).filter((name) => templateOf(name) !== null);
    return [...new Set([...running, ...enabled])];
  }

  private loadUnit(name: string, src: UnitFileFragment, previous = this.units.get(name)): LinuxService {
    const unit = previous !== undefined && this.readsAsItWasLoaded(previous, src) ? this.reviewed(previous, src) : this.freshlyRead(name, src, previous);
    this.units.set(name, unit);
    if (unitSuffix(name) === 'socket') unit.observeTriggeredUnit(() => this.unitNamed(this.activatedUnit(unit))?.state === 'active');
    this.reportSettings(unit);
    if (unitSuffix(name) === 'path') this.paths.reload(name, this.activatedUnit(unit), this.pathSettings(unit));
    if (unitSuffix(name) === 'timer') this.timers.reload(name, this.activatedUnit(unit), this.timerSettings(unit));
    if (this.runs === null || this.isModelled(name) || this.listenerSpecFor(name) !== undefined) this.seedUnitBinaries([unit]);
    return unit;
  }

  private freshlyRead(name: string, src: UnitFileFragment, previous: LinuxService | undefined): LinuxService {
    const loaded = this.readUnit(name, src, previous);
    return previous?.reloadedAs(loaded) ?? loaded;
  }

  private readsAsItWasLoaded(unit: LinuxService, { path, content, mtime }: UnitFileFragment): boolean {
    if (this.reloadView?.dropInDirectories.size !== 0 || unit.loadedFrom !== path || unit.fragments.length !== 1) return false;
    const [loaded] = unit.fragments;
    return loaded.path === path && loaded.mtime === mtime && loaded.content === content && !content.includes(SPECIFIER_MARK);
  }

  private reviewed(unit: LinuxService, { content }: UnitFileFragment): LinuxService {
    unit.enabled = this.computeEnabledState(unit.name, content);
    unit.listenSockets = this.listenSocketsOf(unit.name);
    return unit;
  }

  private listenSocketsOf(name: string): ServiceListenerSpec['sockets'] {
    return (this.listenerSpecFor(name)?.sockets ?? []).map((socket) => ({ ...socket }));
  }

  private readUnit(name: string, src: UnitFileFragment, previous: LinuxService | undefined, directories = UNIT_SEARCH_PATH): LinuxService {
    const fragments = this.unitFragments(name, src.path, directories);
    const assignments = settingSourcesOf(fragments);
    const parsed = parseUnitAssignments(assignments);
    const expanded = (text: string | undefined): string | undefined => (text === undefined ? undefined : expandSpecifiers(text, fullUnitName(name), this.specifierHost()) ?? undefined);
    const expandedAll = (names: readonly string[] | undefined): string[] => (names ?? []).flatMap((entry) => expanded(entry) ?? []);
    const shape = { type: parsed.type ?? 'simple', restart: parsed.restart ?? 'no', remainAfterExit: parsed.remainAfterExit ?? false };
    const unit = new LinuxService({
      name,
      description: expanded(parsed.description) ?? fullUnitName(name),
      documentation: parsed.documentation,
      sourcePath: expanded(parsed.sourcePath),
      type: parsed.type ?? 'simple',
      remainAfterExit: parsed.remainAfterExit ?? false,
      execStart: parsed.execStart ?? '/bin/true',
      execStop: parsed.execStop,
      execReload: parsed.execReload,
      user: expanded(parsed.user) ?? (parsed.dynamicUser ? name : 'root'),
      group: expanded(parsed.group) ?? (parsed.dynamicUser ? name : parsed.user === undefined ? 'root' : ''),
      dynamicUser: parsed.dynamicUser ?? false,
      wantedBy: expandedAll(parsed.wantedBy),
      install: { wantedBy: expandedAll(parsed.wantedBy), requiredBy: expandedAll(parsed.requiredBy), aliases: expandedAll(parsed.aliases) },
      wants: expandedAll(parsed.wants),
      after: expandedAll(parsed.after),
      before: expandedAll(parsed.before),
      requires: expandedAll(parsed.requires),
      bindsTo: expandedAll(parsed.bindsTo),
      partOf: expandedAll(parsed.partOf),
      conflicts: expandedAll(parsed.conflicts),
      allowIsolate: parsed.allowIsolate ?? false,
      defaultDependencies: parsed.defaultDependencies ?? true,
      restart: parsed.restart ?? 'no',
      restartSec: parsed.restartSec,
      startLimitBurst: parsed.startLimitBurst,
      logRateLimitIntervalUsec: parsed.logRateLimitIntervalUsec,
      logRateLimitBurst: parsed.logRateLimitBurst,
      startLimitIntervalSec: parsed.startLimitIntervalSec,
      listenStream: parsed.listenStream,
      activates: parsed.activates,
      loadSettings: () => serviceSettings(settingSourcesOf(fragments), fullUnitName(name), shape, this.specifierHost()),
      fragments,
      slice: assignments.filter(({ key }) => key === 'Slice').at(-1)?.value,
      ownsAccount: parsed.user !== undefined,
      runState: previous?.runState,
      loadedFrom: src.path,
      // Preserve previous runtime state if the unit already existed.
      state: previous?.state ?? 'inactive',
      enabled: this.computeEnabledState(name, src.content),
      mainPid: previous?.mainPid,
      lastExit: previous?.lastExit,
      timestamps: previous?.timestamps,
    });
    // Stamp the daemon's well-known listening sockets onto the unit so the
    // model carries them and the port projection can keep them coherent.
    unit.listenSockets = this.listenSocketsOf(name);
    const problems = unitFileProblems(unitSuffix(name), fragments);
    unit.conditions = conditionsOf(assignments, fullUnitName(name), this.specifierHost(), (problem) => problems.push(problem));
    unit.settingProblems = problems;
    unit.conditionCheck = previous?.conditionCheck;
    unit.assertCheck = previous?.assertCheck;
    unit.autoRestartPending = previous?.autoRestartPending;
    unit.failedReason = previous?.failedReason;
    unit.restartEpochs = previous?.restartEpochs;
    unit.nRestarts = previous?.nRestarts ?? 0;
    unit.controlPid = previous?.controlPid;
    unit.finishedCommands = previous?.finishedCommands;
    unit.mainStartUsec = previous?.mainStartUsec;
    unit.mainExitUsec = previous?.mainExitUsec;
    unit.consumedCpuMs = previous?.consumedCpuMs;
    unit.startLimitHit = previous?.startLimitHit;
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
    const files = this.unitFragments(name, unit.loadedFrom);
    return files.length === 0 ? null : { masked: false, files };
  }

  private unitFragments(name: string, loadedFrom: string, searched = UNIT_SEARCH_PATH): UnitFileFragment[] {
    const fragment = name === INIT_SCOPE ? { path: '', content: INIT_SCOPE_TEXT, mtime: 0 } : this.readUnitFile(loadedFrom);
    const directories = this.reloadView?.dropInDirectories.size === 0 ? [] : [name, templateOf(name)].flatMap((unit) => (unit === null ? [] : searched.map((dir) => `${dir}/${fullUnitName(unit)}.d`)))
      .filter((dir) => this.reloadView === null || this.reloadView.dropInDirectories.has(dir));
    return [
      ...(fragment === null ? [] : [fragment]),
      ...discoverDropIns(this.vfs, directories).map(({ path }) => this.readUnitFile(path) ?? { path, content: '', mtime: 0 }),
    ];
  }

  /** Listener spec for a unit — runtime registrations win over the static table. */
  private listenerSpecFor(name: string): ServiceListenerSpec | undefined {
    return this.dynamicListeners.get(name) ?? SERVICE_LISTENERS[name];
  }

  getPortBinding(name: string): ServicePortBinding | undefined {
    const unit = this.unitNamed(name);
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
      u.state = 'active';
      if (unitSuffix(u.name) === 'timer') {
        this.armTimer(u);
      }
      this.emitStateChanged(u.name, prev, 'active');
      if (unitSuffix(u.name) === 'path') this.paths.start(u.name, this.activatedUnit(u), this.pathSettings(u));
      return { ok: true };
    }
    u.state = 'activating';
    const refused = this.spawnMain(u);
    if (refused !== null) return refused;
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

  private oomKillIfOverMemoryMax(u: LinuxService): boolean {
    const victim = u.mainPid === undefined ? undefined : this.processMgr.get(u.mainPid);
    const inspector = this.inspector();
    if (victim === undefined || victim.rss * 1024 <= inspector.resourcesOf(u).effectiveMemoryMax) return false;
    const { pid, comm, vsize, rss, uid } = victim;
    this.machine.kernelError(
      `Memory cgroup out of memory: Killed process ${pid} (${comm}) total-vm:${vsize}kB, anon-rss:${rss}kB, file-rss:0kB, shmem-rss:0kB, UID:${uid} pgtables:64kB oom_score_adj:${victim.oomScoreAdj}`);
    this.journalUnitMessage(u.name, 'A process of this unit has been killed by the OOM killer.', 'notice');
    if (this.runs?.has(u.name) === true) {
      if (inspector.settingsOf(u).text('OOMPolicy', 'stop') !== 'continue') this.runs.outOfMemory(u.name);
      this.processMgr.kill(pid, 'SIGKILL');
      return true;
    }
    this.killedForMemory = pid;
    this.processMgr.kill(pid, 'SIGKILL');
    if (u.mainPid !== pid) return true;
    this.noteMainExited(u.name, { signal: 'SIGKILL' });
    this.markFailed(u.name, 'oom-kill');
    return true;
  }

  private killedForMemory: number | undefined;

  wasKilledForMemory(pid: number): boolean {
    return this.killedForMemory === pid;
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
    const pidFile = u.settings?.pidFile;
    if (pidFile) this.vfs.deleteFile(pidFile);
    const dir = runtimeDirectoryFor(u.name);
    if (dir) this.vfs.rmrf(dir);
  }

  private deactivate(u: LinuxService): OperationResult {
    const prev = u.state;
    u.state = 'deactivating';
    if (unitSuffix(u.name) === 'timer') this.timers.disarm(u.name);
    if (unitSuffix(u.name) === 'path') this.paths.disarm(u.name);
    if (unitSuffix(u.name) === 'scope') this.killScope(u);
    if (u.mainPid !== undefined) {
      // SIGTERM: the daemon gets to run its handler, and that is what
      // removes the pid file. A SIGKILL never reaches this path.
      this.releaseWorkers(u);
      this.processMgr.kill(u.mainPid, 'SIGTERM');
      this.processMgr.resume(u.mainPid);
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
    if (this.vfs.exists(`${TRANSIENT_DIR}/${fullUnitName(name)}`)) return 'transient';
    if ((this.reloadView?.installDirectories ?? this.installDirectories()).some((dir) => this.isUnitIn(dir, name))) return 'enabled';
    if (isGeneratedFile(this.unitPath(name) ?? '')) return 'generated';
    return unitFile !== null && parseUnitFile(unitFile).installRules !== true ? 'static' : 'disabled';
  }

  private isMasked(name: string): boolean {
    const first = UNIT_SEARCH_PATH.find((dir) => this.isUnitIn(dir, name));
    return first !== undefined && this.masksUnit(`${first}/${fullUnitName(name)}`);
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
    const source = this.unitFileOnDisk(short) ?? this.unitFileOnDisk(templateOf(short) ?? '');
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

  private scanDir(dir: string): Array<UnitFileFragment & { name: string }> {
    if (!this.vfs.exists(dir)) return [];
    const entries = this.vfs.listDirectory(dir) ?? [];
    const out: Array<UnitFileFragment & { name: string }> = [];
    for (const entry of entries) {
      if (entry.name === '.' || entry.name === '..') continue;
      if (!UNIT_FILE_NAME.test(entry.name)) continue;
      const path = `${dir}/${entry.name}`;
      if (this.masksUnit(path) || this.aliasedAt(path) !== null) continue;
      const file = this.readUnitFile(path);
      if (file === null) continue;
      const name = entry.name.replace(/\.service$/, '');
      out.push({ name, ...file });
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
      this.vfs.shipProgram(exe);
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
      const path = `${u.installedLocally === true ? ETC_UNIT_DIR : SYSTEM_UNIT_DIR}/${u.name}.service`;
      if (!this.vfs.exists(path)) {
        this.vfs.writeFile(path, renderUnitFile(u), 0, 0, 0o022);
      }
      const { installRules, wantedBy, aliases } = parseUnitFile(this.vfs.readFile(path) ?? '');
      if (installRules !== true) continue;
      const wants = u.enabledByDefault ? (wantedBy ?? ['multi-user.target']).map((target) => `${target}.wants/${u.name}.service`) : [];
      const links = [...wants, ...aliases ?? []].map((link) => `${ETC_UNIT_DIR}/${link}`);
      for (const link of links) this.linkUnit(link, path.replace(/^\/usr\/lib\//, '/lib/'));
    }

    const enabled = new Map(units.map((unit) => [unit.name, unit.enabledByDefault]));
    installImageInitScripts(this.vfs, (unit) => enabled.has(unit), (unit) => enabled.get(unit) === true);
    for (const [path, content] of Object.entries(DAEMON_DEFAULTS_FILES)) {
      if (!this.vfs.exists(path)) this.vfs.writeFile(path, content, 0, 0, 0o022, true);
    }
    for (const [target, names] of Object.entries(DISTRIBUTION_WANTS)) {
      for (const name of names) this.linkUnit(`${SYSTEM_UNIT_DIR}/${target}.wants/${name}`, `../${name}`);
    }
    for (const [name, target] of Object.entries(DISTRIBUTION_UNIT_LINKS)) this.linkUnit(`${SYSTEM_UNIT_DIR}/${name}`, target);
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
    this.linkUnit(`${ETC_UNIT_DIR}/sysinit.target.wants/lvm2-lvmpolld.socket`, '/lib/systemd/system/lvm2-lvmpolld.socket');
    for (const name of INSTALLED_TIMERS) this.linkUnit(`${ETC_UNIT_DIR}/timers.target.wants/${name}`, `/lib/systemd/system/${name}`);
  }

  /** Start every enabled unit — the boot-time multi-user.target job. */
  private isWantedAtBoot(unit: LinuxService, reached: ReadonlySet<string>): boolean {
    const wantedBy = this.installDirectories().filter((dir) => this.vfs.existsNoFollow(`${dir}/${fullUnitName(unit.name)}`))
      .map((dir) => dir.slice(dir.lastIndexOf('/') + 1).replace(/\.(wants|requires)$/, ''));
    return wantedBy.length === 0 || wantedBy.some((target) =>
      (unitSuffix(target) === 'service' ? reached.has(unitName(target)) : !BOOT_TARGETS.has(target) || reached.has(target)));
  }

  private wantedByDistribution(reached: ReadonlySet<string>): ReadonlySet<string> {
    return new Set([SYSTEM_UNIT_DIR, GENERATOR_LATE_DIR].flatMap((dir) => [...this.namesIn(dir)]
      .filter((name) => name.endsWith('.wants') && reached.has(name.slice(0, -'.wants'.length)))
      .flatMap((name) => [...this.namesIn(`${dir}/${name}`)])));
  }

  private startSocketsOf(u: LinuxService): void {
    for (const name of [...u.requires, ...u.wants]) {
      const socket = unitSuffix(name) === 'socket' ? this.units.get(name) : undefined;
      if (socket?.state === 'inactive' && socket.enabled !== 'masked') this.startOne(name);
    }
  }

  private isTargetReached(unit: LinuxService, reached: ReadonlySet<string>): boolean {
    return unit.name.endsWith('.target') && reached.has(unitName(unit.name));
  }

  private startEnabledServices(): void {
    const reached = this.dependencyGraph().activationClosure(this.defaultTarget());
    const distribution = this.wantedByDistribution(reached);
    this.startInOrder([...this.units.values()].filter((u) => this.isTargetReached(u, reached)
      || (u.enabled === 'enabled' && this.isWantedAtBoot(u, reached))
      || ((u.enabled === 'static' || u.enabled === 'generated') && distribution.has(fullUnitName(u.name)))));
  }

  private startInOrder(units: readonly LinuxService[]): void {
    const early = this.dependencyGraph().activationClosure('sysinit.target');
    const last = unitName(this.defaultTarget());
    const byName = units.map((u) => unitName(u.name)).sort((a, b) => Number(a === last) - Number(b === last) || (a < b ? -1 : 1));
    const names = socketsFirst([...byName.filter((name) => early.has(name)), ...byName.filter((name) => !early.has(name))], (name) => name);
    const { order } = orderUnits(names, this.inspector().bootOrder());
    for (const name of new Set([...order, ...names])) {
      const u = this.unitNamed(name);
      if (u === undefined || u.state === 'active') continue;
      if (u.name.endsWith('.target')) this.activate(u);
      else {
        this.startSocketsOf(u);
        this.startOne(u.name);
      }
    }
  }
}

// ─── Unit file rendering and parsing ──────────────────────────────────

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
  sourcePath?: string;
  type?: ServiceType;
  remainAfterExit?: boolean;
  execStart?: string;
  execStop?: string;
  execReload?: string;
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
  activates?: string;
}

/** Minimal ini-style parser for systemd unit files. */
export const parseUnitFile: (content: string) => Readonly<ParsedUnit> = remembering((content: string) => Object.freeze(parseUnitAssignments(assignmentsOf(content))));

function settingSourcesOf(fragments: readonly UnitFileFragment[]): SettingSource[] {
  return fragments.flatMap(({ path, content }) => assignmentsOf(content).map((assignment) => ({ ...assignment, path })));
}

function unitNamesAfter(before: readonly string[] | undefined, value: string): string[] {
  return [...(before ?? []), ...value.split(/\s+/).filter((name) => name !== '')];
}

const installNames = (before: readonly string[] | undefined, value: string): string[] => (value === '' ? [] : unitNamesAfter(before, value));

function socketsFirst<T>(units: readonly T[], nameOf: (unit: T) => string): T[] {
  const isSocket = (unit: T): boolean => unitSuffix(nameOf(unit)) === 'socket';
  return [...units.filter(isSocket), ...units.filter((unit) => !isSocket(unit))];
}

function secondsOf(value: string): number | undefined {
  const span = parseSec(value);
  return span.ok ? span.usec / 1_000_000 : undefined;
}

function parseUnitAssignments(assignments: readonly Assignment[]): ParsedUnit {
  const out: ParsedUnit = {};
  for (const { section, key, value: val } of assignments) {
    if (section === 'Unit') {
      if (key === 'Description') out.description = val;
      else if (key === 'Documentation') out.documentation = val === '' ? [] : [...(out.documentation ?? []), ...val.split(/\s+/).filter(documentationUrlIsValid)];
      else if (key === 'SourcePath') out.sourcePath = val === '' ? undefined : val;
      else if (key === 'After') out.after = unitNamesAfter(out.after, val);
      else if (key === 'Before') out.before = unitNamesAfter(out.before, val);
      else if (key === 'Requires') out.requires = unitNamesAfter(out.requires, val);
      else if (key === 'Wants') out.wants = unitNamesAfter(out.wants, val);
      else if (key === 'BindsTo') out.bindsTo = unitNamesAfter(out.bindsTo, val);
      else if (key === 'PartOf') out.partOf = unitNamesAfter(out.partOf, val);
      else if (key === 'Conflicts') out.conflicts = unitNamesAfter(out.conflicts, val);
      else if (key === 'DefaultDependencies') out.defaultDependencies = parseBoolean(val) ?? out.defaultDependencies;
      else if (key === 'AllowIsolate') out.allowIsolate = parseBoolean(val) ?? false;
      else if (key === 'StartLimitBurst') out.startLimitBurst = parseInt(val, 10);
      else if (key === 'StartLimitIntervalSec') out.startLimitIntervalSec = secondsOf(val) ?? out.startLimitIntervalSec;
    } else if (section === 'Service') {
      if (key === 'Type') out.type = val as ServiceType;
      else if (key === 'Sockets') {
        out.wants = unitNamesAfter(out.wants, val);
        out.after = unitNamesAfter(out.after, val);
      }
      else if (key === 'RemainAfterExit') out.remainAfterExit = parseBoolean(val) ?? false;
      else if (key === 'ExecStart') out.execStart = val === '' || out.execStart === undefined ? val || undefined : out.execStart;
      else if (key === 'ExecStop') out.execStop = val || undefined;
      else if (key === 'ExecReload') out.execReload = val || undefined;
      else if (key === 'User') out.user = val || undefined;
      else if (key === 'Group') out.group = val || undefined;
      else if (key === 'DynamicUser') out.dynamicUser = parseBoolean(val) ?? false;
      else if (key === 'Restart') out.restart = val as RestartPolicy;
      else if (key === 'RestartSec') out.restartSec = secondsOf(val) ?? out.restartSec;
      else if (key === 'StartLimitBurst') out.startLimitBurst = parseInt(val, 10);
      else if (key === 'StartLimitIntervalSec') out.startLimitIntervalSec = secondsOf(val) ?? out.startLimitIntervalSec;
      else if (key === 'LogRateLimitIntervalSec') {
        const interval = parseSec(val);
        if (interval.ok) out.logRateLimitIntervalUsec = interval.usec;
      }
      else if (key === 'LogRateLimitBurst' && /^\d+$/.test(val)) out.logRateLimitBurst = Number(val);
    } else if (section === 'Socket') {
      if (key === 'ListenStream' && /^\d+$/.test(val)) out.listenStream = parseInt(val, 10);
      else if (key === 'Service') out.activates = val;
    } else if (section === 'Timer' || section === 'Path') {
      if (key === 'Unit') out.activates = val;
    } else if (section === 'Install') {
      if (key === 'RequiredBy') out.requiredBy = installNames(out.requiredBy, val);
      else if (key === 'Alias') out.aliases = installNames(out.aliases, val);
      else if (key === 'WantedBy') out.wantedBy = installNames(out.wantedBy, val);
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
