import type { Expression, IdentifierExpr, SelectStatement, TableRef } from '../../engine/parser/ASTNode';
import type { ViewMeta } from '../../engine/storage/BaseStorage';

export interface UpdatableView {
  baseSchema: string | undefined;
  baseTable: string;
  where: Expression | undefined;
  readOnly: boolean;
  checkOption: boolean;
  viewColumns: string[];
  sources: (Expression | null)[];
  baseColumns: (string | null)[];
}

export type ViewDmlClass = { kind: 'UPDATABLE'; view: UpdatableView } | { kind: 'READ_ONLY' } | { kind: 'NOT_UPDATABLE' };

export function mentionsRownum(node: unknown): boolean {
  if (node === null || typeof node !== 'object') return false;
  if (Array.isArray(node)) return node.some(mentionsRownum);
  const candidate = node as { type?: string; name?: unknown };
  if (candidate.type === 'SelectStatement' || candidate.type === 'SubqueryExpr') return false;
  if (candidate.type === 'Identifier' && typeof candidate.name === 'string' && candidate.name.toUpperCase() === 'ROWNUM') return true;
  return Object.entries(node).some(([key, value]) => key !== 'position' && mentionsRownum(value));
}

export function mentionsWindow(node: unknown): boolean {
  if (node === null || typeof node !== 'object') return false;
  if (Array.isArray(node)) return node.some(mentionsWindow);
  const candidate = node as { type?: string; over?: unknown };
  if (candidate.type === 'SelectStatement' || candidate.type === 'SubqueryExpr') return false;
  if (candidate.over !== undefined && candidate.over !== null) return true;
  return Object.entries(node).some(([key, value]) => key !== 'position' && mentionsWindow(value));
}

export function classifyViewForDml(view: ViewMeta, selectHasAggregate: (query: SelectStatement) => boolean, forInsert = false): ViewDmlClass {
  if (view.withReadOnly) return { kind: 'READ_ONLY' };
  const query = view.queryAST as SelectStatement | undefined;
  const groupedInsert = forInsert && query !== undefined && !query.distinct && !query.setOp;
  if (!query || query.distinct || query.setOp || ((query.groupBy?.length || query.having) && !groupedInsert) || query.connectBy || (query.joins?.length ?? 0) > 0) return { kind: 'NOT_UPDATABLE' };
  if (!query.from || query.from.length !== 1 || query.from[0].type !== 'TableRef' || (selectHasAggregate(query) && !groupedInsert)) return { kind: 'NOT_UPDATABLE' };
  if (mentionsWindow(query.columns)) return { kind: 'NOT_UPDATABLE' };
  if (mentionsRownum(query.columns) || mentionsRownum(query.where)) return { kind: 'NOT_UPDATABLE' };
  const base = query.from[0] as TableRef;
  const viewColumns = view.columns ?? [];
  const sources: (Expression | null)[] = [];
  const baseColumns: (string | null)[] = [];
  query.columns.forEach(item => {
    if (item.expr.type === 'Star') return;
    sources.push(item.expr);
    baseColumns.push(item.expr.type === 'Identifier' ? item.expr.name.toUpperCase() : null);
  });
  const starOnly = query.columns.length === 1 && query.columns[0].expr.type === 'Star';
  return {
    kind: 'UPDATABLE',
    view: {
      baseSchema: base.schema, baseTable: base.name,
      where: query.where, readOnly: false, checkOption: view.withCheckOption === true,
      viewColumns: starOnly ? viewColumns : viewColumns.slice(0, sources.length),
      sources: starOnly ? viewColumns.map(() => null) : sources,
      baseColumns: starOnly ? viewColumns.map(c => c.toUpperCase()) : baseColumns,
    },
  };
}

export function selectItemSources(view: ViewMeta): (Expression | null)[] {
  const query = view.queryAST as SelectStatement | undefined;
  if (!query) return [];
  const columns = view.columns ?? [];
  if (query.columns.length === 1 && query.columns[0].expr.type === 'Star') return columns.map(() => null);
  return query.columns.map(item => item.expr);
}

export function plainBaseColumn(view: ViewMeta, index: number): { schema: string | undefined; table: string; column: string } | null {
  const query = view.queryAST as SelectStatement | undefined;
  const from = query?.from;
  if (!query || !from || from.length !== 1 || from[0].type !== 'TableRef' || (query.joins?.length ?? 0) > 0) return null;
  const source = selectItemSources(view)[index];
  const star = query.columns.length === 1 && query.columns[0].expr.type === 'Star';
  const column = star ? view.columns?.[index] : source?.type === 'Identifier' ? source.name : undefined;
  return column === undefined ? null : { schema: from[0].schema, table: from[0].name, column: column.toUpperCase() };
}

export function substituteViewColumns(expr: Expression, view: UpdatableView): Expression {
  const names = new Map(view.viewColumns.map((c, i) => [c.toUpperCase(), i]));
  const visit = (node: unknown): unknown => {
    if (Array.isArray(node)) return node.map(visit);
    if (!node || typeof node !== 'object') return node;
    const record = node as Record<string, unknown>;
    if (record.type === 'Identifier' && typeof record.name === 'string') {
      const index = names.get(record.name.toUpperCase());
      if (index !== undefined) {
        const source = view.sources[index];
        if (source) return source;
        const base = view.baseColumns[index];
        return { ...record, name: base ?? record.name, table: undefined, schema: undefined };
      }
      return node;
    }
    if (record.type === 'SubqueryExpr' || record.type === 'SelectStatement') return node;
    const copy: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(record)) copy[key] = visit(value);
    return copy;
  };
  return visit(expr) as Expression;
}

export interface MergedViewTarget {
  readonly correlation: string;
  readonly sourceColumns: ReadonlySet<string>;
  readonly unknownColumn: (written: IdentifierExpr) => Error;
}

export function everyIdentifier(expr: Expression, replacement: (identifier: IdentifierExpr) => Expression): Expression {
  const visit = (node: unknown): unknown => {
    if (Array.isArray(node)) return node.map(visit);
    if (!node || typeof node !== 'object') return node;
    const record = node as Record<string, unknown>;
    if (record.type === 'Identifier') return replacement(node as IdentifierExpr);
    if (record.type === 'SubqueryExpr' || record.type === 'SelectStatement') return node;
    return Object.fromEntries(Object.entries(record).map(([key, value]) => [key, visit(value)]));
  };
  return visit(expr) as Expression;
}

export const correlatedTo = (expr: Expression, correlation: string): Expression =>
  everyIdentifier(expr, identifier => ({ ...identifier, table: correlation, schema: undefined }));

export function substituteMergedColumns(expr: Expression, view: UpdatableView, target: MergedViewTarget): Expression {
  return everyIdentifier(expr, identifier => {
    const name = identifier.name.toUpperCase();
    const index = view.viewColumns.findIndex(column => column.toUpperCase() === name);
    const qualified = identifier.table?.toUpperCase() === target.correlation;
    if (qualified && index < 0) throw target.unknownColumn(identifier);
    if (index < 0 || (!qualified && (identifier.table !== undefined || target.sourceColumns.has(name)))) return identifier;
    const source = view.sources[index];
    return source ? correlatedTo(source, target.correlation) : { ...identifier, name: view.baseColumns[index] ?? identifier.name, table: target.correlation, schema: undefined };
  });
}

export function conjunction(left: Expression | undefined, right: Expression | undefined): Expression | undefined {
  if (left === undefined) return right;
  if (right === undefined) return left;
  return { type: 'BinaryExpr', position: left.position, operator: 'AND', left, right } as Expression;
}
