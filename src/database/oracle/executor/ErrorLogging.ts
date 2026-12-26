import type { ColumnMeta, StorageRow } from '../../engine/storage/BaseStorage';
import { parseOracleType } from '../../engine/catalog/DataType';
import type { CellValue } from '../../engine/storage/BaseStorage';
import { OracleError } from '../../engine/types/DatabaseError';
import { ORACLE_ERRORS, oracleError } from '../OracleConfig';

export const ERROR_LOG_PREFIX_COLUMNS = ['ORA_ERR_NUMBER$', 'ORA_ERR_MESG$', 'ORA_ERR_ROWID$', 'ORA_ERR_OPTYP$', 'ORA_ERR_TAG$'] as const;

const TEXT_LIKE = /^(NUMBER|FLOAT|INTEGER|INT|SMALLINT|DECIMAL|NUMERIC|BINARY_FLOAT|BINARY_DOUBLE|VARCHAR2|NVARCHAR2|VARCHAR|CHAR|NCHAR|DATE|TIMESTAMP.*|INTERVAL.*|ROWID|UROWID)$/;

export function defaultErrorLogTableName(dmlTable: string): string {
  return `ERR$_${dmlTable.slice(0, 25)}`;
}

export function errorLogColumns(source: readonly ColumnMeta[]): ColumnMeta[] {
  const unsupported = source.filter(column => !column.virtual && !TEXT_LIKE.test(column.dataType.name.toUpperCase()) && column.dataType.name.toUpperCase() !== 'RAW').map(column => column.name);
  if (unsupported.length > 0) throw new OracleError(20069, oracleError(ORACLE_ERRORS.ORA_20069, unsupported.join(',')).replace(/^ORA-\d+: /, ''));
  const fixed: Array<[string, string, number?]> = [
    ['ORA_ERR_NUMBER$', 'NUMBER'],
    ['ORA_ERR_MESG$', 'VARCHAR2', 2000],
    ['ORA_ERR_ROWID$', 'UROWID', 4000],
    ['ORA_ERR_OPTYP$', 'VARCHAR2', 2],
    ['ORA_ERR_TAG$', 'VARCHAR2', 2000],
  ];
  const mirrored = source.filter(column => !column.virtual).map<[string, string, number?]>(column => column.dataType.name.toUpperCase() === 'RAW' ? [column.name, 'RAW', 2000] : [column.name, 'VARCHAR2', 4000]);
  return [...fixed, ...mirrored].map(([name, type, size], ordinalPosition) => ({
    name, ordinalPosition, dataType: { ...parseOracleType(type, size), nullable: true },
  }));
}

export type LoggedOperation = 'I' | 'U' | 'D';

export class RejectedCell {
  constructor(readonly value: CellValue, readonly error: OracleError) {}
}

export interface AttemptedRow {
  readonly operation: LoggedOperation;
  readonly rejected: () => StorageRow | null;
  readonly stored?: StorageRow;
}

export interface ErrorLog {
  attempt(row: AttemptedRow, work: () => void): boolean;
}

export interface ErrorLogTarget {
  readonly schema: string;
  readonly name: string;
  readonly columns: readonly ColumnMeta[];
}

export function errorLogRow(target: ErrorLogTarget, error: OracleError, operation: LoggedOperation, tag: string | null, mirrored: readonly CellValue[], rowid: string | null): StorageRow {
  const row: StorageRow = new Array(target.columns.length).fill(null);
  row[0] = Number(error.code.replace(/^ORA-/, ''));
  row[1] = error.message.slice(0, 2000);
  row[2] = rowid;
  row[3] = operation;
  row[4] = tag === null ? null : tag.slice(0, 2000);
  mirrored.forEach((value, index) => { row[ERROR_LOG_PREFIX_COLUMNS.length + index] = value; });
  return row;
}
