/**
 * TransactionManager — owns the implicit-transaction lifecycle of one session.
 *
 * Oracle semantics implemented here:
 *  - A transaction starts implicitly with the first DML statement
 *    (`begin()` is idempotent while a transaction is active).
 *  - COMMIT / ROLLBACK end the transaction; DDL issues an implicit COMMIT
 *    (the executor calls `commit()` before DDL).
 *  - Reusing a SAVEPOINT name erases the earlier savepoint and moves it to
 *    the new position (Oracle SQL Language Reference, SAVEPOINT).
 *  - ROLLBACK TO SAVEPOINT keeps the transaction active, erases savepoints
 *    created after the named one, and raises ORA-01086 when the name was
 *    never established in this session.
 *
 * Undo is modelled as a row-level undo log: the executor registers this
 * manager as the storage's UndoSink around each statement it runs, so
 * every mutation is attributed to the transaction that made it. ROLLBACK
 * reverse-applies only this session's records — concurrent writers on
 * the same table keep their uncommitted rows (the old full-table
 * snapshot restore silently destroyed them). Reader visibility (READ
 * COMMITTED) is served by the TransactionCoordinator, which starts from
 * physical rows and reverse-applies every *other* active writer's log.
 */

import type { StorageRow, UndoSink } from '../../engine/storage/BaseStorage';
import { carrySerial, copyWithSerial, sortByPlace } from '../../engine/storage/RowIdentity';
import { OracleError } from '../../engine/types/DatabaseError';
import type { TransactionCoordinator, UndoRecordsProvider } from './TransactionCoordinator';

/** The slice of the storage layer needed to record and apply row undo. */
export interface SnapshotableStorage {
  getRows(schema: string, tableName: string): StorageRow[];
  tableExists(schema: string, name: string): boolean;
  insertRow(schema: string, tableName: string, row: StorageRow): void;
  deleteRows(schema: string, tableName: string, predicate: (row: StorageRow) => boolean): number;
  updateRows(schema: string, tableName: string, predicate: (row: StorageRow) => boolean, updater: (row: StorageRow) => StorageRow): number;
  rewriteRows(schema: string, tableName: string, apply: (rows: StorageRow[]) => void): void;
  setUndoSink(sink: UndoSink | null): UndoSink | null;
  getTableMeta(schema: string, table: string): { readonly temporary?: boolean } | undefined;
}

/** One attributed row change; `seq` is a global order across sessions. */
export type UndoRecord = { readonly statement?: number } & (
  | { seq: number; schema: string; table: string; kind: 'insert'; row: StorageRow }
  | { seq: number; schema: string; table: string; kind: 'delete'; row: StorageRow }
  | { seq: number; schema: string; table: string; kind: 'update'; before: StorageRow; after: StorageRow });

/** Global mutation order, shared by every session of every instance. */
let undoSeqSource = 1;

export function rowSignature(row: StorageRow): string {
  let key = '';
  for (const cell of row) {
    if (cell === null || cell === undefined) key += 'N;';
    else if (cell instanceof Date) key += `d${cell.getTime()};`;
    else if (typeof cell === 'string') key += `s${cell.length}:${cell};`;
    else key += `${typeof cell === 'number' ? 'n' : 'b'}${cell};`;
  }
  return `${row.length}|${key}`;
}

class RowRestorer {
  private readonly bySignature = new Map<string, StorageRow[]>();
  private readonly removed = new Set<StorageRow>();
  private readonly restored: StorageRow[] = [];
  private readonly replacements = new Map<StorageRow, StorageRow>();
  private readonly replacedBy = new Map<StorageRow, StorageRow>();
  private readonly indexedCount: number;
  private indexed = 0;
  private applied = 0;

  constructor(
    private readonly rows: StorageRow[],
    private readonly newestFirst: readonly UndoRecord[],
  ) {
    this.indexedCount = rows.length;
  }

  private index(row: StorageRow): void {
    const key = rowSignature(row);
    const bucket = this.bySignature.get(key);
    if (bucket) bucket.push(row); else this.bySignature.set(key, [row]);
  }

