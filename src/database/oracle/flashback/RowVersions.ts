import { append } from '@/lib/longLists';
import type { StorageRow } from '../../engine/storage/BaseStorage';
import { copyWithSerial, sortByPlace } from '../../engine/storage/RowIdentity';
import { rowSignature, type UndoRecord } from '../transaction/TransactionManager';
import type { TableCommit } from './TableHistory';

export type VersionOperation = 'I' | 'U' | 'D';

export interface RowVersion {
  readonly row: StorageRow;
  readonly start: TableCommit | null;
  readonly end: TableCommit | null;
  readonly operation: VersionOperation | null;
}

interface TrackedVersion {
  row: StorageRow;
  readonly start: TableCommit;
  readonly end: TableCommit | null;
  operation: VersionOperation;
}

interface TrackedRow {
  row: StorageRow;
  end: TableCommit | null;
  inCommit: TrackedVersion | null;
}

function backwards(changes: readonly UndoRecord[]): UndoRecord[] {
  const ordered: UndoRecord[] = [];
  for (let last = changes.length - 1; last >= 0;) {
    let first = last;
    const { kind, statement } = changes[last];
    while (kind === 'insert' && statement !== undefined && first > 0 && changes[first - 1].kind === kind && changes[first - 1].statement === statement) first -= 1;
    append(ordered, changes.slice(first, last + 1));
    last = first - 1;
  }
  return ordered;
}

class VersionWalk {
  private readonly bySignature = new Map<string, TrackedRow[]>();
  private readonly alive = new Set<TrackedRow>();

  constructor(rows: readonly StorageRow[]) {
    for (const row of rows) this.track({ row, end: null, inCommit: null });
  }

  private track(tracked: TrackedRow): void {
    this.alive.add(tracked);
    this.index(tracked);
  }

  private index(tracked: TrackedRow): void {
    const key = rowSignature(tracked.row);
    const bucket = this.bySignature.get(key);
    if (bucket === undefined) this.bySignature.set(key, [tracked]); else bucket.push(tracked);
  }

  private take(row: StorageRow): TrackedRow | undefined {
    return this.bySignature.get(rowSignature(row))?.pop();
  }

  undo(commit: TableCommit, emits: boolean): RowVersion[] {
    const emitted = new Set<TrackedVersion>();
    const touched = new Set<TrackedRow>();
    const note = (tracked: TrackedRow, row: StorageRow, operation: VersionOperation): void => {
      touched.add(tracked);
      if (tracked.inCommit !== null || !emits) return;
      tracked.inCommit = { row, start: commit, end: tracked.end, operation };
      emitted.add(tracked.inCommit);
    };
    for (const change of backwards(commit.changes)) {
      if (change.kind === 'delete') {
        const tracked: TrackedRow = { row: copyWithSerial(change.row), end: null, inCommit: null };
        note(tracked, change.row, 'D');
        this.track(tracked);
        continue;
      }
      const tracked = this.take(change.kind === 'update' ? change.after : change.row);
      if (tracked === undefined) continue;
      if (change.kind === 'update') {
        note(tracked, tracked.row, 'U');
        const before = copyWithSerial(tracked.row);
        before.splice(0, before.length, ...change.before);
        tracked.row = before;
        this.index(tracked);
        continue;
      }
      if (tracked.inCommit?.operation === 'D') emitted.delete(tracked.inCommit);
      else {
        note(tracked, tracked.row, 'I');
        if (tracked.inCommit !== null) tracked.inCommit.operation = 'I';
      }
      this.alive.delete(tracked);
      touched.delete(tracked);
    }
    for (const tracked of touched) {
      tracked.inCommit = null;
      tracked.end = emits ? commit : null;
    }
    return [...emitted];
  }

  remaining(): RowVersion[] {
    const byRow = new Map([...this.alive].map((tracked) => [tracked.row, tracked]));
    const rows = [...byRow.keys()];
    sortByPlace(rows);
    return rows.map((row) => ({ row, start: null, end: byRow.get(row)!.end, operation: null }));
  }
}

export function rowVersionsBetween(
  committed: readonly StorageRow[], newestFirst: readonly TableCommit[],
  isAfterWindow: (commit: TableCommit) => boolean, isInWindow: (commit: TableCommit) => boolean,
): RowVersion[] {
  const walk = new VersionWalk(committed);
  const versions: RowVersion[] = [];
  for (const commit of newestFirst) {
    const later = isAfterWindow(commit);
    if (!later && !isInWindow(commit)) break;
    append(versions, walk.undo(commit, !later));
  }
  return [...versions, ...walk.remaining()];
}
