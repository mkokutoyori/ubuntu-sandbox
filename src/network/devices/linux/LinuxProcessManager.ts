/**
 * LinuxProcessManager — Realistic process table for the Linux sandbox.
 *
 * Models a Linux process table with PIDs, parent/child relationships,
 * states, signals, and per-process metadata. Backs the ps/top/kill/pgrep
 * commands and lets the service manager track daemon PIDs.
 *
 * Not a real scheduler — processes do not consume CPU time on their own.
 * State transitions are driven by explicit calls (spawn, kill, setState).
 *
 * Every mutation also publishes a deviceId-scoped domain event on the
 * injected {@link IEventBus} (no-op until a bus is attached), so the
 * process table can drive a live UI panel, supervisors, or telemetry
 * without the manager knowing those consumers exist (Dependency
 * Inversion + Observer).
 */

import { copyRlimits, initRlimits, rlimitOf, serviceRlimits } from './limits/ResourceLimits';
import { simulationNowMs } from '../../core/SystemClock';
import type { IEventBus } from '@/events/EventBus';
import type { LinuxProcessServiceDomainEvent } from './events';
import type { OSProcess } from '../os/OSProcess';
import { LinuxProcess } from './process/LinuxProcess';
import { UninterruptibleSleepTable } from './process/UninterruptibleSleep';
import { titledArguments } from './service/DaemonProcesses';
import { footprintOf } from './process/ProcessFootprint';
import { chooseAddressLayout, type AddressLayout } from './process/AddressSpace';
import { NO_IMAGE, NO_IMAGES, type ImageLoader, type ProgramImage } from './process/ProgramImages';
import { descriptorCount, type DescriptorSources } from './process/FileDescriptorTable';

/** Linux process states as reported by ps. */
export type ProcessState =
  | 'R' // Running
  | 'S' // Sleeping (interruptible)
  | 'D' // Uninterruptible sleep (disk wait)
  | 'Z' // Zombie
  | 'T' // Stopped (by signal)
  | 'I'; // Idle kernel thread

/** Standard POSIX signals supported by the simulator. */
export type Signal =
  | 'SIGHUP'
  | 'SIGINT'
  | 'SIGQUIT'
  | 'SIGKILL'
  | 'SIGTERM'
  | 'SIGSTOP'
  | 'SIGTSTP'
  | 'SIGTTIN'
  | 'SIGTTOU'
  | 'SIGCONT'
  | 'SIGUSR1'
  | 'SIGUSR2'
  | 'SIGPIPE'
  | 'SIGALRM'
  | 'SIGCHLD';

/** Map signal name → POSIX number, used by `kill -l` style listings. */
export const SIGNAL_NUMBERS: Record<Signal, number> = {
  SIGHUP: 1,
  SIGINT: 2,
  SIGQUIT: 3,
  SIGKILL: 9,
  SIGTERM: 15,
  SIGSTOP: 19,
  SIGTSTP: 20,
  SIGTTIN: 21,
  SIGTTOU: 22,
  SIGCONT: 18,
  SIGUSR1: 10,
  SIGUSR2: 12,
  SIGPIPE: 13,
  SIGALRM: 14,
  SIGCHLD: 17,
};

/** Snapshot of a single process in the simulated table. */
type ProcessInfoRequired =
  | 'pid' | 'ppid' | 'pgid' | 'sid' | 'uid' | 'gid' | 'user'
  | 'command' | 'comm' | 'args' | 'startTime' | 'cpuTime'
  | 'vsize' | 'rss' | 'tty' | 'nice' | 'priority' | 'cwd' | 'exe';

type ProcessInfoOptional =
  | 'serviceName' | 'schedPolicy' | 'rtPriority' | 'ioClass' | 'ioClassData' | 'cpuAffinity'
  | 'numThreads';

export type ProcessInfo =
  & Pick<OSProcess, ProcessInfoRequired>
  & Partial<Pick<OSProcess, ProcessInfoOptional>>
  & { state: ProcessState; addressLayout?: AddressLayout };

/** Options for spawning a new process. */
export interface SpawnOptions {
  /** Full command line, e.g. "/usr/sbin/sshd -D". */
  command: string;
  user: string;
  uid: number;
  gid: number;
  ppid?: number;
  forkedBy?: number;
  tty?: string;
  cwd?: string;
  nice?: number;
  /** Override comm; default is basename of argv[0]. */
  comm?: string;
  exe?: string;
  /** Service unit name (if spawned by systemd). */
  serviceName?: string;
  /** Initial virtual memory in KB. */
  vsize?: number;
  /** Initial resident memory in KB. */
  rss?: number;
  /** Environment of the new process; a child inherits its parent's when omitted. */
  environ?: Readonly<Record<string, string>>;
  threads?: number;
}

