import type { ResultSet } from '../../engine/executor/ResultSet';
import { parseOracleType, type ColumnDataType } from '../../engine/catalog/DataType';
import columns from './realViewColumns.json';

type CapturedColumn = [name: string, type: string, precision?: number | null, scale?: number | null, notNull?: 1];

const CAPTURED = columns as unknown as Record<string, CapturedColumn[]>;

export const NON_CDB_CONTAINER_ID = 0;

function dataTypeOf([, type, precision, scale, notNull]: CapturedColumn): ColumnDataType {
  const dataType = parseOracleType(type, precision ?? undefined, scale ?? undefined);
  return notNull === 1 ? { ...dataType, nullable: false } : dataType;
}

export function withRealColumnTypes(viewName: string, result: ResultSet | null): ResultSet | null {
  const shape = CAPTURED[viewName];
  if (!result || !result.isQuery || shape === undefined) return result;
  const at = new Map(result.columns.map((column, index) => [column.name, index]));
  return {
    ...result,
    columns: shape.map(captured => ({ name: captured[0], dataType: dataTypeOf(captured) })),
    rows: result.rows.map(row => shape.map(([name]) => {
      const index = at.get(name);
      return index === undefined ? (name === 'CON_ID' ? NON_CDB_CONTAINER_ID : null) : row[index];
    })),
  };
}
