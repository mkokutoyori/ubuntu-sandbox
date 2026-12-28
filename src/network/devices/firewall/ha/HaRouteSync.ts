import { IPv6Address } from '../../../core/types';
import type { IPv6DataPlane } from '../../router/IPv6DataPlane';
import type { FirewallRoute, RouteTable } from '../l3/RouteTable';
import type { HaRouteTimers, HaSyncedRoutes } from './HaTypes';

export interface VdomRoutes {
  readonly vdom: string;
  readonly table: RouteTable;
}

export interface HaRouteSyncDeps {
  readonly now: () => number;
  readonly exportRoutes: () => HaSyncedRoutes;
  readonly importRoutes: (routes: HaSyncedRoutes) => void;
  readonly send: (routes: HaSyncedRoutes) => void;
}

export const NO_SYNCED_ROUTES: HaSyncedRoutes = Object.freeze({ ipv4: Object.freeze([]), ipv6: Object.freeze([]) });

export class HaRouteSync {
  private sent: string | null = null;
  private sentAt = Number.NEGATIVE_INFINITY;
  private changedAt: number | null = null;
  private promotedAt: number | null = null;

  constructor(private readonly deps: HaRouteSyncDeps) {}

  promoted(): void {
    this.promotedAt = this.deps.now();
    this.resendAtOnce();
  }

  demoted(): void { this.promotedAt = null; }

  resendAtOnce(): void {
    this.sent = null;
    this.sentAt = Number.NEGATIVE_INFINITY;
  }

  left(): void {
    this.demoted();
    this.resendAtOnce();
    this.deps.importRoutes(NO_SYNCED_ROUTES);
  }

  received(routes: HaSyncedRoutes): void { this.deps.importRoutes(routes); }

  primaryTick(timers: HaRouteTimers): void {
    const now = this.deps.now();
    if (this.promotedAt !== null && now - this.promotedAt >= timers.ttlSec * 1000) {
      this.promotedAt = null;
      this.deps.importRoutes(NO_SYNCED_ROUTES);
    }
    const routes = this.deps.exportRoutes();
    const text = JSON.stringify(routes);
    if (text === this.sent) {
      this.changedAt = null;
      return;
    }
    this.changedAt ??= now;
    const waited = this.sent === null || now - this.changedAt >= timers.waitSec * 1000;
    if (!waited || now - this.sentAt < timers.holdSec * 1000) return;
    this.sent = text;
    this.sentAt = now;
    this.changedAt = null;
    this.deps.send(routes);
  }
}

export function exportKernelRoutes(tables: readonly VdomRoutes[], ipv6: IPv6DataPlane): HaSyncedRoutes {
  return {
    ipv4: tables.flatMap(({ vdom, table }) => table.vrfs().flatMap((vrf) => table.kernel(vrf))
      .filter((route) => route.kind !== 'connected')
      .map(({ installedAt: _installedAt, ...route }) => ({ vdom, route }))),
    ipv6: ipv6.kernelRoutes().filter((route) => route.type !== 'connected').map((route) => ({
      prefix: route.prefix.toString(), prefixLength: route.prefixLength, nextHop: route.nextHop?.toString() ?? null,
      iface: route.iface, type: route.type, metric: route.metric,
    })),
  };
}

export function importKernelRoutes(tables: readonly VdomRoutes[], ipv6: IPv6DataPlane, routes: HaSyncedRoutes): void {
  for (const { vdom, table } of tables) {
    table.replaceSynchronized(routes.ipv4.filter((entry) => entry.vdom === vdom).map(({ route }): FirewallRoute => route));
  }
  ipv6.replaceSynchronizedRoutes(routes.ipv6.map((route) => ({
    prefix: new IPv6Address(route.prefix), prefixLength: route.prefixLength,
    nextHop: route.nextHop === null ? null : new IPv6Address(route.nextHop), iface: route.iface, type: route.type, ad: 0, metric: route.metric,
  })));
}