/** Filter criteria for `list()`. */
export interface ProcessFilter {
  user?: string;
  uid?: number;
  ppid?: number;
  state?: ProcessState;
  comm?: string;
  serviceName?: string;
}

export const TASK_COMM_LEN = 16;

export function kernelComm(comm: string): string {
  return comm.replace(/^\[(.*)\]$/, '$1').slice(0, TASK_COMM_LEN - 1);
}

/** PID 1 — init/systemd is special and cannot be killed. */
export const INIT_PID = 1;

/** PID 2 — kthreadd. Special-cased like init: cannot be killed. */
export const KTHREADD_PID = 2;

export function isKernelThread({ pid, ppid }: { readonly pid: number; readonly ppid: number }): boolean {
  return pid === KTHREADD_PID || ppid === KTHREADD_PID;
}

const INIT_ENVIRON: Readonly<Record<string, string>> = { HOME: '/', init: '/sbin/init', TERM: 'linux' };

/** Ubuntu's kernel.pid_max — wraparound boundary for PID allocation. */
export const PID_MAX = 4194304;
export const PID_MAX_MINIMUM = 301;

const KERNEL_THREADS: ReadonlyArray<{ comm: string; state: ProcessState }> = [
  { comm: '[rcu_gp]', state: 'S' },
  { comm: '[rcu_par_gp]', state: 'S' },
  { comm: '[slub_flushwq]', state: 'I' },
  { comm: '[netns]', state: 'S' },
  { comm: '[kworker/0:0-events]', state: 'I' },
  { comm: '[kworker/0:1-events]', state: 'I' },
  { comm: '[kworker/1:0-events]', state: 'I' },
  { comm: '[mm_percpu_wq]', state: 'I' },
  { comm: '[ksoftirqd/0]', state: 'S' },
  { comm: '[migration/0]', state: 'S' },
  { comm: '[cpuhp/0]', state: 'S' },
  { comm: '[kdevtmpfs]', state: 'S' },
  { comm: '[kauditd]', state: 'S' },
  { comm: '[khungtaskd]', state: 'S' },
  { comm: '[oom_reaper]', state: 'S' },
  { comm: '[writeback]', state: 'I' },
  { comm: '[kcompactd0]', state: 'S' },
  { comm: '[kswapd0]', state: 'S' },
  { comm: '[jbd2/sda1-8]', state: 'S' },
];

function inheritScheduling(child: LinuxProcess, parent: LinuxProcess): void {
  child.cpuAffinity = parent.cpuAffinity;
  child.ioClass = parent.ioClass;
  child.ioClassData = parent.ioClassData;
  child.oomScoreAdj = parent.oomScoreAdj;
  child.oomScoreAdjMin = parent.oomScoreAdjMin;
  if (parent.schedResetOnFork) {
    if (child.nice < 0) {
      child.nice = 0;
      child.priority = 20;
    }
    return;
  }
  child.schedPolicy = parent.schedPolicy;
  child.rtPriority = parent.rtPriority;
}
const STOP_SIGNALS: ReadonlySet<Signal> = new Set(['SIGSTOP', 'SIGTSTP', 'SIGTTIN', 'SIGTTOU']);
const DELIVERED_WHILE_STOPPED: ReadonlySet<Signal> = new Set(['SIGKILL', 'SIGCONT']);

export class LinuxProcessManager {
  private nowMs: () => number = simulationNowMs;

  setClock(now: () => number): void { this.nowMs = now; }

  private processes = new Map<number, LinuxProcess>();
  tableVersion = 0;
  private nextPid = 2;
  private pidMaxValue = PID_MAX;
  /** Reactive sink — null until a device attaches its bus. */
  private bus: IEventBus | null = null;
  private deviceId = '';

  constructor() {
    this.bootstrapInit();
  }

  /**
   * Attach the owning device's event bus so process mutations become
   * observable. Idempotent; safe to call before or after bootstrap.
   */
  attachBus(bus: IEventBus, deviceId: string): void {
    this.bus = bus;
    this.deviceId = deviceId;
  }

  private publish(event: LinuxProcessServiceDomainEvent): void {
    this.bus?.publish(event);
  }

  /** Reset to initial state (only PID 1 running). Used by tests / reboot. */
  reset(): void {
    for (const pid of [...this.processes.keys()]) this.forgetProcess(pid);
    this.nextPid = 2;
    this.bootstrapInit();
  }

  private addressLayoutChooser: () => AddressLayout = () => chooseAddressLayout(2);

