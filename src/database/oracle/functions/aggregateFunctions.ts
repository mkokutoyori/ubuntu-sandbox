import { HYPOTHETICAL_AGGREGATES, STATISTICAL_AGGREGATES } from './statisticalAggregates';

export const BASIC_AGGREGATES: ReadonlySet<string> = new Set(['COUNT', 'SUM', 'AVG', 'MIN', 'MAX', 'ANY_VALUE', 'MEDIAN', 'APPROX_MEDIAN', 'STDDEV', 'VARIANCE', 'LISTAGG', 'JSON_ARRAYAGG', 'JSON_OBJECTAGG', 'XMLAGG', 'SYS_XMLAGG', 'COLLECT']);

export function isAggregateFunction(name: string): boolean {
  const upper = name.toUpperCase();
  return BASIC_AGGREGATES.has(upper) || STATISTICAL_AGGREGATES.has(upper);
}

export function isHypotheticalAggregate(call: { name?: string; over?: unknown; withinGroup?: unknown }): boolean {
  return call.over === undefined && call.withinGroup !== undefined && HYPOTHETICAL_AGGREGATES.has(String(call.name).toUpperCase());
}