  private take(row: StorageRow): StorageRow | undefined {
    return this.bySignature.get(rowSignature(row))?.pop();
  }

  advance(stop: () => boolean): boolean {
    const { rows, newestFirst } = this;
    while (this.indexed < this.indexedCount) {
      if ((this.indexed & 255) === 255 && stop()) return false;
      this.index(rows[this.indexed++]);
    }
    while (this.applied < newestFirst.length) {
      if ((this.applied & 255) === 255 && stop()) return false;
      const rec = newestFirst[this.applied++];
      if (rec.kind === 'insert') {
        const found = this.take(rec.row);
        if (found) this.removed.add(this.replacedBy.get(found) ?? found);
      } else if (rec.kind === 'delete') {
        const restored = copyWithSerial(rec.row);
        this.restored.push(restored);
        this.index(restored);
      } else {
        const found = this.take(rec.after);
        if (!found) continue;
        const previous = [...rec.before];
        carrySerial(found, previous);
        const held = this.replacedBy.get(found) ?? found;
        this.replacements.set(held, previous);
        this.replacedBy.set(previous, held);
        this.index(previous);
      }
    }
    if (this.restored.length > 0) {
      for (const row of this.restored.reverse()) rows.push(row);
      sortByPlace(rows);
    }
    if (this.removed.size === 0 && this.replacements.size === 0) return true;
    let kept = 0;
    for (const row of rows) if (!this.removed.has(row)) rows[kept++] = this.replacements.get(row) ?? row;
    rows.length = kept;
    return true;
  }
}

export function restoreRows(rows: StorageRow[], newestFirst: readonly UndoRecord[]): void {
  new RowRestorer(rows, newestFirst).advance(() => false);
}

export interface UndoApplication {
  advance(stop: () => boolean): boolean;
}

export interface TransactionalChange {
  undo(): void;
  settle?(): void;
}

interface Savepoint {
  readonly rows: number;
  readonly changes: number;
}

export interface RollbackJob extends UndoApplication {
  finish(): boolean;
}

const NOTHING_TO_UNDO: UndoApplication = { advance: () => true };

/** Lifecycle notifications, used by the executor to publish oracle.transaction.* events. */
export interface TransactionObserver {
  onBegin(txId: number): void;
  onCommit(txId: number, durationMs: number, changes: readonly UndoRecord[]): void;
  onRollback(txId: number): void;
}

export class TransactionManager implements UndoSink {
  private undoLog: UndoRecord[] = [];
  private changes: TransactionalChange[] = [];
  private savepoints: Map<string, Savepoint> = new Map();
  private active = false;
  /** True while this manager is reverse-applying its own log. */
  private applyingUndo = false;
  private txIdCounter = 0;
  private txId = 0;
  private startedAt = 0;
  private statement = 0;

  constructor(
    private readonly storage: SnapshotableStorage,
    private readonly observer: TransactionObserver,
    private readonly coordinator?: TransactionCoordinator,
    private readonly sessionIdOf: () => string = () => '0',
  ) {}

  get sessionId(): string { return this.sessionIdOf(); }

  otherWritersOf(schema: string, tableName: string): UndoRecordsProvider[] {
    return this.coordinator?.otherWritersOf(this, schema, tableName) ?? [];
  }

  get isActive(): boolean { return this.active; }

  uncommittedChanges(): readonly UndoRecord[] { return this.active ? this.undoLog : []; }

  /** Valid while `isActive`; keeps the last id afterwards (matches event payloads). */
  get activeTxId(): number { return this.txId; }

  // ── UndoSink — row changes attributed to this session ─────────────

  recordInsert(schema: string, tableName: string, row: StorageRow): void {
    if (!this.active || this.applyingUndo) return;
    this.undoLog.push({
      seq: undoSeqSource++, statement: this.statement, schema: schema.toUpperCase(), table: tableName.toUpperCase(),
      kind: 'insert', row,
    });
  }

