import { simulationNowMs } from '@/network/core/SystemClock';

export interface TimeMeasurement {
  realMs: number;
  userMs: number;
  sysMs: number;
}

export const DEFAULT_TIME_FORMAT = '\nreal\t%3lR\nuser\t%3lU\nsys\t%3lS';
export const POSIX_TIME_FORMAT = 'real %2R\nuser %2U\nsys %2S';

const PRECISION_LIMIT = 3;
const TIME_CONVERSION = /%(%|(\d)?(l)?([RUS])|P|[\s\S]|$)/g;

function seconds(ms: number, precision: number, long: boolean): string {
  const unit = 10 ** precision;
  const ticks = Math.floor((ms * unit) / 1000);
  const total = ticks / unit;
  if (!long) return total.toFixed(precision);
  const minutes = Math.floor(total / 60);
  return `${minutes}m${(total - minutes * 60).toFixed(precision)}s`;
}

export function formatTimes(m: TimeMeasurement, format: string = DEFAULT_TIME_FORMAT): string {
  if (format === '') return '';
  const measured: Readonly<Record<string, number>> = { R: m.realMs, U: m.userMs, S: m.sysMs };
  return `${format.replace(TIME_CONVERSION, (whole, body: string, digit: string | undefined, long: string | undefined, letter: string | undefined) => {
    if (body === '%') return '%';
    if (body === 'P') return (m.realMs <= 0 ? 0 : Math.min(100, ((m.userMs + m.sysMs) * 100) / m.realMs)).toFixed(2);
    if (letter === undefined) return whole;
    return seconds(measured[letter], digit === undefined ? PRECISION_LIMIT : Math.min(PRECISION_LIMIT, Number(digit)), long !== undefined);
  })}\n`;
}

export function measure<T>(work: () => T): { result: T; timing: TimeMeasurement } {
  const startedAt = simulationNowMs();
  const result = work();
  return { result, timing: shellTimes(simulationNowMs() - startedAt) };
}

export function shellTimes(realMs: number): TimeMeasurement {
  return { realMs, userMs: 1, sysMs: 1 };
}
