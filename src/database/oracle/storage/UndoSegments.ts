import type { OracleInstance } from '../OracleInstance';
import type { OracleStorage } from '../OracleStorage';
import type { OracleRuntimeState } from '../views/OracleRuntimeState';

const SEGMENT_SUFFIXES: readonly string[] = [
  '1261223759', '27624015', '2421748942', '625702278', '2101348960', '813816332', '2329891355', '399776867', '1692468413', '930580995',
];
const FIRST_SEGMENT_BLOCK = 128;
export const UNDO_EXTENT_BLOCKS = 8;
export const FIRST_UNDO_EXTENTS = 2;
const TRANSACTION_SLOTS = 1024;

export type UndoExtentStatus = 'ACTIVE' | 'UNEXPIRED' | 'EXPIRED';

export interface UndoSegment {
  readonly usn: number;
  readonly name: string;
  readonly blockId: number;
  readonly activeTransactions: number;
  readonly extents: readonly { readonly blockId: number; readonly status: UndoExtentStatus }[];
}

export function transactionXid(txId: number): { usn: number; slot: number; sqn: number } {
  const count = SEGMENT_SUFFIXES.length;
  return { usn: 1 + (txId % count), slot: Math.floor(txId / count) % TRANSACTION_SLOTS, sqn: txId };
}

const XID_SEGMENT_WEIGHT = 2 ** 48;
const XID_SLOT_WEIGHT = 2 ** 32;

export function transactionNumberOf(txId: number): number {
  const { usn, slot, sqn } = transactionXid(txId);
  return usn * XID_SEGMENT_WEIGHT + slot * XID_SLOT_WEIGHT + sqn;
}

export function undoSegmentName(usn: number): string {
  return `_SYSSMU${usn}_${SEGMENT_SUFFIXES[usn - 1]}$`;
}

export function undoSegmentsOf(instance: OracleInstance, runtime: OracleRuntimeState): UndoSegment[] {
  const retentionMs = Number(instance.getParameter('undo_retention') ?? 0) * 1000;
  const now = instance.hostClock().nowMs();
  const active = [...runtime.transactions.values()].filter(transaction => transaction.status === 'ACTIVE' && !transaction.readOnly && transaction.usedUrec > 0);
  return SEGMENT_SUFFIXES.map((_, index) => {
    const usn = index + 1;
    const blockId = FIRST_SEGMENT_BLOCK + index * FIRST_UNDO_EXTENTS * UNDO_EXTENT_BLOCKS;
    const activeTransactions = active.filter(transaction => transactionXid(transaction.txId).usn === usn).length;
    const releasedAt = runtime.undoReleasedAt.get(usn);
    const kept = releasedAt !== undefined && now - releasedAt < retentionMs;
    const current: UndoExtentStatus = activeTransactions > 0 ? 'ACTIVE' : kept ? 'UNEXPIRED' : 'EXPIRED';
    const extents = Array.from({ length: FIRST_UNDO_EXTENTS }, (_unused, extent) => ({
      blockId: blockId + extent * UNDO_EXTENT_BLOCKS, status: extent === 0 ? current : 'EXPIRED' as const,
    }));
    return { usn, name: undoSegmentName(usn), blockId, activeTransactions, extents };
  });
}

export function undoTablespaceFile(instance: OracleInstance, storage: OracleStorage): { readonly tablespace: string; readonly fileNo: number } {
  const tablespace = (instance.getParameter('undo_tablespace') ?? 'UNDOTBS1').toUpperCase();
  return { tablespace, fileNo: storage.listDatafiles().find(file => file.tablespace === tablespace)?.fileNo ?? 0 };
}
