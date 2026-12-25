import type { Expression, FunctionCallExpr } from '../../engine/parser/ASTNode';
import type { ColumnDataType } from '../../engine/catalog/DataType';
import { arithmeticRefusal, comparesIntervalLiteral, isArithmetic, unqualifiedTypeName, type ArithmeticNode, type ArithmeticRefusal } from './DatetimeArithmetic';
import { isInterval, isNumeric, isTemporal } from './ExpressionTypes';

const NUMBER_ONLY_FUNCTIONS: ReadonlySet<string> = new Set([
  'ABS', 'CEIL', 'FLOOR', 'SQRT', 'EXP', 'LN', 'LOG', 'SIGN', 'MOD', 'REMAINDER', 'POWER', 'SIN', 'COS', 'TAN', 'ASIN', 'ACOS', 'ATAN', 'ATAN2',
  'SINH', 'COSH', 'TANH', 'NANVL', 'BITAND', 'SUM', 'AVG', 'STDDEV', 'STDDEV_POP', 'STDDEV_SAMP', 'VARIANCE', 'VAR_POP', 'VAR_SAMP', 'CORR', 'COVAR_POP', 'COVAR_SAMP',
]);
const NUMBER_OR_DATE_FUNCTIONS: ReadonlySet<string> = new Set(['ROUND', 'TRUNC']);

export type OperandTypeOf = (expression: Expression) => ColumnDataType;

export type NumericOperation = FunctionCallExpr | ArithmeticNode;

export function numericOperationsIn(node: unknown, found: NumericOperation[] = []): NumericOperation[] {
  if (node === null || typeof node !== 'object') return found;
  if (Array.isArray(node)) {
    for (const child of node) numericOperationsIn(child, found);
    return found;
  }
  const candidate = node as { type?: string };
  if (candidate.type === 'SubqueryExpr' || candidate.type === 'SelectStatement') return found;
  for (const [key, value] of Object.entries(node)) if (key !== 'position') numericOperationsIn(value, found);
  if (comparesIntervalLiteral(candidate) || (isArithmetic(candidate) && !isPlainNumberArithmetic(candidate))) found.push(candidate);
  if (candidate.type === 'FunctionCall') {
    const call = candidate as FunctionCallExpr;
    const name = call.name.toUpperCase();
    if (call.schema === undefined && (NUMBER_ONLY_FUNCTIONS.has(name) || NUMBER_OR_DATE_FUNCTIONS.has(name))) found.push(call);
  }
  return found;
}

function isPlainNumberArithmetic(node: ArithmeticNode): boolean {
  const isNumberLiteral = (operand: Expression): boolean => operand.type === 'Literal' && operand.dataType === 'number';
  return node.type === 'UnaryExpr' ? isNumberLiteral(node.operand) : isNumberLiteral(node.left) && isNumberLiteral(node.right);
}

function refusedTypeName(type: ColumnDataType, acceptsDates: boolean): string | null {
  if (!isInterval(type) && (acceptsDates || !isTemporal(type))) return null;
  return unqualifiedTypeName(type);
}

export function numericOperandViolation(operations: readonly NumericOperation[], typeOf: OperandTypeOf): ArithmeticRefusal | null {
  const typeOfOperand = (operand: Expression): ColumnDataType | null => (operand.type === 'SubqueryExpr' ? null : typeOf(operand));
  for (const operation of operations) {
    if (operation.type !== 'FunctionCall') {
      const refusal = arithmeticRefusal(operation, typeOfOperand);
      if (refusal !== null) return refusal;
      continue;
    }
    const call = operation;
    const acceptsDates = NUMBER_OR_DATE_FUNCTIONS.has(call.name.toUpperCase());
    const unit = call.args[1];
    if (acceptsDates && unit !== undefined && isTemporal(typeOf(call.args[0])) && isNumeric(typeOf(unit))) return { offset: unit.position.offset, error: 'ORA_00932_EXPRESSION', expected: 'DATE UNIT', found: 'NUMBER' };
    for (const argument of call.args) {
      if (argument.type === 'SubqueryExpr' || (argument.type === 'Literal' && argument.dataType !== 'interval')) continue;
      const found = refusedTypeName(typeOf(argument), acceptsDates);
      if (found !== null) return { offset: argument.position.offset, error: 'ORA_00932_EXPRESSION', expected: 'NUMBER', found };
    }
  }
  return null;
}
