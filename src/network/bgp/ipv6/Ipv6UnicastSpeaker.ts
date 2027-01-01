import { compareIpv6Text } from '@/network/core/Ipv6Arithmetic';
import { IPv6Address } from '@/network/core/types';
import { BGP_DEFAULT_LOCAL_PREF, BGP_WEIGHT_LOCAL, compareBgpPaths, type BgpBestPathPolicy } from '../bestPath';
import type { BgpAnnounceable, BgpNeighborCfg, BgpPathRow, BgpPeerRelation, BgpRouteDecision } from '../BGPEngine';
import { withCommunities, type BgpOrigin } from '../attributes';
import type { BgpNlri, BgpPathAttributes, BgpUpdateMessage } from '../messages';
import { describeAggregate, hidesComponent, type BgpIpv6Aggregate } from '../aggregation';

export interface Ipv6UnicastOrigin extends BgpNlri {
  readonly origin: BgpOrigin;
  readonly decision?: BgpRouteDecision;
}

export interface Ipv6UnicastPeer {
  readonly ip: string;
  readonly relation: BgpPeerRelation;
  readonly remoteRouterId: string;
  readonly localIp: string;
  readonly linkLocalIp?: string;
  readonly iface: string;
  readonly settings: BgpNeighborCfg;
  readonly send: (update: BgpUpdateMessage) => void;
}

export interface Ipv6UnicastHost {
  readonly localRouterId: () => string;
  readonly localAsn: () => number;
  readonly aggregates: () => readonly BgpIpv6Aggregate[];
  readonly bestPathPolicy: () => BgpBestPathPolicy | undefined;
  readonly peers: () => readonly Ipv6UnicastPeer[];
  readonly originated: () => readonly Ipv6UnicastOrigin[];
  readonly accepts: (peerIp: string, attributes: BgpPathAttributes) => boolean;
  readonly withheld: (peerIp: string, best: readonly Ipv6Path[], every: () => readonly Ipv6Path[]) => (path: Ipv6Path) => boolean;
  readonly mayAdvertise: (peerIp: string) => boolean;
  readonly advertised: (peerIp: string) => void;
  readonly outgoing: (peerIp: string, path: BgpAnnounceable, localIp: string) => BgpPathAttributes | null;
  readonly injectedDefault: (peerIp: string, localIp: string) => BgpPathAttributes | null;
  readonly incoming: (peerIp: string, path: Ipv6Path) => Ipv6Path | null;
  readonly routesChanged: (routes: readonly Ipv6LearnedPath[]) => void;
}

export interface Ipv6Path extends BgpAnnounceable {
  readonly weight: number;
  readonly localPrefSet: boolean;
  readonly medIsSet: boolean;
  readonly receivedRank: number;
  readonly linkLocalNextHop?: string;
  readonly iface: string;
}

export type Ipv6LearnedPath = Pick<Ipv6Path, 'network' | 'prefixLength' | 'nextHop' | 'linkLocalNextHop' | 'iface' | 'source' | 'med'>;

const UNSPECIFIED = '::';
const LOCAL_ROUTER = '0.0.0.0';

const keyOf = ({ network, prefixLength }: BgpNlri): string => `${network}/${prefixLength}`;
const identityOf = (path: Ipv6Path): string => `${keyOf(path)}|${path.source}|${path.peerIp}`;

function canonical({ network, prefixLength }: BgpNlri): BgpNlri {
  return { network: new IPv6Address(network).getNetworkPrefix(prefixLength).toString(), prefixLength };
}

const covers = (aggregate: BgpNlri, path: BgpNlri): boolean => path.prefixLength > aggregate.prefixLength
  && new IPv6Address(path.network).getNetworkPrefix(aggregate.prefixLength).toString() === aggregate.network;

export class Ipv6UnicastSpeaker {
  private readonly received = new Map<string, Map<string, Ipv6Path>>();
  private readonly advertised = new Map<string, Map<string, { readonly nlri: BgpNlri; readonly serial: string }>>();
  private syncing = false;
  private syncDue = false;
  private version = 0;
  private shown = '';
  private rank = 0;

  constructor(private readonly host: Ipv6UnicastHost) {}

  peerUp(peerIp: string): void {
    this.received.set(peerIp, new Map());
    this.advertised.set(peerIp, new Map());
    this.sync();
  }

