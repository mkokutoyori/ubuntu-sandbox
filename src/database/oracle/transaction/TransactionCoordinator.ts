/**
 * TransactionCoordinator — READ COMMITTED visibility across sessions.
 *
 * Every session with an open transaction registers as a writer. A
 * reader's view of a table is computed by taking the physical rows and
 * reverse-applying (newest first, in global mutation order) the undo
 * records of every *other* active writer — which yields the last
 * committed state plus the reader's own uncommitted changes. This
 * replaces the old single-provider model, which arbitrarily served the
 * first other writer's begin-snapshot and broke down as soon as two
 * writers were active on the same table.
 */

import { copyWithSerial } from '../../engine/storage/RowIdentity';
import type { StorageRow } from '../../engine/storage/BaseStorage';
import { restoreRows, type UndoRecord } from './TransactionManager';

export interface UndoRecordsProvider {
  readonly sessionId: string;
  undoRecordsFor(schema: string, tableName: string): readonly UndoRecord[];
}

export class TransactionCoordinator {
  private readonly writers = new Set<UndoRecordsProvider>();
  private lastTransactionId = 0;

  nextTransactionId(): number { return ++this.lastTransactionId; }

  registerWriter(w: UndoRecordsProvider): void { this.writers.add(w); }
  unregisterWriter(w: UndoRecordsProvider): void { this.writers.delete(w); }

  otherWritersOf(reader: UndoRecordsProvider, schema: string, tableName: string): UndoRecordsProvider[] {
    return [...this.writers].filter(writer => writer !== reader && writer.undoRecordsFor(schema, tableName).length > 0);
  }

  /**
   * The table image `reader` should see, or null when no other writer
   * has uncommitted changes on it (caller then reads physical rows,
   * which include the reader's own changes).
   */
  committedImageFor(
    reader: UndoRecordsProvider, schema: string, tableName: string,
    physicalRows: () => StorageRow[],
  ): StorageRow[] | null {
    let records: UndoRecord[] | null = null;
    for (const w of this.writers) {
      if (w === reader) continue;
      const recs = w.undoRecordsFor(schema, tableName);
      if (recs.length === 0) continue;
      records = records ? records.concat(recs) : [...recs];
    }
    if (!records) return null;
    records.sort((a, b) => b.seq - a.seq);
    const rows = physicalRows().map(copyWithSerial);
    restoreRows(rows, records);
    return rows;
  }
}
