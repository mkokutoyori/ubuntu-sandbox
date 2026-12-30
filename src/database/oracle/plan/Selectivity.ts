import type { Expression } from '../../engine/parser/ASTNode';
import { constantOf, fractionBetween, textConstant, type PlanConstant, type Scalar } from './PlanConstant';
import { runtimeValueOf } from './RuntimeValue';
import type { ColumnEstimate } from './OptimizerStatistics';

const UNKNOWN_EQUALITY = 0.01;
const UNKNOWN_RANGE = 0.05;
const SINGLE_ARGUMENT_CONVERSIONS: ReadonlySet<string> = new Set(['TO_CHAR', 'TO_NUMBER']);
const MIRRORED: Readonly<Record<string, string>> = { '=': '=', '<': '>', '>': '<', '<=': '>=', '>=': '<=', '<>': '<>', '!=': '<>', '^=': '<>' };

export interface ColumnReference {
  readonly table: string | null;
  readonly column: string;
}

export interface RangeBound {
  readonly column: ColumnReference;
  readonly operator: '<' | '<=' | '>' | '>=';
  readonly value: PlanConstant | null;
}

export type ColumnLookup = (reference: ColumnReference) => ColumnEstimate | null;

export function columnReference(expr: Expression): ColumnReference | null {
  if (expr.type === 'ParenExpr') return columnReference(expr.expr);
  if (expr.type !== 'Identifier' || expr.name.toUpperCase() === 'ROWNUM' || runtimeValueOf(expr) !== null) return null;
  return { table: expr.table?.toUpperCase() ?? null, column: expr.name.toUpperCase() };
}

export interface Comparison {
  readonly subject: Expression;
  readonly operator: string;
  readonly value: Expression;
}

export function comparisonsOf(expr: Expression): readonly Comparison[] {
  if (expr.type === 'ParenExpr') return comparisonsOf(expr.expr);
  if (expr.type !== 'BinaryExpr' || MIRRORED[expr.operator] === undefined) return [];
  return [
    { subject: expr.left, operator: MIRRORED[MIRRORED[expr.operator]], value: expr.right },
    { subject: expr.right, operator: MIRRORED[expr.operator], value: expr.left },
  ];
}

interface ColumnComparison {
  readonly column: ColumnReference;
  readonly operator: string;
  readonly value: Expression;
}

function columnComparison(expr: Expression): ColumnComparison | null {
  for (const { subject, operator, value } of comparisonsOf(expr)) {
    const column = columnReference(subject);
    if (column !== null && columnReference(value) === null) return { column, operator, value };
  }
  return null;
}

function followingText(prefix: string): string {
  return prefix.slice(0, -1) + String.fromCharCode(prefix.charCodeAt(prefix.length - 1) + 1);
}

export function rangeBounds(expr: Expression): readonly RangeBound[] {
  if (expr.type === 'ParenExpr') return rangeBounds(expr.expr);
  if (expr.type === 'BetweenExpr' && !expr.negated) {
    const column = columnReference(expr.expr);
    return column === null ? [] : [{ column, operator: '>=', value: constantOf(expr.low) }, { column, operator: '<=', value: constantOf(expr.high) }];
  }
  if (expr.type === 'LikeExpr' && !expr.negated && expr.escape === undefined && expr.pattern.type === 'Literal') {
    const column = columnReference(expr.expr);
    const prefix = /^[^%_]+/.exec(String(expr.pattern.value))?.[0];
    return column === null || prefix === undefined ? []
      : [{ column, operator: '>=', value: textConstant(prefix) }, { column, operator: '<', value: textConstant(followingText(prefix)) }];
  }
  const comparison = columnComparison(expr);
  if (comparison === null || !/^[<>]=?$/.test(comparison.operator)) return [];
  return [{ column: comparison.column, operator: comparison.operator as RangeBound['operator'], value: constantOf(comparison.value) }];
}

function equalityShare(column: ColumnEstimate, value: Expression): number {
  const present = (1 - column.nullFraction) / column.distinct;
  const constant = constantOf(value);
  if (constant === null) return present;
  if (column.frequencies !== null) {
    return column.frequencies.get(constant.text) ?? (column.sampled ? 0 : Math.min(present, Math.min(...column.frequencies.values()) / 2));
  }
  const at = column.range === null ? null : fractionBetween(...column.range, constant.scalar);
  return at === null ? present : present * Math.max(0, 1 - Math.max(-at, at - 1, 0));
}

function besideTheOnlyValue(only: Scalar, value: Scalar): number | null {
  return typeof only !== typeof value || only === value ? null : value > only ? 2 : -1;
}

function beyondTheRange(bounds: readonly RangeBound[], from: number, to: number): number {
  if (bounds.every(({ operator }) => operator.startsWith('>'))) return from - 1;
  return bounds.every(({ operator }) => operator.startsWith('<')) ? -to : 0;
}

