/**
 * Linux process & service — reactive event taxonomy.
 *
 * Covers the in-VM process table (`LinuxProcessManager`) and the
 * systemd-ish service layer (`LinuxServiceManager`). Topics are
 * deviceId-scoped so several Linux hosts on one shared bus never
 * collide.
 *
 * Design intent: payloads are plain serialisable records (no class
 * coupling) and deliberately carry more context than today's callers
 * consume — `serviceName`, `nice`, `mainPid`, `type`… — because a
 * live process panel, a supervisor that auto-restarts crashed daemons,
 * or accounting/telemetry are natural next consumers of this stream.
 *
 * Strategy (mirrors the Host taxonomy): events are emitted *alongside*
 * the legacy `onLifecycle` callback, not replacing it, so existing
 * subscribers keep working while new consumers move to the bus.
 */

import type { ProcessState } from './LinuxProcessManager';
import type { ServiceState, EnabledState } from './LinuxServiceManager';

// ── Identity ────────────────────────────────────────────────────────────

export interface LinuxDeviceRef {
  deviceId: string;
}

export interface ProcessRef extends LinuxDeviceRef {
  pid: number;
  /** Short command name (argv[0] basename). */
  comm: string;
}

export interface ServiceRef extends LinuxDeviceRef {
  /** Unit name without the `.service` suffix. */
  name: string;
}

// ── Process lifecycle ───────────────────────────────────────────────────

export interface ProcessSpawnedPayload extends ProcessRef {
  ppid: number;
  command: string;
  user: string;
  uid: number;
  /** Set when the process is the main pid of a systemd unit. */
  serviceName?: string;
}

export interface ProcessExitedPayload extends ProcessRef {
  /** Signal that terminated it, when the exit was signal-driven. */
  signal?: string;
  /** Exit status, when the process terminated by itself. */
  exitCode?: number;
  /** Children reparented to init as a result of this exit. */
  reparented: number;
}

export interface ProcessStateChangedPayload extends ProcessRef {
  from: ProcessState;
  to: ProcessState;
}

export interface ProcessSignalledPayload extends ProcessRef {
  signal: string;
  /** False when the target pid did not exist / could not be signalled. */
  delivered: boolean;
}

export type ProcessReapedPayload = ProcessRef;

export interface ProcessPriorityChangedPayload extends ProcessRef {
  oldNice: number;
  newNice: number;
}

// ── Service lifecycle ───────────────────────────────────────────────────

export interface ServiceLifecyclePayload extends ServiceRef {
  state: ServiceState;
  mainPid?: number;
  type: string;
  resultJournaled?: boolean;
}

export interface ServiceStartDeclinedPayload extends ServiceRef {
  unmet: 'condition' | 'assert';
}

export interface ServiceMessagePayload extends ServiceRef {
  message: string;
  priority: 'info' | 'notice' | 'warning';
}

export interface ServiceStateChangedPayload extends ServiceRef {
  from: ServiceState;
  to: ServiceState;
}

export interface ServiceEnablementChangedPayload extends ServiceRef {
  enabled: EnabledState;
}

export interface ServiceFailedPayload extends ServiceRef {
  resultJournaled?: boolean;
  startJobFailed?: boolean;
  reason: string;
}

export interface ServiceControlExitedPayload extends ServiceRef {
  job: 'start' | 'reload';
  tag: string;
  exitCode: number;
  output: readonly string[];
}

export interface ServiceMainExitedPayload extends ServiceRef {
  exitCode?: number;
  signal?: string;
  /**
   * Why the process could not run, when systemd knows more than the exit
   * code — e.g. `Failed to locate executable /usr/sbin/sshd: No such file
   * or directory`, which it journals just before the `status=203/EXEC`
   * line. That sentence is the actual diagnosis; the number alone only
   * says the exec failed.
   */
  diagnostic?: string;
}

export interface ServiceRestartScheduledPayload extends ServiceRef {
  counter: number;
  delayMs: number;
}

export type ServiceStartLimitedPayload = ServiceRef;

export interface ServiceConditionUnmetPayload extends ServiceRef {
  kind: 'condition' | 'assert';
}

// ── Port / socket lifecycle ─────────────────────────────────────────────

/** Identifies a listening transport endpoint on a device. */
export interface PortRef extends LinuxDeviceRef {
  /** The port number. */
  port: number;
  /** Transport protocol the port is bound on. */
  protocol: 'tcp' | 'udp';
  /** Local bind address (`0.0.0.0` = all interfaces). */
  address: string;
}

/** A listening socket was opened — a service began accepting connections. */
export interface PortBoundPayload extends PortRef {
  /** PID of the owning process, when known. */
  pid?: number;
  /** Short process name shown by `netstat -p` / `ss -p`. */
  processName: string;
  /** The systemd unit that owns the socket, when the bind was service-driven. */
  serviceName?: string;
}

/** A listening socket was closed — a service stopped accepting connections. */
export type PortReleasedPayload = PortBoundPayload;

