import { tryIpToUint32 } from '../../../core/ip';
import { IPAddress, SubnetMask } from '../../../core/types';
import { carriedInstallTime, type InstalledRoute } from '../../../routing/RouteInstallTime';
import type { ConnectedRoute } from './InterfaceTable';

export type RouteKind = 'connected' | 'static' | 'default' | 'dynamic';

export interface FirewallRoute {
  readonly network: string;
  readonly mask: string;
  readonly nextHop?: string;
  readonly iface: string;
  readonly kind: RouteKind;
  readonly distance: number;
  readonly priority: number;
  readonly weight?: number;
  readonly metric?: number;
  readonly protocol?: string;
  readonly routeType?: string;
  readonly installedAt?: number;
  readonly vrf?: number;
  readonly blackhole?: boolean;
}

export interface ResolvedNextHop {
  readonly route: FirewallRoute;
  readonly nextHop: string;
  readonly iface: string;
}

export interface DeclaredStaticRoute {
  readonly id: string;
  readonly destination: string;
  readonly mask: string;
  readonly gateway: string;
  readonly iface: string;
  readonly distance: number;
  readonly priority: number;
  readonly weight?: number;
  readonly blackhole: boolean;
  readonly enabled: boolean;
  readonly bfd?: boolean;
  readonly vrf?: number;
  readonly sdwanZones?: readonly string[];
}

export interface StaticRouteOptions {
  distance?: number;
  priority?: number;
  weight?: number;
  metric?: number;
  iface?: string;
  id?: string;
  routeType?: string;
  vrf?: number;
  blackhole?: boolean;
}

export interface LearnedRouteRecord {
  readonly network: string;
  readonly mask: string;
  readonly nextHop?: string;
  readonly options: StaticRouteOptions;
}

export interface VrfLeak {
  readonly origin: number;
  readonly target: number;
  readonly iface: string;
  readonly routeMap?: string;
}

const LEAKED_ROUTE_DISTANCE = 20;

export interface RouteTableDeps {
  now: () => number;
  connectedRoutes: () => readonly ConnectedRoute[];
  interfaceForDestination?: (address: string) => string | undefined;
  isInterfaceUp?: (iface: string) => boolean;
  readonly onChanged?: (source: string | undefined) => void;
}

interface StaticRecord {
  network: string;
  mask: string;
  nextHop?: string;
  iface?: string;
  distance: number;
  priority: number;
  weight?: number;
  metric?: number;
  isDefault: boolean;
  id?: string;
  routeType?: string;
  vrf: number;
  installedAt: number;
  blackhole: boolean;
}

const DEFAULT_STATIC_DISTANCE = 1;
const DEFAULT_ROUTE_PRIORITY = 1;
export const BLACKHOLE_INTERFACE = 'Null';

export function sameRoute(a: FirewallRoute, b: FirewallRoute): boolean {
  return a.network === b.network && a.mask === b.mask
    && a.nextHop === b.nextHop && a.iface === b.iface
    && a.distance === b.distance && a.priority === b.priority;
}

export function samePrefix(a: FirewallRoute, b: FirewallRoute | undefined): boolean {
  return b !== undefined && a.network === b.network && a.mask === b.mask;
}

function sharesCost(a: FirewallRoute, b: FirewallRoute): boolean {
  return a.distance === b.distance && a.protocol === b.protocol;
}

function longestMatch(routes: readonly FirewallRoute[], destination: string): FirewallRoute | undefined {
  const value = tryIpToUint32(destination);
  if (value === null) return undefined;

  let best: FirewallRoute | undefined;
  let bestPrefix = -1;
  for (const route of routes) {
    const mask = tryIpToUint32(route.mask);
    const network = tryIpToUint32(route.network);
    if (mask === null || network === null) continue;
    if (((value & mask) >>> 0) !== ((network & mask) >>> 0)) continue;

    const prefix = prefixBits(mask);
    if (prefix > bestPrefix
      || (prefix === bestPrefix && best !== undefined && route.distance < best.distance)) {
      best = route;
      bestPrefix = prefix;
    }
  }
  return best;
}

export class RouteTable {
  private readonly statics: StaticRecord[] = [];
  private readonly deps: RouteTableDeps;
  private synchronized: readonly FirewallRoute[] = [];
  private leaks: readonly VrfLeak[] = [];
  private leakPermits: (routeMap: string, network: string, mask: string) => boolean = () => false;

  setLeaks(
    leaks: readonly VrfLeak[], permits: (routeMap: string, network: string, mask: string) => boolean,
  ): void {
    this.leaks = Object.freeze([...leaks]);
    this.leakPermits = permits;
  }

  constructor(deps: RouteTableDeps) {
    this.deps = deps;
  }

  addStatic(
    network: string, mask: string, nextHop?: string, options: StaticRouteOptions = {},
  ): void {
    this.statics.push({
      network,
      mask,
      nextHop,
      iface: options.iface,
      distance: options.distance ?? DEFAULT_STATIC_DISTANCE,
      priority: options.priority ?? DEFAULT_ROUTE_PRIORITY,
      weight: options.weight,
      metric: options.metric,
      isDefault: mask === '0.0.0.0' && network === '0.0.0.0',
      id: options.id,
      routeType: options.routeType,
      vrf: options.vrf ?? 0,
      installedAt: this.deps.now(),
      blackhole: options.blackhole === true,
    });
    this.changed(options.id);
  }

