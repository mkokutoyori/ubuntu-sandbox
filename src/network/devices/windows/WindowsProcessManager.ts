/**
 * Windows Process Manager — simulates the Windows process table.
 *
 * Models realistic process behavior:
 *   - Dynamic process table with PIDs, memory, CPU, parent-child relationships
 *   - Process ownership (SYSTEM, NetworkService, LocalService, current user)
 *   - Session tracking (0=Services, 1=Console)
 *   - Critical process protection (csrss, lsass, smss, etc.)
 *   - Service-to-process linking (svchost.exe hosts multiple services)
 *   - Process creation/termination with child cascade (/T tree kill)
 */

import { WIN32_MESSAGES } from './Win32Messages';
import { simulationNowMs } from '@/network/core/SystemClock';

import { SHARED_HOST_IMAGES, type ServiceProcessHost, type WindowsService, type WindowsServiceManager } from './WindowsServiceManager';
import type { IEventBus } from '@/events/EventBus';
import type { ListenerIdentity } from '@/network/tcp/ListenerSocketSink';

export const SYSTEM_PID = 4;

export type ProcessSession = 'Services' | 'Console';

export interface TransientProgram {
  readonly name: string;
  readonly imagePath: string;
  readonly ppid: number;
  readonly parentName: string;
  readonly owner: string;
  readonly commandLine: string;
  readonly elevation?: 'full' | 'default' | 'limited';
}

export interface WindowsProcess {
  pid: number;
  startedAtMs?: number;
  name: string;
  ppid: number;
  /**
   * Ligne de commande complète. Par défaut le seul nom de l'image, ce
   * qu'est bien la ligne de commande d'un processus lancé sans
   * argument ; les appelants qui en ont une vraie la passent.
   */
  commandLine?: string;
  imagePath?: string;
  session: ProcessSession;
  sessionId: number;
  owner: string;
  /** Handles count */
  handles: number;
  /** Non-paged memory (KB) */
  npmK: number;
  /** Paged memory (KB) */
  pmK: number;
  /** Working set (KB) */
  wsK: number;
  /** CPU time (seconds) */
  cpuSec: number;
  /** Thread count */
  threads: number;
  /** Point-in-time CPU utilization (0-100), independent of cumulative cpuSec */
  cpuPercent: number;
  /** Status: Running, Not Responding */
  status: 'Running' | 'Not Responding';
  /** Window title (for /V verbose) */
  windowTitle: string;
  /** If true, cannot be killed even with /F */
  critical: boolean;
  /** If true, only admin can kill */
  systemOwned: boolean;
  /** Service names hosted by this process (for svchost instances) */
  hostedServices: string[];
  /** Per-simulated-second resource drift — undefined means static (no leak). */
  leakProfile?: ProcessLeakProfile;
  /**
   * Real UAC token-elevation context (PRD-Winlogon.md §2.1 P5), when a
   * caller knows it: `'full'` — launched under an explicit `runas`
   * elevation; `'default'` — a session already opened directly as
   * administrator (no `runas` involved); `'limited'` — an
   * Administrators-group member running *without* elevating (UAC's
   * filtered token, %%1938). Undefined when no caller has this context
   * (most spawns) — `WindowsSecurityAudit.processCreated` then falls
   * back to its own name-based heuristic, exactly as before this field
   * existed.
   */
  elevation?: 'full' | 'default' | 'limited';
}

/** Per-second growth rates driving a simulated resource leak (Get-Counter /
 *  WMI perf-class scenarios). Set via `WindowsProcessManager.setLeakProfile`
 *  and applied by `advanceTime` as the device's simulated clock moves. */
export interface ProcessLeakProfile {
  wsKPerSec: number;
  handlesPerSec: number;
  threadsPerSec: number;
  cpuPercentPerSec: number;
  /** Ceiling for cpuPercent growth. Defaults to 100. */
  cpuPercentCap?: number;
}

const SERVICES_EXE_PID = 620;

const processOwnerOf = (account: string): string => (/^(\.\\)?LocalSystem$/i.test(account) || account === '' ? 'NT AUTHORITY\\SYSTEM' : account);

const CRITICAL_PROCESSES = new Set([
  'system', 'smss.exe', 'csrss.exe', 'wininit.exe',
  'winlogon.exe', 'services.exe', 'lsass.exe',
]);