  recordDelete(schema: string, tableName: string, row: StorageRow): void {
    if (!this.active || this.applyingUndo) return;
    this.undoLog.push({
      seq: undoSeqSource++, statement: this.statement, schema: schema.toUpperCase(), table: tableName.toUpperCase(),
      kind: 'delete', row,
    });
  }

  recordUpdate(schema: string, tableName: string, before: StorageRow, after: StorageRow): void {
    if (!this.active || this.applyingUndo) return;
    this.undoLog.push({
      seq: undoSeqSource++, statement: this.statement, schema: schema.toUpperCase(), table: tableName.toUpperCase(),
      kind: 'update', before, after,
    });
  }

  enlist(change: TransactionalChange): void {
    this.begin();
    this.changes.push(change);
  }

  private undoChanges(downTo: number): void {
    for (const change of this.changes.splice(downTo).reverse()) change.undo();
  }

  unrecorded<T>(run: () => T): T {
    const before = this.applyingUndo;
    this.applyingUndo = true;
    try { return run(); } finally { this.applyingUndo = before; }
  }

  startStatement(): void { this.statement += 1; }

  /** This session's uncommitted changes for one table (for the coordinator). */
  undoRecordsFor(schema: string, tableName: string): readonly UndoRecord[] {
    if (!this.active || this.undoLog.length === 0) return [];
    const s = schema.toUpperCase(), t = tableName.toUpperCase();
    return this.undoLog.filter(r => r.schema === s && r.table === t);
  }

  /**
   * The rows this session should see for a table, or null to read the
   * physical rows directly (no other writer has uncommitted changes).
   */
  visibleRows(schema: string, tableName: string): StorageRow[] | null {
    if (this.storage.getTableMeta(schema, tableName)?.temporary === true) return null;
    return this.coordinator?.committedImageFor(
      this, schema, tableName,
      () => this.storage.getRows(schema, tableName),
    ) ?? null;
  }

  /** Begin an implicit transaction on first DML; no-op when already active. */
  begin(): void {
    if (this.active) return;
    this.undoLog = [];
    this.changes = [];
    this.active = true;
    this.txId = this.coordinator?.nextTransactionId() ?? ++this.txIdCounter;
    this.startedAt = performance.now();
    this.coordinator?.registerWriter(this);
    this.observer.onBegin(this.txId);
  }

  /** End the transaction keeping all changes. Returns whether one was open. */
  commit(): boolean {
    const wasActive = this.active;
    const startedAt = this.startedAt;
    const changes = this.undoLog;
    const settled = this.changes;
    this.undoLog = [];
    this.changes = [];
    this.savepoints.clear();
    this.active = false;
    this.coordinator?.unregisterWriter(this);
    for (const change of settled) change.settle?.();
    if (wasActive) this.observer.onCommit(this.txId, performance.now() - startedAt, changes);
    return wasActive;
  }

  /** End the transaction reverting only this session's changes. */
  rollback(): boolean {
    const job = this.beginRollback();
    job.advance(() => false);
    return job.finish();
  }

  beginRollback(): RollbackJob {
    const undo = this.beginUndo(0);
    return {
      advance: (stop) => undo.advance(stop),
      finish: () => {
        const wasActive = this.active;
        this.undoChanges(0);
        this.undoLog = [];
        this.savepoints.clear();
        this.active = false;
        this.coordinator?.unregisterWriter(this);
        if (wasActive) this.observer.onRollback(this.txId);
        return wasActive;
      },
    };
  }

  /**
   * Roll back to a named savepoint. The transaction stays active and
   * savepoints created after the named one are erased.
   * @throws OracleError ORA-01086 when the savepoint was never established.
   */
  rollbackToSavepoint(name: string): void {
    const key = name.toUpperCase();
    const pos = this.savepoints.get(key);
    if (pos === undefined) {
      throw new OracleError(1086, `savepoint '${key}' never established in this session or is invalid`);
    }
    this.applyUndo(pos.rows);
    this.undoLog.length = pos.rows;
    this.undoChanges(pos.changes);
    const names = Array.from(this.savepoints.keys());
    for (let i = names.indexOf(key) + 1; i < names.length; i++) {
      this.savepoints.delete(names[i]);
    }
  }

