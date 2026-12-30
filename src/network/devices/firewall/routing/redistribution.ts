import type { RoutePolicyApply } from '../../router/policy/RoutePolicy';
import type { FirewallRoute } from '../l3/RouteTable';

export const routeOrigin = (route: FirewallRoute): string => (route.kind === 'connected' ? 'connected' : route.protocol ?? 'static');

export interface RedistributedSource {
  readonly source: string;
  readonly processId?: number;
  readonly match?: readonly string[];
  readonly routeMap?: string;
}

export interface RedistributableRoute {
  readonly network: string;
  readonly mask: string;
  readonly iface?: string;
  readonly metric?: number;
  readonly nextHop?: string;
  readonly routeType?: string;
}

export type RouteMapJudge = (routeMap: string, route: RedistributableRoute) => RoutePolicyApply | null;

export interface RedistributionDeps {
  readonly selectedRoutes: () => readonly FirewallRoute[];
  readonly routesOfProcess: (processId: number) => ReadonlyArray<RedistributableRoute & { readonly routeType?: string }>;
}

export function redistributableRoutes(entry: RedistributedSource, deps: RedistributionDeps): readonly RedistributableRoute[] {
  const matches = (route: { readonly routeType?: string }): boolean => entry.match === undefined || entry.match.some((type) => type === route.routeType);
  if (entry.source !== 'ospf' || entry.processId === undefined) {
    return deps.selectedRoutes().filter((route) => routeOrigin(route) === entry.source && matches(route));
  }
  return deps.routesOfProcess(entry.processId).filter(matches);
}
