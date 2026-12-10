import type { ColumnMeta, CellValue } from '../../engine/storage/BaseStorage';
import { OracleError } from '../../engine/types/DatabaseError';
import { ORACLE_ERRORS, oracleError } from '../OracleConfig';
import { renderDateFormat } from '../functions/dateFormatModel';

const TEMPORAL_TEXT = /^(\d{4})-(\d{2})-(\d{2})(?: (\d{2}):(\d{2}):(\d{2})(?:\.(\d+))?)?/;
const DATE_FORMAT = 'DD-MON-RR';
const TIMESTAMP_FORMAT = 'DD-MON-RR HH.MI.SSXFF6 AM';

function temporalDetail(text: string, isTimestamp: boolean): string | null {
  const parts = TEMPORAL_TEXT.exec(text);
  if (parts === null) return null;
  const moment = new Date(Date.UTC(Number(parts[1]), Number(parts[2]) - 1, Number(parts[3]), Number(parts[4] ?? 0), Number(parts[5] ?? 0), Number(parts[6] ?? 0)));
  return isTimestamp
    ? renderDateFormat(moment, TIMESTAMP_FORMAT, 'timestamp', { fraction: (parts[7] ?? '').padEnd(6, '0').slice(0, 6) })
    : renderDateFormat(moment, DATE_FORMAT, 'date');
}

function detailOf(column: ColumnMeta, value: CellValue): string {
  if (value === null || value === undefined) return 'NULL';
  const baseType = column.dataType.baseType;
  if (typeof value === 'number' || typeof value === 'bigint') return String(value);
  if (value instanceof Date) return renderDateFormat(value, baseType === 'TIMESTAMP' ? TIMESTAMP_FORMAT : DATE_FORMAT, baseType === 'TIMESTAMP' ? 'timestamp' : 'date', { fraction: '' });
  const text = String(value);
  if (baseType === 'DATE' || baseType === 'TIMESTAMP') return temporalDetail(text, baseType === 'TIMESTAMP') ?? `'${text.replace(/'/g, "''")}'`;
  if (baseType === 'NUMERIC') return text;
  const padded = baseType === 'CHAR' && column.dataType.precision !== undefined ? text.padEnd(column.dataType.precision) : text;
  return `'${padded.replace(/'/g, "''")}'`;
}

export function uniqueViolation(schema: string, table: string, constraint: string, columns: readonly ColumnMeta[], values: readonly CellValue[]): OracleError {
  const names = columns.map(column => column.name).join(', ');
  const first = oracleError(ORACLE_ERRORS.ORA_00001, `${schema}.${constraint}`).replace(/^ORA-00001: /, '');
  const detail = oracleError(ORACLE_ERRORS.ORA_03301, columns.map((column, index) => `${column.name}:${detailOf(column, values[index])}`).join(', '));
  return new OracleError(1, `${first} on table ${schema}.${table} columns (${names})\n${detail}`);
}
