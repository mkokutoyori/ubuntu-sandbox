import { ORACLE_ERRORS } from '../OracleConfig';
import { hostNowMs } from '../time/OracleHostClock';


export type LockMode = 0 | 1 | 2 | 3 | 4 | 5 | 6;
export type LockType = 'TM' | 'TX' | 'UL';

export const LOCK_MODE_NAMES: Record<LockMode, string> = {
  0: 'None', 1: 'Null', 2: 'Row-S (SS)', 3: 'Row-X (SX)',
  4: 'Share', 5: 'S/Row-X (SSX)', 6: 'Exclusive',
};

const CONFLICT: boolean[][] = [
  [false, false, false, false, false, false, false],
  [false, false, false, false, false, false, false],
  [false, false, false, false, false, false, true],
  [false, false, false, false, true,  true,  true],
  [false, false, false, true,  false, true,  true],
  [false, false, false, true,  true,  true,  true],
  [false, false, true,  true,  true,  true,  true],
];

export function modesConflict(held: LockMode, requested: LockMode): boolean {
  return CONFLICT[held][requested];
}

export interface HeldLock {
  sessionId: string;
  sid: number;
  type: LockType;
  id1: number;
  id2: number;
  lmode: LockMode;
  request: LockMode;
  schema: string;
  table: string;
  txId: number | null;
  acquiredAt: number;
}

export class DeadlockError extends Error {
  constructor(public readonly cycle: string[]) {
    super(ORACLE_ERRORS.ORA_00060);
    this.name = 'DeadlockError';
  }
}

export class ResourceBusyError extends Error {
  constructor() {
    super(ORACLE_ERRORS.ORA_00054);
    this.name = 'ResourceBusyError';
  }
}

export class LockManager {
  private held: HeldLock[] = [];
  private waits = new Map<string, string>();
  /** Row-level TX locks: "SCHEMA.TABLE:rowKey" → owning sessionId. */
  private rowLocks = new Map<string, string>();

  private rowKeyFor(schema: string, table: string, key: string): string {
    return `${schema.toUpperCase()}.${table.toUpperCase()}:${key}`;
  }

  /** Who holds the row lock (undefined = free). */
  rowLockHolder(schema: string, table: string, key: string): string | undefined {
    return this.rowLocks.get(this.rowKeyFor(schema, table, key));
  }

  hasRowLocksOfOthers(sessionId: string, schema: string, table: string): boolean {
    const prefix = this.rowKeyFor(schema, table, '');
    for (const [key, holder] of this.rowLocks) if (holder !== sessionId && key.startsWith(prefix)) return true;
    return false;
  }

  waitForRow(args: { sessionId: string; sid: number; holder: string; schema: string; table: string }): void {
    const current = this.rowWait(args.sessionId);
    if (current !== undefined && this.waits.get(args.sessionId) === args.holder) {
      if (this.isDeadlockVictim(args.sessionId)) {
        this.endRowWait(args.sessionId);
        throw new DeadlockError([args.sessionId]);
      }
      return;
    }
    this.endRowWait(args.sessionId);
    this.registerWait(args.sessionId, args.holder);
    this.held.push({
      sessionId: args.sessionId, sid: args.sid, type: 'TX', id1: 0, id2: 0, lmode: 0, request: 6,
      schema: args.schema.toUpperCase(), table: args.table.toUpperCase(), txId: null, acquiredAt: current?.acquiredAt ?? hostNowMs(),
    });
  }

  private isDeadlockVictim(sessionId: string): boolean {
    const cycle = [sessionId];
    for (let next = this.waits.get(sessionId); next !== undefined && next !== sessionId; next = this.waits.get(next)) {
      if (cycle.includes(next)) return false;
      cycle.push(next);
    }
    if (this.waits.get(cycle[cycle.length - 1]) !== sessionId) return false;
    const since = (id: string): number => this.held.findIndex(lock => lock.sessionId === id && lock.request > 0);
    return cycle.every(id => since(sessionId) <= since(id));
  }