  setAddressLayoutChooser(chooser: () => AddressLayout): void {
    this.addressLayoutChooser = chooser;
  }

  private images: ImageLoader = NO_IMAGES;

  setImageLoader(loader: ImageLoader): void {
    this.images = loader;
    this.mapMissingImages();
  }

  imageOf(pid: number): ProgramImage {
    const process = this.processes.get(pid);
    return process instanceof LinuxProcess ? process.image ?? NO_IMAGE : NO_IMAGE;
  }

  execute(process: LinuxProcess, program: string): void {
    process.exe = program;
    const replaced = process.image;
    process.image = this.images.load(program);
    if (replaced !== null) this.images.unload(replaced);
  }

  reexecuteInit(): void {
    const init = this.processes.get(INIT_PID);
    if (init instanceof LinuxProcess) this.execute(init, init.exe);
  }

  mapMissingImages(): void {
    for (const process of this.processes.values()) {
      if (process instanceof LinuxProcess && (process.image?.exe ?? null) === null) process.image = this.images.load(process.exe);
    }
  }

  private forgetProcess(pid: number): void {
    const process = this.processes.get(pid);
    if (process instanceof LinuxProcess && process.image !== null) this.images.unload(process.image);
    this.processes.delete(pid);
  }

  private labelAfterExec: (parent: string | null, program: string) => string | null = (parent) => parent;

  setLabelTransition(transition: (parent: string | null, program: string) => string | null): void {
    this.labelAfterExec = transition;
  }

  /** Spawn a new process and return its info. */
  spawn(opts: SpawnOptions): LinuxProcess {
    const pid = this.reservePid();
    const tokens = tokenizeCommand(opts.command);
    const argv0 = tokens[0] || opts.command;
    const exe = opts.exe ?? argv0;
    const comm = opts.comm ?? basename(exe);
    const args = tokens.slice(1);
    const ppid = opts.ppid ?? INIT_PID;
    const parent = this.processes.get(ppid);
    const forker = this.processes.get(opts.forkedBy ?? ppid);
    const sessionLeader = opts.serviceName !== undefined && opts.ppid === undefined;

    const proc = new LinuxProcess({
      pid,
      ppid,
      pgid: sessionLeader ? pid : parent?.pgid ?? pid,
      sid: sessionLeader ? pid : parent?.sid ?? pid,
      uid: opts.uid,
      gid: opts.gid,
      user: opts.user,
      command: opts.command,
      comm,
      args,
      state: 'S',
      startTime: new Date(this.nowMs()),
      cpuTime: 0,
      vsize: opts.vsize ?? footprintOf(comm).vsize,
      rss: opts.rss ?? footprintOf(comm).rss,
      tty: opts.tty ?? '?',
      // Un enfant HERITE la priorite de son parent — c'est ce qui fait
      // que `nice -n 19 sleep 300 &` laisse le `sleep` a 19, et que
      // `nice -n 3 nice -n 4 nice` rend 7 et non 4.
      nice: opts.nice ?? forker?.nice ?? 0,
      priority: 20 + (opts.nice ?? forker?.nice ?? 0),
      cwd: opts.cwd ?? '/',
      exe,
      serviceName: opts.serviceName,
      numThreads: opts.threads,
    });
    if (forker !== undefined) inheritScheduling(proc, forker);
    proc.securityLabel = this.labelAfterExec(forker?.securityLabel ?? null, exe);
    if (forker !== undefined && forker.pid !== INIT_PID) proc.rlimits = copyRlimits(forker.rlimits);
    else if (opts.serviceName !== undefined) proc.rlimits = serviceRlimits();
    proc.environ = { ...(opts.environ ?? parent?.environ ?? {}) };
    proc.addressLayout = this.addressLayoutChooser();
    proc.image = this.images.load(exe);
    this.processes.set(pid, proc);
    this.tableVersion++;
    this.publish({
      topic: 'linux.process.spawned',
      payload: {
        deviceId: this.deviceId, pid, comm, ppid,
        command: proc.command, user: proc.user, uid: proc.uid,
        serviceName: proc.serviceName,
      },
    });
    return proc;
  }

  redirectStandardStream(pid: number, fd: 0 | 1 | 2, path: string, mode: 'r' | 'w' | 'rw' | 'a'): void {
    const process = this.processes.get(pid);
    if (process instanceof LinuxProcess) process.redirectStandardStream(fd, path, mode);
  }

  holdDescriptor(pid: number, fd: number, path: string, mode: 'r' | 'w' | 'rw' | 'a'): void {
    const process = this.processes.get(pid);
    if (process instanceof LinuxProcess) process.holdDescriptor(fd, path, mode);
  }

