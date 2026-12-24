export type PowerAction = 'reboot' | 'poweroff' | 'halt';

export interface PowerChange {
  readonly action: PowerAction;
  readonly manner: 'orderly' | 'abrupt';
}

export interface ShutdownCaller {
  readonly user: string;
  readonly tty: string | null;
}

export interface ShutdownHost {
  nowMs(): number;
  after(delayMs: number, run: () => void): () => void;
  timestamp(atMs: number): string;
  hostname(): string;
  terminals(): readonly string[];
  writeTerminal(tty: string, text: string): void;
  log(message: string, priority: 'info' | 'notice'): void;
  writeFile(path: string, text: string): void;
  removeFile(path: string): void;
  begin(change: PowerChange): void;
}

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
const IMMEDIATE_WARNING_MS = 15 * MINUTE_MS;
const NOLOGIN_LEAD_MS = 5 * MINUTE_MS;
const WALL_TIMERS_MINUTES = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 25, 40, 55, 70, 100, 130, 150, 180] as const;

const SCHEDULED_PATH = '/run/systemd/shutdown/scheduled';
const NOLOGIN_PATH = '/run/nologin';
const NOLOGIN_TEXT = 'System is going down. Unprivileged users are not permitted to log in anymore. '
  + 'For technical details, see pam_nologin(8).\n';

const SHUTDOWN_MESSAGES: Readonly<Record<PowerAction, string>> = {
  poweroff: 'System is powering down',
  reboot: 'System is rebooting',
  halt: 'System is halting',
};

function untilNextWall(nowMs: number, elapseMs: number): number {
  if (nowMs >= elapseMs) return 0;
  const left = elapseMs - nowMs;
  for (let i = 1; i < WALL_TIMERS_MINUTES.length; i++) {
    if (WALL_TIMERS_MINUTES[i] * MINUTE_MS >= left) return left - WALL_TIMERS_MINUTES[i - 1] * MINUTE_MS;
  }
  return left % HOUR_MS;
}

function cEscape(text: string): string {
  const named: Readonly<Record<string, string>> = { '\n': '\\n', '\t': '\\t', '\r': '\\r', '\\': '\\\\', '"': '\\"', "'": "\\'" };
  return text.replace(/[\n\t\r\\"']/g, (character) => named[character]);
}

interface Schedule {
  readonly action: PowerAction;
  readonly elapseMs: number;
  readonly dryRun: boolean;
  readonly caller: ShutdownCaller;
}

export class ShutdownScheduler {
  private schedule: Schedule | null = null;
  private message = '';
  private wallEnabled = false;
  private cancelTimers: Array<() => void> = [];

  constructor(private readonly host: ShutdownHost) {}

  hasWallSettings(message: string, enabled: boolean): boolean {
    return this.message === message && this.wallEnabled === enabled;
  }

  setWall(message: string, enabled: boolean): void {
    this.message = message;
    this.wallEnabled = enabled;
  }

  begin(action: PowerAction): void {
    this.announceInJournal(action);
    this.host.begin({ action, manner: 'orderly' });
  }

  scheduleAt(action: PowerAction, elapseMs: number, dryRun: boolean, caller: ShutdownCaller): void {
    this.disarm();
    this.schedule = { action, elapseMs, dryRun, caller };
    this.wakeAt(elapseMs, () => this.elapsed());
    this.wakeAt(elapseMs - NOLOGIN_LEAD_MS, () => {
      this.host.log('Creating /run/nologin, blocking further logins...', 'info');
      this.host.writeFile(NOLOGIN_PATH, NOLOGIN_TEXT);
    });
    this.startWallTimer();
    this.host.writeFile(SCHEDULED_PATH, [
      `USEC=${Math.round(elapseMs * 1000)}`,
      `WARN_WALL=${this.wallEnabled ? 1 : 0}`,
      `MODE=${action}`,
      ...(this.message === '' ? [] : [`WALL_MESSAGE=${cEscape(this.message)}`]),
    ].join('\n') + '\n');
  }

  cancel(caller: ShutdownCaller): void {
    const cancelled = this.schedule !== null;
    this.reset();
    if (cancelled && this.wallEnabled) this.broadcast('The system shutdown has been cancelled', caller);
  }

  reset(): void {
    this.disarm();
    if (this.schedule === null) return;
    this.schedule = null;
    this.host.removeFile(NOLOGIN_PATH);
    this.host.removeFile(SCHEDULED_PATH);
  }

  forgetEverything(): void {
    this.disarm();
    this.schedule = null;
    this.message = '';
    this.wallEnabled = false;
  }

  private elapsed(): void {
    const due = this.schedule;
    if (due === null) return;
    if (!due.dryRun) {
      this.begin(due.action);
      return;
    }
    this.announceInJournal(due.action);
    this.host.log('Running in dry run, suppressing action.', 'info');
    this.reset();
  }

  private announceInJournal(action: PowerAction): void {
    this.host.log(`${SHUTDOWN_MESSAGES[action]}${this.message === '' ? '.' : ` (${this.message}).`}`, 'notice');
  }

  private startWallTimer(): void {
    const due = this.schedule;
    if (due === null) return;
    const now = this.host.nowMs();
    if (due.elapseMs < now) return;
    if (due.elapseMs - now < IMMEDIATE_WARNING_MS && !this.warn(due)) return;
    this.armNextWall(due);
  }

  private armNextWall(due: Schedule): void {
    const now = this.host.nowMs();
    const next = untilNextWall(now, due.elapseMs);
    if (next === 0) return;
    this.wakeAt(now + next, () => {
      if (this.warn(due)) this.armNextWall(due);
    });
  }

  private warn(due: Schedule): boolean {
    if (!this.wallEnabled) return false;
    const when = due.elapseMs > this.host.nowMs() ? `at ${this.host.timestamp(due.elapseMs)}` : 'NOW';
    const prefix = this.message === '' ? '' : `${this.message}\n`;
    this.broadcast(`${prefix}The system is going down for ${due.action} ${when}!`, due.caller);
    return true;
  }

  private broadcast(message: string, caller: ShutdownCaller): void {
    const from = caller.tty === null ? '' : ` on ${caller.tty}`;
    const text = `\x07\r\nBroadcast message from ${caller.user}@${this.host.hostname()}${from} (${this.host.timestamp(this.host.nowMs())}):\r\n\r\n${message}\r\n\r\n`;
    for (const tty of this.host.terminals()) if (tty !== caller.tty) this.host.writeTerminal(tty, text);
  }

  private wakeAt(atMs: number, run: () => void): void {
    this.cancelTimers.push(this.host.after(Math.max(0, atMs - this.host.nowMs()), run));
  }

  private disarm(): void {
    const armed = this.cancelTimers;
    this.cancelTimers = [];
    for (const cancel of armed) cancel();
  }
}