  endRowWait(sessionId: string): void {
    const waiting = this.rowWait(sessionId);
    if (waiting === undefined) return;
    this.held = this.held.filter(lock => lock !== waiting);
    this.clearWait(sessionId);
  }

  rowWait(sessionId: string): HeldLock | undefined {
    return this.held.find(lock => lock.sessionId === sessionId && lock.type === 'TX' && lock.request > 0);
  }

  holderAwaitedBy(sessionId: string): string | undefined { return this.waits.get(sessionId); }

  /** Acquire a row lock (re-entrant for the same session). */
  acquireRowLock(sessionId: string, schema: string, table: string, key: string): boolean {
    const k = this.rowKeyFor(schema, table, key);
    const holder = this.rowLocks.get(k);
    if (holder !== undefined && holder !== sessionId) return false;
    this.rowLocks.set(k, sessionId);
    return true;
  }

  /** Release every row lock held by a session (commit / rollback / logoff). */
  releaseRowLocks(sessionId: string): void {
    for (const [k, holder] of this.rowLocks) {
      if (holder === sessionId) this.rowLocks.delete(k);
    }
  }
  private objectIdSeq = 50000;
  private objectIds = new Map<string, number>();

  private objectIdResolver: ((schema: string, table: string) => number | null) | null = null;

  setObjectIdResolver(resolver: (schema: string, table: string) => number | null): void {
    this.objectIdResolver = resolver;
  }

  private objectId(schema: string, table: string): number {
    const resolved = this.objectIdResolver?.(schema, table);
    if (resolved !== null && resolved !== undefined) return resolved;
    const key = `${schema}.${table}`;
    let id = this.objectIds.get(key);
    if (id === undefined) { id = this.objectIdSeq++; this.objectIds.set(key, id); }
    return id;
  }

  lockTable(args: {
    sessionId: string; sid: number; schema: string; table: string;
    mode: LockMode; txId?: number | null; nowait?: boolean;
  }): void {
    const id1 = this.objectId(args.schema.toUpperCase(), args.table.toUpperCase());
    const conflicting = this.held.find(l =>
      l.type === 'TM' && l.id1 === id1 && l.sessionId !== args.sessionId
      && l.lmode > 0 && modesConflict(l.lmode, args.mode));
    if (conflicting) {
      if (args.nowait) throw new ResourceBusyError();
      this.registerWait(args.sessionId, conflicting.sessionId);
      this.detectDeadlock(args.sessionId);
      this.held.push({
        sessionId: args.sessionId, sid: args.sid, type: 'TM', id1, id2: 0,
        lmode: 0, request: args.mode, schema: args.schema.toUpperCase(),
        table: args.table.toUpperCase(), txId: args.txId ?? null, acquiredAt: hostNowMs(),
      });
      return;
    }
    this.clearWait(args.sessionId);
    const existing = this.held.find(l =>
      l.type === 'TM' && l.id1 === id1 && l.sessionId === args.sessionId);
    if (existing) {
      if (args.mode > existing.lmode) existing.lmode = args.mode;
      return;
    }
    this.held.push({
      sessionId: args.sessionId, sid: args.sid, type: 'TM', id1, id2: 0,
      lmode: args.mode, request: 0, schema: args.schema.toUpperCase(),
      table: args.table.toUpperCase(), txId: args.txId ?? null, acquiredAt: hostNowMs(),
    });
  }

  lockRowsForUpdate(args: {
    sessionId: string; sid: number; schema: string; table: string;
    txId: number; nowait?: boolean;
  }): void {
    this.lockTable({ ...args, mode: 3, nowait: args.nowait });
    const exists = this.held.find(l =>
      l.type === 'TX' && l.sessionId === args.sessionId && l.txId === args.txId);
    if (!exists) {
      this.held.push({
        sessionId: args.sessionId, sid: args.sid, type: 'TX',
        id1: 0x10000 | (args.txId & 0xffff), id2: args.txId, lmode: 6, request: 0,
        schema: args.schema.toUpperCase(), table: args.table.toUpperCase(),
        txId: args.txId, acquiredAt: hostNowMs(),
      });
    }
  }