export class WindowsProcessManager implements ServiceProcessHost {
  private processes: Map<number, WindowsProcess> = new Map();
  private sharedHostOf: Map<string, number> = new Map();
  private spawnedHosts: Set<number> = new Set();
  private nextPid = 100;
  /** Reactive sink — null until the device attaches its bus. */
  private bus: IEventBus | null = null;
  private deviceId = '';

  /** The service controller and the device's simulated clock — wired once
   *  so a killed process that hosted a service is reported as a crash
   *  (SCM recovery actions), not a graceful `Stop-Service`. */
  private serviceManager: WindowsServiceManager | null = null;
  private nowMs: () => number = () => simulationNowMs();

  constructor() {
    this.initDefaults();
  }

  attachServiceManager(mgr: WindowsServiceManager, nowMs: () => number): void {
    this.serviceManager = mgr;
    this.nowMs = nowMs;
    mgr.attachProcessHost(this);
  }

  /**
   * Attach the device event bus so process spawn / termination is published.
   * The reactive security-audit projection journals 4688 / 4689 entries.
   */
  attachBus(bus: IEventBus, deviceId: string): void {
    this.bus = bus;
    this.deviceId = deviceId;
  }

  private publishProcess(pid: number, name: string, started: boolean, forced = false): void {
    const proc = this.processes.get(pid);
    this.bus?.publish({
      topic: started ? 'windows.process.started' : 'windows.process.stopped',
      payload: {
        deviceId: this.deviceId, pid, name, started,
        ppid: proc?.ppid,
        parentName: proc ? this.processes.get(proc.ppid)?.name : undefined,
        owner: proc?.owner,
        commandLine: proc?.commandLine,
        imagePath: proc?.imagePath,
        elevation: proc?.elevation,
        forced,
      },
    });
  }

  private initDefaults(): void {
    // Kernel / boot chain
    this.addSystem(0, 'System Idle Process', 0, 0, 8, 0, 0, 0);
    this.addSystem(SYSTEM_PID, 'System', 0, 0, 144, 100, 0.5, 0);
    this.addSystem(108, 'Registry', 4, 0, 4096, 48, 0, 0);
    this.addSystem(340, 'smss.exe', 4, 0, 1024, 56, 0, 0);

    // Session 0 system processes
    this.addSystem(472, 'csrss.exe', 340, 0, 4608, 590, 2.1, 0);
    this.addSystem(548, 'wininit.exe', 340, 0, 3584, 152, 0, 0);
    this.addSystem(560, 'csrss.exe', 548, 1, 5120, 468, 1.2, 1); // Session 1 csrss
    this.addSystem(596, 'winlogon.exe', 548, 1, 6656, 256, 0.1, 1);
    this.addSystem(620, 'services.exe', 548, 0, 7168, 680, 1.5, 0);
    this.addSystem(636, 'lsass.exe', 548, 0, 10240, 820, 3.2, 0);

    // svchost.exe instances — each hosts a group of services
    this.addSvchost(784, [0, 'NT AUTHORITY\\SYSTEM'], ['RpcSs', 'RpcEptMapper']);
    this.addSvchost(836, [0, 'NT AUTHORITY\\NetworkService'], ['Dnscache', 'NetBT', 'LanmanWorkstation']);
    this.addSvchost(912, [0, 'NT AUTHORITY\\LocalService'], ['EventLog', 'W32Time']);
    this.addSvchost(964, [0, 'NT AUTHORITY\\SYSTEM'], ['LSM', 'Schedule', 'Themes', 'Winmgmt', 'LanmanServer', 'iphlpsvc']);
    this.addSvchost(1048, [0, 'NT AUTHORITY\\LocalService'], ['Dhcp', 'AudioSrv']);
    this.addSvchost(1096, [0, 'NT AUTHORITY\\NetworkService'], ['TermService']);
    this.addSvchost(1100, [0, 'NT AUTHORITY\\SYSTEM'], ['SamSs', 'CryptSvc']);
    this.addSvchost(1168, [0, 'NT AUTHORITY\\LocalService'], ['mpssvc']);

    // Desktop Window Manager
    this.addProcess(1024, 'dwm.exe', 560, 'Console', 1,
      'Window Manager\\DWM-1', 980, 18, 45056, 132000, 8.4, 'Running', 'DWM', true, true);

    // User-mode system processes
    this.addProcess(1400, 'taskhostw.exe', 964, 'Console', 1,
      'NT AUTHORITY\\SYSTEM', 210, 8, 5120, 12800, 0.2, 'Running', 'Task Host Window', false, true);
    this.addProcess(1560, 'RuntimeBroker.exe', 784, 'Console', 1,
      'NT AUTHORITY\\SYSTEM', 340, 14, 12288, 28000, 0.8, 'Running', '', false, true);

    // User processes
    this.addProcess(2848, 'explorer.exe', 596, 'Console', 1,
      '{USER}', 2100, 65, 65536, 145000, 12.3, 'Running', 'Windows Explorer', false, false);
    this.addProcess(5120, 'cmd.exe', 2848, 'Console', 1,
      '{USER}', 48, 3, 3072, 5200, 0.1, 'Running', 'Command Prompt', false, false);
    this.addProcess(5132, 'conhost.exe', 5120, 'Console', 1,
      '{USER}', 180, 10, 10240, 18400, 0.3, 'Running', 'Console Window Host', false, false);

    // Service-specific processes (non-svchost)
    this.addProcess(1800, 'spoolsv.exe', 620, 'Services', 0,
      'NT AUTHORITY\\SYSTEM', 420, 12, 8192, 18000, 0.5, 'Running', '', false, true,
      ['Spooler']);
    this.addProcess(2340, 'MsMpEng.exe', 620, 'Services', 0,
      'NT AUTHORITY\\SYSTEM', 780, 32, 172032, 214000, 6.2, 'Running', '', true, true,
      ['WinDefend']);
    this.addProcess(1088, 'sshd.exe', 620, 'Services', 0,
      'NT AUTHORITY\\SYSTEM', 260, 12, 8192, 18000, 0.4, 'Running', 'OpenSSH SSH Server', false, true,
      ['sshd']);
  }

