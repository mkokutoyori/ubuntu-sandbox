/**
 * LinuxShellSession — One interactive shell (one terminal window).
 *
 * Real Linux: each pty/login spawns a fresh `-bash` process. That process has
 * its own current working directory, its own environment vector, its own
 * `setuid`/`su` stack, its own job table, its own `HISTFILE`. None of these
 * are shared between sessions on the same machine; only the kernel-level
 * filesystem, the user database and the network stack are.
 *
 * Our simulator originally collapsed all of that onto a single
 * `LinuxCommandExecutor`, which leaks state between concurrent terminals on
 * the same device (cf. terminal_gap.md §2). This class re-introduces the
 * missing per-shell state container.
 *
 * The class is **data-only** by design: the executor still owns the heavy
 * machinery (VFS, user manager, bash interpreter). On each command the
 * executor swaps its fields with those of the active session, runs, captures
 * the mutations back and restores its baseline state — see
 * `LinuxCommandExecutor.executeInSession()`.
 */

import { simulationNowMs } from '@/network/core/SystemClock';

import { LinuxJobTable } from '../jobs/LinuxJobTable';
import { DEFAULT_WINDOW_SIZE, TtyDevice, type WindowSize } from '../tty/TtyDevice';

import type { SuFrame } from '@/shell/ShellContext';
import { ShellMemory } from '@/bash/runtime/ShellMemory';

export type { SuFrame };
export { DEFAULT_WINDOW_SIZE, type WindowSize };

let nextSessionSeq = 1;

/**
 * Allocator for pseudo-tty slots. Mirrors `openpty(3)` semantics: each
 * allocated slot is unique for the lifetime of the session; on release the
 * slot is returned to the free pool. Per-device singleton.
 */
export class TtyAllocator {
  private allocated = new Set<number>();
  private next = 0;
  private readonly devices = new Map<string, TtyDevice>();

  allocate(wanted?: string, heldElsewhere: (tty: string) => boolean = () => false): string {
    // Reuse the lowest free slot, like Linux pty(7).
    const slot = wanted === undefined || this.devices.has(wanted) ? Number.NaN : Number(/^pts\/(\d+)$/.exec(wanted)?.[1]);
    let n = Number.isNaN(slot) ? 0 : slot;
    if (Number.isNaN(slot)) while (this.allocated.has(n) || heldElsewhere(`pts/${n}`)) n++;
    this.allocated.add(n);
    if (n >= this.next) this.next = n + 1;
    const name = `pts/${n}`;
    this.devices.set(name, new TtyDevice(name));
    return name;
  }

  release(tty: string): void {
    const m = /^pts\/(\d+)$/.exec(tty);
    if (!m) return;
    this.allocated.delete(parseInt(m[1], 10));
    this.devices.delete(tty);
  }

  device(tty: string): TtyDevice | undefined {
    return this.devices.get(tty);
  }

  reset(): void {
    this.allocated.clear();
    this.next = 0;
    this.devices.clear();
  }
}

export interface LinuxShellSessionInit {
  user: string;
  uid: number;
  gid: number;
  cwd: string;
  umask?: number;
  /** Initial environment (copied — the session owns its map). */
  env: Map<string, string>;
  tty: string;
  ttyDevice?: TtyDevice;
  /** PID of the -bash process for this session (allocated by the device). */
  shellPid: number;
  /** Parent PID — typically sshd's PID when SSH, init (1) for console logins. */
  shellPpid: number;
  readsTerminal?: boolean;
  loginShell?: boolean;
  inWindow?: boolean;
  calledFromThisMachine?: boolean;
  local?: boolean;
}

/**
 * Per-terminal shell state. The owning Linux device creates one per terminal
 * via `LinuxMachine.openShellSession()` and reclaims it via
 * `closeShellSession()`.
 *
 * Equipped attributes mirror what a real `-bash` process holds, even when
 * the simulator does not yet exploit all of them — e.g. `lastBgPid`, `ppid`,
 * `comm`, `pgid`. Keeping them here means future enhancements
 * (`$!`, `wait`, process group signalling, `disown`) plug in without
 * reshaping the data model.
 */
export class LinuxShellSession {
  readonly id: string;

