import type { BinaryExpr, Expression, UnaryExpr } from '../../engine/parser/ASTNode';
import type { ColumnDataType } from '../../engine/catalog/DataType';
import { isInterval, isNumeric, isTemporal } from './ExpressionTypes';

export type ArithmeticNode = BinaryExpr | UnaryExpr;

export type ArithmeticRefusal =
  | { readonly offset: number; readonly error: 'ORA_00975' | 'ORA_30081' | 'ORA_30087' }
  | { readonly offset: number; readonly error: 'ORA_00932_EXPRESSION'; readonly expected: string; readonly found: string };

const ARITHMETIC_OPERATORS: ReadonlySet<string> = new Set(['+', '-', '*', '/']);
const LONGEST_VARCHAR2 = 4000;

const COMPARISON_OPERATORS: ReadonlySet<string> = new Set(['=', '<', '>', '<=', '>=', '<>', '!=']);

export function comparesIntervalLiteral(node: { type?: string }): node is BinaryExpr {
  const { type, operator, left, right } = node as BinaryExpr;
  return type === 'BinaryExpr' && COMPARISON_OPERATORS.has(operator) && [left, right].some(operand => operand.type === 'Literal' && operand.dataType === 'interval');
}

export function isArithmetic(node: { type?: string; operator?: string }): node is ArithmeticNode {
  return (node.type === 'BinaryExpr' && ARITHMETIC_OPERATORS.has(node.operator!)) || (node.type === 'UnaryExpr' && node.operator === '-');
}

export function unqualifiedTypeName(type: ColumnDataType): string {
  return type.name.toUpperCase().replace(/\(\d+\)/g, '');
}

function isUntypedText(type: ColumnDataType): boolean {
  return !isTemporal(type) && !isInterval(type) && !isNumeric(type) && (type.precision === undefined || type.precision >= LONGEST_VARCHAR2);
}

export function arithmeticRefusal(node: ArithmeticNode, typeOf: (expression: Expression) => ColumnDataType | null): ArithmeticRefusal | null {
  const notANumber = (operand: Expression, type: ColumnDataType, expected: 'NUMBER' | 'CHAR' = 'NUMBER'): ArithmeticRefusal => (
    { offset: operand.position.offset, error: 'ORA_00932_EXPRESSION', expected, found: unqualifiedTypeName(type) });
  if (node.type === 'UnaryExpr') {
    const type = typeOf(node.operand);
    return type !== null && (isTemporal(type) || isInterval(type)) ? notANumber(node.operand, type) : null;
  }
  const left = typeOf(node.left);
  const right = typeOf(node.right);
  const refusedAtOperator = (error: 'ORA_00975' | 'ORA_30081' | 'ORA_30087'): ArithmeticRefusal => ({ offset: node.position.offset, error });
  const leftInterval = left !== null && isInterval(left);
  const rightInterval = right !== null && isInterval(right);
  const leftMoment = left !== null && isTemporal(left);
  const rightMoment = right !== null && isTemporal(right);
  if (COMPARISON_OPERATORS.has(node.operator)) {
    return leftInterval && rightInterval && unqualifiedTypeName(left) !== unqualifiedTypeName(right)
      ? { offset: node.position.offset, error: 'ORA_00932_EXPRESSION', expected: unqualifiedTypeName(left), found: unqualifiedTypeName(right) } : null;
  }
  if (node.operator === '*' || node.operator === '/') {
    if (node.operator === '/' && rightInterval && left !== null && !leftInterval && !isUntypedText(left)) return refusedAtOperator('ORA_30081');
    if (leftMoment) return notANumber(node.left, left);
    return rightMoment || (leftInterval && rightInterval) ? notANumber(node.right, right) : null;
  }
  if (leftMoment && rightMoment) {
    if (node.operator === '-') return null;
    return refusedAtOperator(left.baseType === 'DATE' && right.baseType === 'DATE' ? 'ORA_00975' : 'ORA_30087');
  }
  if (left === null || right === null || isUntypedText(left) || isUntypedText(right)) return null;
  if (leftInterval && rightInterval) return unqualifiedTypeName(left) === unqualifiedTypeName(right) ? null : refusedAtOperator('ORA_30081');
  if (leftInterval) return rightMoment && node.operator === '+' ? null : refusedAtOperator('ORA_30081');
  if (rightInterval) return leftMoment ? null : refusedAtOperator('ORA_30081');
  return rightMoment && node.operator === '-' ? notANumber(node.left, right, isNumeric(left) ? 'NUMBER' : 'CHAR') : null;
}
