export const STATISTICAL_AGGREGATES: ReadonlySet<string> = new Set([
  'STDDEV_POP', 'STDDEV_SAMP', 'VAR_POP', 'VAR_SAMP', 'APPROX_COUNT_DISTINCT', 'STATS_MODE',
  'CORR', 'COVAR_POP', 'COVAR_SAMP', 'REGR_SLOPE', 'REGR_INTERCEPT', 'REGR_COUNT', 'REGR_R2', 'REGR_AVGX', 'REGR_AVGY', 'REGR_SXX', 'REGR_SYY', 'REGR_SXY',
  'PERCENTILE_CONT', 'PERCENTILE_DISC',
]);

export const HYPOTHETICAL_AGGREGATES: ReadonlySet<string> = new Set(['RANK', 'DENSE_RANK', 'PERCENT_RANK', 'CUME_DIST']);

const PAIR_AGGREGATES: ReadonlySet<string> = new Set(['CORR', 'COVAR_POP', 'COVAR_SAMP', 'REGR_SLOPE', 'REGR_INTERCEPT', 'REGR_COUNT', 'REGR_R2', 'REGR_AVGX', 'REGR_AVGY', 'REGR_SXX', 'REGR_SYY', 'REGR_SXY']);

export function isPairAggregate(name: string): boolean {
  return PAIR_AGGREGATES.has(name);
}

const sum = (values: number[]): number => values.reduce((a, b) => a + b, 0);

function centeredSquares(values: number[]): number {
  const mean = sum(values) / values.length;
  return sum(values.map(v => (v - mean) ** 2));
}

export function singleValueAggregate(name: string, values: number[], raw: unknown[]): number | string | null {
  const n = values.length;
  switch (name) {
    case 'VAR_POP': return n === 0 ? null : centeredSquares(values) / n;
    case 'VAR_SAMP': return n < 2 ? null : centeredSquares(values) / (n - 1);
    case 'STDDEV_POP': return n === 0 ? null : Math.sqrt(centeredSquares(values) / n);
    case 'STDDEV_SAMP': return n < 2 ? null : Math.sqrt(centeredSquares(values) / (n - 1));
    case 'APPROX_COUNT_DISTINCT': return new Set(raw.map(v => JSON.stringify(v))).size;
    case 'STATS_MODE': {
      if (raw.length === 0) return null;
      const counts = new Map<string, { value: unknown; count: number }>();
      for (const value of raw) {
        const key = JSON.stringify(value);
        const entry = counts.get(key) ?? { value, count: 0 };
        entry.count++;
        counts.set(key, entry);
      }
      const best = [...counts.values()].reduce((a, b) => (b.count > a.count ? b : a));
      return best.value as number | string;
    }
    default: return null;
  }
}

export function pairAggregate(name: string, ys: number[], xs: number[]): number | null {
  const n = ys.length;
  if (name === 'REGR_COUNT') return n;
  if (n === 0) return null;
  const meanX = sum(xs) / n;
  const meanY = sum(ys) / n;
  const sxx = sum(xs.map(x => (x - meanX) ** 2));
  const syy = sum(ys.map(y => (y - meanY) ** 2));
  const sxy = sum(xs.map((x, i) => (x - meanX) * (ys[i] - meanY)));
  switch (name) {
    case 'COVAR_POP': return sxy / n;
    case 'COVAR_SAMP': return n < 2 ? null : sxy / (n - 1);
    case 'CORR': return sxx === 0 || syy === 0 ? null : sxy / Math.sqrt(sxx * syy);
    case 'REGR_SLOPE': return sxx === 0 ? null : sxy / sxx;
    case 'REGR_INTERCEPT': return sxx === 0 ? null : meanY - (sxy / sxx) * meanX;
    case 'REGR_R2': return sxx === 0 ? null : syy === 0 ? 1 : (sxy * sxy) / (sxx * syy);
    case 'REGR_AVGX': return meanX;
    case 'REGR_AVGY': return meanY;
    case 'REGR_SXX': return sxx;
    case 'REGR_SYY': return syy;
    case 'REGR_SXY': return sxy;
    default: return null;
  }
}

export function percentile(kind: 'PERCENTILE_CONT' | 'PERCENTILE_DISC', fraction: number, sorted: number[]): number | null {
  const n = sorted.length;
  if (n === 0) return null;
  if (kind === 'PERCENTILE_DISC') {
    const index = Math.max(1, Math.ceil(fraction * n));
    return sorted[index - 1];
  }
  const position = fraction * (n - 1);
  const lower = Math.floor(position);
  const upper = Math.ceil(position);
  return sorted[lower] + (sorted[upper] - sorted[lower]) * (position - lower);
}
