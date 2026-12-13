import { STATISTICAL_AGGREGATES } from './statisticalAggregates';

export const BASIC_AGGREGATES: ReadonlySet<string> = new Set(['COUNT', 'SUM', 'AVG', 'MIN', 'MAX', 'MEDIAN', 'STDDEV', 'VARIANCE', 'LISTAGG', 'JSON_ARRAYAGG', 'JSON_OBJECTAGG']);

export function isAggregateFunction(name: string): boolean {
  const upper = name.toUpperCase();
  return BASIC_AGGREGATES.has(upper) || STATISTICAL_AGGREGATES.has(upper);
}
