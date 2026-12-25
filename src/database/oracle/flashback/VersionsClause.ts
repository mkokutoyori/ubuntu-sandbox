import type { Expression, Statement } from '../../engine/parser/ASTNode';
import { transactionXid } from '../storage/UndoSegments';

export type SnapshotKind = 'SCN' | 'TIMESTAMP';

export const VERSION_PSEUDO_COLUMNS: readonly (readonly [name: string, type: string, length?: number])[] = [
  ['VERSIONS_STARTSCN', 'NUMBER'],
  ['VERSIONS_STARTTIME', 'TIMESTAMP', 0],
  ['VERSIONS_ENDSCN', 'NUMBER'],
  ['VERSIONS_ENDTIME', 'TIMESTAMP', 0],
  ['VERSIONS_XID', 'RAW', 8],
  ['VERSIONS_OPERATION', 'VARCHAR2', 1],
];

function littleEndianHex(value: number, bytes: number): string {
  return Array.from({ length: bytes }, (_, index) => (Math.floor(value / 256 ** index) % 256).toString(16).padStart(2, '0')).join('');
}

export function rawTransactionId(txId: number): string {
  const { usn, slot, sqn } = transactionXid(txId);
  return `${littleEndianHex(usn, 2)}${littleEndianHex(slot, 2)}${littleEndianHex(sqn, 4)}`;
}

export function leadingOperandOffset(expr: Expression): number | undefined {
  let leading = expr as Expression & { left?: Expression; args?: Expression[] };
  for (let next = leading.left ?? leading.args?.[0]; next !== undefined; next = leading.left ?? leading.args?.[0]) leading = next as typeof leading;
  return leading.position?.offset;
}

export function addsPlainColumnsOnly(statement: Statement): boolean {
  return statement.type === 'AlterTableStatement' && statement.actions.length > 0
    && statement.actions.every((action) => action.action === 'ADD_COLUMN' && action.column.constraints.length === 0 && action.column.virtual === undefined);
}