  releaseDescriptor(pid: number, fd: number): void {
    const process = this.processes.get(pid);
    if (process instanceof LinuxProcess) process.closeOpenFile(fd);
  }

  replaceImage(pid: number, cwd: string, image: readonly string[] | null): void {
    const process = this.processes.get(pid);
    if (!(process instanceof LinuxProcess)) return;
    process.cwd = cwd;
    if (image === null || image.length === 0) return;
    process.comm = basename(image[0]);
    this.execute(process, image[0]);
    process.command = image.join(' ');
    process.args = image.slice(1);
  }

  setCredentials(pid: number, user: string, uid: number, gid: number): void {
    const process = this.processes.get(pid);
    if (process instanceof LinuxProcess) Object.assign(process, { user, uid, gid, euid: uid, suid: uid, fsuid: uid, egid: gid, sgid: gid, fsgid: gid });
  }

  setCommand(pid: number, command: string, comm?: string): void {
    const process = this.processes.get(pid);
    if (!(process instanceof LinuxProcess) || process.titled !== null) return;
    process.command = command;
    const [program, ...args] = tokenizeCommand(command);
    process.args = args;
    if (comm === undefined) return;
    process.comm = comm;
    this.execute(process, program);
  }

  setTitle(pid: number, title: string, original: readonly string[]): void {
    const process = this.processes.get(pid);
    if (!(process instanceof LinuxProcess)) return;
    process.command = title;
    process.titled = titledArguments(title, original);
  }

  nameThread(pid: number, comm: string): void {
    const process = this.processes.get(pid);
    if (process instanceof LinuxProcess) process.comm = kernelComm(comm);
  }

  openFile(pid: number, path: string, mode: 'r' | 'w' | 'rw' | 'a'): void {
    const process = this.processes.get(pid);
    if (process instanceof LinuxProcess) process.addOpenFile(path, mode);
  }

  /** Look up a process by PID. */
  get(pid: number): LinuxProcess | undefined {
    return this.processes.get(pid);
  }

  /** List processes matching the filter (default: all). */
  list(filter: ProcessFilter = {}): LinuxProcess[] {
    const out: LinuxProcess[] = [];
    for (const p of this.processes.values()) {
      if (filter.user !== undefined && p.user !== filter.user) continue;
      if (filter.uid !== undefined && p.uid !== filter.uid) continue;
      if (filter.ppid !== undefined && p.ppid !== filter.ppid) continue;
      if (filter.state !== undefined && p.state !== filter.state) continue;
      if (filter.comm !== undefined && p.comm !== filter.comm) continue;
      if (filter.serviceName !== undefined && p.serviceName !== filter.serviceName) continue;
      out.push(p);
    }
    return out.sort((a, b) => a.pid - b.pid);
  }

  /**
   * Qui dort en `D`, et les signaux que le noyau a acceptés pour eux sans
   * pouvoir les appliquer (docs/PRD-Pannes.md §F5.7).
   */
  private readonly uninterruptible = new UninterruptibleSleepTable();

  /**
   * Le processus entre en attente ininterruptible sur `resource`. À partir
   * de là, plus aucun signal ne l'atteint — `SIGKILL` compris.
   */
  enterUninterruptibleSleep(pid: number, resource: string): boolean {
    const p = this.processes.get(pid);
    if (!p) return false;
    this.uninterruptible.enter(pid, resource);
    this.transition(p, 'D');
    return true;
  }

  /**
   * La ressource est revenue (ou `umount -l` l'a détachée) : le processus
   * quitte `D` et **encaisse alors tous les signaux mis en attente**, dans
   * l'ordre d'arrivée. C'est le moment où un `kill -9` envoyé dix minutes
   * plus tôt tue enfin le processus — le jeter aurait donné un processus
   * qui survit à sa libération, ce qui n'arrive jamais.
   */
  wakeFromUninterruptibleSleep(pid: number): boolean {
    const p = this.processes.get(pid);
    const queued = this.uninterruptible.wake(pid);
    if (!p) return false;
    this.transition(p, 'S');
    for (const signal of queued) {
      if (!this.processes.has(pid)) break; // un signal précédent l'a tué
      this.kill(pid, signal);
    }
    return true;
  }

  /** Réveille tout ce que cette ressource retenait. */
  wakeAllBlockedOn(resource: string): number[] {
    const pids = this.uninterruptible.pidsBlockedOn(resource);
    for (const pid of pids) this.wakeFromUninterruptibleSleep(pid);
    return pids;
  }

