import type { Expression } from '../../engine/parser/ASTNode';
import { columnReference, comparisonsOf } from './Selectivity';
import { runtimeValueOf } from './RuntimeValue';

const DATE_CONSUMERS: ReadonlySet<string> = new Set(['TO_CHAR', 'TRUNC']);
const BIND_CONVERSIONS: Readonly<Record<string, string>> = { NUMBER: 'TO_NUMBER', TIMESTAMP: 'TO_TIMESTAMP' };

export type ColumnType = (column: string) => string;

const call = (name: string, argument: Expression): Expression => ({ type: 'FunctionCall', name, args: [argument], position: argument.position });
const inUtc = (value: Expression): Expression => call('SYS_EXTRACT_UTC', value);

function withConvertedBinds(value: Expression, conversion: string | undefined): Expression {
  if (conversion === undefined) return value;
  if (value.type === 'BindVariable') return call(conversion, value);
  if (value.type === 'ParenExpr') return { ...value, expr: withConvertedBinds(value.expr, conversion) };
  return value.type === 'BinaryExpr' ? { ...value, left: withConvertedBinds(value.left, conversion), right: withConvertedBinds(value.right, conversion) } : value;
}

export function withImpliedConversions(part: Expression, columnType: ColumnType): Expression {
  const typeOf = (expr: Expression): string => {
    const column = columnReference(expr)?.column;
    return column === undefined ? '' : columnType(column);
  };
  const conversionFor = (subject: Expression): string | undefined => BIND_CONVERSIONS[typeOf(subject)];
  const converted = (node: unknown): unknown => {
    if (node === null || typeof node !== 'object' || node instanceof Date) return node;
    if (Array.isArray(node)) return node.map(converted);
    const expr = node as Expression;
    if (expr.type === 'SelectStatement' as string) return node;
    if (expr.type === 'FunctionCall' && DATE_CONSUMERS.has(expr.name.toUpperCase()) && expr.args.length > 0 && typeOf(expr.args[0]) === 'DATE') {
      const [first, ...others] = expr.args;
      return { ...expr, args: [call('INTERNAL_FUNCTION', first), ...others] };
    }
    if (expr.type === 'InExpr' && Array.isArray(expr.values)) return { ...expr, values: expr.values.map(value => withConvertedBinds(value, conversionFor(expr.expr))) };
    if (expr.type === 'BetweenExpr') return { ...expr, low: withConvertedBinds(expr.low, conversionFor(expr.expr)), high: withConvertedBinds(expr.high, conversionFor(expr.expr)) };
    const comparison = comparisonsOf(expr).find(({ subject }) => typeOf(subject) !== '');
    if (comparison !== undefined && expr.type === 'BinaryExpr') {
      const { subject, value } = comparison;
      const zoned = typeOf(subject) === 'TIMESTAMP' && runtimeValueOf(value)?.hasZone === true;
      const side = (operand: Expression): Expression => {
        if (zoned) return inUtc(operand === subject ? call('INTERNAL_FUNCTION', subject) : operand);
        return operand === value ? withConvertedBinds(converted(value) as Expression, conversionFor(subject)) : operand;
      };
      return { ...expr, left: side(expr.left), right: side(expr.right) };
    }
    return Object.fromEntries(Object.entries(node).map(([key, value]) => [key, converted(value)]));
  };
  return converted(part) as Expression;
}
