import type { Expression, FunctionCallExpr } from '../../engine/parser/ASTNode';
import type { ColumnDataType } from '../../engine/catalog/DataType';
import { isInterval, isNumeric, isTemporal } from './ExpressionTypes';

const NUMBER_ONLY_FUNCTIONS: ReadonlySet<string> = new Set([
  'ABS', 'CEIL', 'FLOOR', 'SQRT', 'EXP', 'LN', 'LOG', 'SIGN', 'MOD', 'REMAINDER', 'POWER', 'SIN', 'COS', 'TAN', 'ASIN', 'ACOS', 'ATAN', 'ATAN2',
  'SINH', 'COSH', 'TANH', 'NANVL', 'BITAND', 'SUM', 'AVG', 'STDDEV', 'STDDEV_POP', 'STDDEV_SAMP', 'VARIANCE', 'VAR_POP', 'VAR_SAMP', 'CORR', 'COVAR_POP', 'COVAR_SAMP',
]);
const NUMBER_OR_DATE_FUNCTIONS: ReadonlySet<string> = new Set(['ROUND', 'TRUNC']);

export interface NumericOperandViolation {
  readonly offset: number;
  readonly expected: 'NUMBER' | 'DATE UNIT';
  readonly found: string;
}

export type OperandTypeOf = (expression: Expression) => ColumnDataType;

export function numericCallsIn(node: unknown, calls: FunctionCallExpr[] = []): FunctionCallExpr[] {
  if (node === null || typeof node !== 'object') return calls;
  if (Array.isArray(node)) {
    for (const child of node) numericCallsIn(child, calls);
    return calls;
  }
  const candidate = node as { type?: string };
  if (candidate.type === 'SubqueryExpr' || candidate.type === 'SelectStatement') return calls;
  if (candidate.type === 'FunctionCall') {
    const call = candidate as FunctionCallExpr;
    const name = call.name.toUpperCase();
    if (call.schema === undefined && (NUMBER_ONLY_FUNCTIONS.has(name) || NUMBER_OR_DATE_FUNCTIONS.has(name))) calls.push(call);
  }
  for (const [key, value] of Object.entries(node)) if (key !== 'position') numericCallsIn(value, calls);
  return calls;
}

function refusedTypeName(type: ColumnDataType, acceptsDates: boolean): string | null {
  const name = type.name.toUpperCase();
  if (isInterval(type)) return name.replace(/\(\d+\)/g, '');
  if (acceptsDates || !isTemporal(type)) return null;
  return name.replace(/\(\d+\)/g, '');
}

export function numericOperandViolation(calls: readonly FunctionCallExpr[], typeOf: OperandTypeOf): NumericOperandViolation | null {
  for (const call of calls) {
    const acceptsDates = NUMBER_OR_DATE_FUNCTIONS.has(call.name.toUpperCase());
    const unit = call.args[1];
    if (acceptsDates && unit !== undefined && isTemporal(typeOf(call.args[0])) && isNumeric(typeOf(unit))) return { offset: unit.position.offset, expected: 'DATE UNIT', found: 'NUMBER' };
    for (const argument of call.args) {
      if (argument.type === 'SubqueryExpr' || (argument.type === 'Literal' && argument.dataType !== 'interval')) continue;
      const found = refusedTypeName(typeOf(argument), acceptsDates);
      if (found !== null) return { offset: argument.position.offset, expected: 'NUMBER', found };
    }
  }
  return null;
}
