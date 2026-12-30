import { ORACLE_ERRORS } from '../OracleConfig';
import { oracleFailure } from '../OracleFailure';
export type IntervalValue =
  | { readonly kind: 'YEAR TO MONTH'; readonly months: number }
  | { readonly kind: 'DAY TO SECOND'; readonly nanoseconds: bigint };

export interface IntervalPrecision {
  readonly leading: number;
  readonly fraction: number;
}

type DayField = 'DAY' | 'HOUR' | 'MINUTE' | 'SECOND';

const DAY_FIELDS: readonly DayField[] = ['DAY', 'HOUR', 'MINUTE', 'SECOND'];

const NANOSECONDS_PER: Readonly<Record<DayField, bigint>> = {
  DAY: 86_400_000_000_000n,
  HOUR: 3_600_000_000_000n,
  MINUTE: 60_000_000_000n,
  SECOND: 1_000_000_000n,
};

const DEFAULT_LEADING_PRECISION = 2;
const DEFAULT_FRACTIONAL_PRECISION = 6;
const MAXIMUM_FRACTIONAL_PRECISION = 9;

function decimalNanoseconds(amount: string, unit: bigint): bigint {
  const [whole, fraction = ''] = amount.split('.');
  return BigInt(whole) * unit + (BigInt(fraction || '0') * unit) / 10n ** BigInt(fraction.length);
}

function yearToMonth(sign: string | undefined, months: number): IntervalValue {
  return { kind: 'YEAR TO MONTH', months: sign === '-' ? -months : months };
}

function dayToSecond(sign: string | undefined, nanoseconds: bigint): IntervalValue {
  return { kind: 'DAY TO SECOND', nanoseconds: sign === '-' ? -nanoseconds : nanoseconds };
}

export function parseIntervalText(text: string): IntervalValue | null {
  const trimmed = text.trim().replace(/\s+/g, ' ');
  const compoundYears = /^([+-])?(\d+)-(\d+)(?: YEAR TO MONTH)?$/i.exec(trimmed);
  if (compoundYears) return yearToMonth(compoundYears[1], Number(compoundYears[2]) * 12 + Number(compoundYears[3]));
  const singleYears = /^([+-])?(\d+) (YEAR|MONTH)$/i.exec(trimmed);
  if (singleYears) return yearToMonth(singleYears[1], Number(singleYears[2]) * (singleYears[3].toUpperCase() === 'YEAR' ? 12 : 1));
  const days = /^([+-])?(\d+) (\d+):(\d+):(\d+(?:\.\d+)?)$/.exec(trimmed);
  if (days) {
    const [, sign, day, hour, minute, second] = days;
    return dayToSecond(sign, BigInt(day) * NANOSECONDS_PER.DAY + BigInt(hour) * NANOSECONDS_PER.HOUR + BigInt(minute) * NANOSECONDS_PER.MINUTE + decimalNanoseconds(second, NANOSECONDS_PER.SECOND));
  }
  const literal = /^([+-])?(\S+(?: \S+)?) (DAY|HOUR|MINUTE|SECOND)(?: TO (HOUR|MINUTE|SECOND))?$/i.exec(trimmed);
  if (literal === null) return null;
  const [, sign, body, start, end] = literal;
  const first = DAY_FIELDS.indexOf(start.toUpperCase() as DayField);
  const last = end === undefined ? first : DAY_FIELDS.indexOf(end.toUpperCase() as DayField);
  if (last < first) return null;
  const fields = DAY_FIELDS.slice(first, last + 1);
  const parts = body.split(/[ :]/);
  if (parts.length !== fields.length) return null;
  const single = fields.length === 1;
  let total = 0n;
  for (const [index, field] of fields.entries()) {
    const part = parts[index];
    const decimalAllowed = single || field === 'SECOND';
    if (!(decimalAllowed ? /^\d+(\.\d+)?$/ : /^\d+$/).test(part)) return null;
    total += decimalNanoseconds(part, NANOSECONDS_PER[field]);
  }
  return dayToSecond(sign, total);
}

const ISO_INTERVAL = /^([+-])?P(?:(\d+)Y)?(?:(\d+)M)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+(?:\.\d+)?)S)?)?$/i;

export function parseIntervalOfKind(text: string, kind: IntervalValue['kind']): IntervalValue | null {
  const trimmed = text.trim();
  const iso = ISO_INTERVAL.exec(trimmed);
  if (iso !== null && trimmed.length > 1 && !/[PT]$/i.test(trimmed)) {
    const [, sign, years, months, days, hours, minutes, seconds] = iso;
    const hasDay = [days, hours, minutes, seconds].some(part => part !== undefined);
    const hasMonth = years !== undefined || months !== undefined;
    if (hasDay && hasMonth) return null;
    if (kind === 'YEAR TO MONTH' && !hasDay) return yearToMonth(sign, Number(years ?? 0) * 12 + Number(months ?? 0));
    if (kind === 'DAY TO SECOND' && !hasMonth) {
      return dayToSecond(sign, BigInt(days ?? 0) * NANOSECONDS_PER.DAY + BigInt(hours ?? 0) * NANOSECONDS_PER.HOUR + BigInt(minutes ?? 0) * NANOSECONDS_PER.MINUTE + decimalNanoseconds(seconds ?? '0', NANOSECONDS_PER.SECOND));
    }
    return null;
  }
  const plain = parseIntervalText(trimmed);
  return plain !== null && plain.kind === kind && !/[A-Za-z]/.test(trimmed) ? plain : null;
}