  /** Ce processus est-il hors de portée des signaux ? */
  isUninterruptible(pid: number): boolean {
    return this.uninterruptible.isBlocked(pid);
  }

  /** La ressource qui retient ce processus, pour un diagnostic. */
  uninterruptibleResource(pid: number): string | undefined {
    return this.uninterruptible.resourceFor(pid);
  }

  /** Les signaux acceptés mais pas encore délivrables. */
  pendingSignals(pid: number): readonly Signal[] {
    return this.uninterruptible.pendingFor(pid);
  }

  /**
   * Ce processus peut-il ouvrir un descripteur de plus (§F9.3) ?
   *
   * Le compte vient de `descriptorCount`, la MÊME fonction qui numérote
   * `/proc/<pid>/fd` : compter autrement préparerait une machine où le
   * plafond et la liste ne parlent pas du même processus.
   *
   * root n'est PAS exempt, contrairement à `RLIMIT_NPROC` : le noyau ne
   * fait pas d'exception de capacité pour `RLIMIT_NOFILE`, un démon root
   * qui atteint son plafond se prend `EMFILE` comme tout le monde.
   */
  canOpenDescriptor(pid: number, sources: DescriptorSources): boolean {
    const p = this.processes.get(pid);
    // Processus inconnu : sa rlimit est illisible, donc il n'y a pas de
    // plafond à opposer. Refuser ici transformerait « le processus a
    // disparu » en `EMFILE` — et le noyau qui reprend le port d'un
    // processus mort n'aurait plus le droit de le rendre.
    if (!p) return true;
    return descriptorCount(sources) < rlimitOf(p.rlimits, 'nofile').soft;
  }

  /** Combien de processus vivants appartiennent à cet UID. */
  countForUid(uid: number): number {
    let n = 0;
    for (const p of this.processes.values()) if (p.uid === uid) n++;
    return n;
  }

  /**
   * Un `fork()` de cet UID peut-il aboutir ?
   *
   * root en est exempt, et ce n'est pas une facilité : le noyau saute le
   * contrôle pour qui détient `CAP_SYS_RESOURCE`/`CAP_SYS_ADMIN`
   * (`kernel/fork.c`), ce qui est précisément ce qui laisse un
   * administrateur reprendre la main sur une machine saturée.
   */
  canFork(uid: number, pid: number): boolean {
    const limits = this.processes.get(pid)?.rlimits;
    return uid === 0 || limits === undefined || this.countForUid(uid) < rlimitOf(limits, 'nproc').soft;
  }

  /** Manually transition a process to a new state. */
  setState(pid: number, state: ProcessState): boolean {
    const p = this.processes.get(pid);
    if (!p) return false;
    const from = p.state;
    p.state = state;
    if (from !== state) {
      this.publish({
        topic: 'linux.process.state-changed',
        payload: { deviceId: this.deviceId, pid, comm: p.comm, from, to: state },
      });
    }
    return true;
  }

  accrueCpu(deltaMs: number): void {
    if (deltaMs <= 0) return;
    for (const p of this.processes.values()) {
      if (p.state === 'R') p.cpuTime += deltaMs;
    }
  }

  /**
   * Change a process's nice value (and derived priority), publishing a
   * priority-changed event. Backs `renice` and `nice`.
   */
  renice(pid: number, nice: number): boolean {
    const p = this.processes.get(pid);
    if (!p) return false;
    const oldNice = p.nice;
    p.nice = nice;
    p.priority = 20 + nice;
    if (oldNice !== nice) {
      this.publish({
        topic: 'linux.process.priority-changed',
        payload: { deviceId: this.deviceId, pid, comm: p.comm, oldNice, newNice: nice },
      });
    }
    return true;
  }

  /** Signal-disposition check attached by the owning executor — lets a
   *  trapped signal run its handler instead of the default action. */
  private trapHandlerHook: ((pid: number, signal: Signal) => 'terminated' | 'handled' | 'no-trap') | null = null;

  private readonly daemonTraps = new Map<number, Map<Signal, () => void>>();

  trapSignal(pid: number, signal: Signal, handler: () => void): () => void {
    let traps = this.daemonTraps.get(pid);
    if (traps === undefined) {
      traps = new Map();
      this.daemonTraps.set(pid, traps);
    }
    traps.set(signal, handler);
    return () => {
      this.daemonTraps.get(pid)?.delete(signal);
    };
  }

  private runningShellHook: ((pid: number, signal: Signal) => boolean) | null = null;

  attachRunningShells(receives: (pid: number, signal: Signal) => boolean): void {
    this.runningShellHook = receives;
  }