  private changed(id: string | undefined): void {
    const separator = id?.indexOf(':') ?? -1;
    this.deps.onChanged?.(separator < 0 ? undefined : id!.slice(0, separator));
  }

  addDefault(nextHop?: string, options: StaticRouteOptions = {}): void {
    this.addStatic('0.0.0.0', '0.0.0.0', nextHop, options);
  }

  removeStatic(network: string, mask: string, nextHop?: string): boolean {
    const index = this.statics.findIndex(route =>
      route.network === network && route.mask === mask
      && (nextHop === undefined || route.nextHop === nextHop));
    if (index < 0) return false;

    const [removed] = this.statics.splice(index, 1);
    this.changed(removed.id);
    return true;
  }

  replaceLearned(
    source: string, network: string, mask: string, nextHop: string | undefined, options: StaticRouteOptions,
  ): void {
    const id = learnedRouteId(source, network, mask);
    const held = this.statics.filter((record) => record.id === id);
    this.withdrawLearned(source, network, mask);
    this.addLearned(source, { network, mask, nextHop, options }, held);
  }

  replaceSourceRoutes(source: string, routes: readonly LearnedRouteRecord[]): void {
    const held = this.statics.filter((record) => record.id?.startsWith(`${source}:`));
    this.removeStaticsBySource(source);
    for (const route of routes) this.addLearned(source, route, held);
  }

  private addLearned(source: string, route: LearnedRouteRecord, held: readonly StaticRecord[]): void {
    this.addStatic(route.network, route.mask, route.nextHop,
      { ...route.options, id: learnedRouteId(source, route.network, route.mask) });
    const added = this.statics[this.statics.length - 1];
    added.installedAt = carriedInstallTime(held.map(installedView), installedView(added)) ?? added.installedAt;
  }

  withdrawLearned(source: string, network: string, mask: string): void {
    this.removeStaticById(learnedRouteId(source, network, mask));
  }

  removeStaticsBySource(source: string): number {
    const prefix = `${source}:`;
    const before = this.statics.length;
    for (let index = this.statics.length - 1; index >= 0; index--) {
      if (this.statics[index].id?.startsWith(prefix)) this.statics.splice(index, 1);
    }
    if (this.statics.length !== before) this.changed(prefix);
    return before - this.statics.length;
  }

  removeStaticById(id: string): boolean {
    const index = this.statics.findIndex(route => route.id === id);
    if (index < 0) return false;

    const [removed] = this.statics.splice(index, 1);
    this.changed(removed.id);
    return true;
  }

  clearStatics(): void {
    this.statics.length = 0;
    this.changed(undefined);
  }

  lookup(destination: string, vrf = 0): FirewallRoute | undefined {
    return longestMatch(this.kernel(vrf), destination);
  }

  lookupLearnedHere(destination: string): FirewallRoute | undefined {
    return longestMatch(this.selected(), destination);
  }

  replaceSynchronized(routes: readonly FirewallRoute[]): void { this.synchronized = Object.freeze([...routes]); }

  kernel(vrf = 0): readonly FirewallRoute[] {
    const own = this.selected(vrf);
    if (this.synchronized.length === 0) return own;
    const usable = this.synchronized.filter((route) => (route.vrf ?? 0) === vrf
      && (route.blackhole === true || this.deps.isInterfaceUp?.(route.iface) !== false)
      && !own.some((held) => samePrefix(held, route)));
    return usable.length === 0 ? own : Object.freeze([...own, ...usable]);
  }

  vrfs(): readonly number[] {
    const found = new Set<number>(this.deps.connectedRoutes().map(route => route.vrf ?? 0));
    for (const record of this.statics) found.add(record.vrf);
    return Object.freeze([...found].sort((a, b) => a - b));
  }

  resolveNextHop(destination: string, vrf = 0): ResolvedNextHop | undefined {
    const route = this.lookup(destination, vrf);
    if (!route) return undefined;

    return Object.freeze({
      route,
      nextHop: route.nextHop ?? destination,
      iface: route.iface,
    });
  }

  reaches(destination: string, iface: string, vrf = 0): boolean {
    return longestMatch(this.kernel(vrf).filter((candidate) => candidate.iface === iface && !candidate.blackhole), destination) !== undefined;
  }

  resolveNextHopVia(destination: string, iface: string): ResolvedNextHop | undefined {
    const route = longestMatch([...this.all(), ...this.kernel()].filter((candidate) => candidate.iface === iface), destination);
    if (!route) return undefined;
    return Object.freeze({ route, nextHop: route.nextHop ?? destination, iface });
  }

  prefixLengthTowards(iface: string, destination: string): number | undefined {
    const route = longestMatch(this.kernel().filter((candidate) => candidate.iface === iface), destination);
    const mask = route === undefined ? null : tryIpToUint32(route.mask);
    return mask === null ? undefined : prefixBits(mask);
  }

