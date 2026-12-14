import type { ResultSet } from '../../engine/executor/ResultSet';
import type { OracleNetResult } from '@/network/oracle-net/wire/OracleNetCall';

export function oracleNetResultOf(result: ResultSet, currentSchema: string): OracleNetResult {
  return {
    columns: result.columns.map((column) => ({
      name: column.name,
      dataType: typeof column.dataType === 'string'
        ? column.dataType
        : (column.dataType as { name?: string } | undefined)?.name ?? 'VARCHAR2',
    })),
    rows: result.rows.map((row) => [...row] as unknown[]),
    affectedRows: result.affectedRows,
    isQuery: result.isQuery,
    message: result.message,
    report: result.report,
    currentSchema,
  };
}

export function resultSetOf(result: OracleNetResult): ResultSet {
  return {
    columns: result.columns.map((column) => ({
      name: column.name, dataType: column.dataType,
    })) as unknown as ResultSet['columns'],
    rows: result.rows as unknown as ResultSet['rows'],
    affectedRows: result.affectedRows,
    isQuery: result.isQuery,
    message: result.message,
    report: result.report,
  };
}
