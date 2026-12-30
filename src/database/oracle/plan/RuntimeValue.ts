import type { Expression } from '../../engine/parser/ASTNode';

interface RuntimeValue {
  readonly text: string;
  readonly evaluation: number;
  readonly isMoment: boolean;
  readonly hasZone: boolean;
}

const moment = (text: string, evaluation: number): RuntimeValue => ({ text, evaluation, isMoment: true, hasZone: false });
const zoned = (name: string): RuntimeValue => ({ text: `${name}(6)`, evaluation: 500, isMoment: false, hasZone: true });

const RUNTIME_VALUES: Readonly<Record<string, RuntimeValue>> = {
  SYSDATE: moment('SYSDATE@!', 250),
  CURRENT_DATE: moment('CURRENT_DATE', 500),
  LOCALTIMESTAMP: moment('LOCALTIMESTAMP(6)', 500),
  SYSTIMESTAMP: zoned('SYSTIMESTAMP'),
  CURRENT_TIMESTAMP: zoned('CURRENT_TIMESTAMP'),
  USER: { text: 'USER@!', evaluation: 0, isMoment: false, hasZone: false },
  UID: { text: 'UID@!', evaluation: 250, isMoment: false, hasZone: false },
};

export function runtimeValueOf(expr: Expression): RuntimeValue | null {
  if (expr.type !== 'Identifier' || (expr.table !== undefined && expr.table !== null)) return null;
  return Object.prototype.hasOwnProperty.call(RUNTIME_VALUES, expr.name.toUpperCase()) ? RUNTIME_VALUES[expr.name.toUpperCase()] : null;
}

export function isKnownAtRuntimeOnly(expr: Expression): boolean {
  if (expr.type === 'BindVariable' || runtimeValueOf(expr) !== null) return true;
  if (expr.type === 'ParenExpr') return isKnownAtRuntimeOnly(expr.expr);
  if (expr.type === 'BinaryExpr') return isKnownAtRuntimeOnly(expr.left) || isKnownAtRuntimeOnly(expr.right);
  return expr.type === 'FunctionCall' && expr.args.some(isKnownAtRuntimeOnly);
}