  all(vrf = 0): readonly FirewallRoute[] {
    const routes: FirewallRoute[] = [...this.own(vrf)];
    for (const leak of this.leaks) {
      if (leak.target !== vrf) continue;
      for (const route of this.own(leak.origin)) {
        if (leak.routeMap !== undefined && !this.leakPermits(leak.routeMap, route.network, route.mask)) continue;
        routes.push(Object.freeze({
          network: route.network, mask: route.mask, nextHop: route.nextHop,
          iface: leak.iface, kind: 'dynamic' as const, distance: LEAKED_ROUTE_DISTANCE, priority: DEFAULT_ROUTE_PRIORITY,
          metric: 0, protocol: 'bgp', installedAt: route.installedAt, vrf,
        }));
      }
    }
    return Object.freeze(routes);
  }

  private own(vrf: number): readonly FirewallRoute[] {
    const routes: FirewallRoute[] = this.deps.connectedRoutes().filter(route => (route.vrf ?? 0) === vrf);

    for (const route of this.statics) {
      if (route.vrf !== vrf) continue;
      const iface = this.egressInterface(route);
      if (iface === undefined) continue;
      routes.push(Object.freeze({
        network: route.network,
        mask: route.mask,
        nextHop: route.nextHop,
        iface,
        kind: kindOf(route),
        distance: route.distance,
        priority: route.priority,
        weight: route.weight,
        metric: route.metric,
        protocol: protocolOf(route),
        routeType: route.routeType,
        installedAt: route.installedAt,
        vrf: route.vrf,
        blackhole: route.blackhole,
      }));
    }
    return Object.freeze(routes);
  }

  selected(vrf = 0): readonly FirewallRoute[] {
    const best = new Map<string, FirewallRoute[]>();
    for (const route of this.all(vrf)) {
      const prefix = `${route.network}/${route.mask}`;
      const held = best.get(prefix);
      if (held === undefined || route.distance < held[0].distance) best.set(prefix, [route]);
      else if (sharesCost(route, held[0])) held.push(route);
    }
    return Object.freeze([...best.values()].flatMap(paths => paths.sort((a, b) => a.priority - b.priority)));
  }

  nextHopsFor(route: FirewallRoute): readonly FirewallRoute[] {
    return this.kernel(route.vrf ?? 0).filter(path => samePrefix(path, route));
  }

  isSelected(route: FirewallRoute): boolean {
    return this.selected().some(kept => sameRoute(kept, route));
  }

  statics_(): readonly StaticRecord[] {
    return Object.freeze([...this.statics]);
  }

  private egressInterface(route: StaticRecord): string | undefined {
    if (route.blackhole) return BLACKHOLE_INTERFACE;
    if (route.iface !== undefined) {
      const up = this.deps.isInterfaceUp?.(route.iface);
      return up === false ? undefined : route.iface;
    }
    if (route.nextHop === undefined) return undefined;
    return this.connectedInterfaceFor(route.nextHop, route.vrf);
  }

  private connectedInterfaceFor(address: string, vrf = 0): string | undefined {
    if (this.deps.interfaceForDestination && vrf === 0) return this.deps.interfaceForDestination(address);

    const value = tryIpToUint32(address);
    if (value === null) return undefined;

    for (const connected of this.deps.connectedRoutes()) {
      if ((connected.vrf ?? 0) !== vrf) continue;
      const mask = tryIpToUint32(connected.mask);
      const network = tryIpToUint32(connected.network);
      if (mask === null || network === null) continue;
      if (((value & mask) >>> 0) === ((network & mask) >>> 0)) return connected.iface;
    }
    return undefined;
  }
}

export function learnedRouteId(source: string, network: string, mask: string): string {
  return `${source}:${network}/${mask}`;
}

function installedView(record: StaticRecord): InstalledRoute {
  return {
    network: new IPAddress(record.network),
    mask: new SubnetMask(record.mask),
    nextHop: IPAddress.tryParse(record.nextHop ?? ''),
    iface: record.iface ?? null,
    type: protocolOf(record) ?? 'static',
    ad: record.distance,
    metric: record.metric,
    routeType: record.routeType,
    installedAt: record.installedAt,
  };
}

function kindOf(route: StaticRecord): RouteKind {
  return protocolOf(route) === undefined
    ? (route.isDefault ? 'default' : 'static')
    : 'dynamic';
}

function protocolOf(route: StaticRecord): string | undefined {
  if (route.id?.startsWith('rip:')) return 'rip';
  if (route.id?.startsWith('ospf:')) return 'ospf';
  if (route.id?.startsWith('bgp:')) return 'bgp';
  if (route.id?.startsWith('eigrp:')) return 'eigrp';
  if (/^vpn(-ssl)?:/.test(route.id ?? '')) return 'vpn';
  return undefined;
}

function prefixBits(mask: number): number {
  let bits = 0;
  for (let i = 31; i >= 0; i--) {
    if ((mask & (1 << i)) === 0) break;
    bits++;
  }
  return bits;
}
