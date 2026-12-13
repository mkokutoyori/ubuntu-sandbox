import type { CellValue } from '../../engine/storage/BaseStorage';
import { OracleError } from '../../engine/types/DatabaseError';
import { truncateDate } from './dateArithmetic';
import type { SqlFunctionBundle } from './types';

const withNumber = (value: CellValue, fn: (n: number) => CellValue): CellValue =>
  value == null ? null : fn(Number(value));

function outOfRange(value: number): never {
  throw new OracleError(1428, `argument '${value}' is out of range`);
}

export function powerOf(base: number, exponent: number): number {
  if (base < 0 && !Number.isInteger(exponent)) outOfRange(base);
  return Math.pow(base, exponent);
}

export function roundNumber(value: number, places: number): number {
  const scale = 10 ** Math.trunc(places);
  const scaled = Number((Math.abs(value) * scale).toPrecision(15));
  return (Math.sign(value) * Math.round(scaled)) / scale;
}

export function truncateNumber(value: number, places: number): number {
  const scale = 10 ** Math.trunc(places);
  const scaled = Number((Math.abs(value) * scale).toPrecision(15));
  return (Math.sign(value) * Math.floor(scaled)) / scale;
}

export const numericFunctions: SqlFunctionBundle = {
  ABS: ([v]) => withNumber(v, Math.abs),

  CEIL: ([v]) => withNumber(v, Math.ceil),

  FLOOR: ([v]) => withNumber(v, Math.floor),

  ROUND: ([v, digits]) => withNumber(v, n => roundNumber(n, digits != null ? Number(digits) : 0)),

  TRUNC: ([v, fmtArg], ctx) => {
    if (v == null) return null;
    const asDate = ctx.coerceDate(v);
    if (asDate != null) return ctx.formatDate(truncateDate(asDate, fmtArg != null ? String(fmtArg) : null));
    return truncateNumber(Number(v), fmtArg != null ? Number(fmtArg) : 0);
  },

  MOD: ([a, b]) => {
    if (a == null || b == null) return null;
    const divisor = Number(b);
    return divisor === 0 ? Number(a) : Number(a) % divisor;
  },

  REMAINDER: ([a, b]) => {
    if (a == null || b == null) return null;
    const n = Number(a);
    const divisor = Number(b);
    return divisor === 0 ? null : n - Math.round(n / divisor) * divisor;
  },

  POWER: ([a, b]) => (a != null && b != null ? powerOf(Number(a), Number(b)) : null),

  SQRT: ([v]) => withNumber(v, n => (n < 0 ? outOfRange(n) : Math.sqrt(n))),

  SIGN: ([v]) => withNumber(v, Math.sign),

  GREATEST: (args, ctx) => {
    if (args.length === 0 || args.some(a => a == null)) return null;
    return args.reduce<CellValue>((a, b) => (ctx.compare(a, b) >= 0 ? a : b), args[0]);
  },

  LEAST: (args, ctx) => {
    if (args.length === 0 || args.some(a => a == null)) return null;
    return args.reduce<CellValue>((a, b) => (ctx.compare(a, b) <= 0 ? a : b), args[0]);
  },
};