  peerDown(peerIp: string): void {
    this.advertised.delete(peerIp);
    if (this.received.delete(peerIp)) this.sync();
  }

  tableVersion(): number { return this.version; }

  receivedCount(peerIp: string): number { return this.received.get(peerIp)?.size ?? 0; }

  announcedTo(peerIp: string): readonly BgpNlri[] { return [...this.advertised.get(peerIp)?.values() ?? []].map(({ nlri }) => nlri); }

  onUpdate(peer: Ipv6UnicastPeer, { ipv6Reach, ipv6Unreach }: BgpUpdateMessage): void {
    const table = this.received.get(peer.ip);
    if (table === undefined) return;
    for (const withdrawn of ipv6Unreach?.nlri ?? []) table.delete(keyOf(canonical(withdrawn)));
    if (ipv6Reach === undefined || !this.host.accepts(peer.ip, ipv6Reach.attributes)) return;
    const { attributes } = ipv6Reach;
    for (const announced of ipv6Reach.nlri) {
      const nlri = canonical(announced);
      const accepted = this.host.incoming(peer.ip, {
        ...nlri, origin: attributes.origin, asPath: attributes.asPath, communities: attributes.communities ?? [],
        med: attributes.med ?? 0, medIsSet: attributes.med !== undefined, localPref: attributes.localPref ?? BGP_DEFAULT_LOCAL_PREF, localPrefSet: false,
        weight: peer.settings.weight ?? 0, source: peer.relation === 'external' ? 'ebgp' : 'ibgp', relation: peer.relation, confederationPath: attributes.confederationPath, peerIp: peer.ip, peerRouterId: peer.remoteRouterId,
        nextHop: attributes.nextHop, linkLocalNextHop: ipv6Reach.linkLocalNextHop, iface: peer.iface, receivedRank: ++this.rank,
        asSet: attributes.asSet, atomicAggregate: attributes.atomicAggregate, aggregator: attributes.aggregator,
        originatorId: attributes.originatorId, clusterList: attributes.clusterList,
      });
      if (accepted === null) table.delete(keyOf(nlri));
      else table.set(keyOf(nlri), accepted);
    }
  }

  resendTo(peerIp: string): void {
    this.advertised.get(peerIp)?.forEach((sent, key, table) => { table.set(key, { ...sent, serial: '' }); });
    this.sync();
  }

  sync(): void {
    this.syncDue = true;
    if (this.syncing) return;
    this.syncing = true;
    try {
      while (this.syncDue) {
        this.syncDue = false;
        const best = this.bestPaths();
        for (const peer of this.host.peers()) this.advertiseTo(peer, best);
        this.publish(best);
      }
    } finally {
      this.syncing = false;
    }
  }

  private publish(best: readonly Ipv6Path[]): void {
    const learned = best.filter((path) => path.source !== 'originated');
    const serial = JSON.stringify(best);
    if (serial === this.shown) return;
    this.shown = serial;
    this.version++;
    this.host.routesChanged(learned);
  }

  private originated(): Ipv6Path[] {
    return this.host.originated().map((announced) => this.localPath(announced));
  }

  private localPath({ decision, origin, ...announced }: Ipv6UnicastOrigin): Ipv6Path {
    return {
      ...canonical(announced), origin: decision?.origin ?? origin, asPath: decision?.asPathEdit?.asns ?? [], communities: decision?.communities ?? [], med: decision?.med ?? 0,
      medIsSet: decision?.med !== undefined, localPref: decision?.localPref ?? BGP_DEFAULT_LOCAL_PREF, localPrefSet: decision?.localPref !== undefined,
      weight: decision?.weight ?? BGP_WEIGHT_LOCAL, source: 'originated', peerIp: LOCAL_ROUTER, peerRouterId: this.host.localRouterId(), nextHop: null, iface: '', receivedRank: 0,
    };
  }

  private everyPath(): Ipv6Path[] {
    const paths = [...this.originated(), ...[...this.received.values()].flatMap((table) => [...table.values()])];
    return this.host.aggregates().length === 0 ? paths : [...paths, ...this.aggregatePaths(this.bestOf(paths))];
  }