  private addSystem(
    pid: number, name: string, ppid: number, sessionId: number,
    wsK: number, handles: number, cpuSec: number, si: number
  ): void {
    this.addProcess(pid, name, ppid, sessionId === 0 ? 'Services' : 'Console', sessionId,
      'NT AUTHORITY\\SYSTEM', handles, 4, wsK, wsK * 2, cpuSec, 'Running', '', true, true);
    if (pid >= this.nextPid) this.nextPid = pid + 4;
  }

  private addSvchost(pid: number, [sessionId, owner]: [number, string], services: string[]): void {
    const wsK = 8192 + services.length * 2048;
    this.addProcess(pid, 'svchost.exe', 620, sessionId === 0 ? 'Services' : 'Console', sessionId,
      owner, 300 + services.length * 50, 8 + services.length * 2, wsK, wsK * 1.5,
      services.length * 0.3, 'Running', '', false, true, services);
    if (pid >= this.nextPid) this.nextPid = pid + 4;
  }

  private addProcess(
    pid: number, name: string, ppid: number,
    session: ProcessSession, sessionId: number,
    owner: string, handles: number, npmK: number,
    pmK: number, wsK: number, cpuSec: number,
    status: 'Running' | 'Not Responding', windowTitle: string,
    critical: boolean, systemOwned: boolean,
    hostedServices: string[] = []
  ): void {
    this.processes.set(pid, {
      pid, startedAtMs: this.nowMs(), name, ppid, session, sessionId, owner,
      handles, npmK, pmK, wsK, cpuSec,
      threads: Math.max(1, Math.round(handles / 15)),
      cpuPercent: Math.min(100, cpuSec * 2),
      status, windowTitle,
      critical, systemOwned, hostedServices,
    });
    if (pid >= this.nextPid) this.nextPid = pid + 4;
  }

  // ─── Queries ─────────────────────────────────────────────────────

  getProcess(pid: number): WindowsProcess | undefined {
    return this.processes.get(pid);
  }

  getProcessesByName(name: string): WindowsProcess[] {
    const lower = name.toLowerCase().replace(/\.exe$/, '');
    return [...this.processes.values()].filter(p =>
      p.name.toLowerCase().replace(/\.exe$/, '') === lower
    );
  }

  getAllProcesses(): WindowsProcess[] {
    return [...this.processes.values()].sort((a, b) => a.pid - b.pid);
  }

  getChildren(pid: number): WindowsProcess[] {
    return [...this.processes.values()].filter(p => p.ppid === pid);
  }

  /** Recursively collect all descendants */
  getDescendants(pid: number): WindowsProcess[] {
    const result: WindowsProcess[] = [];
    const children = this.getChildren(pid);
    for (const child of children) {
      result.push(child);
      result.push(...this.getDescendants(child.pid));
    }
    return result;
  }

