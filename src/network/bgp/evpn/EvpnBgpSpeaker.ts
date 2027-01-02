import type { BgpPeerRelation, BgpRelayHost } from '../BGPEngine';
import { BGP_DEFAULT_LOCAL_PREF, compareBgpPaths, type BgpRankedPath } from '../bestPath';
import type { BgpEvpnReach, BgpEvpnRoute, BgpReflectionTrace, BgpUpdateMessage } from '../messages';

export interface EvpnLocalRoute {
  readonly route: BgpEvpnRoute;
  readonly routeTargets: readonly string[];
  readonly routerMac?: string;
  readonly macMobilitySequence?: number;
}

export interface EvpnPeer {
  readonly ip: string;
  readonly remoteRouterId: string;
  readonly keepsNextHop?: 'internal' | 'all';
  readonly localIp: string;
  send(update: BgpUpdateMessage): void;
}

export interface EvpnRemoteRoute extends BgpReflectionTrace {
  readonly origin: BgpEvpnReach['attributes']['origin'];
  readonly asPath: readonly number[];
  readonly localPref: number;
  readonly peerRouterId: string;
  readonly relation: BgpPeerRelation;
  readonly peerIp: string;
  readonly route: BgpEvpnRoute;
  readonly nextHop: string;
  readonly routeTargets: readonly string[];
  readonly routerMac?: string;
  readonly macMobilitySequence?: number;
  readonly imported: boolean;
}

export interface EvpnBgpHost extends BgpRelayHost {
  servesClients(): boolean;
  localAsn(): number;
  localRoutes(): readonly EvpnLocalRoute[];
  importRouteTargets(): readonly string[];
  retainAllRouteTargets(): boolean;
  rewritesTargetAsn(): boolean;
  peers(): readonly EvpnPeer[];
  changed(): void;
}

export type EvpnDeviceHost = Omit<EvpnBgpHost, 'peers' | 'servesClients' | 'localAsn' | keyof BgpRelayHost>;

interface EvpnAdvertisement { readonly route: BgpEvpnRoute; readonly reach: BgpEvpnReach }

const rankOf = (path: EvpnRemoteRoute): BgpRankedPath => ({
  ...path, weight: 0, locallyOriginated: false, med: 0, isEbgp: path.relation === 'external',
});

export function evpnRouteKey(route: BgpEvpnRoute): string {
  if (route.routeType === 2) return `2|${route.rd}|${route.ethernetTag}|${route.mac}|${route.ip ?? ''}`;
  if (route.routeType === 3) return `3|${route.rd}|${route.ethernetTag}|${route.originatorIp}`;
  return `5|${route.rd}|${route.ethernetTag}|${route.network}/${route.prefixLength}`;
}