export function intervalPrecisionOf(typeName: string): IntervalPrecision | null {
  const years = /^INTERVAL YEAR(?:\((\d+)\))? TO MONTH$/i.exec(typeName.trim());
  if (years) return { leading: years[1] === undefined ? DEFAULT_LEADING_PRECISION : Number(years[1]), fraction: 0 };
  const days = /^INTERVAL DAY(?:\((\d+)\))? TO SECOND(?:\((\d+)\))?$/i.exec(typeName.trim());
  if (days) {
    return {
      leading: days[1] === undefined ? DEFAULT_LEADING_PRECISION : Number(days[1]),
      fraction: days[2] === undefined ? DEFAULT_FRACTIONAL_PRECISION : Number(days[2]),
    };
  }
  return null;
}

export function formatYearToMonth(months: number, leading: number): string {
  const total = Math.abs(months);
  return `${months < 0 ? '-' : '+'}${String(Math.floor(total / 12)).padStart(leading, '0')}-${String(total % 12).padStart(2, '0')}`;
}

export function formatDayToSecond(nanoseconds: bigint, leading: number, fraction: number): string {
  const step = 10n ** BigInt(MAXIMUM_FRACTIONAL_PRECISION - fraction);
  const magnitude = nanoseconds < 0n ? -nanoseconds : nanoseconds;
  const rounded = ((magnitude + step / 2n) / step) * step;
  const days = rounded / NANOSECONDS_PER.DAY;
  const rest = rounded % NANOSECONDS_PER.DAY;
  const two = (value: bigint): string => String(value).padStart(2, '0');
  const clock = `${two(rest / NANOSECONDS_PER.HOUR)}:${two((rest / NANOSECONDS_PER.MINUTE) % 60n)}:${two((rest / NANOSECONDS_PER.SECOND) % 60n)}`;
  const digits = String(rest % NANOSECONDS_PER.SECOND).padStart(MAXIMUM_FRACTIONAL_PRECISION, '0').slice(0, fraction);
  return `${nanoseconds < 0n ? '-' : '+'}${String(days).padStart(leading, '0')} ${clock}${fraction > 0 ? `.${digits}` : ''}`;
}

export function formatInterval(value: IntervalValue, precision: IntervalPrecision): string {
  return value.kind === 'YEAR TO MONTH'
    ? formatYearToMonth(value.months, precision.leading)
    : formatDayToSecond(value.nanoseconds, precision.leading, precision.fraction);
}

export function intervalDays(value: IntervalValue): number | null {
  return value.kind === 'DAY TO SECOND' ? Number(value.nanoseconds) / Number(NANOSECONDS_PER.DAY) : null;
}

export function secondsToNanoseconds(seconds: number): bigint {
  const whole = Math.trunc(seconds);
  return BigInt(whole) * NANOSECONDS_PER.SECOND + BigInt(Math.round((seconds - whole) * 1e9));
}

const INTERVAL_TEXT_SHAPE = /^[+-]\d+(?:-\d+| \d+:\d+:\d+(?:\.\d+)?)$/;

export function isCanonicalIntervalText(text: string): boolean {
  return INTERVAL_TEXT_SHAPE.test(text);
}

function intervalMagnitude(text: string): bigint {
  const value = parseIntervalText(text);
  if (value === null) return 0n;
  return value.kind === 'YEAR TO MONTH' ? BigInt(value.months) : value.nanoseconds;
}

export const INTERVAL_ARITHMETIC_PRECISION: IntervalPrecision = { leading: 9, fraction: 9 };

const MONTHS_PER_YEAR = 12;

export function medianInterval(intervals: readonly string[]): string | null {
  if (intervals.length === 0) return null;
  const sorted = [...intervals].sort((a, b) => (intervalMagnitude(a) < intervalMagnitude(b) ? -1 : 1));
  const middle = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) return sorted[middle];
  const [below, above] = [parseIntervalText(sorted[middle - 1]), parseIntervalText(sorted[middle])];
  if (below?.kind === 'YEAR TO MONTH' && above?.kind === 'YEAR TO MONTH') return formatYearToMonth(Math.round((below.months + above.months) / 2), precisionOfText(sorted[middle]).leading);
  if (below?.kind !== 'DAY TO SECOND' || above?.kind !== 'DAY TO SECOND') return null;
  const { leading, fraction } = precisionOfText(sorted[middle]);
  return formatDayToSecond((below.nanoseconds + above.nanoseconds) / 2n, leading, fraction);
}

