/**
 * SshSessionTable — per-host active SSH session registry.
 *
 * Backs `w`, `who`, `last`, `loginctl list-sessions`. Sessions are added
 * when sshd accepts a login (LinuxSshClient.recordSshLogin path on
 * success) and removed (or marked closed) on disconnect.
 *
 * Storage is per-machine. We expose this from LinuxMachine so commands
 * issued on the same device can query the same table.
 */

import { simulationDate } from '@/network/core/SystemClock';
import { CONSOLE_TERMINAL } from '../tty/TtyDevice';

import { SshSession, type SshSessionInit } from './SshSession';
import type { UtmpSync } from './UtmpSync';

export class SshSessionTable {
  private active = new Map<string, SshSession>();
  private history: SshSession[] = [];
  private sync: UtmpSync | null = null;
  private now: () => Date = simulationDate;

  setClock(now: () => Date): void { this.now = now; }

  attachUtmp(sync: UtmpSync): void { this.sync = sync; }

  relistInUtmp(): void { this.sync?.relistLive([...this.active.values()].filter((session) => session.onTerminal).map((session) => this.toRecord(session))); }

  private toRecord(s: SshSession): { user: string; tty: string; fromIp: string; fromHost?: string; loginAt: number; closedAt?: number | null; shellPid?: number; uid?: number } {
    return {
      user: s.user, tty: s.tty, fromIp: s.fromIp, fromHost: s.fromHost,
      loginAt: s.loginAt.getTime(),
      closedAt: (s as unknown as { closedAt?: Date | null }).closedAt?.getTime() ?? null,
      shellPid: s.shellPid, uid: s.uid,
    };
  }

  private openedElsewhere: (tty: string) => boolean = () => false;

  shareTerminalsWith(openedElsewhere: (tty: string) => boolean): void { this.openedElsewhere = openedElsewhere; }

  holds(tty: string): boolean { return this.list().some((session) => session.tty === tty); }

  private nextAuditId = 2;
  private consoleOpened = false;

  get upcomingAuditId(): number { return this.nextAuditId; }

  open(init: Omit<SshSessionInit, 'tty'> & { tty?: string }): SshSession {
    const tty = init.tty ?? this.nextTty();
    const session = new SshSession({ loginAt: this.now(), ...init, tty, auditId: init.auditId ?? this.nextAuditId++ });
    this.active.set(this.key(session), session);
    if (session.onTerminal) this.sync?.openSession(this.toRecord(session));
    return session;
  }

  attachTerminal(session: SshSession): void {
    if (session.onTerminal) return;
    session.onTerminal = true;
    this.sync?.openSession({ ...this.toRecord(session), sshdPid: session.sshdPid });
  }

  close(ttyOrKey: string, reason: string = 'normal'): boolean {
    const key = ttyOrKey.includes('@') ? ttyOrKey : `${ttyOrKey}@*`;
    let removed = false;
    for (const [k, s] of this.active) {
      if (k === key || s.tty === ttyOrKey) {
        const closedAt = this.now();
        s.close(reason, closedAt);
        this.history.push(s);
        this.active.delete(k);
        if (s.onTerminal) this.sync?.closeSession(s.tty, closedAt);
        removed = true;
      }
    }
    return removed;
  }

  closeAll(reason: string): void {
    for (const session of this.list()) this.close(session.tty, reason);
  }

  loseEverySession(): void {
    this.active.clear();
    this.nextAuditId = 2;
    this.consoleOpened = false;
  }

  recordFailedLogin(user: string, fromIp: string): void {
    this.sync?.appendFailure({ user, tty: 'ssh:notty', fromIp, at: this.now().getTime() });
  }

  /** Sessions currently open. */
  list(): SshSession[] {
    return Array.from(this.active.values()).sort((a, b) => a.loginAt.getTime() - b.loginAt.getTime());
  }

  /** All sessions, active + historical, most recent first. */
  recent(limit: number = 10): SshSession[] {
    const all = [...this.history, ...this.active.values()];
    return all.sort((a, b) => b.loginAt.getTime() - a.loginAt.getTime()).slice(0, limit);
  }

  /** Total count (active + historical) — used by `last`. */
  size(): number { return this.active.size + this.history.length; }

  /**
   * Seed the local tty1 console session if absent — `who`/`w`/`last` show
   * the interactively logged-in user even before any SSH login happens.
   */
  ensureConsoleSession(user: string, uid: number): void {
    if (this.list().some(s => s.tty === CONSOLE_TERMINAL)) return;
    this.open({
      user, uid, sshdPid: 0, tty: CONSOLE_TERMINAL, auditId: this.consoleOpened ? undefined : 1,
      fromIp: '', fromHost: '', transport: 'console',
    });
    this.consoleOpened = true;
  }

  nextTty(): string {
    const held = new Set(Array.from(this.active.values(), (session) => session.tty));
    let index = 0;
    while (held.has(`pts/${index}`) || this.openedElsewhere(`pts/${index}`)) index++;
    return `pts/${index}`;
  }

  private key(s: SshSession): string {
    return `${s.tty}@${s.fromIp}`;
  }
}