  /**
   * Create (or move) a named savepoint. Reusing a name erases the earlier
   * savepoint, so its position in the rollback order is the new one.
   */
  createSavepoint(name: string): void {
    const key = name.toUpperCase();
    this.savepoints.delete(key);
    this.savepoints.set(key, { rows: this.undoLog.length, changes: this.changes.length });
  }

  releaseSavepoint(name: string): void {
    this.savepoints.delete(name.toUpperCase());
  }

  private autonomousStack: {
    undoLog: UndoRecord[];
    changes: TransactionalChange[];
    savepoints: Map<string, Savepoint>;
    active: boolean;
    txId: number;
    startedAt: number;
    paused: UndoRecordsProvider | null;
  }[] = [];

  enterAutonomous(): void {
    const paused = this.active ? this.pausedWriter(this.undoLog) : null;
    this.autonomousStack.push({
      undoLog: this.undoLog,
      changes: this.changes,
      savepoints: this.savepoints,
      active: this.active,
      txId: this.txId,
      startedAt: this.startedAt,
      paused,
    });
    if (this.active) this.coordinator?.unregisterWriter(this);
    if (paused !== null) this.coordinator?.registerWriter(paused);
    this.undoLog = [];
    this.changes = [];
    this.savepoints = new Map();
    this.active = false;
  }

  private pausedWriter(undoLog: readonly UndoRecord[]): UndoRecordsProvider {
    return {
      sessionId: this.sessionId,
      undoRecordsFor: (schema, table) => undoLog.filter(record => record.schema === schema.toUpperCase() && record.table === table.toUpperCase()),
    };
  }

  exitAutonomous(): void {
    const saved = this.autonomousStack.pop();
    if (!saved) return;
    if (this.active) this.rollback();
    if (saved.paused !== null) this.coordinator?.unregisterWriter(saved.paused);
    this.undoLog = saved.undoLog;
    this.changes = saved.changes;
    this.savepoints = saved.savepoints;
    this.active = saved.active;
    this.txId = saved.txId;
    this.startedAt = saved.startedAt;
    if (this.active) this.coordinator?.registerWriter(this);
  }

  /**
   * Reverse-apply this session's undo records down to (excluding) log
   * position `downTo`, newest first. The undo sink is suspended so the
   * reverting mutations are never themselves recorded — neither in this
   * log nor in another session's (a rollback can run while another
   * session's statement scope holds the sink, e.g. ALTER SYSTEM KILL
   * SESSION).
   */
  private applyUndo(downTo: number): void {
    this.beginUndo(downTo).advance(() => false);
  }

  private beginUndo(downTo: number): UndoApplication {
    if (this.undoLog.length <= downTo) return NOTHING_TO_UNDO;
    const perTable = new Map<string, UndoRecord[]>();
    for (let i = this.undoLog.length - 1; i >= downTo; i--) {
      const rec = this.undoLog[i];
      if (!this.storage.tableExists(rec.schema, rec.table)) continue;
      const key = `${rec.schema}\u0000${rec.table}`;
      const list = perTable.get(key);
      if (list) list.push(rec); else perTable.set(key, [rec]);
    }
    const tables = [...perTable.values()];
    let current = 0;
    let restorer: RowRestorer | null = null;
    let restoring: StorageRow[] | null = null;
    return {
      advance: (stop) => {
        this.applyingUndo = true;
        const prevSink = this.storage.setUndoSink(null);
        try {
          while (current < tables.length) {
            const records = tables[current];
            const { schema, table } = records[0];
            const rows = this.storage.getRows(schema, table);
            if (restorer !== null && restoring !== rows) {
              throw new OracleError(8177, "can't serialize access for this transaction");
            }
            restorer ??= new RowRestorer(rows, records);
            restoring = rows;
            if (!restorer.advance(stop)) return false;
            this.storage.rewriteRows(schema, table, () => undefined);
            restorer = null;
            current++;
          }
          return true;
        } finally {
          this.storage.setUndoSink(prevSink);
          this.applyingUndo = false;
        }
      },
    };
  }
}
