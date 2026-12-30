import type { Expression } from '../../engine/parser/ASTNode';
import { runtimeValueOf } from './RuntimeValue';
import { hostNowDate } from '../time/OracleHostClock';
import { parseDateText } from '../functions/dateSupport';
import { tokenizeDateInputFormat } from '../functions/dateFormatModel';

const DAY_MS = 86_400_000;
const COMPARED_TEXT_BYTES = 15;
const DAY_TEXT = /^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}):(\d{2}):(\d{2}))?/;

export type Scalar = number | bigint;

export interface PlanConstant {
  readonly text: string;
  readonly scalar: Scalar;
  readonly day: string | null;
}

function textScalar(text: string): bigint {
  const bytes = new TextEncoder().encode(text).slice(0, COMPARED_TEXT_BYTES);
  let scalar = 0n;
  for (let at = 0; at < COMPARED_TEXT_BYTES; at++) scalar = scalar * 256n + BigInt(bytes[at] ?? 0);
  return scalar;
}

function dayConstant(text: string): PlanConstant | null {
  const parts = DAY_TEXT.exec(text);
  if (parts === null) return null;
  const [, year, month, day, hour = '00', minute = '00', second = '00'] = parts;
  const scalar = Date.UTC(Number(year), Number(month) - 1, Number(day), Number(hour), Number(minute), Number(second)) / DAY_MS;
  const wall = `${year}-${month}-${day} ${hour}:${minute}:${second}`;
  return { text: wall, scalar, day: wall };
}

export function scalarOfCell(value: unknown, isDate: boolean): Scalar | null {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (value instanceof Date) return value.getTime() / DAY_MS;
  if (typeof value !== 'string') return null;
  return isDate ? dayConstant(value)?.scalar ?? null : textScalar(value);
}

export function fractionBetween(lowest: Scalar, highest: Scalar, value: Scalar): number | null {
  if (typeof lowest === 'bigint' && typeof highest === 'bigint' && typeof value === 'bigint') {
    return lowest === highest ? null : Number(value - lowest) / Number(highest - lowest);
  }
  if (typeof lowest === 'number' && typeof highest === 'number' && typeof value === 'number') {
    return lowest === highest ? null : (value - lowest) / (highest - lowest);
  }
  return null;
}

export function textConstant(text: string): PlanConstant {
  return { text, scalar: textScalar(text), day: null };
}

function numberConstant(value: number): PlanConstant {
  return { text: String(value), scalar: value, day: null };
}

function momentOf(expr: Expression): number | null {
  if (expr.type === 'ParenExpr') return momentOf(expr.expr);
  if (runtimeValueOf(expr)?.isMoment === true) return hostNowDate().getTime() / DAY_MS;
  if (expr.type === 'FunctionCall' && expr.name.toUpperCase() === 'TRUNC' && expr.args.length === 1) {
    const moment = momentOf(expr.args[0]);
    return moment === null ? null : Math.floor(moment);
  }
  if (expr.type !== 'BinaryExpr' || (expr.operator !== '+' && expr.operator !== '-')) return null;
  const [moment, days] = [momentOf(expr.left), constantOf(expr.right)?.scalar];
  return moment === null || typeof days !== 'number' ? null : expr.operator === '+' ? moment + days : moment - days;
}

export function constantOf(expr: Expression): PlanConstant | null {
  if (expr.type === 'ParenExpr') return constantOf(expr.expr);
  if (expr.type === 'UnaryExpr' && expr.operator === '-') {
    const inner = constantOf(expr.operand);
    return typeof inner?.scalar === 'number' && inner.day === null ? numberConstant(-inner.scalar) : null;
  }
  if (expr.type === 'Literal') {
    if (expr.dataType === 'number') return numberConstant(Number(expr.value));
    if (expr.dataType === 'string') return textConstant(String(expr.value));
    return expr.dataType === 'date' ? dayConstant(String(expr.value)) : null;
  }
  const moment = momentOf(expr);
  if (moment !== null) return { text: String(moment), scalar: moment, day: null };
  if (expr.type !== 'FunctionCall' || expr.name.toUpperCase() !== 'TO_DATE' || expr.args.length !== 2) return null;
  const [text, format] = expr.args.map(constantOf);
  if (typeof text?.scalar !== 'bigint' || typeof format?.scalar !== 'bigint') return null;
  try {
    return dayConstant(parseDateText(text.text, tokenizeDateInputFormat(format.text)));
  } catch {
    return null;
  }
}
