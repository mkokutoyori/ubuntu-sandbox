import { safeAtoi } from './SafeNumbers';

export type PercentProblem = 'EINVAL' | 'ERANGE';

const PLACES: ReadonlyArray<readonly [symbol: string, unit: number]> = [['‱', 1], ['‰', 10], ['%', 100]];

export function parsePermyriadUnbounded(text: string): number | PercentProblem {
  for (const [symbol, unit] of PLACES) {
    if (!text.endsWith(symbol)) continue;
    const decimals = unit === 100 ? 2 : unit === 10 ? 1 : 0;
    const body = text.slice(0, -symbol.length);
    const dot = decimals === 0 ? -1 : body.indexOf('.');
    const fraction = dot < 0 ? '' : body.slice(dot + 1);
    if (dot >= 0 && !new RegExp(`^\\d{1,${decimals}}$`).test(fraction)) return 'EINVAL';
    const whole = safeAtoi(dot < 0 ? body : body.slice(0, dot));
    if (typeof whole === 'string') return whole;
    if (whole < 0) return 'ERANGE';
    return whole * unit + Number(fraction.padEnd(decimals, '0') || '0');
  }
  return 'EINVAL';
}

export function parsePermyriad(text: string): number | PercentProblem {
  const value = parsePermyriadUnbounded(text);
  return typeof value === 'number' && value > 10_000 ? 'ERANGE' : value;
}