export class EvpnBgpSpeaker {
  private readonly received = new Map<string, Map<string, EvpnRemoteRoute>>();
  private readonly advertised = new Map<string, Map<string, EvpnAdvertisement>>();
  private readonly heardFrom = new Set<string>();
  private locals: readonly EvpnLocalRoute[] = [];
  private syncing = false;
  private syncDue = false;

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
    if (had === 0) return;
    this.host.changed();
    this.propagate();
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
    if (reach !== undefined && this.host.accepts(peer.ip, reach.attributes)) {
      const routeTargets = this.targetsFrom(peer, reach);
      const imports = new Set(this.host.importRouteTargets());
      const imported = routeTargets.some((target) => imports.has(target));
      if (imported || this.host.retainAllRouteTargets() || this.host.servesClients()) {
        for (const route of reach.routes) {
          table.set(evpnRouteKey(route), {
            origin: reach.attributes.origin, asPath: reach.attributes.asPath, localPref: reach.attributes.localPref ?? BGP_DEFAULT_LOCAL_PREF, peerRouterId: peer.remoteRouterId, relation: this.host.relationOf(peer.ip),
            originatorId: reach.attributes.originatorId, clusterList: reach.attributes.clusterList, confederationPath: reach.attributes.confederationPath,
            peerIp: peer.ip, route, nextHop: reach.nextHop, routeTargets,
            ...(reach.attributes.routerMac === undefined ? {} : { routerMac: reach.attributes.routerMac }),
            ...(reach.attributes.macMobilitySequence === undefined ? {} : { macMobilitySequence: reach.attributes.macMobilitySequence }), imported,
          });
          changed = true;
        }
      }
    }
    if (!changed) return;
    this.host.changed();
    this.propagate();
  }

  sync(): void {
    this.locals = this.host.localRoutes();
    this.propagate();
  }

  private propagate(): void {
    this.syncDue = true;
    if (this.syncing) return;
    this.syncing = true;
    try {
      while (this.syncDue) {
        this.syncDue = false;
        const { locals } = this;
        const best = this.bestRemote(new Set(locals.map(({ route }) => evpnRouteKey(route))));
        for (const peer of this.host.peers()) {
          this.advertiseTo(peer, [...locals.map((local) => this.ownAdvertisement(peer, local)), ...best.flatMap((path) => this.relayed(peer, path) ?? [])]);
        }
      }
    } finally {
      this.syncing = false;
    }
  }

  private targetsFrom(peer: EvpnPeer, { routes, attributes: { routeTargets } }: BgpEvpnReach): readonly string[] {
    const rewrites = this.host.rewritesTargetAsn() && this.host.relationOf(peer.ip) === 'external' && routes.every(({ routeType }) => routeType !== 3);
    return rewrites ? routeTargets.map((target) => target.replace(/^\d+:/, `${this.host.localAsn()}:`)) : routeTargets;
  }

  private bestRemote(own: ReadonlySet<string>): readonly EvpnRemoteRoute[] {
    const best = new Map<string, EvpnRemoteRoute>();
    for (const path of this.receivedRoutes()) {
      const key = evpnRouteKey(path.route);
      const held = best.get(key);
      const ahead = held === undefined ? -1 : (held.macMobilitySequence ?? 0) - (path.macMobilitySequence ?? 0) || compareBgpPaths(rankOf(path), rankOf(held));
      if (!own.has(key) && ahead < 0) best.set(key, path);
    }
    return [...best.values()];
  }

  private ownAdvertisement(peer: EvpnPeer, { route, routeTargets, routerMac, macMobilitySequence }: EvpnLocalRoute): EvpnAdvertisement {
    return this.described(peer, peer.localIp, { route, routeTargets, routerMac, macMobilitySequence, origin: 'igp', asPath: [], localPref: BGP_DEFAULT_LOCAL_PREF }, {});
  }

  private relayed(peer: EvpnPeer, path: EvpnRemoteRoute): EvpnAdvertisement | null {
    const relation = this.host.relationOf(peer.ip);
    const reflected = relation === 'internal' && path.relation === 'internal';
    if (path.peerIp === peer.ip || (reflected && !this.host.reflects(path.peerIp, peer.ip))) return null;
    const nextHop = relation === 'external' && peer.keepsNextHop !== 'all' && (peer.keepsNextHop === undefined || path.relation === 'external') ? peer.localIp : path.nextHop;
    return this.described(peer, nextHop, path, reflected ? { originatorId: path.originatorId ?? path.peerRouterId, clusterList: [this.host.clusterId(), ...path.clusterList ?? []] } : {});
  }

  private described(
    peer: EvpnPeer, nextHop: string, path: EvpnLocalRoute & Pick<EvpnRemoteRoute, 'origin' | 'asPath' | 'confederationPath' | 'localPref'>, trace: Pick<BgpReflectionTrace, 'originatorId' | 'clusterList'>,
  ): EvpnAdvertisement {
    const { route, routeTargets, routerMac, macMobilitySequence, origin, localPref } = path;
    return {
      route,
      reach: {
        nextHop, routes: [route],
        attributes: {
          origin, ...this.host.pathTowards(peer.ip, path), ...(this.host.relationOf(peer.ip) === 'external' ? {} : { localPref }), routeTargets, ...trace,
          ...(routerMac === undefined ? {} : { routerMac }), ...(macMobilitySequence === undefined ? {} : { macMobilitySequence }),
        },
      },
    };
  }

  private advertiseTo(peer: EvpnPeer, wanted: readonly EvpnAdvertisement[]): void {
    let sent = this.advertised.get(peer.ip);
    if (sent === undefined) { sent = new Map(); this.advertised.set(peer.ip, sent); }
    const desired = new Map(wanted.map((each) => [JSON.stringify(each.reach), each]));
    const withdrawn: BgpEvpnRoute[] = [];
    for (const [serial, held] of [...sent]) {
      if (desired.has(serial)) continue;
      sent.delete(serial);
      withdrawn.push(held.route);
    }
    if (withdrawn.length > 0) peer.send({ type: 'bgp', message: 'update', withdrawn: [], announced: [], evpnUnreach: { routes: withdrawn } });
    for (const [serial, each] of desired) {
      if (sent.has(serial)) continue;
      sent.set(serial, each);
      peer.send({ type: 'bgp', message: 'update', withdrawn: [], announced: [], evpnReach: each.reach });
    }
  }
}
