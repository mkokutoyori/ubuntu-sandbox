import type { Expression, Statement } from '../../engine/parser/ASTNode';
import { isAggregateFunction } from '../functions/aggregateFunctions';
import type { AccessRequest } from '../plan/AccessPath';
import type { OptimizerStatistics } from '../plan/OptimizerStatistics';
import { conjunctsOf, operandText } from '../plan/PredicateText';
import { runtimeValueOf } from '../plan/RuntimeValue';
import { columnReference, comparisonsOf, conjunctionSelectivity, rangeBounds, type ColumnLookup } from '../plan/Selectivity';
import { mentionedColumns } from '../plan/StatementColumns';

const MOST_COVERING_COLUMNS = 2;
const ROUNDED_TO_THE_DAY = 'TRUNC';

export interface KeyColumn {
  readonly name: string;
  readonly expression: string | null;
}

export type IndexKey = readonly KeyColumn[];

export interface ColumnUse {
  readonly readOrder: readonly string[];
  readonly neverCovered: ReadonlySet<string>;
}

export const keyText = (key: IndexKey): string => key.map(({ name, expression }) => expression ?? `"${name}"`).join(',');
const plainColumn = (name: string): KeyColumn => ({ name, expression: null });

function namesIn(node: unknown): string[] {
  const { byName, byTable } = mentionedColumns(node);
  return [...byName, ...[...byTable.values()].flatMap(names => [...names])];
}

function collect(node: unknown, wanted: (node: Record<string, unknown>) => unknown): unknown[] {
  if (node === null || typeof node !== 'object' || node instanceof Date) return [];
  if (Array.isArray(node)) return node.flatMap(item => collect(item, wanted));
  const found = wanted(node as Record<string, unknown>);
  return [...(found === undefined ? [] : [found]), ...Object.values(node).flatMap(value => collect(value, wanted))];
}

export function columnUseOf(statement: Statement): ColumnUse {
  const conditions = collect(statement, ({ where, on }) => (where === undefined && on === undefined ? undefined : [where, on]));
  const lists = collect(statement, ({ type, columns }) => (type === 'SelectStatement' ? columns : undefined));
  const ordered = collect(statement, ({ type, orderBy }) => (type === 'SelectStatement' ? orderBy : undefined));
  const aggregated = collect(statement, ({ type, name, args }) => (type === 'FunctionCall' && isAggregateFunction(String(name).toUpperCase()) ? args : undefined));
  return { readOrder: [...new Set([...namesIn(conditions), ...namesIn(lists)])], neverCovered: new Set(namesIn([ordered, aggregated])) };
}

function isWithoutColumn(value: Expression): boolean {
  return collect(value, node => (node.type === 'Identifier' && runtimeValueOf(node as unknown as Expression) === null ? node : undefined)).length === 0;
}

function equalityColumn(part: Expression): KeyColumn | null {
  if (part.type === 'InExpr' && !part.negated && Array.isArray(part.values)) {
    const column = columnReference(part.expr);
    return column === null ? null : plainColumn(column.column);
  }
  for (const { subject, operator, value } of comparisonsOf(part)) {
    if (operator !== '=' || !isWithoutColumn(value)) continue;
    const column = columnReference(subject);
    if (column !== null) return plainColumn(column.column);
    const indexable = (subject.type === 'FunctionCall' && subject.name.toUpperCase() !== ROUNDED_TO_THE_DAY) || subject.type === 'BinaryExpr';
    const text = indexable && namesIn(subject).length > 0 ? operandText(subject)?.replace(/"[^"]+"\.(?=")/g, '') ?? null : null;
    if (text !== null) return { name: namesIn(subject)[0], expression: text };
  }
  return null;
}

export function candidateKeys(request: AccessRequest, statistics: OptimizerStatistics, use: ColumnUse): IndexKey[] {
  if (request.conjuncts.length === 0) return (request.probes ?? []).filter(({ column }) => column !== '').map(({ column }) => [plainColumn(column)]);
  if ((request.probes ?? []).length > 0) return [];
  const lookup: ColumnLookup = ({ column }) => statistics.column(request.schema, request.table, column);
  const { rows } = statistics.table(request.schema, request.table);
  const parts = request.conjuncts.flatMap(part => conjunctsOf(part));
  const equalities = parts.flatMap(part => { const column = equalityColumn(part); return column === null ? [] : [{ part, column }]; });
  const computed = equalities.filter(({ column }) => column.expression !== null).map(({ column }) => [column]);
  const distinct = ({ name }: KeyColumn): number => lookup({ table: null, column: name })?.distinct ?? 1;
  const plain = equalities.filter(({ column }) => column.expression === null).sort((left, right) => distinct(right.column) - distinct(left.column));

  const key: KeyColumn[] = [];
  const applied: Expression[] = [];
  const settled = (): boolean => applied.length > 0 && rows * conjunctionSelectivity(applied, lookup) <= 1;
  const prefixes: IndexKey[] = [];
  const grow = (column: KeyColumn, conditions: readonly Expression[]): void => {
    applied.push(...conditions);
    if (key.some(({ name }) => name === column.name)) return;
    key.push(column);
    prefixes.push([...key]);
  };
  for (const { part, column } of plain) if (!settled()) grow(column, [part]);
  if (!settled()) {
    const ranged = new Map<string, Expression[]>();
    for (const part of parts) for (const { column } of rangeBounds(part).slice(0, 1)) ranged.set(column.column, [...(ranged.get(column.column) ?? []), part]);
    const [narrowest] = [...ranged].sort(([, left], [, right]) => conjunctionSelectivity(left, lookup) - conjunctionSelectivity(right, lookup));
    if (narrowest !== undefined) grow(plainColumn(narrowest[0]), narrowest[1]);
  }
  if (!settled() && request.neededColumns !== null && request.indexUse === undefined && key.length > 0) {
    const missing = [...request.neededColumns].filter(name => !key.some(column => column.name === name));
    const order = (name: string): number => use.readOrder.indexOf(name);
    if (missing.length > 0 && missing.length <= MOST_COVERING_COLUMNS && !missing.some(name => use.neverCovered.has(name))) {
      prefixes.push([...key, ...missing.sort((left, right) => order(left) - order(right)).map(plainColumn)]);
    }
  }
  return [...computed, ...prefixes];
}