function rangeShare(column: ColumnEstimate, bounds: readonly RangeBound[]): number {
  const present = 1 - column.nullFraction;
  let [from, to, endpoints] = [0, 1, 0];
  for (const { operator, value } of bounds) {
    const at = value === null || column.range === null ? null : fractionBetween(...column.range, value.scalar) ?? besideTheOnlyValue(column.range[0], value.scalar);
    if (at === null) return present * UNKNOWN_RANGE ** bounds.length;
    if (operator.startsWith('>')) from = Math.max(from, at); else to = Math.min(to, at);
    if (operator.endsWith('=')) endpoints++;
  }
  if (to < from) return present / column.distinct * Math.max(0, 1 - beyondTheRange(bounds, from, to));
  return present * Math.min(1, to - from + endpoints / column.distinct);
}

export function conjunctionSelectivity(conjuncts: readonly Expression[], lookup: ColumnLookup): number {
  const ranges = new Map<string, { column: ColumnEstimate; bounds: RangeBound[] }>();
  let share = 1;
  for (const part of conjuncts) {
    const bounds = rangeBounds(part);
    const column = bounds.length === 0 ? null : lookup(bounds[0].column);
    if (column === null) { share *= selectivity(part, lookup); continue; }
    const key = `${bounds[0].column.table ?? ''}.${bounds[0].column.column}`;
    const entry = ranges.get(key) ?? { column, bounds: [] };
    entry.bounds.push(...bounds);
    ranges.set(key, entry);
  }
  for (const { column, bounds } of ranges.values()) share *= rangeShare(column, bounds);
  return share;
}

function selectivity(part: Expression, lookup: ColumnLookup): number {
  switch (part.type) {
    case 'ParenExpr': return selectivity(part.expr, lookup);
    case 'UnaryExpr': return part.operator.toUpperCase() === 'NOT' ? 1 - selectivity(part.operand, lookup) : UNKNOWN_RANGE;
    case 'IsNullExpr': {
      const reference = columnReference(part.expr);
      const column = reference === null ? null : lookup(reference);
      if (column === null) return UNKNOWN_RANGE;
      return part.negated ? 1 - column.nullFraction : column.nullFraction;
    }
    case 'InExpr': {
      const reference = columnReference(part.expr);
      const column = reference === null ? null : lookup(reference);
      const share = !Array.isArray(part.values) ? UNKNOWN_RANGE
        : Math.min(1, part.values.reduce((sum, value) => sum + (column === null ? UNKNOWN_EQUALITY : equalityShare(column, value)), 0));
      return part.negated ? 1 - share : share;
    }
    case 'BinaryExpr': {
      const operator = part.operator.toUpperCase();
      if (operator === 'AND') return conjunctionSelectivity([part.left, part.right], lookup);
      if (operator === 'OR') {
        const [left, right] = [selectivity(part.left, lookup), selectivity(part.right, lookup)];
        return left + right - left * right;
      }
      return comparisonSelectivity(part, lookup);
    }
    default: {
      const bounds = rangeBounds(part);
      const column = bounds.length === 0 ? null : lookup(bounds[0].column);
      return column === null ? UNKNOWN_RANGE : rangeShare(column, bounds);
    }
  }
}

function convertedColumn(part: Expression, lookup: ColumnLookup): ColumnEstimate | null {
  for (const { subject } of comparisonsOf(part)) {
    if (subject.type !== 'FunctionCall' || subject.args.length !== 1 || !SINGLE_ARGUMENT_CONVERSIONS.has(subject.name.toUpperCase())) continue;
    const reference = columnReference(subject.args[0]);
    if (reference !== null) return lookup(reference);
  }
  return null;
}

function comparisonSelectivity(part: Expression, lookup: ColumnLookup): number {
  const comparison = columnComparison(part);
  if (comparison === null) {
    if (comparisonsOf(part)[0]?.operator !== '=') return UNKNOWN_RANGE;
    const compared = comparisonsOf(part).map(({ subject }) => columnReference(subject)).map(reference => (reference === null ? null : lookup(reference)));
    if (compared.length === 2 && compared.every(column => column !== null)) return 1 / Math.max(...compared.map(column => column!.distinct));
    const converted = convertedColumn(part, lookup);
    return converted === null ? UNKNOWN_EQUALITY : (1 - converted.nullFraction) / converted.distinct;
  }
  const column = lookup(comparison.column);
  if (column === null) return comparison.operator === '=' ? UNKNOWN_EQUALITY : UNKNOWN_RANGE;
  if (comparison.operator === '=') return equalityShare(column, comparison.value);
  if (comparison.operator === '<>') return 1 - column.nullFraction - equalityShare(column, comparison.value);
  return rangeShare(column, rangeBounds(part));
}
