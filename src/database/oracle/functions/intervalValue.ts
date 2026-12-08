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