  private aggregatePaths(best: readonly Ipv6Path[]): Ipv6Path[] {
    return this.host.aggregates().flatMap((aggregate) => {
      const components = best.filter((path) => covers(aggregate, path));
      if (components.length === 0) return [];
      const { origin, communities, ...described } = describeAggregate(aggregate, components);
      const path = this.localPath({ network: aggregate.network, prefixLength: aggregate.prefixLength, origin, decision: aggregate.attributes });
      return [{ ...path, ...described, communities: withCommunities(communities, aggregate.attributes ?? {}), aggregator: { asn: this.host.localAsn(), routerId: this.host.localRouterId() } }];
    });
  }

  private isSuppressed(path: Ipv6Path): boolean { return this.host.aggregates().some((aggregate) => covers(aggregate, path) && hidesComponent(aggregate, path)); }

  private bestPaths(): readonly Ipv6Path[] { return this.bestOf(this.everyPath()); }

  private bestOf(paths: readonly Ipv6Path[]): readonly Ipv6Path[] {
    const best = new Map<string, Ipv6Path>();
    const policy = this.host.bestPathPolicy();
    const candidate = (path: Ipv6Path) => ({ ...path, locallyOriginated: path.source === 'originated', isEbgp: path.source === 'ebgp' });
    for (const path of paths) {
      const held = best.get(keyOf(path));
      if (held === undefined || compareBgpPaths(candidate(path), candidate(held), policy) < 0) best.set(keyOf(path), path);
    }
    return [...best.values()];
  }

  private advertiseTo(peer: Ipv6UnicastPeer, best: readonly Ipv6Path[]): void {
    const sent = this.advertised.get(peer.ip);
    if (sent === undefined || !this.host.mayAdvertise(peer.ip)) return;
    const withheld = this.host.withheld(peer.ip, best, () => this.everyPath());
    const send = (update: BgpUpdateMessage): void => {
      peer.send(update);
      this.host.advertised(peer.ip);
    };
    const wanted = new Map<string, { readonly nlri: BgpNlri; readonly attributes: BgpPathAttributes }>();
    for (const path of best) {
      if (this.isSuppressed(path) || withheld(path)) continue;
      const attributes = this.host.outgoing(peer.ip, path, peer.localIp);
      if (attributes !== null) wanted.set(keyOf(path), { nlri: { network: path.network, prefixLength: path.prefixLength }, attributes });
    }
    const injected = this.host.injectedDefault(peer.ip, peer.localIp);
    if (injected !== null) wanted.set(`${UNSPECIFIED}/0`, { nlri: { network: UNSPECIFIED, prefixLength: 0 }, attributes: injected });

    const withdrawn = [...sent].filter(([key]) => !wanted.has(key));
    for (const [key] of withdrawn) sent.delete(key);
    if (withdrawn.length > 0) send({ type: 'bgp', message: 'update', withdrawn: [], announced: [], ipv6Unreach: { nlri: withdrawn.map(([, { nlri }]) => nlri) } });
    for (const [key, { nlri, attributes }] of wanted) {
      const serial = JSON.stringify(attributes);
      if (sent.get(key)?.serial === serial) continue;
      sent.set(key, { nlri, serial });
      const linkLocalNextHop = attributes.nextHop === peer.localIp ? peer.linkLocalIp : undefined;
      send({ type: 'bgp', message: 'update', withdrawn: [], announced: [], ipv6Reach: { linkLocalNextHop, nlri: [nlri], attributes } });
    }
  }

  pathTable(): readonly BgpPathRow[] {
    const best = new Set(this.bestPaths().map(identityOf));
    return this.everyPath().map((path) => this.row(path, best.has(identityOf(path))))
      .sort((left, right) => compareIpv6Text(left.network, right.network) || left.prefixLength - right.prefixLength || Number(right.best) - Number(left.best));
  }

  private row(path: Ipv6Path, best: boolean): BgpPathRow {
    return {
      network: path.network, prefixLength: path.prefixLength, nextHop: path.nextHop ?? UNSPECIFIED, med: path.source === 'originated' && !path.medIsSet ? undefined : path.med,
      localPref: path.localPref, localPrefSet: path.localPrefSet, weight: path.weight, asPath: path.asPath, origin: path.origin, communities: path.communities, source: path.source,
      peerIp: path.peerIp, peerRouterId: path.peerRouterId, best, valid: true, suppressed: this.isSuppressed(path), asSet: path.asSet ?? [], atomicAggregate: path.atomicAggregate === true, aggregator: path.aggregator,
      confederationPath: path.confederationPath, relation: path.relation, originatorId: path.originatorId, clusterList: path.clusterList,
    };
  }
}
