import { parseCells } from '../functions/TypeInstance';
import { writtenBytes, writtenBytesOfRows } from './WrittenRows';
import type { StorageRow } from '../../engine/storage/BaseStorage';
import type { UndoRecord } from '../transaction/TransactionManager';
import type { TablespacePayload, SerializedTable } from '../OracleStorage';

export interface SegmentRedo {
  readonly kind: 'segment';
  readonly seq: number;
  readonly schema: string;
  readonly table: string;
  readonly tablespace: string | null;
  readonly after: SerializedTable | null;
}

export type RedoRecord = (UndoRecord | SegmentRedo) & { readonly scn: number; readonly atMs?: number };

const PAYLOAD_MARKER = 'ORACLE-REDO-STREAM';

export function renderRedoStream(records: readonly RedoRecord[]): string {
  return records.length === 0 ? '' : `${PAYLOAD_MARKER} ${JSON.stringify(records)}\n`;
}

function recordBytes(record: RedoRecord): number {
  if (record.kind !== 'segment' || record.after === null) return writtenBytes(JSON.stringify(record)).plain;
  const { rows } = record.after;
  const described = writtenBytes(JSON.stringify({ ...record, after: { ...record.after, rows: [] } })).plain;
  return described - writtenBytesOfRows([]).plain + writtenBytesOfRows(rows).plain;
}

export function redoStreamBytes(records: readonly RedoRecord[]): number {
  if (records.length === 0) return 0;
  return writtenBytes(`${PAYLOAD_MARKER} []\n`).plain + records.length - 1 + records.reduce((sum, record) => sum + recordBytes(record), 0);
}

export function parseRedoStream(text: string | null): RedoRecord[] {
  if (!text) return [];
  const line = text.split('\n').find((l) => l.startsWith(`${PAYLOAD_MARKER} `));
  if (!line) return [];
  try {
    const parsed: unknown = parseCells(line.slice(PAYLOAD_MARKER.length + 1));
    return Array.isArray(parsed) ? (parsed as RedoRecord[]) : [];
  } catch {
    return [];
  }
}

function sameRow(a: StorageRow, b: StorageRow): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    const va = a[i], vb = b[i];
    if (va instanceof Date || vb instanceof Date) {
      const ta = va instanceof Date ? va.getTime() : va;
      const tb = vb instanceof Date ? vb.getTime() : vb;
      if (ta !== tb) return false;
    } else if (va !== vb) return false;
  }
  return true;
}

function tableOf(payload: TablespacePayload, rec: UndoRecord): SerializedTable | null {
  return payload.tables.find(t =>
    t.schema.toUpperCase() === rec.schema.toUpperCase()
    && t.table.toUpperCase() === rec.table.toUpperCase()) ?? null;
}

function applySegmentRedo(payload: TablespacePayload, rec: SegmentRedo): TablespacePayload {
  const others = payload.tables.filter(t => t.schema.toUpperCase() !== rec.schema.toUpperCase() || t.table.toUpperCase() !== rec.table.toUpperCase());
  const lives = rec.after !== null && rec.tablespace?.toUpperCase() === payload.tablespace.toUpperCase();
  if (!lives && others.length === payload.tables.length) return payload;
  return { ...payload, tables: lives ? [...others, rec.after as SerializedTable] : others };
}

export function applyRedoToTablespace(
  payload: TablespacePayload,
  rec: RedoRecord,
): TablespacePayload {
  if (rec.kind === 'segment') return applySegmentRedo(payload, rec);
  const target = tableOf(payload, rec);
  if (!target) return payload;
  const rows = target.rows.map(r => [...r]) as StorageRow[];
  if (rec.kind === 'insert') {
    rows.push([...rec.row]);
  } else if (rec.kind === 'delete') {
    const idx = rows.findIndex(r => sameRow(r, rec.row));
    if (idx >= 0) rows.splice(idx, 1);
  } else {
    const idx = rows.findIndex(r => sameRow(r, rec.before));
    if (idx >= 0) rows[idx] = [...rec.after];
  }
  return {
    ...payload,
    tables: payload.tables.map(t => t === target ? { ...t, rows } : t),
  };
}
