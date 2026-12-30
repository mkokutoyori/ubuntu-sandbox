import type { Expression } from '../../engine/parser/ASTNode';
import { constantOf } from './PlanConstant';
import { runtimeValueOf } from './RuntimeValue';

export const COMPARISONS: Readonly<Record<string, string>> = { '=': '=', '<': '<', '>': '>', '<=': '<=', '>=': '>=', '<>': '<>', '!=': '<>', '^=': '<>' };
export const NEGATED: Readonly<Record<string, string>> = { '=': '<>', '<>': '=', '<': '>=', '>=': '<', '>': '<=', '<=': '>' };
const ARITHMETIC: ReadonlySet<string> = new Set(['+', '-', '*', '/', '||']);

export function conjunctsOf(expr: Expression | undefined): Expression[] {
  if (expr === undefined) return [];
  if (expr.type === 'ParenExpr') return conjunctsOf(expr.expr);
  if (expr.type === 'BinaryExpr' && expr.operator.toUpperCase() === 'AND') return [...conjunctsOf(expr.left), ...conjunctsOf(expr.right)];
  return [expr];
}

export function disjunctsOf(expr: Expression): Expression[] {
  if (expr.type === 'ParenExpr') return disjunctsOf(expr.expr);
  if (expr.type === 'BinaryExpr' && expr.operator.toUpperCase() === 'OR') return [...disjunctsOf(expr.left), ...disjunctsOf(expr.right)];
  return [expr];
}

function evaluationRank(expr: Expression): number {
  if (expr.type === 'ParenExpr') return evaluationRank(expr.expr);
  if (expr.type === 'LikeExpr') return 1;
  return JSON.stringify(expr).includes('"FunctionCall"') ? 2 : 0;
}

const cheapestFirst = (parts: readonly Expression[]): Expression[] => [...parts].sort((left, right) => evaluationRank(left) - evaluationRank(right));

function joined(texts: readonly (string | null)[], separator: string): string | null {
  return texts.length === 0 || texts.includes(null) ? null : texts.join(separator);
}

export function indexedKeyText(text: string): string {
  return text.toUpperCase().replace(/["\s]/g, '');
}

export function operandText(expr: Expression): string | null {
  const day = constantOf(expr)?.day ?? null;
  if (day !== null) return `TO_DATE(' ${day}', 'syyyy-mm-dd hh24:mi:ss')`;
  switch (expr.type) {
    case 'ParenExpr': { const inner = operandText(expr.expr); return inner === null ? null : `(${inner})`; }
    case 'Identifier': {
      const name = expr.name.toUpperCase();
      if (name === 'ROWNUM') return name;
      const atRuntime = runtimeValueOf(expr);
      if (atRuntime !== null) return atRuntime.text;
      return `${expr.table === undefined ? '' : `"${expr.table.toUpperCase()}".`}"${name}"${expr.outerJoin === true ? '(+)' : ''}`;
    }
    case 'Literal':
      if (expr.dataType === 'string') return `'${String(expr.value).replace(/'/g, "''")}'`;
      return expr.dataType === 'number' ? String(expr.value) : null;
    case 'BindVariable': return `:${expr.name.replace(/^:/, '').toUpperCase()}`;
    case 'FunctionCall': {
      if (expr.over !== undefined) return null;
      if (expr.args.length === 1 && expr.args[0].type === 'Star') return `${expr.name.toUpperCase()}(*)`;
      const args = expr.args.map(operandText);
      return args.includes(null) ? null : `${expr.name.toUpperCase()}(${args.join(',')})`;
    }
    case 'BinaryExpr':
      return ARITHMETIC.has(expr.operator) ? joined([operandText(expr.left), operandText(expr.right)], expr.operator) : null;
    default: return null;
  }
}

function comparisonText(expr: Expression, negated: boolean): string | null {
  switch (expr.type) {
    case 'BinaryExpr': {
      const operator = COMPARISONS[expr.operator];
      if (operator === undefined) return null;
      return joined([operandText(expr.left), operandText(expr.right)], negated ? NEGATED[operator] : operator);
    }
    case 'UnaryExpr': return expr.operator.toUpperCase() === 'NOT' ? comparisonText(expr.operand, !negated) : null;
    case 'ParenExpr': return comparisonText(expr.expr, negated);
    case 'IsNullExpr': {
      const operand = operandText(expr.expr);
      return operand === null ? null : `${operand} IS ${expr.negated !== negated ? 'NOT ' : ''}NULL`;
    }
    case 'LikeExpr': {
      if (expr.escape !== undefined) return null;
      const refused = expr.negated !== negated;
      const text = joined([operandText(expr.expr), operandText(expr.pattern)], refused ? ' NOT LIKE ' : ' LIKE ');
      const openStart = !refused && expr.expr.type === 'Identifier' && expr.pattern.type === 'Literal' && /^[%_]/.test(String(expr.pattern.value));
      return openStart ? joined([text, operandText(expr.expr)], ' AND ')?.concat(' IS NOT NULL') ?? null : text;
    }
    default: return null;
  }
}

function conditionText(expr: Expression, insideAnd: boolean): string | null {
  if (expr.type === 'ParenExpr') return conditionText(expr.expr, insideAnd);
  const alternatives = expr.type === 'InExpr' && !expr.negated && Array.isArray(expr.values)
    ? joined(expr.values.map((value) => joined([operandText(expr.expr), operandText(value)], '=')), ' OR ')
    : null;
  if (expr.type === 'InExpr') return alternatives !== null && insideAnd && (expr.values as Expression[]).length > 1 ? `(${alternatives})` : alternatives;
  if (expr.type === 'BetweenExpr' && !expr.negated) return joined([joined([operandText(expr.expr), operandText(expr.high)], '<='), joined([operandText(expr.expr), operandText(expr.low)], '>=')], ' AND ');
  const either = disjunctsOf(expr);
  if (either.length > 1) {
    const text = joined(cheapestFirst(either).map((part) => predicateText(conjunctsOf(part))), ' OR ');
    return text !== null && insideAnd ? `(${text})` : text;
  }
  return comparisonText(expr, false);
}

export function orderedPredicateText(conjuncts: readonly Expression[]): string | null {
  return joined(conjuncts.map((part) => conditionText(part, conjuncts.length > 1)), ' AND ');
}

export const predicateText = (conjuncts: readonly Expression[]): string | null => orderedPredicateText(cheapestFirst(conjuncts));
