import type { Expression } from '../../engine/parser/ASTNode';

const ARITHMETIC = new Set(['+', '-', '*']);

function isNumericConstant(expr: Expression): boolean {
  switch (expr.type) {
    case 'Literal': return expr.dataType === 'number' && expr.binaryFloating === undefined;
    case 'ParenExpr': return isNumericConstant(expr.expr);
    case 'UnaryExpr': return ARITHMETIC.has(expr.operator) && isNumericConstant(expr.operand);
    case 'BinaryExpr': return ARITHMETIC.has(expr.operator) && isNumericConstant(expr.left) && isNumericConstant(expr.right);
    default: return false;
  }
}

export function isConstantOperand(expr: Expression): boolean {
  return expr.type === 'Literal' || isNumericConstant(expr);
}