  /**
   * Deterministic per-process "random" stat. Seeding by name+pid (both
   * identical across two devices running the same script) makes Get-Process
   * memory/handles reproducible AND coherent between the debug pc and
   * server transcripts, instead of Math.random() drift.
   */
  private statFor(name: string, pid: number, salt: number, min: number, range: number): number {
    let h = 2166136261 >>> 0;
    const s = `${name}:${pid}:${salt}`;
    for (let i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 16777619) >>> 0;
    }
    return min + (h % range);
  }

  // ─── Process Lifecycle ──────────────────────────────────────────

  allocatePid(): number {
    const pid = this.nextPid;
    this.nextPid += 4; // Windows PIDs are multiples of 4
    return pid;
  }

  /** Spawn a new process (used by service start, etc.) */
  spawnProcess(name: string, ppid: number, owner: string, opts: {
    session?: ProcessSession; sessionId?: number; hostedServices?: string[];
    systemOwned?: boolean; commandLine?: string; imagePath?: string; elevation?: 'full' | 'default' | 'limited';
  } = {}): WindowsProcess {
    const pid = this.allocatePid();
    const proc: WindowsProcess = {
      pid, startedAtMs: this.nowMs(), name, ppid,
      session: opts.session ?? 'Services',
      sessionId: opts.sessionId ?? 0,
      owner,
      handles: this.statFor(name, pid, 0, 50, 200),
      npmK:    this.statFor(name, pid, 1, 4, 10),
      pmK:     this.statFor(name, pid, 2, 2048, 8192),
      wsK:     this.statFor(name, pid, 3, 4096, 16384),
      cpuSec: 0,
      threads: this.statFor(name, pid, 4, 3, 12),
      cpuPercent: 0,
      status: 'Running',
      windowTitle: '',
      critical: false,
      systemOwned: opts.systemOwned ?? false,
      hostedServices: opts.hostedServices ?? [],
      commandLine: opts.commandLine ?? name,
      imagePath: opts.imagePath,
      elevation: opts.elevation,
    };
    this.processes.set(pid, proc);
    this.publishProcess(pid, name, true);
    return proc;
  }

  announceTransient(program: TransientProgram): () => void {
    const pid = this.allocatePid();
    const announce = (started: boolean): void => {
      this.bus?.publish({
        topic: started ? 'windows.process.started' : 'windows.process.stopped',
        payload: { deviceId: this.deviceId, pid, started, forced: false, ...program },
      });
    };
    announce(true);
    return () => announce(false);
  }

  /**
   * Kill a process.
   * Returns error string or '' on success.
   */
  killProcess(pid: number, force: boolean, isAdmin: boolean): string {
    const proc = this.processes.get(pid);
    if (!proc) return `ERROR: The process with PID ${pid} was not found.`;
    if (proc.systemOwned && !isAdmin) return `ERROR: Access is denied.`;
    if (proc.critical) return `ERROR: The process "${proc.name}" with PID ${pid} could not be terminated.\nReason: ${WIN32_MESSAGES.get(5)}`;

    this.publishProcess(pid, proc.name, false, force);
    this.processes.delete(pid);
    for (const serviceName of proc.hostedServices) {
      this.sharedHostOf.delete(serviceName.toLowerCase());
      this.serviceManager?.recordCrash(serviceName, this.nowMs());
    }
    return '';
  }

  /**
   * Kill by image name.
   * Returns error string or success message.
   */
  killByName(name: string, force: boolean, isAdmin: boolean, treeKill: boolean): string {
    const procs = this.getProcessesByName(name);
    if (procs.length === 0) return `ERROR: The process "${name}" was not found.`;

    const results: string[] = [];
    for (const proc of procs) {
      if (treeKill) {
        // Kill descendants first
        const descendants = this.getDescendants(proc.pid);
        for (const child of descendants.reverse()) {
          const err = this.killProcess(child.pid, force, isAdmin);
          if (!err) results.push(`SUCCESS: The process "${child.name}" with PID ${child.pid} has been terminated.`);
        }
      }
      const err = this.killProcess(proc.pid, force, isAdmin);
      if (err) {
        results.push(err);
      } else {
        results.push(`SUCCESS: The process "${proc.name}" with PID ${proc.pid} has been terminated.`);
      }
    }
    return results.join('\n');
  }

  onServiceStopped(serviceName: string): void {
    const lower = serviceName.toLowerCase();
    for (const proc of [...this.processes.values()]) {
      const idx = proc.hostedServices.findIndex(s => s.toLowerCase() === lower);
      if (idx === -1) continue;
      const shared = SHARED_HOST_IMAGES.has(proc.name.toLowerCase());
      if (!shared && proc.hostedServices.length === 1) {
        this.exit(proc);
        continue;
      }
      proc.hostedServices.splice(idx, 1);
      if (!shared) continue;
      this.sharedHostOf.set(lower, proc.pid);
      if (proc.hostedServices.length === 0 && this.spawnedHosts.delete(proc.pid)) this.exit(proc);
    }
  }

  onServiceStarted(service: WindowsService): void {
    if (this.getPidForService(service.name) !== 0) return;
    const lower = service.name.toLowerCase();
    const image = service.processName.toLowerCase();
    if (!SHARED_HOST_IMAGES.has(image)) {
      this.spawnProcess(service.processName, SERVICES_EXE_PID, processOwnerOf(service.account), {
        hostedServices: [service.name], systemOwned: true, commandLine: service.binaryPath, imagePath: service.launchedImage,
      });
      return;
    }
    const remembered = this.processes.get(this.sharedHostOf.get(lower) ?? -1);
    const host = remembered?.name.toLowerCase() === image ? remembered : this.getProcessesByName(image)[0];
    if (host && (image === 'lsass.exe' || remembered)) {
      host.hostedServices.push(service.name);
      return;
    }
    const spawned = this.spawnProcess(service.processName, SERVICES_EXE_PID, processOwnerOf(service.account), {
      hostedServices: [service.name], systemOwned: true, commandLine: service.binaryPath,
    });
    this.spawnedHosts.add(spawned.pid);
  }

  runningImages(): string[] {
    return [...this.processes.values()].flatMap(proc => (proc.imagePath === undefined ? [] : [proc.imagePath]));
  }

  endProcess(pid: number): void {
    const proc = this.processes.get(pid);
    if (proc !== undefined) this.exit(proc);
  }

  private exit(proc: WindowsProcess): void {
    this.publishProcess(proc.pid, proc.name, false);
    this.processes.delete(proc.pid);
  }

  qualifiedOwner(proc: WindowsProcess, currentUser: string, hostname: string): string {
    const owner = proc.owner === '{USER}' ? currentUser : proc.owner;
    return owner.includes('\\') ? owner : `${hostname}\\${owner}`;
  }

  identityOfService(serviceName: string): ListenerIdentity {
    const identity = this.identityOf(this.processes.get(this.getPidForService(serviceName)));
    return identity.pid === undefined ? identity : { ...identity, service: serviceName };
  }

  identityOfImage(image: string): ListenerIdentity {
    return this.identityOf(this.getProcessesByName(image)[0]);
  }

  private identityOf(proc: WindowsProcess | undefined): ListenerIdentity {
    return proc ? { pid: proc.pid, processName: proc.name } : {};
  }

  /** PID of the process hosting a given service, or 0 if none is running. */
  getPidForService(serviceName: string): number {
    for (const p of this.processes.values()) {
      if (p.hostedServices.some(s => s.toLowerCase() === serviceName.toLowerCase())) return p.pid;
    }
    return 0;
  }

  /** Attach (or clear, passing undefined) a resource-drift profile to a process. */
  setLeakProfile(pid: number, profile: ProcessLeakProfile | undefined): void {
    const proc = this.processes.get(pid);
    if (!proc) return;
    proc.leakProfile = profile;
  }

  /** Apply every process's leak profile for `deltaMs` of simulated time. */
  advanceTime(deltaMs: number): void {
    const deltaSec = deltaMs / 1000;
    if (deltaSec <= 0) return;
    for (const proc of this.processes.values()) {
      const profile = proc.leakProfile;
      if (!profile) continue;
      proc.wsK += profile.wsKPerSec * deltaSec;
      proc.handles = Math.max(0, Math.round(proc.handles + profile.handlesPerSec * deltaSec));
      proc.threads = Math.max(1, Math.round(proc.threads + profile.threadsPerSec * deltaSec));
      const cap = profile.cpuPercentCap ?? 100;
      proc.cpuPercent = Math.min(cap, proc.cpuPercent + profile.cpuPercentPerSec * deltaSec);
      proc.cpuSec += (proc.cpuPercent / 100) * deltaSec;
    }
  }
}
