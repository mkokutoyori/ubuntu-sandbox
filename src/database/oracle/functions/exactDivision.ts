import { ORACLE_ERRORS } from '../OracleConfig';
import { oracleFailure } from '../OracleFailure';

interface ScaledNumber { readonly digits: bigint; readonly scale: number }

function scaled(value: number): ScaledNumber {
  const [mantissa, exponent] = String(value).toLowerCase().split('e');
  const [whole, fraction = ''] = mantissa.split('.');
  const scale = fraction.length - Number(exponent ?? 0);
  const digits = BigInt(whole + fraction);
  return scale >= 0 ? { digits, scale } : { digits: digits * 10n ** BigInt(-scale), scale: 0 };
}

function onOneScale(left: number, right: number, compute: (left: bigint, right: bigint) => bigint): number {
  if (!Number.isFinite(left) || !Number.isFinite(right)) return NaN;
  const [first, second] = [scaled(left), scaled(right)];
  const scale = Math.max(first.scale, second.scale);
  const raised = (value: ScaledNumber): bigint => value.digits * 10n ** BigInt(scale - value.scale);
  return Number(`${compute(raised(first), raised(second))}e-${scale}`);
}

const magnitude = (value: bigint): bigint => (value < 0n ? -value : value);

export function moduloOf(value: number, divisor: number): number {
  return divisor === 0 ? value : onOneScale(value, divisor, (left, right) => left % right);
}

export function remainderOf(value: number, divisor: number): number {
  if (divisor === 0) throw oracleFailure(ORACLE_ERRORS.ORA_01476);
  return onOneScale(value, divisor, (left, right) => {
    const rest = left % right;
    const twice = magnitude(rest) * 2n;
    const size = magnitude(right);
    const roundsAway = twice > size || (twice === size && (left / right) % 2n !== 0n);
    if (!roundsAway) return rest;
    return rest < 0n ? rest + size : rest - size;
  });
}
