import type { CastExpr, Expression, FunctionCallExpr, IdentifierExpr, SelectItem, SelectStatement } from '../../engine/parser/ASTNode';
import { ORACLE_ERRORS } from '../OracleConfig';

export type LobTypeOf = (expression: IdentifierExpr | FunctionCallExpr | CastExpr) => string | null;
export type LobStarCheck = (qualifier: string | undefined) => string | null;

export interface LobViolation {
  readonly offset: number;
  readonly template: string;
  readonly values: readonly string[];
}

const COMPARISON_OPERATORS = new Set(['=', '!=', '<>', '^=', '<', '>', '<=', '>=']);
const NULL_PROPAGATING = new Set(['NVL', 'NVL2', 'NULLIF', 'COALESCE', 'DECODE']);
const UNSUPPORTED_AGGREGATES = new Set(['MAX', 'MIN', 'COUNT', 'SUM', 'AVG', 'MEDIAN', 'STDDEV', 'VARIANCE']);
const COMPARING_SET_OPERATORS = new Set(['UNION', 'INTERSECT', 'MINUS']);

export function lobTypeOfExpression(expression: Expression | undefined, typeOf: LobTypeOf): string | null {
  if (expression === undefined) return null;
  if (expression.type === 'Identifier') return typeOf(expression);
  if (expression.type === 'ParenExpr') return lobTypeOfExpression(expression.expr, typeOf);
  if (expression.type === 'CastExpr') return typeOf(expression);
  if (expression.type === 'FunctionCall' && NULL_PROPAGATING.has(expression.name.toUpperCase()) && expression.over === undefined) {
    for (const argument of expression.args) {
      const found = lobTypeOfExpression(argument, typeOf);
      if (found !== null) return found;
    }
  }
  if (expression.type === 'FunctionCall') return typeOf(expression);
  return null;
}

function comparisonKey(expression: Expression, typeOf: LobTypeOf): LobViolation | null {
  const lob = lobTypeOfExpression(expression, typeOf);
  return lob === null ? null : { offset: expression.position.offset, template: ORACLE_ERRORS.ORA_00932, values: ['-', lob] };
}

function firstViolation(node: unknown, visit: (candidate: { type?: string }) => LobViolation | null): LobViolation | null {
  if (node === null || typeof node !== 'object') return null;
  if (Array.isArray(node)) {
    for (const child of node) { const hit = firstViolation(child, visit); if (hit !== null) return hit; }
    return null;
  }
  const candidate = node as { type?: string };
  if (candidate.type === 'SubqueryExpr' || candidate.type === 'SelectStatement') return null;
  const own = visit(candidate);
  if (own !== null) return own;
  for (const [key, value] of Object.entries(node)) {
    if (key === 'position') continue;
    const hit = firstViolation(value, visit);
    if (hit !== null) return hit;
  }
  return null;
}

function predicateViolation(condition: unknown, typeOf: LobTypeOf): LobViolation | null {
  return firstViolation(condition, candidate => {
    if (candidate.type === 'BinaryExpr') {
      const binary = candidate as { operator: string; left: Expression; right: Expression };
      if (!COMPARISON_OPERATORS.has(binary.operator)) return null;
      return comparisonKey(binary.left, typeOf) ?? comparisonKey(binary.right, typeOf);
    }
    if (candidate.type === 'InExpr') return comparisonKey((candidate as { expr: Expression }).expr, typeOf);
    if (candidate.type === 'BetweenExpr') return comparisonKey((candidate as { expr: Expression }).expr, typeOf);
    return null;
  });
}

function aggregateViolation(node: unknown, typeOf: LobTypeOf): LobViolation | null {
  return firstViolation(node, candidate => {
    if (candidate.type !== 'FunctionCall') return null;
    const call = candidate as FunctionCallExpr;
    if (!UNSUPPORTED_AGGREGATES.has(call.name.toUpperCase()) || call.over !== undefined || call.schema !== undefined) return null;
    for (const argument of call.args) {
      const lob = lobTypeOfExpression(argument, typeOf);
      if (lob !== null) return { offset: argument.position.offset, template: ORACLE_ERRORS.ORA_00932, values: ['-', lob] };
    }
    return null;
  });
}

function windowViolation(node: unknown, typeOf: LobTypeOf): LobViolation | null {
  return firstViolation(node, candidate => {
    if (candidate.type !== 'FunctionCall') return null;
    const partition = (candidate as FunctionCallExpr).over?.partitionBy ?? [];
    for (const expression of partition) { const hit = comparisonKey(expression, typeOf); if (hit !== null) return hit; }
    return null;
  });
}

function selectItemKey(item: SelectItem, typeOf: LobTypeOf, starType: LobStarCheck): LobViolation | null {
  if (item.expr.type === 'Star') {
    const lob = starType(item.expr.table);
    return lob === null ? null : { offset: item.expr.position.offset, template: ORACLE_ERRORS.ORA_00932, values: ['-', lob] };
  }
  return comparisonKey(item.expr, typeOf);
}

function firstSelectKey(items: readonly SelectItem[], typeOf: LobTypeOf, starType: LobStarCheck): LobViolation | null {
  for (const item of items) { const hit = selectItemKey(item, typeOf, starType); if (hit !== null) return hit; }
  return null;
}

export function lobViolationOf(statement: SelectStatement, typeOf: LobTypeOf, starType: LobStarCheck, comparable = false): LobViolation | null {
  const joinConditions = (statement.joins ?? []).map(join => join.on);
  const found = (comparable ? null : predicateViolation([statement.where, statement.having, joinConditions], typeOf))
    ?? aggregateViolation([statement.columns, statement.having, statement.orderBy], typeOf)
    ?? windowViolation(statement.columns, typeOf);
  if (found !== null) return found;
  for (const expression of statement.groupBy ?? []) { const hit = comparisonKey(expression, typeOf); if (hit !== null) return hit; }
  const distinctOrSet = statement.distinct === true || (statement.setOp !== undefined && COMPARING_SET_OPERATORS.has(statement.setOp.op));
  if (distinctOrSet) {
    const hit = firstSelectKey(statement.columns, typeOf, starType);
    if (hit !== null) return hit;
  }
  for (const order of statement.orderBy ?? []) {
    const expression = order.expr;
    if (expression.type === 'Literal' && expression.dataType === 'number') {
      const item = statement.columns[Number(expression.value) - 1];
      const hit = item === undefined ? null : selectItemKey(item, typeOf, starType);
      if (hit !== null) return hit;
      continue;
    }
    if (lobTypeOfExpression(expression, typeOf) === null) continue;
    if (comparable) return comparisonKey(expression, typeOf);
    const matching = statement.columns.find(item => item.expr.type === 'Identifier' && expression.type === 'Identifier' && item.expr.name.toUpperCase() === expression.name.toUpperCase());
    const hit = matching === undefined ? firstSelectKey(statement.columns, typeOf, starType) : selectItemKey(matching, typeOf, starType);
    if (hit !== null) return hit;
  }
  return statement.setOp === undefined ? null : lobViolationOf(statement.setOp.right, typeOf, starType, comparable);
}
