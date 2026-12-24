/**
 * SshSession — a real inbound SSH session entity, as it would appear in
 * `utmp` / `wtmp` on a real Linux box.
 *
 * Used by `w`, `who`, `last`, `loginctl` and the journal to render a
 * coherent view of who is connected (and when). The full attribute set
 * mirrors what a real Linux session leader holds: pid, tty, ssh client
 * address, login time, last activity, idle counters, what command the
 * session is running, etc. Anything unused today is wired so future
 * features (`pkill -t pts/0`, `loginctl terminate-session`, ssh
 * MaxSessions limits, session leases) can read it without churn.
 */

import { simulationDate } from '@/network/core/SystemClock';

export type SessionTransport = 'ssh' | 'console' | 'serial' | 'rdp';

export interface SshSessionInit {
  /** Login user on the local machine (as in /etc/passwd). */
  user: string;
  /** "pts/0", "pts/1"… — TTY allocated for this session. */
  tty: string;
  /** Numeric UID of the user. */
  uid: number;
  /** PID of the per-session sshd child (the one accepting the connection). */
  sshdPid: number;
  /** PID of the user's login shell, parented to sshdPid. */
  shellPid?: number;
  /** Source IP of the connection, as in `w` and auth.log "from <ip>". */
  fromIp: string;
  fromPort?: number;
  /** Source hostname (resolved or numeric). */
  fromHost: string;
  /** Transport — always 'ssh' for our sshd, kept polymorphic for future. */
  transport?: SessionTransport;
  /** Auto-set to `new Date()`; expose as override for tests. */
  loginAt?: Date;
  auditId?: number;
  onTerminal?: boolean;
}

export class SshSession {
  user: string;
  tty: string;
  uid: number;
  sshdPid: number;
  channelPid?: number;
  shellPid?: number;
  fromIp: string;
  fromPort?: number;
  fromHost: string;
  transport: SessionTransport;
  loginAt: Date;

  // ─── runtime stats (refreshed by `w` / `loginctl`) ─────────────────
  /** Last keystroke / command time — drives the IDLE column. */
  lastActivityAt: Date;
  /** What the session is running right now (free-form WHAT in `w`). */
  currentCommand: string = '-bash';
  /** Login class (POSIX) — informational. */
  loginClass: string = 'user';
  auditId: number;
  onTerminal: boolean;

  // ─── flags ─────────────────────────────────────────────────────────
  /** True after `loginctl terminate-session` or remote logout. */
  closed = false;
  /** Set to the disconnect reason on close (signal, EOF, killed by admin). */
  closedReason?: string;
  /** Wall time at session close. */
  closedAt?: Date;

  constructor(init: SshSessionInit) {
    this.user = init.user;
    this.tty = init.tty;
    this.uid = init.uid;
    this.sshdPid = init.sshdPid;
    this.shellPid = init.shellPid;
    this.fromIp = init.fromIp;
    this.fromPort = init.fromPort;
    this.fromHost = init.fromHost;
    this.transport = init.transport ?? 'ssh';
    this.loginAt = init.loginAt ?? simulationDate();
    this.lastActivityAt = this.loginAt;
    this.auditId = init.auditId ?? 0;
    this.onTerminal = init.onTerminal ?? true;
  }

  isActive(): boolean { return !this.closed; }

  /** Mark the session as idle since `now`; backs the `w` IDLE column. */
  recordActivity(now: Date = simulationDate()): void {
    if (!this.closed) this.lastActivityAt = now;
  }

  /** Disconnect / logout the session, recording the reason. */
  close(reason: string = 'normal', at: Date = simulationDate()): void {
    this.closed = true;
    this.closedAt = at;
    this.closedReason = reason;
  }

  /** Seconds elapsed since the last keystroke — for `w` formatting. */
  idleSeconds(now: Date = simulationDate()): number {
    return Math.max(0, Math.round((now.getTime() - this.lastActivityAt.getTime()) / 1000));
  }

  /** Login duration in seconds. */
  durationSeconds(now: Date = simulationDate()): number {
    const end = this.closedAt ?? now;
    return Math.max(0, Math.round((end.getTime() - this.loginAt.getTime()) / 1000));
  }
}
