import { IPAddress, SubnetMask } from '../core/types';
import type { RedistributedRoute } from './LinkStateEngine';

export interface ExternalSummary {
  readonly network: string;
  readonly mask: string;
  readonly advertise: boolean;
  readonly tag?: number;
  readonly cost?: number;
}

export interface ExternalSummaryRules {
  covers(summary: ExternalSummary, route: RedistributedRoute): boolean;
  metricOf(components: readonly RedistributedRoute[], metricType: 1 | 2): number;
}

export const coversIpv4Route: ExternalSummaryRules['covers'] = (summary, route) =>
  new SubnetMask(route.mask).toCIDR() >= new SubnetMask(summary.mask).toCIDR()
  && new IPAddress(route.network).isInSameSubnet(new IPAddress(summary.network), new SubnetMask(summary.mask));

export const highestMetric = (components: readonly RedistributedRoute[]): number => Math.max(...components.map((route) => route.metric));
export const lowestMetric = (components: readonly RedistributedRoute[]): number => Math.min(...components.map((route) => route.metric));
export const highestMetricAboveComponents = (components: readonly RedistributedRoute[], metricType: 1 | 2): number =>
  highestMetric(components) + (metricType === 2 ? 1 : 0);

export interface ExternalAggregation {
  readonly routes: RedistributedRoute[];
  readonly components: ReadonlyMap<ExternalSummary, RedistributedRoute | null>;
}

export function aggregateExternalRoutes(
  routes: readonly RedistributedRoute[], summaries: readonly ExternalSummary[], rules: ExternalSummaryRules,
): ExternalAggregation {
  const kept: RedistributedRoute[] = [];
  const covered = new Map<ExternalSummary, RedistributedRoute[]>(summaries.map((summary) => [summary, []]));
  for (const route of routes) {
    const covering = summaries.find((summary) => rules.covers(summary, route));
    if (covering) covered.get(covering)!.push(route);
    else kept.push(route);
  }
  const components = new Map<ExternalSummary, RedistributedRoute | null>();
  for (const [summary, held] of covered) {
    if (held.length === 0) {
      components.set(summary, null);
      continue;
    }
    const metricType = held.some((route) => route.metricType === 2) ? 2 : 1;
    components.set(summary, {
      network: summary.network, mask: summary.mask, metricType, tag: summary.tag, metric: summary.cost ?? rules.metricOf(held, metricType),
    });
  }
  const advertised = [...components].flatMap(([summary, route]) => (route !== null && summary.advertise ? [route] : []));
  return { routes: [...kept, ...advertised], components };
}
