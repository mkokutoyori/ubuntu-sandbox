import type { StorageRow } from '../../engine/storage/BaseStorage';
import type { UndoRecord } from '../transaction/TransactionManager';

export interface TableCommit {
  readonly scn: number;
  readonly timeMs: number;
  readonly transactionId: string;
  readonly changes: readonly UndoRecord[];
}

export type HistoryMoment = Pick<TableCommit, 'scn' | 'timeMs'>;

interface HistoryStart extends HistoryMoment {
  readonly reason: 'DEFINITION' | 'UNDO';
}

interface KeptHistory {
  start: HistoryStart;
  commits: TableCommit[];
}

const MAX_CHANGES_PER_TABLE = 100_000;
const ORIGIN: HistoryStart = { scn: 0, timeMs: Number.NEGATIVE_INFINITY, reason: 'DEFINITION' };

const keyOf = (schema: string, table: string): string => `${schema.toUpperCase()}.${table.toUpperCase()}`;

function widened(change: UndoRecord, value: StorageRow[number]): UndoRecord {
  return change.kind === 'update'
    ? { ...change, before: [...change.before, value], after: [...change.after, value] }
    : { ...change, row: [...change.row, value] };
}

export class TableHistory {
  private readonly tables = new Map<string, KeptHistory>();

  private historyOf(key: string): KeptHistory {
    let kept = this.tables.get(key);
    if (kept === undefined) {
      kept = { start: ORIGIN, commits: [] };
      this.tables.set(key, kept);
    }
    return kept;
  }

  record(commit: TableCommit): void {
    const byTable = new Map<string, UndoRecord[]>();
    for (const change of commit.changes) {
      const key = keyOf(change.schema, change.table);
      const known = byTable.get(key);
      if (known === undefined) byTable.set(key, [change]); else known.push(change);
    }
    for (const [key, changes] of byTable) {
      const kept = this.historyOf(key);
      kept.commits.push({ ...commit, changes });
      this.releaseOldUndo(kept);
    }
  }

  private releaseOldUndo(kept: KeptHistory): void {
    let held = kept.commits.reduce((total, commit) => total + commit.changes.length, 0);
    while (held > MAX_CHANGES_PER_TABLE && kept.commits.length > 1) {
      const released = kept.commits.shift()!;
      held -= released.changes.length;
      kept.start = { scn: released.scn, timeMs: released.timeMs, reason: 'UNDO' };
    }
  }

  restart(schema: string, table: string, at: HistoryMoment): void {
    this.tables.set(keyOf(schema, table), { start: { ...at, reason: 'DEFINITION' }, commits: [] });
  }

  widen(schema: string, table: string, value: StorageRow[number]): void {
    const kept = this.tables.get(keyOf(schema, table));
    if (kept === undefined) return;
    kept.commits = kept.commits.map((commit) => ({ ...commit, changes: commit.changes.map((change) => widened(change, value)) }));
  }

  startOf(schema: string, table: string): HistoryStart {
    return this.tables.get(keyOf(schema, table))?.start ?? ORIGIN;
  }

  commitsNewestFirst(schema: string, table: string): readonly TableCommit[] {
    return [...this.tables.get(keyOf(schema, table))?.commits ?? []].reverse();
  }
}
