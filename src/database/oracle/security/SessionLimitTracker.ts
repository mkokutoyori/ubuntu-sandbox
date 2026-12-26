/**
 * SessionLimitTracker — Track active sessions per user for SESSIONS_PER_USER enforcement.
 *
 * Also tracks session metadata (terminal, program, hostname) for V$SESSION.
 */



import type { OsSecurityContext } from './types';
import { hostNowDate } from '../time/OracleHostClock';
import type { IdleCursor } from '../cursor/cursorLifecycle';
import { SESSION_KILLED, type TerminationError } from './SessionTermination';

export type SessionStatus = 'ACTIVE' | 'INACTIVE' | 'KILLED' | 'SNIPED' | 'CACHED';

export const SESSION_IDLE_SNIPED = {
  code: 2396, message: 'exceeded maximum idle time, please connect again',
};
export const SESSION_CONNECT_TIME_EXCEEDED = {
  code: 2399, message: 'exceeded maximum connect time, you are being logged off',
};

export interface SessionCursor {
  readonly sqlId: string;
  readonly hashValue: number;
  readonly childNumber: number | null;
  readonly execStart: Date | null;
  readonly execId: number | null;
}

export interface ActiveSessionInfo {
  sessionId: string;
  sid: number;
  serial: number;
  username: string;
  schema: string;
  osUser: string;
  machine: string;
  /** Client's real IPv4 for TCP (Oracle Net) sessions; null for bequeath. */
  clientIp: string | null;
  clientPort: number;
  clientPid: number | null;
  terminal: string;
  program: string;
  logonTime: Date;
  status: SessionStatus;
  lastCallAt: Date;
  terminationError: TerminationError | null;
  terminationAfterTransaction: TerminationError | null;
  type: 'USER' | 'BACKGROUND';
  lastCallEt: number; // seconds since last call
  currentCursor: SessionCursor | null;
  previousCursor: SessionCursor | null;
  suspendedCursors: SessionCursor[];
  blockingSession: number | null;
  event: string;
  waitClass: string;
  secondsInWait: number;
  state: 'WAITING' | 'WAITED SHORT TIME' | 'WAITED KNOWN TIME' | 'WAITED UNKNOWN TIME';
  service: string;
  resourceConsumerGroup: string;
  resourceMappingAttribute: string | null;
  mappedConsumerGroup: string | null;
  explicitConsumerGroup: string | null;
}

export class SessionLimitTracker {
  private sessions = new Map<string, ActiveSessionInfo>();
  private nextSid = 10;
  private nextSerial = 100;

  // ── Session lifecycle ─────────────────────────────────────────────

  registerSession(
    sessionId: string,
    username: string,
    schema: string,
    osCtx: OsSecurityContext,
    type: 'USER' | 'BACKGROUND' = 'USER',
    overrideSid?: number,
    overrideSerial?: number,
  ): ActiveSessionInfo {
    const numericId = parseInt(sessionId, 10);
    const resolvedSid = overrideSid ?? (!isNaN(numericId) ? numericId : this.nextSid++);
    const resolvedSerial = overrideSerial ?? this.nextSerial++;
    const info: ActiveSessionInfo = {
      sessionId,
      sid: resolvedSid,
      serial: resolvedSerial,
      username: username.toUpperCase(),
      schema: schema.toUpperCase(),
      osUser: osCtx.osUser,
      machine: osCtx.hostname,
      clientIp: osCtx.clientIp ?? null,
      clientPort: osCtx.clientPort ?? 0,
      clientPid: osCtx.clientPid ?? null,
      terminal: osCtx.terminal,
      program: osCtx.program,
      logonTime: hostNowDate(),
      status: 'INACTIVE',
      type,
      lastCallEt: 0,
      lastCallAt: hostNowDate(),
      terminationError: null,
      terminationAfterTransaction: null,
      currentCursor: null,
      previousCursor: null,
      suspendedCursors: [],
      blockingSession: null,
      event: 'SQL*Net message from client',
      waitClass: 'Idle',
      secondsInWait: 0,
      state: 'WAITING',
      service: 'orcl',
      resourceConsumerGroup: 'DEFAULT_CONSUMER_GROUP',
      resourceMappingAttribute: null,
      mappedConsumerGroup: null,
      explicitConsumerGroup: null,
    };
    this.sessions.set(sessionId, info);
    return info;
  }

  unregisterSession(sessionId: string): void {
    this.sessions.delete(sessionId);
  }

  getSession(sessionId: string): ActiveSessionInfo | undefined {
    return this.sessions.get(sessionId);
  }

  beginCall(sessionId: string): void {
    const info = this.sessions.get(sessionId);
    if (!info) return;
    info.currentCursor = null;
    info.suspendedCursors.length = 0;
    if (info.status === 'INACTIVE') info.status = 'ACTIVE';
  }