function precisionOfText(text: string): IntervalPrecision {
  const leading = /^[+-](\d+)/.exec(text)?.[1].length ?? DEFAULT_LEADING_PRECISION;
  return { leading, fraction: /\.(\d+)$/.exec(text)?.[1].length ?? (isCanonicalIntervalText(text) ? 0 : DEFAULT_FRACTIONAL_PRECISION) };
}

function writtenInterval(value: unknown): IntervalValue | null {
  return typeof value === 'string' && isCanonicalIntervalText(value) ? parseIntervalText(value) : null;
}

const isSigned = (value: string): boolean => value.startsWith('+') || value.startsWith('-');

export function comparedIntervals(left: unknown, right: unknown): number | null {
  if (typeof left !== 'string' || typeof right !== 'string' || (!isSigned(left) && !isSigned(right))) return null;
  const [a, b] = [writtenInterval(left), writtenInterval(right)];
  const kind = (a ?? b)?.kind;
  if (kind === undefined) return null;
  const [first, second] = [a ?? parseIntervalOfKind(left, kind), b ?? parseIntervalOfKind(right, kind)];
  if (first === null || second === null || first.kind !== second.kind) return null;
  const size = (value: IntervalValue): bigint => (value.kind === 'YEAR TO MONTH' ? BigInt(value.months) : value.nanoseconds);
  return size(first) < size(second) ? -1 : size(first) > size(second) ? 1 : 0;
}

export function withinLeadingPrecision(value: IntervalValue, digits: number): IntervalValue {
  const leading = value.kind === 'YEAR TO MONTH' ? BigInt(Math.trunc(Math.abs(value.months) / MONTHS_PER_YEAR)) : intervalSize(value.nanoseconds) / NANOSECONDS_PER.DAY;
  if (leading >= 10n ** BigInt(digits)) throw oracleFailure(ORACLE_ERRORS.ORA_01873);
  return value;
}

const intervalSize = (nanoseconds: bigint): bigint => (nanoseconds < 0n ? -nanoseconds : nanoseconds);

function scaledInterval(value: IntervalValue, factor: number): IntervalValue {
  if (value.kind === 'YEAR TO MONTH') return { kind: value.kind, months: Math.trunc(value.months * factor) };
  return { kind: value.kind, nanoseconds: BigInt(Math.round(Number(value.nanoseconds) * factor)) };
}

function combinedInterval(operator: string, left: IntervalValue, right: IntervalValue): IntervalValue | null {
  if (operator !== '+' && operator !== '-') return null;
  const sign = operator === '+' ? 1 : -1;
  if (left.kind === 'YEAR TO MONTH' && right.kind === 'YEAR TO MONTH') return { kind: left.kind, months: left.months + sign * right.months };
  if (left.kind === 'DAY TO SECOND' && right.kind === 'DAY TO SECOND') return { kind: left.kind, nanoseconds: left.nanoseconds + BigInt(sign) * right.nanoseconds };
  return null;
}

export function intervalArithmetic(operator: string, left: string | number, right: string | number): string | null {
  const [a, b] = [writtenInterval(left), writtenInterval(right)];
  const answer = (value: IntervalValue | null): string | null => (value === null ? null : formatInterval(withinLeadingPrecision(value, INTERVAL_ARITHMETIC_PRECISION.leading), INTERVAL_ARITHMETIC_PRECISION));
  if (a !== null && b !== null) return answer(combinedInterval(operator, a, b));
  const interval = a ?? b;
  const factor = Number(a === null ? left : right);
  if (interval === null || Number.isNaN(factor)) return null;
  if (operator === '*') return answer(scaledInterval(interval, factor));
  if (operator !== '/' || a === null) return null;
  if (factor === 0) throw oracleFailure(ORACLE_ERRORS.ORA_01884);
  return answer(scaledInterval(interval, 1 / factor));
}

export function extractIntervalField(text: string, field: string): number | null {
  const parsed = parseIntervalText(text);
  if (parsed === null) return null;
  const upper = field.toUpperCase();
  if (parsed.kind === 'YEAR TO MONTH') {
    const sign = parsed.months < 0 ? -1 : 1;
    const total = Math.abs(parsed.months);
    if (upper === 'YEAR') return sign * Math.floor(total / 12);
    if (upper === 'MONTH') return sign * (total % 12);
    return null;
  }
  const sign = parsed.nanoseconds < 0n ? -1 : 1;
  const total = parsed.nanoseconds < 0n ? -parsed.nanoseconds : parsed.nanoseconds;
  if (upper === 'DAY') return sign * Number(total / NANOSECONDS_PER.DAY);
  if (upper === 'HOUR') return sign * Number((total % NANOSECONDS_PER.DAY) / NANOSECONDS_PER.HOUR);
  if (upper === 'MINUTE') return sign * Number((total % NANOSECONDS_PER.HOUR) / NANOSECONDS_PER.MINUTE);
  if (upper === 'SECOND') return sign * Number(total % NANOSECONDS_PER.MINUTE) / 1e9;
  return null;
}