export type FileAccessPerm = 'r' | 'w' | 'x' | 'a';

export interface FileAccessedPayload extends LinuxDeviceRef {
  path: string;
  perm: FileAccessPerm;
  syscall: string;
  pid: number;
  ppid: number;
  uid: number;
  euid: number;
  gid: number;
  egid: number;
  auid: number;
  ses: number;
  argv?: readonly string[];
  comm: string;
  exe: string;
  tty: string;
  success: boolean;
  exit: number;
  cwd?: string;
}

export interface SyscallInvokedPayload extends LinuxDeviceRef {
  syscall: string;
  path?: string;
  perm?: FileAccessPerm;
  trace?: { readonly args: readonly [string, string, string, string]; readonly exit: number };
  pid: number;
  ppid: number;
  uid: number;
  euid: number;
  gid: number;
  egid: number;
  auid: number;
  ses: number;
  argv?: readonly string[];
  comm: string;
  exe: string;
  tty: string;
  success: boolean;
  exit: number;
  cwd?: string;
}

export interface MountChangedPayload extends LinuxDeviceRef {
  source: string;
  target: string;
  fstype: string;
  options: string;
  bind: boolean;
}

/** A packet was dropped by netfilter (iptables/ip6tables). */
export interface TtyWrittenPayload extends LinuxDeviceRef {
  tty: string;
  text: string;
}

export interface FirewallDropPayload extends LinuxDeviceRef {
  hostname: string;
  inIface?: string;
  outIface?: string;
  sourceIp: string;
  destinationIp: string;
  sourcePort: number;
  destinationPort: number;
  protocol: string;
  verdict: 'accept' | 'drop' | 'reject';
  chain: string;
}

// ── Discriminated union ────────────────────────────────────────────────

export type LinuxProcessServiceDomainEvent =
  | { topic: 'linux.process.spawned'; payload: ProcessSpawnedPayload }
  | { topic: 'linux.process.exited'; payload: ProcessExitedPayload }
  | { topic: 'linux.process.state-changed'; payload: ProcessStateChangedPayload }
  | { topic: 'linux.process.signalled'; payload: ProcessSignalledPayload }
  | { topic: 'linux.process.reaped'; payload: ProcessReapedPayload }
  | { topic: 'linux.process.priority-changed'; payload: ProcessPriorityChangedPayload }
  | { topic: 'linux.service.starting'; payload: ServiceRef }
  | { topic: 'linux.service.stopping'; payload: ServiceRef }
  | { topic: 'linux.service.reloading'; payload: ServiceRef }
  | { topic: 'linux.service.started'; payload: ServiceLifecyclePayload }
  | { topic: 'linux.service.finished'; payload: ServiceRef }
  | { topic: 'linux.service.stopped'; payload: ServiceLifecyclePayload }
  | { topic: 'linux.service.restarted'; payload: ServiceLifecyclePayload }
  | { topic: 'linux.service.reloaded'; payload: ServiceLifecyclePayload }
  | { topic: 'linux.service.state-changed'; payload: ServiceStateChangedPayload }
  | { topic: 'linux.service.enabled'; payload: ServiceEnablementChangedPayload }
  | { topic: 'linux.service.disabled'; payload: ServiceEnablementChangedPayload }
  | { topic: 'linux.service.masked'; payload: ServiceEnablementChangedPayload }
  | { topic: 'linux.service.unmasked'; payload: ServiceEnablementChangedPayload }
  | { topic: 'linux.service.failed'; payload: ServiceFailedPayload }
  | { topic: 'linux.service.message'; payload: ServiceMessagePayload }
  | { topic: 'linux.service.start-declined'; payload: ServiceStartDeclinedPayload }
  | { topic: 'linux.service.unit-file-problem'; payload: ServiceRef & { text: string; priority: number } }
  | { topic: 'linux.service.main-exited'; payload: ServiceMainExitedPayload }
  | { topic: 'linux.service.control-exited'; payload: ServiceControlExitedPayload }
  | { topic: 'linux.service.restart-scheduled'; payload: ServiceRestartScheduledPayload }
  | { topic: 'linux.service.start-limited'; payload: ServiceStartLimitedPayload }
  | { topic: 'linux.service.condition-unmet'; payload: ServiceConditionUnmetPayload }
  | { topic: 'linux.port.bound'; payload: PortBoundPayload }
  | { topic: 'linux.port.released'; payload: PortReleasedPayload }
  | { topic: 'linux.fs.accessed'; payload: FileAccessedPayload }
  | { topic: 'linux.syscall.invoked'; payload: SyscallInvokedPayload }
  | { topic: 'linux.mount.mounted'; payload: MountChangedPayload }
  | { topic: 'linux.mount.unmounted'; payload: MountChangedPayload }
  | { topic: 'linux.firewall.drop'; payload: FirewallDropPayload }
  | { topic: 'linux.tty.written'; payload: TtyWrittenPayload };