  attachSignalTrapHandler(fn: (pid: number, signal: Signal) => 'terminated' | 'handled' | 'no-trap'): void {
    this.trapHandlerHook = fn;
  }

  /**
   * Send a signal to a process. Returns true on success.
   *
   * Termination signals (TERM, KILL, INT, QUIT, HUP) remove the process —
   * unless trapped (see {@link trapHandlerHook}), in which case the process
   * only dies if the handler itself calls `exit`. SIGKILL is always fatal.
   * STOP transitions to T; CONT resumes to S. PID 1/2 are protected.
   */
  kill(pid: number, signal: Signal, opts?: { silent?: boolean; redelivered?: boolean }): boolean {
    const p = this.processes.get(pid);
    const delivered = !!p && pid !== INIT_PID && pid !== KTHREADD_PID;
    // `silent` removals (the simulator reaping a process-table overlay entry,
    // e.g. Oracle un-registering a background process) are bookkeeping, not a
    // signal a user or the OS actually delivered — so they don't publish
    // `linux.process.signalled`. Otherwise subscribers can't tell an internal
    // cleanup apart from a real `kill`/`pkill`.
    if (!opts?.silent && !opts?.redelivered) {
      this.publish({
        topic: 'linux.process.signalled',
        payload: { deviceId: this.deviceId, pid, comm: p?.comm ?? '', signal, delivered },
      });
    }
    if (!p) return false;
    if (pid === INIT_PID || pid === KTHREADD_PID) return false;

    // §F5.7 — un processus en attente ininterruptible est hors de portée
    // des signaux, `SIGKILL` compris. Le noyau ACCEPTE le signal (d'où le
    // `true` : `kill` sort avec 0 et l'opérateur n'a aucun message
    // d'erreur, ce qui est précisément ce qui rend la panne déroutante) et
    // l'empile jusqu'à la sortie de `D`.
    if (this.uninterruptible.isBlocked(pid)) {
      this.uninterruptible.queue(pid, signal);
      return true;
    }

    if (p.state === 'T' && opts?.silent !== true && !DELIVERED_WHILE_STOPPED.has(signal)) {
      this.pendingWhileStopped.set(pid, [...(this.pendingWhileStopped.get(pid) ?? []), signal]);
      return true;
    }

    const daemonTrap = this.daemonTraps.get(pid)?.get(signal);
    if (daemonTrap !== undefined) {
      if (opts?.silent) {
        this.publish({
          topic: 'linux.process.signalled',
          payload: { deviceId: this.deviceId, pid, comm: p.comm, signal, delivered: true },
        });
      }
      daemonTrap();
      return true;
    }

    if (opts?.silent !== true && this.runningShellHook?.(pid, signal) === true) return true;

    switch (signal) {
      case 'SIGSTOP':
      case 'SIGTSTP':
      case 'SIGTTIN':
      case 'SIGTTOU':
        this.lastKill.set(pid, signal);
        this.transition(p, 'T');
        return true;
      case 'SIGCONT':
        if (p.state === 'T') {
          this.lastKill.delete(pid);
          this.transition(p, 'S');
          this.deliverPendingAfterStop(pid);
        }
        return true;
      case 'SIGCHLD':
      case 'SIGUSR1':
      case 'SIGUSR2':
      case 'SIGALRM':
      case 'SIGPIPE': {
        // Default disposition for these is ignore or core, but a process
        // may have trapped one — give the hook a chance to actually react.
        this.trapHandlerHook?.(pid, signal);
        return true;
      }
      case 'SIGHUP':
      case 'SIGINT':
      case 'SIGQUIT':
      case 'SIGTERM': {
        const outcome = this.trapHandlerHook?.(pid, signal) ?? 'no-trap';
        if (outcome === 'handled') return true; // trap ran, didn't exit — process lives on
        if (outcome !== 'terminated') this.lastKill.set(pid, signal);
        const reparented = this.terminate(pid);
        this.publish({
          topic: 'linux.process.exited',
          payload: { deviceId: this.deviceId, pid, comm: p.comm, signal, reparented },
        });
        this.notifyKilled(pid, signal);
        return true;
      }
      case 'SIGKILL': {
        this.lastKill.set(pid, signal);
        const reparented = this.terminate(pid);
        this.publish({
          topic: 'linux.process.exited',
          payload: opts?.silent
            ? { deviceId: this.deviceId, pid, comm: p.comm, exitCode: 0, reparented }
            : { deviceId: this.deviceId, pid, comm: p.comm, signal, reparented },
        });
        this.notifyKilled(pid, signal);
        return true;
      }
    }
  }

