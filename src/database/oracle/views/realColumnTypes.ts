import type { ResultSet } from '../../engine/executor/ResultSet';
import { rowConverter } from './constantRows';
import { parseOracleType, type ColumnDataType } from '../../engine/catalog/DataType';
import columns from './realViewColumns.json';

type CapturedColumn = [name: string, type: string, precision?: number | null, scale?: number | null, notNull?: 1];

const CAPTURED = columns as unknown as Record<string, CapturedColumn[]>;

export const NON_CDB_CONTAINER_ID = 0;

function dataTypeOf([, type, precision, scale, notNull]: CapturedColumn): ColumnDataType {
  const dataType = parseOracleType(type, precision ?? undefined, scale ?? undefined);
  return notNull === 1 ? { ...dataType, nullable: false } : dataType;
}

export function capturedViewNames(): string[] {
  return Object.keys(CAPTURED);
}

export function capturedViewShape(viewName: string): Array<{ name: string; dataType: ColumnDataType }> | null {
  return CAPTURED[viewName]?.map(captured => ({ name: captured[0], dataType: dataTypeOf(captured) })) ?? null;
}

export function withRealColumnTypes(viewName: string, result: ResultSet | null): ResultSet | null {
  const shape = CAPTURED[viewName];
  if (!result || !result.isQuery || shape === undefined) return result;
  const at = new Map(result.columns.map((column, index) => [column.name, index]));
  const sources = shape.map(([name]) => at.get(name));
  const absent = shape.map(([name]) => (name === 'CON_ID' ? NON_CDB_CONTAINER_ID : null));
  const inPlace = sources.length === result.columns.length && sources.every((source, index) => source === index);
  const converted = rowConverter(`columns of ${viewName}`, row => sources.map((source, index) => (source === undefined ? absent[index] : row[source])));
  return {
    ...result,
    columns: shape.map(captured => ({ name: captured[0], dataType: dataTypeOf(captured) })),
    rows: inPlace ? result.rows : result.rows.map(converted),
  };
}

type ViewColumn = { name: string; dataType: ColumnDataType };

const ABSENT_FROM_CONTAINER_VIEWS: ReadonlySet<string> = new Set(['LONG', 'GRANT_PATH']);

export function columnsInContainer(local: readonly ViewColumn[]): ViewColumn[] {
  const kept = local.filter(column => !ABSENT_FROM_CONTAINER_VIEWS.has(column.dataType.name));
  return kept.some(column => column.name === 'CON_ID') ? kept : [...kept, { name: 'CON_ID', dataType: parseOracleType('NUMBER') }];
}

export function inContainer(result: ResultSet | null): ResultSet | null {
  if (!result || !result.isQuery) return result;
  const columns = columnsInContainer(result.columns);
  const sources = columns.map(({ name }) => result.columns.findIndex(column => column.name === name));
  return { ...result, columns, rows: result.rows.map(row => sources.map(source => (source < 0 ? NON_CDB_CONTAINER_ID : row[source]))) };
}