  /**
   * TM lock for an ordinary DML statement, acquired before it touches
   * storage (see OracleExecutor.dispatchStatement). A real conflicting
   * table lock (e.g. another session's explicit LOCK TABLE) denies the
   * statement immediately rather than lockTable's usual register-and-wait
   * bookkeeping — this simulator can't suspend the caller until the
   * holder releases, so failing fast beats silently letting the DML
   * through unprotected.
   */
  acquireDmlLock(args: {
    sessionId: string; sid: number; schema: string; table: string; txId: number;
  }): void {
    const id1 = this.objectId(args.schema.toUpperCase(), args.table.toUpperCase());
    const conflicting = this.held.find(l =>
      l.type === 'TM' && l.id1 === id1 && l.sessionId !== args.sessionId
      && l.lmode > 0 && modesConflict(l.lmode, 3));
    if (conflicting) throw new ResourceBusyError();
    this.lockTable({ ...args, mode: 3, nowait: false });
  }

  releaseSession(sessionId: string): void {
    this.held = this.held.filter(l => l.sessionId !== sessionId);
    this.releaseRowLocks(sessionId);
    this.clearWait(sessionId);
    this.wakeWaiters();
  }

  releaseTransaction(sessionId: string, txId: number): void {
    this.held = this.held.filter(l => !(l.sessionId === sessionId && l.txId === txId));
    this.releaseRowLocks(sessionId);
    this.clearWait(sessionId);
    this.wakeWaiters();
  }

  private wakeWaiters(): void {
    let progress = true;
    while (progress) {
      progress = false;
      for (const l of this.held) {
        if (l.type === 'TX' || l.lmode !== 0 || l.request === 0) continue;
        const blocker = this.held.find(o =>
          o.type === l.type && o.id1 === l.id1 && o.sessionId !== l.sessionId
          && o.lmode > 0 && modesConflict(o.lmode, l.request));
        if (!blocker) {
          l.lmode = l.request;
          l.request = 0;
          this.clearWait(l.sessionId);
          progress = true;
        }
      }
    }
  }

  private registerWait(waiter: string, holder: string): void {
    this.waits.set(waiter, holder);
  }

  private clearWait(sessionId: string): void {
    this.waits.delete(sessionId);
  }

  private detectDeadlock(starting: string): void {
    const path: string[] = [starting];
    const seen = new Set<string>([starting]);
    let current = this.waits.get(starting);
    while (current) {
      path.push(current);
      if (seen.has(current)) {
        this.waits.delete(starting);
        throw new DeadlockError(path);
      }
      seen.add(current);
      current = this.waits.get(current);
    }
  }

  blockingSessionFor(sessionId: string): number | null {
    const holder = this.waits.get(sessionId);
    if (!holder) return null;
    return Number.parseInt(holder, 10) || null;
  }

  getHeldLocks(): readonly HeldLock[] { return this.held; }

  getBlockers(): Array<{ holderSid: number; holderSession: string; waiterSid: number; waiterSession: string }> {
    const out: Array<{ holderSid: number; holderSession: string; waiterSid: number; waiterSession: string }> = [];
    for (const [waiter, holder] of this.waits) {
      const wLock = this.held.find(l => l.sessionId === waiter && l.request > 0);
      const holderSid = Number.parseInt(holder, 10);
      if (wLock && holderSid > 0) {
        out.push({ holderSid, holderSession: holder, waiterSid: wLock.sid, waiterSession: waiter });
      }
    }
    return out;
  }

  reset(): void {
    this.held = [];
    this.waits.clear();
  }
}