  resume(pid: number): void {
    if (this.processes.get(pid)?.state === 'T') this.kill(pid, 'SIGCONT');
  }

  private deliverPendingAfterStop(pid: number): void {
    const pending = this.pendingWhileStopped.get(pid) ?? [];
    this.pendingWhileStopped.delete(pid);
    for (const signal of new Set(pending)) {
      if (!STOP_SIGNALS.has(signal)) this.kill(pid, signal, { redelivered: true });
    }
  }

  private readonly pendingWhileStopped = new Map<number, Signal[]>();

  private readonly lastKill = new Map<number, Signal>();

  private readonly killListeners = new Map<number, Set<(signal: Signal) => void>>();

  whenKilled(pid: number, listener: (signal: Signal) => void): () => void {
    const listeners = this.killListeners.get(pid) ?? new Set();
    listeners.add(listener);
    this.killListeners.set(pid, listeners);
    return () => {
      listeners.delete(listener);
      if (listeners.size === 0) this.killListeners.delete(pid);
    };
  }

  private readonly exitListeners = new Map<number, (exitCode: number) => void>();

  whenGone(pid: number, gone: (exitCode: number, signal?: Signal) => void): void {
    const forget = this.whenKilled(pid, (signal) => {
      forget();
      this.exitListeners.delete(pid);
      gone(128 + SIGNAL_NUMBERS[signal], signal);
    });
    this.exitListeners.set(pid, (exitCode) => {
      forget();
      gone(exitCode);
    });
  }

  private notifyKilled(pid: number, signal: Signal): void {
    for (const listener of [...(this.killListeners.get(pid) ?? [])]) listener(signal);
  }

  lastKillSignal(pid: number): Signal | undefined {
    return this.lastKill.get(pid);
  }

  /** Deliver a non-lethal signal (a daemon trapping SIGHUP for reload). */
  deliverSignal(pid: number, signal: Signal): boolean {
    const p = this.processes.get(pid);
    this.publish({
      topic: 'linux.process.signalled',
      payload: { deviceId: this.deviceId, pid, comm: p?.comm ?? '', signal, delivered: !!p },
    });
    return !!p;
  }

  /** The process terminates by itself with an exit status. */
  exit(pid: number, exitCode: number): boolean {
    const p = this.processes.get(pid);
    if (!p || pid === INIT_PID || pid === KTHREADD_PID) return false;
    const reparented = this.terminate(pid);
    this.publish({
      topic: 'linux.process.exited',
      payload: { deviceId: this.deviceId, pid, comm: p.comm, exitCode, reparented },
    });
    const listener = this.exitListeners.get(pid);
    this.exitListeners.delete(pid);
    listener?.(exitCode);
    return true;
  }

  /** Apply a state transition and publish the state-changed event. */
  private transition(p: ProcessInfo, to: ProcessState): void {
    const from = p.state;
    if (from === to) return;
    p.state = to;
    this.publish({
      topic: 'linux.process.state-changed',
      payload: { deviceId: this.deviceId, pid: p.pid, comm: p.comm, from, to },
    });
  }

  /** Reap a zombie process (remove from table). Returns true on success. */
  reap(pid: number): boolean {
    const p = this.processes.get(pid);
    if (!p || p.state !== 'Z') return false;
    this.forgetProcess(pid);
    this.tableVersion++;
    this.publish({
      topic: 'linux.process.reaped',
      payload: { deviceId: this.deviceId, pid, comm: p.comm },
    });
    return true;
  }

  /** Return PIDs of all processes whose comm matches `name` exactly. */
  pidof(name: string): number[] {
    const out: number[] = [];
    for (const p of this.processes.values()) {
      if (p.comm === name) out.push(p.pid);
    }
    return out;
  }

  /** Return PIDs of processes whose comm contains `pattern`. */
  /** `exact` mirrors `pgrep -x`/`pkill -x`: match the whole `comm` field
   *  (real `basename(argv[0])`, ≤15 chars in the kernel), not a substring. */
  pgrep(pattern: string, exact = false): number[] {
    const out: number[] = [];
    for (const p of this.processes.values()) {
      const matches = exact ? p.comm === pattern : (p.comm.includes(pattern) || p.command.includes(pattern));
      if (matches) out.push(p.pid);
    }
    return out;
  }

  /** Send `signal` to all processes whose comm contains `pattern`.
   *  Returns the number of processes signalled. */
  pkill(pattern: string, signal: Signal = 'SIGTERM', exact = false): number {
    const pids = this.pgrep(pattern, exact);
    let count = 0;
    for (const pid of pids) {
      if (this.kill(pid, signal)) count++;
    }
    return count;
  }

