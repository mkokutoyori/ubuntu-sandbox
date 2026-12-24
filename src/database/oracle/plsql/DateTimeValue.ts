import { addMonths } from '../functions/dateArithmetic';
import { coerceDateValue, formatDateValue, fractionTextOf, WallDate, zoneTextOf } from '../functions/dateSupport';
import { intervalArithmetic, type IntervalValue, formatDayToSecond, formatInterval, formatYearToMonth, intervalPrecisionOf, isCanonicalIntervalText, parseIntervalText } from '../functions/intervalValue';

export type DateTimeKind = 'DATE' | 'TIMESTAMP' | 'TIMESTAMP WITH TIME ZONE' | 'TIMESTAMP WITH LOCAL TIME ZONE';

const DEFAULT_FRACTION_DIGITS = 6;
const EXPRESSION_FRACTION_DIGITS = 9;
const MILLISECONDS_PER_DAY = 86_400_000;
const NANOSECONDS_PER_MILLISECOND = 1_000_000n;
const INTERVAL_LEADING = 2;
const DIFFERENCE_LEADING = 9;

function zoneOffsetMs(zone: string | undefined): number {
  const parts = /^([+-])(\d{2}):(\d{2})$/.exec(zone ?? '');
  return parts === null ? 0 : (parts[1] === '-' ? -1 : 1) * (Number(parts[2]) * 60 + Number(parts[3])) * 60_000;
}

export class DateTimeValue extends WallDate {
  constructor(wallMs: number, readonly kind: DateTimeKind, fraction?: string, readonly zone?: string) {
    super(wallMs, kind === 'DATE' ? undefined : fraction ?? '0'.repeat(EXPRESSION_FRACTION_DIGITS));
  }

  static of(value: WallDate, kind: DateTimeKind, zone?: string): DateTimeValue {
    return new DateTimeValue(Math.floor(value.getTime() / 1000) * 1000, kind, value.fraction, kind === 'DATE' || kind === 'TIMESTAMP' ? undefined : zone);
  }

  static ofCell(cell: unknown, kind: DateTimeKind): DateTimeValue | null {
    const wall = coerceDateValue(cell);
    return wall === null ? null : DateTimeValue.of(new WallDate(wall.getTime(), fractionTextOf(cell)), kind, zoneTextOf(cell));
  }

  as(kind: DateTimeKind): DateTimeValue {
    return kind === this.kind ? this : DateTimeValue.of(this, kind, this.zone);
  }

  withPrecision(digits = DEFAULT_FRACTION_DIGITS): DateTimeValue {
    if (this.kind === 'DATE' || this.fraction?.length === digits) return this;
    const kept = (this.fraction ?? '').padEnd(9, '0');
    const unit = 10n ** BigInt(9 - digits);
    const rounded = (BigInt(kept) + unit / 2n) / unit;
    const whole = 10n ** BigInt(digits);
    return new DateTimeValue(this.getTime() + Number(rounded / whole) * 1000, this.kind, digits === 0 ? '' : String(rounded % whole).padStart(digits, '0'), this.zone);
  }

  nanoseconds(): bigint {
    return BigInt(this.getTime() - zoneOffsetMs(this.zone)) * NANOSECONDS_PER_MILLISECOND + BigInt((this.fraction ?? '').padEnd(9, '0').slice(0, 9));
  }

  override toString(): string {
    const wall = formatDateValue(this);
    if (this.kind === 'DATE') return wall;
    return `${wall}${this.fraction === '' ? '' : `.${this.fraction}`}${this.zone === undefined ? '' : ` ${this.zone}`}`;
  }

  sqlLiteral(): string {
    return this.kind === 'DATE' ? `TO_DATE('${formatDateValue(this)}','YYYY-MM-DD HH24:MI:SS')` : `TIMESTAMP '${this.toString()}'`;
  }
}

export function dateTimeKindOf(typeName: string): DateTimeKind | null {
  const name = typeName.toUpperCase().replace(/\s*\(\d+\)/g, '').trim();
  if (name === 'DATE') return 'DATE';
  if (!name.startsWith('TIMESTAMP')) return null;
  if (name.includes('LOCAL')) return 'TIMESTAMP WITH LOCAL TIME ZONE';
  return /TIME ZONE|_TZ_/.test(name) ? 'TIMESTAMP WITH TIME ZONE' : 'TIMESTAMP';
}

