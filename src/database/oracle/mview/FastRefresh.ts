import type { Expression, SelectItem, SelectStatement, TableRef } from '../../engine/parser/ASTNode';
import type { CellValue, StorageRow, TableMeta } from '../../engine/storage/BaseStorage';
import { ORACLE_ERRORS } from '../OracleConfig';
import type { MviewLogMeta } from '../OracleCatalog';
import { isAggregateFunction } from '../functions/aggregateFunctions';
import { collectSelectColumnUsage, columnsReferencedBy } from '../security/SelectColumnUsage';
import { primaryKeyOf, recordedColumns } from './MviewLogTable';

export interface FastRefreshRefusal {
  readonly template: string;
  readonly values: readonly string[];
  readonly offset: number;
}

export interface RefreshedView {
  readonly owner: string;
  readonly name: string;
  readonly query: SelectStatement;
  readonly keyedByRowid: boolean;
  readonly baseTables: readonly { readonly schema: string; readonly table: string }[];
}

export interface RefreshDictionary {
  logOf(schema: string, table: string): MviewLogMeta | undefined;
  tableOf(schema: string, table: string): TableMeta | undefined;
}

type FastRefreshShape = 'KEYED' | 'AGGREGATE' | 'JOIN' | 'COMPLEX';

const VOLATILE_NAMES: ReadonlySet<string> = new Set(['SYSDATE', 'SYSTIMESTAMP', 'ROWNUM', 'USER', 'UID', 'CURRENT_DATE', 'CURRENT_TIMESTAMP', 'LOCALTIMESTAMP']);

const aggregated = (item: SelectItem): boolean => item.expr.type === 'FunctionCall' && item.expr.over === undefined && isAggregateFunction(item.expr.name);

const volatileItem = (item: SelectItem): SelectItem | undefined =>
  item.expr.type !== 'Star' && columnsReferencedBy(item.expr).some(name => VOLATILE_NAMES.has(name.toUpperCase())) ? item : undefined;

const sourcesOf = (query: SelectStatement): number => (query.from?.length ?? 0) + (query.joins?.length ?? 0);

function shapeOf(query: SelectStatement): FastRefreshShape {
  const complex = query.distinct === true || query.setOp !== undefined || query.connectBy !== undefined || query.having !== undefined
    || query.withClause !== undefined || (query.from ?? []).some(reference => reference.type !== 'TableRef') || query.columns.some(item => volatileItem(item) !== undefined);
  if (complex) return 'COMPLEX';
  if (query.groupBy !== undefined || query.columns.some(aggregated)) return 'AGGREGATE';
  return sourcesOf(query) > 1 ? 'JOIN' : 'KEYED';
}

export const isKeyedQuery = (query: SelectStatement): boolean => shapeOf(query) === 'KEYED';

const firstSource = (query: SelectStatement): TableRef | undefined => query.from?.find((reference): reference is TableRef => reference.type === 'TableRef');

const isColumn = (expression: Expression, name: string): boolean => expression.type === 'Identifier' && expression.name.toUpperCase() === name;

export function keyPositions(query: SelectStatement, master: TableMeta): number[] | null {
  const projected = query.columns.flatMap((item): (string | Expression)[] => (item.expr.type === 'Star' ? master.columns.map(column => column.name.toUpperCase()) : [item.expr]));
  const positions = primaryKeyOf(master).map(name => projected.findIndex(entry => (typeof entry === 'string' ? entry === name : isColumn(entry, name))));
  return positions.length === 0 || positions.includes(-1) ? null : positions;
}

export function fastRefreshRefusal(view: RefreshedView, dictionary: RefreshDictionary): FastRefreshRefusal | null {
  const { query, baseTables } = view;
  const offset = firstSource(query)?.position.offset ?? 0;
  const refusal = (template: string, ...values: string[]): FastRefreshRefusal => ({ template, values, offset });
  const missing = baseTables.find(base => dictionary.logOf(base.schema, base.table) === undefined);
  if (missing !== undefined) return refusal(ORACLE_ERRORS.ORA_23413, missing.schema, missing.table);
  const shape = shapeOf(query);
  if (shape === 'COMPLEX') return { ...refusal(ORACLE_ERRORS.ORA_12015), offset: query.columns.find(volatileItem)?.expr.position.offset ?? offset };
  for (const base of baseTables) {
    const log = dictionary.logOf(base.schema, base.table)!;
    const master = dictionary.tableOf(base.schema, base.table);
    if (master === undefined) continue;
    if (shape === 'KEYED' && !view.keyedByRowid) {
      if (keyPositions(query, master) === null) return refusal(ORACLE_ERRORS.ORA_12016);
      return log.withPrimaryKey ? null : refusal(ORACLE_ERRORS.ORA_23415, base.schema, base.table);
    }
    if (!log.withRowid) return refusal(ORACLE_ERRORS.ORA_12032, base.schema, base.table);
    if (shape !== 'AGGREGATE') continue;
    if (!log.includeNewValues) return refusal(ORACLE_ERRORS.ORA_32401, base.schema, base.table);
    const recorded = new Set(recordedColumns(log, master));
    const read = columnsReadFrom(query, master);
    if (read.some(name => !recorded.has(name))) return refusal(ORACLE_ERRORS.ORA_12033, base.schema, base.table);
  }
  if (shape === 'JOIN' && query.columns.filter(item => isColumn(item.expr, 'ROWID')).length < sourcesOf(query)) {
    return refusal(ORACLE_ERRORS.ORA_12052, view.owner, view.name);
  }
  return null;
}

function columnsReadFrom(query: SelectStatement, master: TableMeta): string[] {
  const usage = collectSelectColumnUsage(query);
  const named = new Set([...usage.unqualified, ...[...usage.qualified.values()].flatMap(names => [...names])].map(name => name.toUpperCase()));
  return master.columns.map(column => column.name.toUpperCase()).filter(name => named.has(name));
}

export const keyOf = (row: StorageRow, positions: readonly number[]): string => JSON.stringify(positions.map(position => textOf(row[position])));

const textOf = (cell: CellValue | undefined): string | null => (cell == null ? null : String(cell));