  // ─── private helpers ────────────────────────────────────────────────

  private bootstrapInit(): void {
    const init = new LinuxProcess({
      pid: INIT_PID,
      ppid: 0,
      pgid: 1,
      sid: 1,
      uid: 0,
      gid: 0,
      user: 'root',
      command: '/sbin/init',
      comm: 'systemd',
      args: [],
      state: 'S',
      startTime: new Date(this.nowMs()),
      cpuTime: 0,
      vsize: 169000,
      rss: 13000,
      tty: '?',
      nice: 0,
      priority: 20,
      cwd: '/',
      exe: '/lib/systemd/systemd',
      numThreads: 1,
    });
    init.environ = { ...INIT_ENVIRON };
    init.rlimits = initRlimits();
    this.processes.set(INIT_PID, init);
    this.tableVersion++;

    const kthreadd = new LinuxProcess({
      pid: KTHREADD_PID,
      ppid: 0,
      pgid: 0,
      sid: 0,
      uid: 0,
      gid: 0,
      user: 'root',
      command: '[kthreadd]',
      comm: '[kthreadd]',
      args: [],
      state: 'S',
      startTime: new Date(this.nowMs()),
      cpuTime: 0,
      vsize: 0,
      rss: 0,
      tty: '?',
      nice: 0,
      priority: 20,
      cwd: '/',
      exe: '',
      numThreads: 1,
    });
    this.processes.set(KTHREADD_PID, kthreadd);
    this.tableVersion++;

    for (const kt of KERNEL_THREADS) {
      const pid = this.reservePid();
      const proc = new LinuxProcess({
        pid,
        ppid: KTHREADD_PID,
        pgid: 0,
        sid: 0,
        uid: 0,
        gid: 0,
        user: 'root',
        command: kt.comm,
        comm: kt.comm,
        args: [],
        state: kt.state,
        startTime: new Date(this.nowMs()),
        cpuTime: 0,
        vsize: 0,
        rss: 0,
        tty: '?',
        nice: 0,
        priority: 20,
        cwd: '/',
        exe: '',
        numThreads: 1,
      });
      this.processes.set(pid, proc);
      this.tableVersion++;
    }
  }

  get pidMax(): number { return this.pidMaxValue; }

  get latestPid(): number { return this.nextPid - 1; }

  setPidMax(value: number): boolean {
    if (!Number.isInteger(value) || value < PID_MAX_MINIMUM || value > PID_MAX) return false;
    this.pidMaxValue = value;
    if (this.nextPid > value) this.nextPid = 2;
    return true;
  }

  /** Allocate the next free PID, wrapping at PID_MAX. */
  reservePid(): number {
    const start = this.nextPid;
    let candidate = start;
    do {
      if (!this.processes.has(candidate)) {
        this.nextPid = candidate + 1 > this.pidMaxValue ? 2 : candidate + 1;
        return candidate;
      }
      candidate++;
      if (candidate > this.pidMaxValue) candidate = 2;
    } while (candidate !== start);
    throw new Error('No free PIDs available');
  }

  /**
   * Terminate a process and reparent its children to init.
   * Returns the number of children reparented.
   */
  private terminate(pid: number): number {
    // Le pid est recyclable : sans cet oubli, un futur processus héritant
    // du même numéro recevrait le `SIGKILL` destiné à son prédécesseur.
    this.uninterruptible.forget(pid);
    this.pendingWhileStopped.delete(pid);
    this.daemonTraps.delete(pid);
    let reparented = 0;
    for (const child of this.processes.values()) {
      if (child.ppid === pid) {
        child.ppid = INIT_PID;
        reparented++;
      }
    }
    this.forgetProcess(pid);
    this.tableVersion++;
    return reparented;
  }
}

// ─── tokenization helpers ─────────────────────────────────────────────

/** Split a command line into tokens, honoring single and double quotes. */
export function tokenizeCommand(cmd: string): string[] {
  const out: string[] = [];
  let buf = '';
  let quote: '"' | "'" | null = null;
  for (let i = 0; i < cmd.length; i++) {
    const ch = cmd[i];
    if (quote) {
      if (ch === quote) quote = null;
      else buf += ch;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      continue;
    }
    if (/\s/.test(ch)) {
      if (buf) {
        out.push(buf);
        buf = '';
      }
      continue;
    }
    buf += ch;
  }
  if (buf) out.push(buf);
  return out;
}

/** Return the basename of a file path. */
function basename(path: string): string {
  const idx = path.lastIndexOf('/');
  return idx >= 0 ? path.slice(idx + 1) : path;
}