export const isFullCellText = (value: unknown): value is string => typeof value === 'string' && /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}/.test(value) && coerceDateValue(value) !== null;

function shifted(value: DateTimeValue, nanoseconds: bigint, kind: DateTimeKind): DateTimeValue {
  const total = value.nanoseconds() + BigInt(zoneOffsetMs(value.zone)) * NANOSECONDS_PER_MILLISECOND + nanoseconds;
  const second = 1_000_000_000n;
  const fraction = ((total % second) + second) % second;
  return new DateTimeValue(Number((total - fraction) / NANOSECONDS_PER_MILLISECOND), kind, String(fraction).padStart(EXPRESSION_FRACTION_DIGITS, '0'), value.zone);
}

function moved(value: DateTimeValue, amount: number | string, sign: 1 | -1): DateTimeValue | null {
  if (typeof amount === 'number') return new DateTimeValue(Math.round((value.getTime() + sign * amount * MILLISECONDS_PER_DAY) / 1000) * 1000, 'DATE');
  const interval = isCanonicalIntervalText(amount) ? parseIntervalText(amount) : null;
  if (interval === null) return null;
  if (interval.kind === 'DAY TO SECOND') return shifted(value, BigInt(sign) * interval.nanoseconds, value.kind);
  const target = addMonths(value, sign * interval.months);
  return new DateTimeValue(target.getTime(), value.kind, value.fraction, value.zone);
}

export function dateTimeArithmetic(operator: string, left: unknown, right: unknown): DateTimeValue | number | string | null {
  const amount = (value: unknown): value is number | string => typeof value === 'number' || typeof value === 'string';
  if (left instanceof DateTimeValue && right instanceof DateTimeValue) {
    if (operator !== '-') return null;
    if (left.kind === 'DATE' && right.kind === 'DATE') return (left.getTime() - right.getTime()) / MILLISECONDS_PER_DAY;
    return formatDayToSecond(left.nanoseconds() - right.nanoseconds(), DIFFERENCE_LEADING, EXPRESSION_FRACTION_DIGITS);
  }
  if (left instanceof DateTimeValue && amount(right) && (operator === '+' || operator === '-')) return moved(left, right, operator === '+' ? 1 : -1);
  if (right instanceof DateTimeValue && amount(left) && operator === '+') return moved(right, left, 1);
  return null;
}

export function intervalLiteral(text: string): string | null {
  const interval = parseIntervalText(text);
  if (interval === null) return null;
  if (interval.kind === 'DAY TO SECOND') return formatDayToSecond(interval.nanoseconds, INTERVAL_LEADING, DEFAULT_FRACTION_DIGITS);
  return formatYearToMonth(interval.months, INTERVAL_LEADING);
}

export function intervalOfType(text: string, typeName: string): string | null {
  const interval = parseIntervalText(text);
  const precision = intervalPrecisionOf(typeName);
  return interval === null || precision === null ? null : formatInterval(interval, precision);
}

const intervalIn = (value: unknown): IntervalValue | null => (typeof value === 'string' && isCanonicalIntervalText(value) ? parseIntervalText(value) : null);

export function combinedIntervals(operator: string, left: unknown, right: unknown): string | null {
  const operand = (value: unknown): value is string | number => typeof value === 'number' || intervalIn(value) !== null;
  if (!operand(left) || !operand(right)) return null;
  const combined = intervalIn(intervalArithmetic(operator, left, right));
  return combined === null ? null : formatInterval(combined, { leading: DIFFERENCE_LEADING, fraction: EXPRESSION_FRACTION_DIGITS });
}

export function comparedIntervals(left: unknown, right: unknown): number | null {
  const [a, b] = [intervalIn(left), intervalIn(right)];
  if (a === null || b === null || a.kind !== b.kind) return null;
  const size = (value: IntervalValue): bigint => (value.kind === 'YEAR TO MONTH' ? BigInt(value.months) : value.nanoseconds);
  return size(a) < size(b) ? -1 : size(a) > size(b) ? 1 : 0;
}
