import type { ColumnMeta, ResultSet } from '../../engine/executor/ResultSet';
import type { SQLBaseType } from '../../engine/catalog/DataType';
import type { OracleNetColumn, OracleNetResult } from '@/network/oracle-net/wire/OracleNetCall';

function describedColumn(column: ColumnMeta): OracleNetColumn {
  const type = column.dataType as ColumnMeta['dataType'] | string | undefined;
  if (typeof type === 'string') return { name: column.name, dataType: type };
  if (type === undefined) return { name: column.name, dataType: 'VARCHAR2' };
  return {
    name: column.name, dataType: type.name, baseType: type.baseType,
    precision: type.precision, scale: type.scale, charSemantics: type.charSemantics, nullable: type.nullable,
  };
}

function columnOfDescription(column: OracleNetColumn): ColumnMeta {
  if (column.baseType === undefined) return { name: column.name, dataType: column.dataType } as unknown as ColumnMeta;
  return {
    name: column.name,
    dataType: {
      name: column.dataType, baseType: column.baseType as SQLBaseType,
      precision: column.precision, scale: column.scale, charSemantics: column.charSemantics, nullable: column.nullable !== false,
    },
  };
}

export function oracleNetResultOf(result: ResultSet, currentSchema: string): OracleNetResult {
  return {
    columns: result.columns.map(describedColumn),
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
    columns: result.columns.map(columnOfDescription),
    rows: result.rows as unknown as ResultSet['rows'],
    affectedRows: result.affectedRows,
    isQuery: result.isQuery,
    message: result.message,
    report: result.report,
  };
}