  // ── Process identity ────────────────────────────────────────────
  readonly tty: string;
  shellPid: number;
  shellPpid: number;
  readonly local: boolean;
  readonly comm: string = '-bash';
  readonly calledFromThisMachine: boolean;
  /** Process group id — equal to shellPid for a session-leader bash. */
  pgid: number;
  /** Session id — same as pgid for the session leader. */
  sid: number;

  // ── Mutable shell state ─────────────────────────────────────────
  cwd: string;
  user: string;
  uid: number;
  gid: number;
  umask: number;
  env: Map<string, string>;
  suStack: SuFrame[] = [];
  readonly loginUser: string;
  realIdentity: { readonly user: string; readonly uid: number; readonly gid: number } | null = null;
  linesReadByTerminal = false;
  lastExitCode: number = 0;
  memory: ShellMemory;
  greeting = '';
  prompt: string | null = null;
  readonly interactive: boolean;
  readonly inWindow: boolean;
  exitStatus: number | null = null;
  readonly readsTerminal: boolean;
  /** PID of the most recent background job — backs `$!`. */
  lastBgPid: number = 0;
  /** Per-session job control table (real bash has one per shell). */
  jobTable: LinuxJobTable;
  /** When the shell was opened — backs `$SECONDS`. */
  readonly startTime: number = simulationNowMs();
  readonly ttyDevice: TtyDevice;
  /** The tty's TIOCGWINSZ: what `stty size`, `tput`, `$COLUMNS` and every full-screen program read. */
  get windowSize(): WindowSize { return this.ttyDevice.windowSize; }
  set windowSize(size: WindowSize) { this.ttyDevice.windowSize = size; }
  /** Whether the session has been disposed. */
  disposed: boolean = false;

  constructor(init: LinuxShellSessionInit) {
    this.calledFromThisMachine = init.calledFromThisMachine ?? false;
    this.inWindow = init.inWindow === true;
    this.memory = new ShellMemory(init.loginShell !== false && !this.inWindow);
    this.interactive = init.loginShell !== false && init.readsTerminal !== false;
    this.loginUser = init.user;
    this.id = `lshell-${nextSessionSeq++}`;
    this.tty = init.tty;
    this.ttyDevice = init.ttyDevice ?? new TtyDevice(init.tty);
    this.shellPid = init.shellPid;
    this.shellPpid = init.shellPpid;
    this.local = init.local ?? false;
    this.pgid = init.shellPid;
    this.sid = init.shellPid;
    this.cwd = init.cwd;
    this.user = init.user;
    this.uid = init.uid;
    this.gid = init.gid;
    this.umask = init.umask ?? 0o022;
    this.readsTerminal = init.readsTerminal ?? true;
    // Defensive copy so the caller cannot mutate the session externally.
    this.env = new Map(init.env);
    this.jobTable = new LinuxJobTable();
  }

  // ── Convenience accessors ───────────────────────────────────────

  /** True iff the session is currently inside a `su` (or `sudo -s`) frame. */
  get isInsideSu(): boolean { return this.suStack.length > 0; }

  /** Top-of-stack user — useful for the prompt or `whoami`. */
  get effectiveUser(): string { return this.user; }

  /** Push a su frame (the executor calls this when handling `su`/`sudo -s`). */
  pushSu(frame: SuFrame): void {
    this.suStack.push(frame);
  }

  /** Pop a su frame (called on `exit` / `logout` inside su). */
  popSu(): SuFrame | undefined {
    return this.suStack.pop();
  }

  loginAgain(login: { shellPid: number; shellPpid: number; uid: number; gid: number; cwd: string; env: ReadonlyMap<string, string> }): void {
    this.shellPid = login.shellPid;
    this.shellPpid = login.shellPpid;
    this.pgid = login.shellPid;
    this.sid = login.shellPid;
    this.user = this.loginUser;
    this.uid = login.uid;
    this.gid = login.gid;
    this.cwd = login.cwd;
    this.env = new Map(login.env);
    this.umask = 0o022;
    this.suStack = [];
    this.realIdentity = null;
    this.memory = new ShellMemory(this.memory.login);
    this.jobTable = new LinuxJobTable();
    this.lastExitCode = 0;
    this.lastBgPid = 0;
    this.exitStatus = null;
  }

  /** Mark the session disposed; further executeInSession calls are no-ops. */
  dispose(): void { this.disposed = true; }
}