  openCursor(sessionId: string, sqlId: string, hashValue: number, execId: number): void {
    const info = this.sessions.get(sessionId);
    if (!info) return;
    if (info.currentCursor !== null && info.currentCursor.execId !== null) info.suspendedCursors.push(info.currentCursor);
    info.currentCursor = { sqlId, hashValue, childNumber: 0, execStart: hostNowDate(), execId };
  }

  closeCursor(sessionId: string, idle: IdleCursor): void {
    const info = this.sessions.get(sessionId);
    const cursor = info?.currentCursor;
    if (!info || !cursor) return;
    info.previousCursor = cursor;
    const enclosing = info.suspendedCursors.pop();
    info.currentCursor = enclosing !== undefined ? enclosing : idle === 'released' ? null
      : { ...cursor, childNumber: idle === 'kept' ? cursor.childNumber : null, execStart: null, execId: null };
  }

  abandonCursor(sessionId: string): void {
    const info = this.sessions.get(sessionId);
    if (info) info.currentCursor = info.suspendedCursors.pop() ?? null;
  }

  previousSqlId(sid: number): string | null {
    return this.getSessionBySid(sid)?.previousCursor?.sqlId ?? null;
  }

  latestSqlId(sid: number): string | null {
    const info = this.getSessionBySid(sid);
    return info?.currentCursor?.sqlId ?? info?.previousCursor?.sqlId ?? null;
  }

  endCall(sessionId: string): void {
    const info = this.sessions.get(sessionId);
    if (info?.status === 'ACTIVE') info.status = 'INACTIVE';
  }

  setStatus(sessionId: string, status: SessionStatus): void {
    const info = this.sessions.get(sessionId);
    if (info) info.status = status;
  }

  noteCall(sessionId: string): void {
    const info = this.sessions.get(sessionId);
    if (!info) return;
    info.lastCallAt = hostNowDate();
    info.lastCallEt = 0;
  }

  idleSeconds(info: ActiveSessionInfo, now: Date = hostNowDate()): number {
    return Math.max(info.lastCallEt,
      Math.floor((now.getTime() - info.lastCallAt.getTime()) / 1000));
  }

  connectedSeconds(info: ActiveSessionInfo, now: Date = hostNowDate()): number {
    return Math.floor((now.getTime() - info.logonTime.getTime()) / 1000);
  }

  terminate(
    sid: number, serial: number | null,
    status: 'KILLED' | 'SNIPED', error: { code: number; message: string },
  ): ActiveSessionInfo | null {
    for (const info of this.sessions.values()) {
      if (info.sid !== sid) continue;
      if (serial !== null && info.serial !== serial) continue;
      info.status = status;
      info.terminationError = error;
      return info;
    }
    return null;
  }

  terminateAfterTransaction(sid: number, serial: number, error: TerminationError): ActiveSessionInfo | null {
    const info = this.getSessionBySerial(sid, serial);
    if (!info) return null;
    info.terminationAfterTransaction = error;
    return info;
  }

  terminationAwaitingTransaction(sid: number): ActiveSessionInfo | null {
    for (const info of this.sessions.values()) {
      if (info.sid === sid && info.terminationAfterTransaction !== null) return info;
    }
    return null;
  }

  pendingTermination(sid: number): ActiveSessionInfo | null {
    for (const info of this.sessions.values()) {
      if (info.sid === sid && info.terminationError !== null) return info;
    }
    return null;
  }

  // ── Session counting ──────────────────────────────────────────────

  /** Count active USER sessions for a specific user. */
  countUserSessions(username: string): number {
    const upper = username.toUpperCase();
    let count = 0;
    for (const s of this.sessions.values()) {
      if (s.username === upper && s.type === 'USER' && s.terminationError === null) count++;
    }
    return count;
  }

  getAllSessions(): ActiveSessionInfo[] {
    return Array.from(this.sessions.values());
  }

  getSessionBySid(sid: number): ActiveSessionInfo | undefined {
    for (const s of this.sessions.values()) {
      if (s.sid === sid) return s;
    }
    return undefined;
  }

  getSessionBySerial(sid: number, serial: number): ActiveSessionInfo | undefined {
    for (const s of this.sessions.values()) {
      if (s.sid === sid && s.serial === serial) return s;
    }
    return undefined;
  }

  killSession(sid: number, serial: number): boolean {
    return this.terminate(sid, serial, 'KILLED', SESSION_KILLED) !== null;
  }

  killBySid(sid: number): boolean {
    for (const [key, s] of this.sessions.entries()) {
      if (s.sid === sid) {
        this.sessions.delete(key);
        return true;
      }
    }
    return false;
  }

  /** Kill all sessions for a user (used when locking / dropping user). Returns the killed SIDs. */
  killUserSessions(username: string): number[] {
    const upper = username.toUpperCase();
    const killed: number[] = [];
    for (const [key, s] of this.sessions.entries()) {
      if (s.username === upper && s.type === 'USER') {
        killed.push(s.sid);
        this.sessions.delete(key);
      }
    }
    return killed;
  }
}
