import type { BgpEvpnRoute, BgpUpdateMessage } from '../messages';

export interface EvpnLocalRoute {
  readonly route: BgpEvpnRoute;
  readonly routeTargets: readonly string[];
  readonly routerMac?: string;
  readonly macMobilitySequence?: number;
}

export interface EvpnPeer {
  readonly ip: string;
  readonly remoteAsn: number;
  readonly localIp: string;
  send(update: BgpUpdateMessage): void;
}

export interface EvpnRemoteRoute {
  readonly peerIp: string;
  readonly route: BgpEvpnRoute;
  readonly nextHop: string;
  readonly routeTargets: readonly string[];
  readonly routerMac?: string;
  readonly macMobilitySequence?: number;
  readonly imported: boolean;
}

export interface EvpnBgpHost {
  localAsn(): number;
  localRoutes(): readonly EvpnLocalRoute[];
  importRouteTargets(): readonly string[];
  retainAllRouteTargets(): boolean;
  peers(): readonly EvpnPeer[];
  changed(): void;
}

export function evpnRouteKey(route: BgpEvpnRoute): string {
  if (route.routeType === 2) return `2|${route.rd}|${route.ethernetTag}|${route.mac}|${route.ip ?? ''}`;
  if (route.routeType === 3) return `3|${route.rd}|${route.ethernetTag}|${route.originatorIp}`;
  return `5|${route.rd}|${route.ethernetTag}|${route.network}/${route.prefixLength}`;
}

function advertisementKey(local: EvpnLocalRoute): string {
  return `${evpnRouteKey(local.route)}|${local.routeTargets.join(',')}|${local.routerMac ?? ''}|${local.macMobilitySequence ?? ''}|${local.route.routeType === 2 ? local.route.labels.join(',') : local.route.routeType === 5 ? local.route.label : ''}`;
}

export class EvpnBgpSpeaker {
  private readonly received = new Map<string, Map<string, EvpnRemoteRoute>>();
  private readonly advertised = new Map<string, Map<string, { key: string; route: BgpEvpnRoute }>>();
  private readonly heardFrom = new Set<string>();

  constructor(private readonly host: EvpnBgpHost) {}

  peerUp(peerIp: string): void {
    if (!this.received.has(peerIp)) this.received.set(peerIp, new Map());
    this.advertised.set(peerIp, new Map());
    this.sync();
  }

  peerDown(peerIp: string): void {
    const had = this.received.get(peerIp)?.size ?? 0;
    this.received.delete(peerIp);
    this.advertised.delete(peerIp);
    this.heardFrom.delete(peerIp);
    if (had > 0) this.host.changed();
  }

  receivedRoutes(): EvpnRemoteRoute[] {
    return [...this.received.values()].flatMap((table) => [...table.values()]);
  }

  receivedCount(peerIp: string): number {
    return this.received.get(peerIp)?.size ?? 0;
  }

  onUpdate(peer: EvpnPeer, update: BgpUpdateMessage): void {
    let table = this.received.get(peer.ip);
    if (table === undefined) { table = new Map(); this.received.set(peer.ip, table); }
    if (!this.heardFrom.has(peer.ip)) {
      this.heardFrom.add(peer.ip);
      this.advertised.set(peer.ip, new Map());
      this.sync();
    }
    let changed = false;
    for (const withdrawn of update.evpnUnreach?.routes ?? []) {
      if (table.delete(evpnRouteKey(withdrawn))) changed = true;
    }
    const reach = update.evpnReach;
    if (reach !== undefined && !reach.attributes.asPath.includes(this.host.localAsn())) {
      const imports = new Set(this.host.importRouteTargets());
      const imported = reach.attributes.routeTargets.some((target) => imports.has(target));
      if (imported || this.host.retainAllRouteTargets()) {
        for (const route of reach.routes) {
          table.set(evpnRouteKey(route), {
            peerIp: peer.ip, route, nextHop: reach.nextHop, routeTargets: reach.attributes.routeTargets,
            ...(reach.attributes.routerMac === undefined ? {} : { routerMac: reach.attributes.routerMac }),
            ...(reach.attributes.macMobilitySequence === undefined ? {} : { macMobilitySequence: reach.attributes.macMobilitySequence }), imported,
          });
          changed = true;
        }
      }
    }
    if (changed) this.host.changed();
  }

  sync(): void {
    const locals = this.host.localRoutes();
    for (const peer of this.host.peers()) {
      let sent = this.advertised.get(peer.ip);
      if (sent === undefined) { sent = new Map(); this.advertised.set(peer.ip, sent); }
      const ibgp = peer.remoteAsn === this.host.localAsn();
      const desired = new Map(locals.map((local) => [advertisementKey(local), local]));
      const withdrawn: BgpEvpnRoute[] = [];
      for (const [key, held] of [...sent]) {
        if (desired.has(key)) continue;
        sent.delete(key);
        withdrawn.push(held.route);
      }
      if (withdrawn.length > 0) {
        peer.send({ type: 'bgp', message: 'update', withdrawn: [], announced: [], evpnUnreach: { routes: withdrawn } });
      }
      for (const [key, local] of desired) {
        if (sent.has(key)) continue;
        sent.set(key, { key, route: local.route });
        peer.send({
          type: 'bgp', message: 'update', withdrawn: [], announced: [],
          evpnReach: {
            nextHop: peer.localIp, routes: [local.route],
            attributes: {
              origin: 'igp', asPath: ibgp ? [] : [this.host.localAsn()], ...(ibgp ? { localPref: 100 } : {}),
              routeTargets: local.routeTargets, ...(local.routerMac === undefined ? {} : { routerMac: local.routerMac }),
              ...(local.macMobilitySequence === undefined ? {} : { macMobilitySequence: local.macMobilitySequence }),
            },
          },
        });
      }
    }
  }
}
