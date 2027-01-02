/**
 * BGPEngine — a real BGP-4 speaker on the shared routing foundation.
 *
 * Peerings are genuine TCP/179 sessions over the cable (see BgpSession):
 * the engine never reads a neighbour's engine object. A session reaches
 * Established only after a real OPEN/KEEPALIVE handshake with a reciprocally
 * configured peer carrying the right AS; routes are learned exclusively
 * from the UPDATE messages that arrive on Established sessions (Adj-RIB-In),
 * re-advertised to other peers as UPDATEs (Adj-RIB-Out) with eBGP AS_PATH
 * prepending and iBGP split-horizon, and arbitrated per prefix by the full
 * RFC 4271 §9.1.1 best-path comparison (bestPath.ts).
 *
 * The transport is injected as a {@link BgpWire} seam by the device
 * integration (RouterDynamicRouting): `connect()` opens an outbound
 * TCP/179 session, and inbound connections are handed in via
 * {@link BGPEngine.acceptInbound}. No object registry, no peer-engine reads.
 */
import { IPAddress, SubnetMask } from '../core/types';
import { ipToUint32, tryIpToUint32, prefixLengthToMaskUint32 } from '../core/ip';
import {
  AbstractRoutingProtocolEngine,
} from '../routing/AbstractRoutingProtocolEngine';
import type {
  NeighborFsmState, RibRoute, RoutingPeer,
} from '../routing/types';
import {
  compareBgpPaths, BGP_DEFAULT_LOCAL_PREF, BGP_WEIGHT_LOCAL,
  type BgpBestPathPolicy, type BgpPathCandidate, type BgpOrigin,
} from './bestPath';
import {
  BgpSession, type BgpFsmState, type BgpMessageCounts,
} from './BgpSession';
import {
  BGP_DEFAULT_CONNECT_RETRY_SEC, BGP_ERROR, BGP_OPEN_ERROR, CEASE_SUBCODE, NO_BGP_ERROR,
  type BgpAggregator, type BgpErrorCode, type BgpUpdateMessage, type BgpNlri, type BgpPathAttributes, BgpReflectionTrace,
} from './messages';
import { TimerSet } from '@/events/TimerSet';
import { VpnV4Speaker, type VpnPeer, type VpnV4DeviceHost } from './vpn/VpnV4Speaker';
import { AFI_IPV4, AFI_IPV6, SAFI_UNICAST, SAFI_MPLS_VPN, AFI_L2VPN, SAFI_VPLS, SAFI_EVPN, type BgpAddressFamily } from './messages';
import { EvpnBgpSpeaker, type EvpnPeer, type EvpnDeviceHost } from './evpn/EvpnBgpSpeaker';
import { Ipv6UnicastSpeaker, type Ipv6UnicastHost, type Ipv6UnicastPeer } from './ipv6/Ipv6UnicastSpeaker';
import { VplsBgpSpeaker, type VplsPeer, type VplsBgpHost } from './vpls/VplsBgpSpeaker';
import { withAsPath, withCommunities } from './attributes';
import { electRouterId } from '../routing/RouterIdElection';
import { describeAggregate, hidesComponent, type BgpAggregate, type BgpIpv6Aggregate } from './aggregation';
import { withheldBy, type BgpConditionalAdvertisement, type BgpConnectionMode, type BgpLocalAs } from './neighborOptions';

export interface BgpNetworkStmt { network: string; mask: string; importCheck?: boolean; decide?: () => BgpRouteDecision | null }
export interface BgpRouteDecision {
  communities?: readonly string[];
  communityAdditive?: boolean;
  asPathEdit?: { readonly action: 'prepend' | 'replace'; readonly asns: readonly number[] };
  localPref?: number;
  weight?: number;
  med?: number;
  origin?: BgpOrigin;
  nextHop?: string;
  nextHopIsPeer?: boolean;
}

export type BgpPathTest = (network: string, prefixLength: number, asPath: readonly number[], communities: readonly string[]) => boolean;

export interface BgpPrefixLimit {
  readonly maximum: number;
  readonly warningOnly: boolean;
  readonly restartMin?: number;
}

function decidedAttributes(held: Pick<BgpRibEntry, 'localPref' | 'weight' | 'med' | 'medIsSet' | 'origin' | 'communities'> & { readonly asPath: readonly number[] }, decision: BgpRouteDecision) {
  return {
    localPref: decision.localPref ?? held.localPref, localPrefSet: decision.localPref !== undefined, weight: decision.weight ?? held.weight, med: decision.med ?? held.med,
    medIsSet: decision.med !== undefined || held.medIsSet === true, origin: decision.origin ?? held.origin, asPath: withAsPath(held.asPath, decision),
    communities: withCommunities(held.communities, decision),
  };
}

const decidedNextHop = (decision: BgpRouteDecision, peerAddress: string): string | undefined => (decision.nextHopIsPeer === true ? peerAddress : decision.nextHop);

const describedPath = (entry: BgpRibEntry): BgpAnnounceable => ({ ...entry, network: String(entry.network), prefixLength: entry.mask.toCIDR(), nextHop: entry.nextHop === null ? null : String(entry.nextHop) });

const LOWEST_ROUTER_ID = '0.0.0.0';

export interface BgpNeighborCfg {
  ip: string;
  remoteAs?: number;
  activated: boolean;
  /** Cisco `neighbor <ip> weight <n>` — local preference knob. */
  weight?: number;
  shutdown?: boolean;
  fallsOverWithBfd?: boolean;
  inboundPolicy?: (network: string, prefixLength: number, asPath: readonly number[], communities: readonly string[]) => BgpRouteDecision | null;
  outboundPolicy?: (network: string, prefixLength: number, asPath: readonly number[], communities: readonly string[]) => BgpRouteDecision | null;
  updateSource?: string;
  password?: string;
  mayBeOffLink?: boolean;
  nextHopSelf?: boolean;
  reflectsNextHopSelf?: boolean;
  nextHopUnchanged?: 'internal' | 'all';
  sendsCommunities?: boolean;
  prefixLimit?: BgpPrefixLimit;
  originatesDefault?: () => BgpRouteDecision | null;
  hidesPrivateAs?: 'removed' | 'replaced';
  holdTimeSec?: number;
  keepaliveSec?: number;
  minHoldTimeSec?: number;
  keepsReceived?: boolean;
  vpnv4?: boolean;
  vpls?: boolean;
  evpn?: boolean;
  ipv6Only?: boolean;
  conditional?: BgpConditionalAdvertisement;
  advertisementIntervalSec?: number;
  localAs?: BgpLocalAs;
  connectionMode?: BgpConnectionMode;
  gracefulRestart?: boolean;
  ownAsAllowed?: number;
  unsuppresses?: BgpPathTest;
  securityHops?: number;
  hopLimit?: number;
  reflectorClient?: boolean;
}
export interface BgpGracefulRestart {
  readonly restartTimeSec: number;
  readonly stalePathTimeSec: number;
  readonly endOnTimerOnly: boolean;
}
export interface BgpDampening {
  readonly suppressLimit: number;
  readonly reuseLimit: number;
  readonly reachabilityHalfLifeMin: number;
  readonly unreachabilityHalfLifeMin: number;
  readonly maxSuppressMin: number;
}
export const BGP_GRACEFUL_RESTART_DEFAULTS: BgpGracefulRestart = Object.freeze({ restartTimeSec: 120, stalePathTimeSec: 360, endOnTimerOnly: false });
const DUAL_AS_RETRY_MS = 1000;
const DAMPING_WITHDRAWAL_PENALTY = 1000;
const DAMPING_ATTRIBUTE_CHANGE_PENALTY = 500;
const MS_PER_MINUTE = 60_000;

interface FlapState {
  penalty: number;
  at: number;
  reachable: boolean;
  suppressed: boolean;
  timer: symbol | null;
}

export const BGP_REDISTRIBUTED_SOURCES = ['connected', 'static', 'rip', 'ospf', 'eigrp'] as const;

export interface BgpRedistribution {
  source: typeof BGP_REDISTRIBUTED_SOURCES[number];
  med?: number;
  includesDefault?: boolean;
  accepts?: (network: string, prefixLength: number) => boolean;
  decisionOf?: (network: string, mask: string) => BgpRouteDecision;
}

export interface BGPConfig {
  dampening?: BgpDampening;
  gracefulRestart?: BgpGracefulRestart;
  asn: number;
  routerId?: string;
  networks: BgpNetworkStmt[];
  neighbors: Map<string, BgpNeighborCfg>;
  redistribute: BgpRedistribution[];
  /** `bgp default local-preference <n>` (RFC 4271 LOCAL_PREF seed). */
  defaultLocalPref: number;
  fastExternalFallover?: boolean;
  aggregates?: readonly BgpAggregate[];
  ipv6Aggregates?: readonly BgpIpv6Aggregate[];
  bestPath?: BgpBestPathPolicy;
  enforcesFirstAs?: boolean;
  longestAsPath?: number;
  nextHopReachable?: (nextHop: string) => boolean;
  clusterId?: string;
  isolatesClients?: boolean;
  confederation?: BgpConfederation;
}

export type BgpReceivedPath = Pick<BgpPathAttributes, 'asPath' | 'asSet' | 'originatorId' | 'clusterList' | 'confederationPath'>;

export interface BgpRelayHost {
  accepts(peerIp: string, attributes: BgpReceivedPath): boolean;
  relationOf(peerIp: string): BgpPeerRelation;
  pathTowards(peerIp: string, held: Pick<BgpReceivedPath, 'asPath' | 'confederationPath'>): Pick<BgpReceivedPath, 'asPath' | 'confederationPath'>;
  reflects(fromPeer: string, toPeer: string): boolean;
  clusterId(): string;
}

export interface BgpConfederation {
  readonly identifier: number;
  readonly members: readonly number[];
}

export type BgpPeerRelation = 'internal' | 'confederation' | 'external';

/**
 * A live TCP/179 link to a neighbour, provided by the device transport.
 * The engine wraps `transport` in a {@link BgpSession} and uses `localIp`
 * as the next hop it advertises (next-hop-self) and `localIface` for the
 * RIB route it installs from this peer's UPDATEs.
 */
export interface BgpPeerLink {
  readonly neighborIp: string;
  readonly localIp: string;
  readonly localIface: string;
  readonly linkLocalIp?: string;
  readonly transport: import('./BgpSession').BgpTransport;
}

/** Transport seam injected by the device (DIP) — real cabled TCP only. */
export interface BgpWire {
  /** Open a TCP/179 session to a configured neighbour, or null if it is
   *  not a reachable cabled BGP peer (state stays Idle). */
  connect(neighborIp: string): BgpPeerLink | null;
  authenticate?(neighborIp: string, secret: string | undefined): void;
  shape?(neighborIp: string): void;
}

const EBGP_AD = 20;
const IBGP_AD = 200;

export interface BgpAnnounceable extends BgpNlri {
  readonly origin: BgpOrigin;
  readonly asPath: readonly number[];
  readonly med: number;
  readonly localPref: number;
  readonly communities: readonly string[];
  readonly nextHop: string | null;
  readonly source: 'originated' | 'ebgp' | 'ibgp';
  readonly peerIp: string;
  readonly asSet?: readonly number[];
  readonly atomicAggregate?: true;
  readonly aggregator?: BgpAggregator;
  readonly peerRouterId: string;
  readonly originatorId?: string;
  readonly clusterList?: readonly string[];
  readonly confederationPath?: readonly number[];
  readonly relation?: BgpPeerRelation;
}

interface BgpRibEntry {
  network: IPAddress;
  mask: SubnetMask;
  asPath: number[];
  communities: readonly string[];
  source: 'originated' | 'ebgp' | 'ibgp';
  nextHop: IPAddress | null;
  iface: string;
  weight: number;
  localPref: number;
  localPrefSet?: boolean;
  origin: BgpOrigin;
  med: number;
  medIsSet?: boolean;
  receivedRank?: number;
  asSet?: readonly number[];
  atomicAggregate?: true;
  aggregator?: BgpAggregator;
  originatorId?: string;
  clusterList?: readonly string[];
  confederationPath?: readonly number[];
  relation?: BgpPeerRelation;
  peerRouterId: string;
  peerIp: string;
}

export interface BgpPathRow {
  readonly network: string;
  readonly prefixLength: number;
  readonly nextHop: string;
  readonly med?: number;
  readonly localPref: number;
  readonly localPrefSet: boolean;
  readonly weight: number;
  readonly asPath: readonly number[];
  readonly origin: BgpOrigin;
  readonly communities: readonly string[];
  readonly source: 'originated' | 'ebgp' | 'ibgp';
  readonly peerIp: string;
  readonly peerRouterId: string;
  readonly best: boolean;
  readonly valid: boolean;
  readonly suppressed: boolean;
  readonly asSet: readonly number[];
  readonly atomicAggregate: boolean;
  readonly originatorId?: string;
  readonly clusterList?: readonly string[];
  readonly fromClient?: boolean;
  readonly confederationPath?: readonly number[];
  readonly relation?: BgpPeerRelation;
  readonly aggregator?: BgpAggregator;
}

export interface BgpTableActivity {
  readonly prefixesAdded: number;
  readonly prefixesRemoved: number;
  readonly pathsAdded: number;
  readonly pathsRemoved: number;
}

function replaceHeld(held: Set<string>, listed: readonly string[]): { readonly added: number; readonly removed: number } {
  const present = new Set(listed);
  const added = [...present].filter((key) => !held.has(key));
  const removed = [...held].filter((key) => !present.has(key));
  for (const key of removed) held.delete(key);
  for (const key of added) held.add(key);
  return { added: added.length, removed: removed.length };
}

const MAX_PROPAGATION_ROUNDS = 64;
const DEFAULT_PREFIX = '0.0.0.0/0.0.0.0';
const FIRST_PRIVATE_AS = 64512;
const LAST_PRIVATE_AS = 65535;

function pathIdentity(entry: BgpRibEntry): string {
  return `${entry.network}/${entry.mask}|${entry.source}|${entry.peerIp}`;
}

function pathRow(entry: BgpRibEntry, best: boolean, standing: { readonly valid: boolean; readonly suppressed: boolean; readonly fromClient: boolean }): BgpPathRow {
  return Object.freeze({
    network: entry.network.toString(), prefixLength: entry.mask.toCIDR(), nextHop: entry.nextHop?.toString() ?? '0.0.0.0',
    med: entry.medIsSet !== true ? undefined : entry.med, localPref: entry.localPref, localPrefSet: entry.localPrefSet === true, weight: entry.weight, asPath: [...entry.asPath],
    origin: entry.origin, communities: [...entry.communities], source: entry.source, peerIp: entry.peerIp, peerRouterId: entry.peerRouterId, best,
    ...standing, asSet: entry.asSet ?? [], atomicAggregate: entry.atomicAggregate === true, aggregator: entry.aggregator, originatorId: entry.originatorId, clusterList: entry.clusterList, confederationPath: entry.confederationPath, relation: entry.relation,
  });
}

/** RFC 4271 §8.2.2 — the FSM's retry clock and counter, per neighbour. */
interface StalePaths {
  readonly routes: Map<string, BgpRibEntry>;
  timer: symbol;
}

interface ConnectRetryState {
  timer: symbol | null;
  counter: number;
}

const NO_BGP_MESSAGES: BgpMessageCounts = Object.freeze({
  received: 0, sent: 0, notificationsReceived: 0, notificationsSent: 0,
});

/** Per-neighbour session state owned by the engine. */
interface PeerSession {
  link: BgpPeerLink;
  session: BgpSession;
  /** Routes learned from this peer (Adj-RIB-In), keyed by `network/mask`. */
  adjRibIn: Map<string, BgpRibEntry>;
  received: Map<string, BgpRibEntry>;
  /** Last Adj-RIB-Out we sent this peer (prefix → NLRI + serialised attrs). */
  adjRibOut: Map<string, { nlri: BgpNlri; serial: string; attrs: BgpPathAttributes }>;
  /** True while we have at least attempted a TCP session this peer. */
  attempted: boolean;
  /** Table version carried by the last UPDATE we sent this peer. */
  tableVersionSent: number;
}

export interface BgpTableCounts {
  readonly version: number;
  readonly asPathEntries: number;
  readonly communityEntries: number;
}

export class BGPEngine extends AbstractRoutingProtocolEngine<BGPConfig> {
  readonly protocol = 'bgp';

  private wire: BgpWire | null = null;
  private tableVersion = 0;
  private lastTableSerial = '';
  /** Device hook: routes learned/withdrawn outside a local converge (an
   *  UPDATE arrives on a peer's converge) must still reach the Router RIB. */
  private onRibChange: (() => void) | null = null;
  private readonly peers = new Map<string, PeerSession>();
  /** Neighbours we have reached over TCP (link existed) but did not
   *  finish peering with — they read Active rather than Idle. */
  private readonly attempted = new Set<string>();
  private readonly lastErrors = new Map<string, BgpErrorCode>();
  private readonly stalePaths = new Map<string, StalePaths>();
  private readonly flaps = new Map<string, FlapState>();
  private readonly peerRestartSec = new Map<string, number>();
  /** Re-entrancy guard for the synchronous triggered-update cascade. */
  private propagating = false;
  private propagationDue = false;
  /** True while {@link refreshFromCache} runs: recompute, never dial. */
  private cacheOnly = false;
  private vpn: VpnV4Speaker | null = null;
  private vplsSpeaker: VplsBgpSpeaker | null = null;
  private evpnSpeaker: EvpnBgpSpeaker | null = null;
  private ipv6Speaker: Ipv6UnicastSpeaker | null = null;

  // ── ConnectRetryTimer (RFC 4271 §8.2.2) ────────────────────────────
  private readonly timers = new TimerSet(() => this.getScheduler());
  /** Per-neighbour ConnectRetryTimer + ConnectRetryCounter (§8.2.2). */
  private readonly connectRetry = new Map<string, ConnectRetryState>();
  private connectRetrySec = BGP_DEFAULT_CONNECT_RETRY_SEC;

  /** `neighbor <ip> timers connect-retry <sec>` — the FSM's retry clock. */
  setConnectRetrySec(sec: number): void {
    if (Number.isFinite(sec) && sec > 0) this.connectRetrySec = sec;
  }
  getConnectRetrySec(): number { return this.connectRetrySec; }

  /**
   * ConnectRetryCounter (§8.2.2): how many transport attempts have failed
   * since this peer last came up. `show ip bgp neighbors` reports it, and
   * it is the honest measure of a peering that is not happening.
   */
  getConnectRetryCounter(ip: string): number {
    return this.connectRetry.get(ip)?.counter ?? 0;
  }

  /** True while this neighbour is waiting out its ConnectRetryTimer. */
  isConnectRetryPending(ip: string): boolean {
    return this.connectRetry.get(ip)?.timer !== null
      && this.connectRetry.get(ip)?.timer !== undefined;
  }

  protected defaultConfig(): BGPConfig {
    return {
      asn: 0, networks: [], neighbors: new Map(), redistribute: [],
      defaultLocalPref: BGP_DEFAULT_LOCAL_PREF,
    };
  }

  get asn(): number { return this.config.asn; }
  hasNeighbor(ip: string): BgpNeighborCfg | undefined {
    return this.config.neighbors.get(ip);
  }

  setVpnHost(host: VpnV4DeviceHost): void {
    this.vpn = new VpnV4Speaker({
      ...host,
      localAsn: () => this.config.asn,
      vpnPeers: () => this.vpnPeers(),
      ...this.relaying(),
    });
  }

  private relaying(): BgpRelayHost {
    return {
      accepts: (ip, attributes) => this.acceptsPath(ip, attributes),
      relationOf: (ip) => this.relationOf(ip),
      pathTowards: (ip, held) => (this.relationOf(ip) === 'external'
        ? { asPath: [...this.ownAsPath(ip), ...held.asPath] } : { asPath: held.asPath, ...this.confederationPathTo(this.relationOf(ip), held.confederationPath) }),
      reflects: (from, to) => this.reflects(from, to),
      clusterId: () => this.clusterId(),
    };
  }

  vpnSpeaker(): VpnV4Speaker | null { return this.vpn; }

  setVplsHost(host: Omit<VplsBgpHost, 'peers' | 'localAsn'>): void {
    this.vplsSpeaker = new VplsBgpSpeaker({
      ...host,
      localAsn: () => this.config.asn,
      peers: () => this.vplsPeers(),
    });
  }

  vplsBgpSpeaker(): VplsBgpSpeaker | null { return this.vplsSpeaker; }

  setEvpnHost(host: EvpnDeviceHost): void {
    this.evpnSpeaker = new EvpnBgpSpeaker({
      ...host,
      localAsn: () => this.config.asn,
      peers: () => this.evpnPeers(),
      ...this.relaying(),
      servesClients: () => [...this.config.neighbors.values()].some(({ reflectorClient, evpn }) => reflectorClient === true && evpn === true),
    });
  }

  evpnBgpSpeaker(): EvpnBgpSpeaker | null { return this.evpnSpeaker; }

  setIpv6Host(host: Pick<Ipv6UnicastHost, 'originated' | 'routesChanged'>): void {
    this.ipv6Speaker = new Ipv6UnicastSpeaker({
      ...host,
      localRouterId: () => this.routerId(),
      bestPathPolicy: () => this.config.bestPath,
      localAsn: () => this.config.asn,
      aggregates: () => this.config.ipv6Aggregates ?? [],
      peers: () => [...this.peers.keys()].flatMap((ip) => this.ipv6PeerOf(ip) ?? []),
      accepts: (ip, attributes) => this.acceptsPath(ip, attributes),
      outgoing: (ip, path, localIp) => this.outgoing(ip, path, localIp),
      injectedDefault: (ip, localIp) => this.injectedDefault(ip, localIp),
      withheld: (ip, best, every) => withheldBy(this.config.neighbors.get(ip)?.conditional, () => best, every),
      mayAdvertise: (ip) => this.mayAdvertise(ip),
      advertised: (ip) => { this.lastAdvertisedAt.set(ip, this.getScheduler().now()); },
      incoming: (ip, received) => {
        const path = { ...received, asPath: this.receivedAsPath(ip, received.asPath) };
        const decision = this.config.neighbors.get(ip)?.inboundPolicy?.(path.network, path.prefixLength, path.asPath, path.communities);
        if (decision === null || decision === undefined) return decision === null ? null : path;
        const nextHop = decidedNextHop(decision, ip);
        return { ...path, ...decidedAttributes(path, decision), ...(nextHop === undefined ? {} : { nextHop, linkLocalNextHop: undefined }) };
      },
    });
  }

  ipv6UnicastSpeaker(): Ipv6UnicastSpeaker | null { return this.ipv6Speaker; }

  private ipv6PeerOf(ip: string): Ipv6UnicastPeer | null {
    const ps = this.peers.get(ip);
    const settings = this.config.neighbors.get(ip);
    if (!ps || !ps.session.isEstablished() || settings?.ipv6Only !== true || !ps.session.negotiatedFamily(AFI_IPV6, SAFI_UNICAST)) return null;
    return {
      ip, settings, relation: this.relationOf(ip), remoteRouterId: ps.session.remoteRouterId ?? LOWEST_ROUTER_ID,
      localIp: ps.link.localIp, linkLocalIp: ps.link.linkLocalIp, iface: ps.link.localIface, send: (update) => ps.session.sendUpdate(update),
    };
  }

  private evpnPeerOf(ip: string): EvpnPeer | null {
    const ps = this.peers.get(ip);
    if (!ps || !ps.session.isEstablished() || !this.config.neighbors.get(ip)?.evpn) return null;
    if (!ps.session.negotiatedFamily(AFI_L2VPN, SAFI_EVPN)) return null;
    return {
      ip, remoteRouterId: ps.session.remoteRouterId ?? ip, localIp: ps.link.localIp, keepsNextHop: this.config.neighbors.get(ip)?.nextHopUnchanged,
      send: (update) => ps.session.sendUpdate(update),
    };
  }

  private evpnPeers(): EvpnPeer[] {
    return [...this.peers.keys()].flatMap(ip => { const peer = this.evpnPeerOf(ip); return peer ? [peer] : []; });
  }

  private vplsPeerOf(ip: string): VplsPeer | null {
    const ps = this.peers.get(ip);
    if (!ps || !ps.session.isEstablished() || !this.config.neighbors.get(ip)?.vpls) return null;
    if (!ps.session.negotiatedFamily(AFI_L2VPN, SAFI_VPLS)) return null;
    return {
      ip, remoteAsn: ps.session.remoteAsn ?? 0, localIp: ps.link.localIp,
      send: (update) => ps.session.sendUpdate(update),
    };
  }

  private vplsPeers(): VplsPeer[] {
    return [...this.peers.keys()].flatMap(ip => { const peer = this.vplsPeerOf(ip); return peer ? [peer] : []; });
  }

  private vpnPeerOf(ip: string): VpnPeer | null {
    const ps = this.peers.get(ip);
    if (!ps || !ps.session.isEstablished() || !this.config.neighbors.get(ip)?.vpnv4) return null;
    if (!ps.session.negotiatedFamily(AFI_IPV4, SAFI_MPLS_VPN)) return null;
    return {
      ip, remoteAsn: ps.session.remoteAsn ?? 0, remoteRouterId: ps.session.remoteRouterId ?? ip,
      localIp: ps.link.localIp, send: (update) => ps.session.sendUpdate(update),
    };
  }

  private vpnPeers(): VpnPeer[] {
    return [...this.peers.keys()].flatMap(ip => { const peer = this.vpnPeerOf(ip); return peer ? [peer] : []; });
  }

  /** Inject the TCP/179 transport seam (device integration). */
  setWire(wire: BgpWire): void { this.wire = wire; }

  /** Notify the device when the Adj-RIB-In changes so it can reflect the
   *  new BGP routes into the Router RIB (push updates outside converge). */
  setOnRibChange(cb: () => void): void { this.onRibChange = cb; }

  getRouterId(): string {
    if (this.config.routerId) return this.config.routerId;
    return electRouterId(this.deviceCtx.connectedNetworks().map((c) => ({
      iface: c.iface, ip: String(c.localIp),
    }))) ?? '0.0.0.0';
  }

  private routerId(): string {
    return this.getRouterId();
  }

  originatedPrefixes(): Array<{ network: IPAddress; mask: SubnetMask; origin: BgpOrigin; med?: number; decision?: BgpRouteDecision }> {
    const conn = this.deviceCtx.connectedNetworks();
    const out: ReturnType<BGPEngine['originatedPrefixes']> = [];
    const held = [...conn, ...(this.deviceCtx.ribRoutes?.() ?? []).filter(route => route.type !== 'bgp')];
    const isHeld = (statement: BgpNetworkStmt): boolean => held.some(route =>
      String(route.network) === statement.network && String(route.mask) === statement.mask);
    for (const s of this.config.networks) {
      if (s.importCheck === false || isHeld(s)) {
        const decision = s.decide === undefined ? undefined : s.decide();
        if (decision === null) continue;
        out.push({ network: new IPAddress(s.network), mask: new SubnetMask(s.mask), origin: decision?.origin ?? 'igp', med: decision?.med, decision });
      }
    }
    for (const redistribution of this.config.redistribute) {
      const candidates = redistribution.source === 'connected'
        ? conn.map((c) => ({ network: c.network, mask: c.mask }))
        : (this.deviceCtx.ribRoutes?.() ?? []).filter((route) => route.type === redistribution.source || (redistribution.includesDefault === true && redistribution.source === 'static' && route.type === 'default'));
      for (const candidate of candidates) {
        const length = candidate.mask.toCIDR();
        if (redistribution.accepts?.(String(candidate.network), length) === false) continue;
        const decision = redistribution.decisionOf?.(String(candidate.network), String(candidate.mask));
        out.push({
          network: new IPAddress(String(candidate.network)), mask: new SubnetMask(String(candidate.mask)), origin: decision?.origin ?? 'incomplete',
          med: decision === undefined ? redistribution.med : decision.med, decision,
        });
      }
    }
    return out;
  }

  // ── lifecycle ──────────────────────────────────────────────────────
  override disable(ceaseSubcode: number = CEASE_SUBCODE.PEER_DECONFIGURED): void {
    for (const [ip, ps] of this.peers) this.closeAndAnnounce(ip, ps, ceaseSubcode);
    this.peers.clear();
    this.shutdownTimers();
    this.stalePaths.clear();
    this.flaps.clear();
    this.attempted.clear();
    super.disable();
  }

  /**
   * Hard clear (RFC 4271 §8.1.2): close the session so the peering falls
   * back to Idle and the ConnectRetryTimer dials again. Returns the peers
   * actually torn down, so a caller can tell "no such peering" from "one
   * was reset".
   */
  private readonly unreachablePeers = new Set<string>();

  private stands(ip: string): boolean {
    return this.config.neighbors.get(ip)?.shutdown === true || this.unreachablePeers.has(ip) || this.overLimit.has(ip);
  }

  private readonly overLimit = new Map<string, symbol | null>();

  isOverPrefixLimit(ip: string): boolean { return this.overLimit.has(ip); }

  private forgiveLimit(ip: string): void {
    this.timers.clear(this.overLimit.get(ip) ?? null);
    this.overLimit.delete(ip);
    this.clearConnectRetry(ip);
  }

  private enforcePrefixLimit(ip: string, ps: PeerSession): boolean {
    const limit = this.config.neighbors.get(ip)?.prefixLimit;
    if (limit === undefined || limit.warningOnly || this.prefixesReceivedFrom(ip) <= limit.maximum) return false;
    this.overLimit.set(ip, limit.restartMin === undefined ? null : this.timers.setTimeout(() => {
      this.forgiveLimit(ip);
      this.converge();
    }, limit.restartMin * MS_PER_MINUTE));
    ps.session.close(CEASE_SUBCODE.MAXIMUM_PREFIXES_REACHED);
    this.clearConnectRetry(ip);
    return true;
  }

  requestRefresh(matches: (ip: string, cfg: BgpNeighborCfg) => boolean): void {
    for (const ps of this.matching(matches)) ps.session.requestRefresh({ afi: this.ipv6PeerOf(ps.link.neighborIp) === null ? AFI_IPV4 : AFI_IPV6, safi: SAFI_UNICAST });
  }

  resendRoutes(matches: (ip: string, cfg: BgpNeighborCfg) => boolean): void {
    for (const ps of this.matching(matches)) this.resendTo(ps);
  }

  private matching(matches: (ip: string, cfg: BgpNeighborCfg) => boolean): PeerSession[] {
    return [...this.peers].flatMap(([ip, ps]) => {
      const cfg = this.config.neighbors.get(ip);
      return cfg !== undefined && matches(ip, cfg) ? [ps] : [];
    });
  }

  private resendTo(ps: PeerSession): void {
    this.lastAdvertisedAt.delete(ps.link.neighborIp);
    if (this.ipv6PeerOf(ps.link.neighborIp) !== null) { this.ipv6Speaker?.resendTo(ps.link.neighborIp); return; }
    for (const [key, sent] of ps.adjRibOut) ps.adjRibOut.set(key, { ...sent, serial: '' });
    this.advertiseTo(ps.link.neighborIp);
  }

  forwardingLost(ip: string, lost: boolean): void {
    if (lost === this.unreachablePeers.has(ip)) return;
    if (lost) {
      this.unreachablePeers.add(ip);
      this.losePeers((peer) => peer === ip);
    } else this.unreachablePeers.delete(ip);
  }

  peersWatchedByBfd(): readonly string[] {
    return [...this.config.neighbors].filter(([, cfg]) => cfg.fallsOverWithBfd === true && cfg.shutdown !== true).map(([ip]) => ip);
  }

  resetPeers(matches: (ip: string, cfg: BgpNeighborCfg) => boolean): readonly string[] {
    const reset: string[] = [];
    for (const ip of [...this.overLimit.keys()]) {
      const cfg = this.config.neighbors.get(ip);
      if (cfg === undefined || !matches(ip, cfg)) continue;
      this.forgiveLimit(ip);
      reset.push(ip);
    }
    for (const [ip, ps] of [...this.peers]) {
      const cfg = this.config.neighbors.get(ip);
      if (!cfg || !matches(ip, cfg)) continue;
      ps.session.close(CEASE_SUBCODE.ADMINISTRATIVE_RESET);
      this.peers.delete(ip);
      reset.push(ip);
    }
    if (reset.length > 0) this.converge();
    return reset;
  }

  /**
   * A capability change (an address family activated on a live peering)
   * restarts the session at once: the OPEN must carry the new capability, and
   * the operator did not ask for a retry delay, unlike a transport failure.
   */
  renegotiatePeers(matches: (ip: string, cfg: BgpNeighborCfg) => boolean): readonly string[] {
    const renegotiated: string[] = [];
    for (const [ip, ps] of [...this.peers]) {
      const cfg = this.config.neighbors.get(ip);
      if (!cfg || !matches(ip, cfg)) continue;
      ps.session.close(CEASE_SUBCODE.ADMINISTRATIVE_RESET);
      this.peers.delete(ip);
      this.clearConnectRetry(ip);
      renegotiated.push(ip);
    }
    if (renegotiated.length > 0) this.converge();
    return renegotiated;
  }

  /**
   * Release every ConnectRetryTimer. The device calls it when the router
   * is powered off: a retry clock outliving its chassis would go on
   * dialling from a machine that is not there.
   */
  shutdownTimers(): void {
    this.timers.clearAll();
    this.advertisementsDue.clear();
    this.connectRetry.clear();
  }

  /**
   * Accept an inbound TCP/179 connection (the device listener calls this).
   * Only a configured neighbour is peered with; an unknown source is
   * refused so the initiator never reaches Established (true RFC behaviour:
   * no matching `neighbor` statement ⇒ no peering).
   */
  acceptInbound(link: BgpPeerLink): void {
    if (!this.isEnabled() || !this.config.neighbors.has(link.neighborIp)
      || this.stands(link.neighborIp) || this.config.neighbors.get(link.neighborIp)?.connectionMode === 'active') {
      link.transport.close();
      return;
    }
    const existing = this.peers.get(link.neighborIp);
    if (existing) {
      // Connection collision (RFC 4271 §6.8): keep an already-Established
      // peering and refuse the new one; otherwise drop the stale/in-progress
      // outbound and accept this inbound so peering can complete.
      if (existing.session.isEstablished()) { link.transport.close(); return; }
      existing.session.close(CEASE_SUBCODE.CONNECTION_COLLISION_RESOLUTION);
      this.peers.delete(link.neighborIp);
    }
    this.startSession(link, false);
  }

  // ── session management ─────────────────────────────────────────────
  private manageSessions(): void {
    for (const [ip, ps] of [...this.peers]) if (ps.session.isEstablished()) this.enforcePrefixLimit(ip, ps);
    // Drop sessions for neighbours no longer configured.
    for (const [ip, ps] of [...this.peers]) {
      if (!this.config.neighbors.has(ip)) {
        this.closeAndAnnounce(ip, ps, CEASE_SUBCODE.PEER_DECONFIGURED);
        this.peers.delete(ip);
        this.clearConnectRetry(ip);
        this.attempted.delete(ip);
      }
    }
    // Forget the retry state of neighbours that were removed outright.
    for (const ip of [...this.connectRetry.keys()]) {
      if (!this.config.neighbors.has(ip)) this.clearConnectRetry(ip);
    }
    for (const [ip, cfg] of this.config.neighbors) {
      if (cfg.shutdown !== true) continue;
      const ps = this.peers.get(ip);
      if (ps) {
        this.closeAndAnnounce(ip, ps, CEASE_SUBCODE.ADMINISTRATIVE_SHUTDOWN);
        this.peers.delete(ip);
      }
      this.clearConnectRetry(ip);
    }
    for (const ip of this.config.neighbors.keys()) {
      if (this.peers.has(ip) || this.stands(ip) || this.config.neighbors.get(ip)?.connectionMode === 'passive') continue;
      // RFC 4271 §8.2.2: while the ConnectRetryTimer runs, the FSM sits in
      // Active and does NOT re-dial — the timer is what paces attempts.
      // Dialling here on every convergence was the whole problem: with
      // convergence running on every show and every link event, an
      // unreachable neighbour was re-dialled without limit.
      if (this.isConnectRetryPending(ip)) continue;
      this.tryConnect(ip);
    }
  }

  /**
   * One transport attempt (§8.2.2 "initiate a TCP connection"). Success
   * clears the retry clock; failure — no route to the peer, or a peer
   * that refuses to complete the OPEN exchange — starts it, and nothing
   * else will try again until it fires.
   */
  private tryConnect(ip: string): boolean {
    if (!this.isEnabled() || !this.config.neighbors.has(ip)
      || this.stands(ip) || this.config.neighbors.get(ip)?.connectionMode === 'passive') return false;
    const link = this.wire?.connect(ip) ?? null;
    if (!link) {
      // Not a reachable cabled peer: the FSM never leaves Idle, but it
      // still owes the peer a retry.
      this.armConnectRetry(ip);
      return false;
    }
    this.attempted.add(ip);        // TCP reached; peering may still fail
    this.startSession(link, true);
    if (this.peers.get(ip)?.session.isEstablished()) {
      this.clearConnectRetry(ip);  // §8.2.2: cleared once the peering is up
      return true;
    }
    // The handshake ran and did not establish. `onPeerClosed` may already
    // have armed the timer on the way out — don't count the failure twice.
    if (!this.isConnectRetryPending(ip)) this.armConnectRetry(ip);
    return false;
  }

  neighborTransportChanged(ip: string): void {
    this.wire?.shape?.(ip);
    this.wire?.authenticate?.(ip, this.config.neighbors.get(ip)?.password);
    const ps = this.peers.get(ip);
    if (ps) {
      this.closeAndAnnounce(ip, ps, CEASE_SUBCODE.OTHER_CONFIGURATION_CHANGE);
      this.peers.delete(ip);
    }
    this.clearConnectRetry(ip);
  }

  private armConnectRetry(ip: string): void {
    const st = this.connectRetry.get(ip) ?? { timer: null, counter: 0 };
    this.timers.clear(st.timer);
    st.counter += 1;
    st.timer = this.timers.setTimeout(() => {
      st.timer = null;
      // ConnectRetryTimer_Expires (§8.2.2): try the transport again.
      if (this.tryConnect(ip)) {
        this.propagate();
        this.onRibChange?.();
      }
    }, this.connectRetrySec * 1000);
    this.connectRetry.set(ip, st);
  }

  private clearConnectRetry(ip: string): void {
    const st = this.connectRetry.get(ip);
    if (!st) return;
    this.timers.clear(st.timer);
    this.connectRetry.delete(ip);
  }

  private startSession(link: BgpPeerLink, initiator: boolean): void {
    const ip = link.neighborIp;
    const cfg = this.config.neighbors.get(ip);
    const ps: PeerSession = {
      link,
      adjRibIn: new Map(),
      received: new Map(),
      tableVersionSent: 0,
      adjRibOut: new Map(),
      attempted: true,
      session: new BgpSession(link.transport, {
        localAsn: this.presentedAsn(ip),
        localRouterId: this.routerId(),
        expectedPeerAsn: cfg?.remoteAs,
        holdTimeSec: cfg?.holdTimeSec,
        keepaliveSec: cfg?.keepaliveSec,
        minHoldTimeSec: cfg?.minHoldTimeSec,
        routeRefresh: true,
        ...(this.gracefulRestartOf(ip) ? { gracefulRestartSec: this.gracefulRestartOf(ip)!.restartTimeSec } : {}),
        ...(cfg?.vpnv4 || cfg?.vpls || cfg?.evpn || cfg?.ipv6Only ? { capabilities: this.capabilitiesFor(cfg) } : {}),
      }, {
        onEstablished: () => this.onEstablished(ip),
        onUpdate: (u) => this.onUpdate(ip, u),
        onRefresh: ({ afi, safi }) => { if ((afi === AFI_IPV4 || afi === AFI_IPV6) && safi === SAFI_UNICAST) this.resendTo(ps); },
        onClose: () => this.onPeerClosed(ip),
        onNotification: (error) => {
          this.lastErrors.set(ip, error);
          if (error.code === BGP_ERROR.OPEN_MESSAGE && error.subcode === BGP_OPEN_ERROR.BAD_PEER_AS && ps.session.messageCounts().notificationsReceived > 0) this.presentOtherAs(ip);
        },
      }),
    };
    this.peers.set(ip, ps);
    if (initiator) ps.session.tcpEstablished();
  }

  private capabilitiesFor(cfg: BgpNeighborCfg): BgpAddressFamily[] {
    return [
      ...(cfg.vpnv4 ? [{ afi: AFI_IPV4, safi: SAFI_MPLS_VPN }] : []),
      ...(cfg.vpls ? [{ afi: AFI_L2VPN, safi: SAFI_VPLS }] : []),
      ...(cfg.evpn ? [{ afi: AFI_L2VPN, safi: SAFI_EVPN }] : []),
      ...(cfg.ipv6Only ? [{ afi: AFI_IPV6, safi: SAFI_UNICAST }] : []),
    ];
  }

  private onEstablished(ip: string): void {
    // §8.2.2: the ConnectRetryTimer is cleared once the peering is up —
    // and this is the one place that covers both directions, since an
    // inbound connection establishes a peering we never dialled.
    this.clearConnectRetry(ip);
    this.historyOf(ip).established += 1;
    const session = this.peers.get(ip)?.session;
    const peerRestart = session?.remoteGracefulRestartSec ?? null;
    if (peerRestart === null) this.peerRestartSec.delete(ip); else this.peerRestartSec.set(ip, peerRestart);
    this.awaitEndOfRib(ip);
    this.advertiseTo(ip);
    if (this.gracefulRestartOf(ip) && peerRestart !== null) {
      session?.sendUpdate({ type: 'bgp', message: 'update', withdrawn: [], announced: [] });
    }
    if (this.vpnPeerOf(ip)) this.vpn?.peerUp(ip);
    if (this.vplsPeerOf(ip)) this.vplsSpeaker?.peerUp(ip);
    if (this.evpnPeerOf(ip)) this.evpnSpeaker?.peerUp(ip);
    if (this.ipv6PeerOf(ip)) this.ipv6Speaker?.peerUp(ip);
    this.followSessionStates();
  }

  private traceUpdate(topic: 'bgp.update.sent' | 'bgp.update.received', ip: string, update: BgpUpdateMessage): void {
    const prefix = (n: BgpNlri): string => `${n.network}/${n.prefixLength}`;
    this.bus?.publish({
      topic,
      payload: {
        deviceId: this.deviceId, neighborIp: ip,
        announced: update.announced.map(prefix), withdrawn: update.withdrawn.map(prefix),
        origin: update.attributes?.origin ?? null, asPath: update.attributes?.asPath ?? [],
        nextHop: update.attributes?.nextHop ?? null,
        med: update.attributes?.med ?? null, localPref: update.attributes?.localPref ?? null,
      },
    });
  }

  private flapKey(ip: string, key: string): string { return `${ip}|${key}`; }

  private halfLifeMs(state: FlapState, damping: BgpDampening): number {
    return (state.reachable ? damping.reachabilityHalfLifeMin : damping.unreachabilityHalfLifeMin) * MS_PER_MINUTE;
  }

  private decayed(state: FlapState, damping: BgpDampening, now: number): number {
    return state.penalty * 0.5 ** ((now - state.at) / this.halfLifeMs(state, damping));
  }

  private recordFlap(ip: string, key: string, increment: number, reachable: boolean): void {
    const damping = this.config.dampening;
    const neighbour = this.config.neighbors.get(ip);
    if (!damping || neighbour?.remoteAs === undefined || this.relationOf(ip) !== 'external') return;

    const now = this.getScheduler().now();
    const id = this.flapKey(ip, key);
    const state = this.flaps.get(id) ?? { penalty: 0, at: now, reachable, suppressed: false, timer: null };
    const ceiling = damping.reuseLimit * 2 ** (damping.maxSuppressMin / damping.reachabilityHalfLifeMin);
    state.penalty = Math.min(this.decayed(state, damping, now) + increment, ceiling);
    state.at = now;
    state.reachable = reachable;
    if (state.penalty > damping.suppressLimit) state.suppressed = true;
    this.flaps.set(id, state);
    if (state.suppressed) this.armReuse(id, state, damping);
  }

  private armReuse(id: string, state: FlapState, damping: BgpDampening): void {
    if (state.timer !== null) this.timers.clear(state.timer);
    const wait = this.halfLifeMs(state, damping) * Math.log2(Math.max(state.penalty / damping.reuseLimit, 1));
    state.timer = this.timers.setTimeout(() => { this.releaseIfReusable(id); }, Math.max(wait, 1));
  }

  private releaseIfReusable(id: string): void {
    const state = this.flaps.get(id);
    const damping = this.config.dampening;
    if (!state || !damping) return;
    state.timer = null;
    const now = this.getScheduler().now();
    state.penalty = this.decayed(state, damping, now);
    state.at = now;
    if (state.penalty > damping.reuseLimit) { this.armReuse(id, state, damping); return; }
    state.suppressed = false;
    this.propagate();
    this.onRibChange?.();
  }

  private isDampened(entry: BgpRibEntry): boolean {
    return this.flaps.get(this.flapKey(entry.peerIp, `${entry.network}/${entry.mask}`))?.suppressed === true;
  }

  private sameAttributes(a: BgpRibEntry, b: BgpRibEntry): boolean {
    return a.asPath.join(' ') === b.asPath.join(' ') && String(a.nextHop) === String(b.nextHop)
      && a.med === b.med && a.localPref === b.localPref && a.communities.join(' ') === b.communities.join(' ');
  }

  private awaitEndOfRib(ip: string): void {
    const stale = this.stalePaths.get(ip);
    const graceful = this.gracefulRestartOf(ip);
    if (!stale || !graceful) return;
    this.timers.clear(stale.timer);
    stale.timer = this.timers.setTimeout(() => { this.purgeStale(ip); }, graceful.stalePathTimeSec * 1000);
  }

  private purgeStale(ip: string): void {
    const stale = this.stalePaths.get(ip);
    if (!stale) return;
    this.timers.clear(stale.timer);
    this.stalePaths.delete(ip);
    this.propagate();
    this.onRibChange?.();
  }

  private retainAsStale(ip: string, ps: PeerSession): void {
    const graceful = this.gracefulRestartOf(ip);
    const restart = this.peerRestartSec.get(ip);
    if (!graceful || restart === undefined || ps.adjRibIn.size === 0) return;
    if (ps.session.messageCounts().notificationsReceived > 0) return;
    const held = this.stalePaths.get(ip);
    if (held) this.timers.clear(held.timer);
    const routes = held?.routes ?? new Map<string, BgpRibEntry>();
    for (const [key, entry] of ps.adjRibIn) routes.set(key, entry);
    this.stalePaths.set(ip, {
      routes,
      timer: this.timers.setTimeout(() => { this.purgeStale(ip); }, restart * 1000),
    });
  }

  private onUpdate(ip: string, update: BgpUpdateMessage): void {
    const ps = this.peers.get(ip);
    if (!ps) return;
    const stale = this.stalePaths.get(ip);
    if (stale) {
      for (const w of update.withdrawn) stale.routes.delete(`${w.network}/${this.maskOf(w)}`);
      for (const n of update.announced) stale.routes.delete(`${n.network}/${this.maskOf(n)}`);
      const endOfRib = update.withdrawn.length === 0 && update.announced.length === 0
        && update.attributes === undefined && update.mpReach === undefined;
      if (endOfRib && this.gracefulRestartOf(ip)?.endOnTimerOnly !== true) this.purgeStale(ip);
    }
    this.traceUpdate('bgp.update.received', ip, update);
    if (update.vplsReach || update.vplsUnreach) {
      const vplsPeer = this.vplsPeerOf(ip);
      if (vplsPeer) this.vplsSpeaker?.onUpdate(vplsPeer, update);
    }
    if (update.evpnReach || update.evpnUnreach) {
      const evpnPeer = this.evpnPeerOf(ip);
      if (evpnPeer) this.evpnSpeaker?.onUpdate(evpnPeer, update);
    }
    if (update.mpReach || update.mpUnreach) {
      const vpnPeer = this.vpnPeerOf(ip);
      if (vpnPeer) this.vpn?.onUpdate(vpnPeer, update);
    }
    for (const w of update.withdrawn) {
      const withdrawnKey = `${w.network}/${this.maskOf(w)}`;
      if (ps.adjRibIn.has(withdrawnKey)) this.recordFlap(ip, withdrawnKey, DAMPING_WITHDRAWAL_PENALTY, false);
      ps.adjRibIn.delete(withdrawnKey);
      ps.received.delete(withdrawnKey);
    }
    if (update.announced.length > 0 && update.attributes) {
      // §6.3 loop prevention: never accept a path that already lists us.
      if (this.acceptsPath(ip, update.attributes)) {
        const inbound = this.config.neighbors.get(ip)?.inboundPolicy;
        for (const nlri of update.announced) {
          const entry = this.toRibEntry(ps, nlri, update.attributes);
          const key = `${entry.network}/${entry.mask}`;
          if (this.config.neighbors.get(ip)?.keepsReceived === true) ps.received.set(key, entry);
          const decision = inbound === undefined ? {} : inbound(nlri.network, nlri.prefixLength, entry.asPath, update.attributes.communities ?? []);
          if (decision === null) { ps.adjRibIn.delete(key); continue; }
          const previous = ps.adjRibIn.get(key);
          if (previous !== undefined && !this.sameAttributes(previous, entry)) {
            this.recordFlap(ip, key, DAMPING_ATTRIBUTE_CHANGE_PENALTY, true);
          } else if (previous === undefined && this.flaps.has(this.flapKey(ip, key))) {
            this.recordFlap(ip, key, 0, true);
          }
          const nextHop = decidedNextHop(decision, ip);
          ps.adjRibIn.set(key, {
            ...entry,
            ...decidedAttributes(entry, decision),
            nextHop: nextHop === undefined ? entry.nextHop : new IPAddress(nextHop),
          });
        }
      }
    }
    const ipv6Peer = update.ipv6Reach || update.ipv6Unreach ? this.ipv6PeerOf(ip) : null;
    if (ipv6Peer) this.ipv6Speaker?.onUpdate(ipv6Peer, update);
    if (this.enforcePrefixLimit(ip, ps)) return;
    if (ipv6Peer) this.ipv6Speaker?.sync();
    this.propagate();
    this.onRibChange?.();
  }

  private returnsHere({ originatorId, clusterList }: BgpReflectionTrace): boolean { return originatorId === this.routerId() || clusterList?.includes(this.clusterId()) === true; }

  private clusterId(): string { return this.config.clusterId ?? this.routerId(); }

  private acceptsPath(ip: string, { asPath, asSet, originatorId, clusterList, confederationPath = [] }: BgpReceivedPath): boolean {
    const { confederation } = this.config;
    const relation = this.relationOf(ip);
    if (confederationPath.includes(this.config.asn) || (relation === 'external' && confederationPath.length > 0) || (relation === 'confederation' && confederationPath.length === 0)) return false;
    if (this.returnsHere({ originatorId, clusterList })) return false;
    const { asn, enforcesFirstAs, longestAsPath } = this.config;
    const presented = this.presentedAsn(ip);
    const allowed = this.config.neighbors.get(ip)?.ownAsAllowed ?? 0;
    if ([confederation?.identifier ?? asn, presented].some((own) => asPath.filter((each) => each === own).length > allowed || asSet?.includes(own) === true)) return false;
    if (longestAsPath !== undefined && asPath.length > longestAsPath) return false;
    const remoteAs = this.peers.get(ip)?.session.remoteAsn ?? asn;
    return enforcesFirstAs !== true || relation !== 'external' || asPath[0] === remoteAs;
  }

  private readonly history = new Map<string, { established: number; dropped: number; resetAt?: number }>();

  private historyOf(ip: string): { established: number; dropped: number; resetAt?: number } {
    const held = this.history.get(ip) ?? { established: 0, dropped: 0 };
    this.history.set(ip, held);
    return held;
  }

  connectionHistory(ip: string): { readonly established: number; readonly dropped: number; readonly sinceResetMs?: number } {
    const { established, dropped, resetAt } = this.historyOf(ip);
    return { established, dropped, ...(resetAt === undefined ? {} : { sinceResetMs: this.getScheduler().now() - resetAt }) };
  }

  secondsInState(ip: string): number | null {
    const peer = this.neighbors.view().find(({ id }) => id === ip);
    if (peer?.isUp === true) return peer.uptimeSec;
    const since = this.connectionHistory(ip).sinceResetMs;
    return since === undefined ? null : Math.floor(since / 1000);
  }

  sessionSilences(ip: string): { readonly readMs: number; readonly writeMs: number } | null { return this.peers.get(ip)?.session.silences() ?? null; }

  private onPeerClosed(ip: string): void {
    const ps = this.peers.get(ip);
    if (!ps) return;
    const history = this.historyOf(ip);
    if (history.established > history.dropped) {
      history.dropped += 1;
      history.resetAt = this.getScheduler().now();
    }
    this.retainAsStale(ip, ps);
    if (!this.stalePaths.has(ip)) {
      for (const key of ps.adjRibIn.keys()) this.recordFlap(ip, key, DAMPING_WITHDRAWAL_PENALTY, false);
    }
    ps.adjRibIn.clear();
    ps.adjRibOut.clear();
    this.peers.delete(ip);
    this.lastAdvertisedAt.delete(ip);
    this.vpn?.peerDown(ip);
    this.vplsSpeaker?.peerDown(ip);
    this.evpnSpeaker?.peerDown(ip);
    this.ipv6Speaker?.peerDown(ip);
    // A peering that goes down restarts the ConnectRetryTimer (§8.2.2):
    // the FSM falls back to Active and waits out the clock rather than
    // re-dialling at whatever rate the rest of the system converges.
    if (this.config.neighbors.has(ip) && this.isEnabled()) {
      this.armConnectRetry(ip);
    }
    this.propagate();
    this.followSessionStates();
    this.onRibChange?.();
  }

  private maskOf(nlri: BgpNlri): SubnetMask {
    return SubnetMask.fromCIDR(nlri.prefixLength);
  }

  private toRibEntry(
    ps: PeerSession, nlri: BgpNlri, attrs: BgpPathAttributes,
  ): BgpRibEntry {
    const relation = this.relationOf(ps.link.neighborIp);
    const isEbgp = relation === 'external';
    const cfg = this.config.neighbors.get(ps.link.neighborIp);
    return {
      network: new IPAddress(nlri.network),
      mask: this.maskOf(nlri),
      asPath: this.receivedAsPath(ps.link.neighborIp, attrs.asPath),
      communities: attrs.communities ?? [],
      source: isEbgp ? 'ebgp' : 'ibgp',
      nextHop: new IPAddress(attrs.nextHop),
      iface: ps.link.localIface,
      weight: cfg?.weight ?? 0,
      // LOCAL_PREF only travels inside the AS (§5.1.5); eBGP paths take the
      // local default.
      localPref: isEbgp
        ? this.config.defaultLocalPref
        : (attrs.localPref ?? this.config.defaultLocalPref),
      origin: attrs.origin,
      med: attrs.med ?? 0,
      medIsSet: attrs.med !== undefined,
      receivedRank: ++this.updatesReceived,
      asSet: attrs.asSet, atomicAggregate: attrs.atomicAggregate, aggregator: attrs.aggregator,
      originatorId: attrs.originatorId, clusterList: attrs.clusterList, confederationPath: attrs.confederationPath, relation,
      peerRouterId: ps.session.remoteRouterId ?? ps.link.neighborIp,
      peerIp: ps.link.neighborIp,
    };
  }

  private updatesReceived = 0;

  prefixesReceivedFrom(peerIp: string): number {
    return (this.peers.get(peerIp)?.adjRibIn.size ?? 0) + (this.ipv6Speaker?.receivedCount(peerIp) ?? 0);
  }

  messageCountsFor(peerIp: string): BgpMessageCounts {
    return this.peers.get(peerIp)?.session.messageCounts() ?? NO_BGP_MESSAGES;
  }

  peerLastError(peerIp: string): BgpErrorCode {
    return this.lastErrors.get(peerIp) ?? NO_BGP_ERROR;
  }

  remoteRouterIdOf(peerIp: string): string {
    return this.peers.get(peerIp)?.session.remoteRouterId ?? '';
  }

  // ── route computation (Loc-RIB) ────────────────────────────────────
  /**
   * The Loc-RIB: the single best path per prefix over our originated
   * prefixes plus every Adj-RIB-In, arbitrated by compareBgpPaths.
   */
  bgpTableCounts(): BgpTableCounts {
    const table = this.refreshTableVersion();
    const paths = new Set<string>();
    const communities = new Set<string>();
    for (const entry of table) {
      paths.add(entry.asPath.join(' '));
      for (const value of entry.communities) communities.add(value);
    }
    return {
      version: this.tableVersion,
      asPathEntries: paths.size,
      communityEntries: communities.size,
    };
  }

  advertisedTo(peerIp: string): Array<{ nlri: BgpNlri; attrs: BgpPathAttributes }> {
    return [...(this.peers.get(peerIp)?.adjRibOut.values() ?? [])].map(({ nlri, attrs }) => ({ nlri, attrs }));
  }

  prefixesAnnouncedTo(peerIp: string): number {
    return (this.peers.get(peerIp)?.adjRibOut.size ?? 0) + (this.ipv6Speaker?.announcedTo(peerIp).length ?? 0);
  }

  prefixesSelectedFrom(peerIp: string): number {
    return this.refreshTableVersion().filter(entry => entry.peerIp === peerIp).length;
  }

  tableVersionSentTo(peerIp: string): number {
    return this.peers.get(peerIp)?.tableVersionSent ?? 0;
  }

  private readonly heldPrefixes = new Set<string>();
  private readonly heldPaths = new Set<string>();
  private readonly activity = { prefixesAdded: 0, prefixesRemoved: 0, pathsAdded: 0, pathsRemoved: 0 };

  tableActivity(): Readonly<BgpTableActivity> {
    this.countActivity(this.refreshTableVersion());
    return this.activity;
  }

  private countActivity(table: readonly BgpRibEntry[]): void {
    const prefixes = replaceHeld(this.heldPrefixes, table.map((entry) => `${entry.network}/${entry.mask}`));
    const paths = replaceHeld(this.heldPaths, this.everyPath().map(pathIdentity));
    this.activity.prefixesAdded += prefixes.added;
    this.activity.prefixesRemoved += prefixes.removed;
    this.activity.pathsAdded += paths.added;
    this.activity.pathsRemoved += paths.removed;
  }

  private refreshTableVersion(): BgpRibEntry[] {
    const table = this.computeLocRib();
    const serial = table
      .map(e => `${e.network}/${e.mask}|${e.asPath.join(' ')}|${e.nextHop ?? ''}|${e.confederationPath?.join(' ') ?? ''}`)
      .sort()
      .join(';');
    if (serial !== this.lastTableSerial) {
      this.lastTableSerial = serial;
      this.tableVersion += 1;
      this.countActivity(table);
    }
    return table;
  }

  private localEntry(network: IPAddress, mask: SubnetMask, origin: BgpOrigin, med: number | undefined, decision: BgpRouteDecision = {}): BgpRibEntry {
    return {
      network, mask, asPath: withAsPath([], decision), communities: withCommunities([], decision),
      source: 'originated', nextHop: null, iface: '',
      weight: decision.weight ?? BGP_WEIGHT_LOCAL, localPref: decision.localPref ?? this.config.defaultLocalPref,
      origin, med: med ?? 0, medIsSet: med !== undefined,
      peerRouterId: this.routerId(), peerIp: '0.0.0.0',
    };
  }

  private everyPath(): BgpRibEntry[] {
    const paths = this.componentPaths();
    return (this.config.aggregates ?? []).length === 0 ? paths : [...paths, ...this.aggregatePaths(this.bestOf(paths))];
  }

  private isComponentOf(aggregate: BgpAggregate, entry: BgpRibEntry): boolean {
    const mask = new SubnetMask(aggregate.mask);
    return entry.mask.toCIDR() > mask.toCIDR() && entry.network.isInSameSubnet(new IPAddress(aggregate.network), mask);
  }

  private aggregatePaths(best: readonly BgpRibEntry[]): BgpRibEntry[] {
    return (this.config.aggregates ?? []).flatMap((aggregate) => {
      const components = best.filter((entry) => this.isComponentOf(aggregate, entry));
      if (components.length === 0) return [];
      const decision = aggregate.attributes ?? {};
      const { origin, communities, ...described } = describeAggregate(aggregate, components.map(describedPath));
      const entry = this.localEntry(new IPAddress(aggregate.network), new SubnetMask(aggregate.mask), origin, decision.med, decision);
      return [{ ...entry, ...described, communities: withCommunities(communities, decision), aggregator: { asn: this.config.asn, routerId: this.routerId() } }];
    });
  }

  private isSuppressed(entry: BgpRibEntry): boolean {
    return (this.config.aggregates ?? []).some((aggregate) => this.isComponentOf(aggregate, entry) && hidesComponent(aggregate, describedPath(entry)));
  }

  private reachability(): BGPConfig['nextHopReachable'] { return this.config.nextHopReachable ?? this.deviceCtx.nextHopReachable; }

  private heldReachability = '';

  nextHopsMoved(): void {
    const reaches = this.reachability();
    if (!this.isEnabled() || reaches === undefined) return;
    const hops = new Set([...this.peers.values()].flatMap(({ adjRibIn }) => [...adjRibIn.values()].map(({ nextHop }) => String(nextHop))));
    const standing = [...[...hops].sort().map((hop) => `${hop}=${reaches(hop)}`), ...this.originatedPrefixes().map(({ network, mask }) => `${network}/${mask}`)].join(' ');
    if (standing === this.heldReachability) return;
    this.heldReachability = standing;
    this.propagate();
    this.onRibChange?.();
  }

  private isValid(entry: BgpRibEntry): boolean {
    return entry.nextHop === null || this.reachability()?.(String(entry.nextHop)) !== false;
  }

  private standingOf(entry: BgpRibEntry): { readonly valid: boolean; readonly suppressed: boolean; readonly fromClient: boolean } {
    return { valid: this.isValid(entry), suppressed: this.isSuppressed(entry), fromClient: entry.relation === 'internal' && this.isClient(entry.peerIp) };
  }

  private componentPaths(): BgpRibEntry[] {
    const originated = this.originatedPrefixes().map((pre) => this.localEntry(pre.network, pre.mask, pre.origin, pre.med, pre.decision));
    const learned = [...this.peers.values()].filter(ps => ps.session.isEstablished())
      .flatMap(ps => [...ps.adjRibIn.values()].filter(entry => !this.isDampened(entry)));
    const stale = [...this.stalePaths.values()].flatMap(held => [...held.routes.values()]);
    return [...originated, ...learned, ...stale];
  }

  private computeLocRib(): BgpRibEntry[] { return this.bestOf(this.everyPath()); }

  private bestOf(paths: readonly BgpRibEntry[]): BgpRibEntry[] {
    const policy = this.config.bestPath;
    const chosen = (candidates: readonly BgpRibEntry[], keyOf: (entry: BgpRibEntry) => string): BgpRibEntry[] => {
      const held = new Map<string, BgpRibEntry>();
      for (const entry of candidates) {
        const key = keyOf(entry);
        const best = held.get(key);
        if (!best || compareBgpPaths(this.toCandidate(entry), this.toCandidate(best), policy) < 0) held.set(key, entry);
      }
      return [...held.values()];
    };
    const prefixOf = (entry: BgpRibEntry): string => `${entry.network}/${entry.mask}`;
    const usable = this.reachability() === undefined ? paths : paths.filter((entry) => this.isValid(entry));
    const finalists = policy?.deterministicMed === true ? chosen(usable, (entry) => `${prefixOf(entry)}|${entry.asPath[0] ?? ''}`) : usable;
    return chosen(finalists, prefixOf);
  }

  private toRibRoute(e: BgpRibEntry): RibRoute {
    return {
      network: e.network, mask: e.mask,
      nextHop: e.nextHop, iface: e.iface,
      protocol: 'bgp',
      adminDistance: e.source === 'ibgp' ? IBGP_AD : EBGP_AD,
      metric: 0,
      learnedBy: e.source === 'ibgp' ? 'ibgp' : 'ebgp',
    };
  }

  private toCandidate(e: BgpRibEntry): BgpPathCandidate {
    return {
      route: this.toRibRoute(e),
      weight: e.weight, localPref: e.localPref,
      locallyOriginated: e.source === 'originated',
      asPath: e.asPath, origin: e.origin, med: e.med,
      isEbgp: e.source === 'ebgp',
      peerRouterId: e.peerRouterId, peerIp: e.peerIp, medIsSet: e.medIsSet, receivedRank: e.receivedRank,
      originatorId: e.originatorId, clusterList: e.clusterList,
    };
  }

  /** Routes contributed to the Router RIB: best learned paths, never a
   *  prefix we already have connected (the local route always wins). */
  private contributedRoutes(): RibRoute[] {
    const ownNetworks = new Set(this.deviceCtx.connectedNetworks()
      .map((c) => `${c.network}/${c.mask}`));
    return this.computeLocRib()
      .filter((e) => e.source !== 'originated'
        && !ownNetworks.has(`${e.network}/${e.mask}`))
      .map((e) => this.toRibRoute(e));
  }

  // ── advertisement (Adj-RIB-Out) ────────────────────────────────────
  /**
   * Compute and send this peer's Adj-RIB-Out as UPDATE messages. Only the
   * delta versus what we last sent is put on the wire (announcements for
   * new/changed prefixes, withdrawals for vanished ones), which bounds the
   * synchronous triggered-update cascade.
   */
  private advertiseTo(ip: string): void {
    const ps = this.peers.get(ip);
    const cfg = this.config.neighbors.get(ip);
    if (!ps || !ps.session.isEstablished() || cfg?.ipv6Only === true || !this.mayAdvertise(ip)) return;
    const desired = new Map<string, { nlri: BgpNlri; attrs: BgpPathAttributes }>();
    const table = this.refreshTableVersion();
    const withheld = withheldBy(cfg?.conditional, () => table.map(describedPath), () => this.everyPath().map(describedPath));
    for (const e of table) {
      const path = describedPath(e);
      if (withheld(path) || (this.isSuppressed(e) && cfg?.unsuppresses?.(path.network, path.prefixLength, path.asPath, path.communities) !== true)) continue;
      const nlri: BgpNlri = { network: String(e.network), prefixLength: e.mask.toCIDR() };
      const attrs = this.outgoing(ip, path, ps.link.localIp);
      if (attrs !== null) desired.set(`${e.network}/${e.mask}`, { nlri, attrs });
    }

    const injected = this.injectedDefault(ip, ps.link.localIp);
    if (injected !== null) desired.set(DEFAULT_PREFIX, { nlri: { network: '0.0.0.0', prefixLength: 0 }, attrs: injected });

    // Withdrawals: prefixes previously advertised that we no longer would.
    const withdrawn: BgpNlri[] = [];
    for (const [key, prev] of [...ps.adjRibOut]) {
      if (!desired.has(key)) { withdrawn.push(prev.nlri); ps.adjRibOut.delete(key); }
    }
    // Announcements: new prefixes or changed attributes only.
    for (const [key, { nlri, attrs }] of desired) {
      const serial = JSON.stringify(attrs);
      if (ps.adjRibOut.get(key)?.serial === serial) continue;
      ps.adjRibOut.set(key, { nlri, serial, attrs });
      const announcement: BgpUpdateMessage = {
        type: 'bgp', message: 'update', withdrawn: [], announced: [nlri], attributes: attrs,
      };
      ps.session.sendUpdate(announcement);
      this.lastAdvertisedAt.set(ip, this.getScheduler().now());
      this.traceUpdate('bgp.update.sent', ip, announcement);
      ps.tableVersionSent = this.tableVersion;
    }
    if (withdrawn.length > 0) {
      const withdrawal: BgpUpdateMessage = {
        type: 'bgp', message: 'update', withdrawn, announced: [],
      };
      ps.session.sendUpdate(withdrawal);
      this.lastAdvertisedAt.set(ip, this.getScheduler().now());
      this.traceUpdate('bgp.update.sent', ip, withdrawal);
      ps.tableVersionSent = this.tableVersion;
    }
  }

  private readonly lastAdvertisedAt = new Map<string, number>();
  private readonly advertisementsDue = new Set<string>();

  private mayAdvertise(ip: string): boolean {
    const intervalMs = (this.config.neighbors.get(ip)?.advertisementIntervalSec ?? 0) * 1000;
    const last = this.lastAdvertisedAt.get(ip);
    const now = this.getScheduler().now();
    if (last === undefined || last === now || now - last >= intervalMs) return true;
    if (!this.advertisementsDue.has(ip)) {
      this.advertisementsDue.add(ip);
      this.timers.setTimeout(() => {
        this.advertisementsDue.delete(ip);
        this.readvertise();
      }, last + intervalMs - now);
    }
    return false;
  }

  private readonly presentsOwnAs = new Set<string>();

  presentedAsn(ip: string): number {
    const local = this.config.neighbors.get(ip)?.localAs;
    return local === undefined || (local.alsoOwn && this.presentsOwnAs.has(ip)) ? this.exteriorAsn(ip) : local.asn;
  }

  private exteriorAsn(ip: string): number {
    return this.relationOf(ip) === 'external' ? this.config.confederation?.identifier ?? this.config.asn : this.config.asn;
  }

  relationOf(ip: string): BgpPeerRelation {
    const { asn, confederation, neighbors } = this.config;
    const remote = this.peers.get(ip)?.session.remoteAsn ?? neighbors.get(ip)?.remoteAs ?? asn;
    if (remote === asn) return 'internal';
    return confederation?.members.includes(remote) === true ? 'confederation' : 'external';
  }

  private presentOtherAs(ip: string): void {
    if (this.config.neighbors.get(ip)?.localAs?.alsoOwn !== true) return;
    if (!this.presentsOwnAs.delete(ip)) this.presentsOwnAs.add(ip);
    this.timers.setTimeout(() => {
      this.clearConnectRetry(ip);
      this.converge();
    }, DUAL_AS_RETRY_MS);
  }

  private ownAsPath(ip: string): readonly number[] {
    const own = this.exteriorAsn(ip);
    const presented = this.presentedAsn(ip);
    return presented === own || this.config.neighbors.get(ip)?.localAs?.replacesOwn === true ? [presented] : [presented, own];
  }

  private receivedAsPath(ip: string, asPath: readonly number[]): number[] {
    const local = this.config.neighbors.get(ip)?.localAs;
    const presented = this.presentedAsn(ip);
    return presented !== this.exteriorAsn(ip) && local?.prependsInbound === true ? [presented, ...asPath] : [...asPath];
  }

  private gracefulRestartOf(ip: string): BgpGracefulRestart | undefined {
    const wanted = this.config.neighbors.get(ip)?.gracefulRestart;
    if (wanted === false) return undefined;
    return this.config.gracefulRestart ?? (wanted === true ? BGP_GRACEFUL_RESTART_DEFAULTS : undefined);
  }

  private isInternalPeer(ip: string): boolean { return this.relationOf(ip) === 'internal'; }

  private outgoing(ip: string, path: BgpAnnounceable, localIp: string): BgpPathAttributes | null {
    const cfg = this.config.neighbors.get(ip);
    const relation = this.relationOf(ip);
    const internal = relation === 'internal';
    const exterior = relation === 'external';
    const outbound = cfg?.outboundPolicy;
    const decision = outbound === undefined ? {} : outbound(path.network, path.prefixLength, path.asPath, path.communities);
    const reflected = internal && path.relation === 'internal';
    if (decision === null || path.peerIp === ip || (reflected && !this.reflects(path.peerIp, ip))) return null;
    const remoteAsn = this.peers.get(ip)?.session.remoteAsn ?? -1;
    if (path.asPath.includes(remoteAsn) || (relation === 'confederation' && path.confederationPath?.includes(remoteAsn) === true)) return null;
    const communities = withCommunities(path.communities, decision);
    if (communities.includes('no-advertise') || (communities.includes('no-export') && exterior) || (communities.includes('local-as') && !internal)) return null;
    if (reflected) return this.reflection(path, localIp, cfg);
    return {
      origin: decision.origin ?? path.origin,
      asPath: exterior ? [...this.ownAsPath(ip), ...withAsPath(this.withoutPrivateAs(path.asPath, cfg), decision)] : withAsPath(path.asPath, decision),
      ...this.confederationPathTo(relation, path.confederationPath),
      nextHop: decidedNextHop(decision, localIp) ?? (path.nextHop === null || cfg?.nextHopSelf === true || (exterior && !this.isThirdPartyFor(ip, localIp, path.nextHop)) ? localIp : path.nextHop),
      med: decision.med ?? (exterior && path.asPath.length > 0 ? undefined : path.med),
      ...(communities.length > 0 && cfg?.sendsCommunities !== false ? { communities } : {}),
      ...(path.asSet !== undefined && path.asSet.length > 0 ? { asSet: path.asSet } : {}), ...(path.atomicAggregate === true ? { atomicAggregate: true } : {}),
      ...(path.aggregator === undefined ? {} : { aggregator: path.aggregator }),
      ...(exterior ? {} : { localPref: decision.localPref ?? path.localPref }),
    };
  }

  private isThirdPartyFor(peer: string, localIp: string, nextHop: string): boolean {
    if (nextHop === peer || tryIpToUint32(localIp) === null) return false;
    const shared = this.deviceCtx.connectedNetworks().find(({ network, mask }) => network.isInSameSubnet(new IPAddress(localIp), mask));
    return shared !== undefined && [peer, nextHop].every((address) => shared.network.isInSameSubnet(new IPAddress(address), shared.mask));
  }

  private confederationPathTo(relation: BgpPeerRelation, held: readonly number[] = []): Pick<BgpPathAttributes, 'confederationPath'> {
    const path = relation === 'external' ? [] : relation === 'confederation' ? [this.config.asn, ...held] : held;
    return path.length === 0 ? {} : { confederationPath: path };
  }

  private reflects(from: string, to: string): boolean {
    return this.isClient(from) ? !this.isClient(to) || this.config.isolatesClients !== true : this.isClient(to);
  }

  private isClient(ip: string): boolean { return this.config.neighbors.get(ip)?.reflectorClient === true; }

  private reflection({ origin, asPath, asSet, nextHop, med, localPref, communities, atomicAggregate, aggregator, originatorId, peerRouterId, clusterList, confederationPath }: BgpAnnounceable, localIp: string, cfg: BgpNeighborCfg | undefined): BgpPathAttributes {
    return {
      origin, asPath, ...this.confederationPathTo('internal', confederationPath), nextHop: cfg?.reflectsNextHopSelf === true ? localIp : nextHop ?? localIp, med, localPref, originatorId: originatorId ?? peerRouterId, clusterList: [this.clusterId(), ...clusterList ?? []],
      ...(communities.length > 0 && cfg?.sendsCommunities !== false ? { communities } : {}), ...(asSet !== undefined && asSet.length > 0 ? { asSet } : {}),
      ...(atomicAggregate === true ? { atomicAggregate } : {}), ...(aggregator === undefined ? {} : { aggregator }),
    };
  }

  private injectedDefault(ip: string, localIp: string): BgpPathAttributes | null {
    const cfg = this.config.neighbors.get(ip);
    const injected = cfg?.originatesDefault?.();
    if (!injected) return null;
    const relation = this.relationOf(ip);
    const exterior = relation === 'external';
    return {
      origin: injected.origin ?? 'igp', asPath: exterior ? [...this.ownAsPath(ip), ...withAsPath([], injected)] : withAsPath([], injected), ...this.confederationPathTo(relation), nextHop: localIp,
      ...(injected.med === undefined ? {} : { med: injected.med }),
      ...(injected.communities !== undefined && cfg?.sendsCommunities !== false ? { communities: injected.communities } : {}),
      ...(exterior ? {} : { localPref: injected.localPref ?? this.config.defaultLocalPref }),
    };
  }

  private withoutPrivateAs(asPath: readonly number[], cfg: BgpNeighborCfg | undefined): readonly number[] {
    if (cfg?.hidesPrivateAs === undefined) return asPath;
    const isPrivate = (asn: number): boolean => asn >= FIRST_PRIVATE_AS && asn <= LAST_PRIVATE_AS;
    return cfg.hidesPrivateAs === 'replaced' ? asPath.map((asn) => (isPrivate(asn) ? this.config.asn : asn)) : asPath.filter((asn) => !isPrivate(asn));
  }

  losePeers(matches: (ip: string, cfg: BgpNeighborCfg) => boolean): readonly string[] {
    const lost = [...this.peers].filter(([ip]) => {
      const cfg = this.config.neighbors.get(ip);
      return cfg !== undefined && matches(ip, cfg);
    });
    for (const [ip, ps] of lost) {
      this.onPeerClosed(ip);
      ps.session.abandon();
    }
    return lost.map(([ip]) => ip);
  }

  readvertise(): void {
    if (!this.isEnabled()) return;
    this.propagate();
    this.ipv6Speaker?.sync();
  }

  private propagate(): void {
    if (this.propagating) { this.propagationDue = true; return; }
    this.propagating = true;
    try {
      this.propagationDue = true;
      for (let round = 0; this.propagationDue && round < MAX_PROPAGATION_ROUNDS; round++) {
        this.propagationDue = false;
        for (const ip of [...this.peers.keys()]) this.advertiseTo(ip);
      }
    } finally {
      this.propagating = false;
    }
  }

  /**
   * Recompute contributed routes from the Adj-RIB-In WITHOUT opening
   * sessions or re-advertising — the per-forwarding-decision path, and
   * the counterpart of EIGRPEngine's `refreshFromCache()`.
   *
   * Dialling belongs to a real convergence round (config/show time).
   * Doing it from the data path is what made an unreachable neighbour
   * explode: `manageSessions()` dials it, the SYN dies waiting for ARP,
   * two seconds later the router builds an ICMP unreachable for its own
   * SYN, and routing that ICMP calls straight back in here — one fresh
   * dial per configured neighbour, doubling at every ARP timeout, until
   * the ephemeral pool is drained and every further attempt logs
   * `%TCP-4-WARNINGS: Segment dropped (no-ephemeral)`. A few seconds of
   * that is hundreds of thousands of terminal lines, and a wedged tab.
   */
  refreshFromCache(): void {
    if (this.cacheOnly) return;
    this.cacheOnly = true;
    try {
      super.converge();
    } finally {
      this.cacheOnly = false;
    }
  }

  // ── Template-method hooks ──────────────────────────────────────────
  protected computeNeighbors(_peers: RoutingPeer[]): void {
    if (this.isEnabled() && !this.cacheOnly) {
      this.manageSessions();
      // Re-advertise to every Established peer so a local config change
      // (a new/removed `network`, redistribution) reaches peers that came
      // up earlier — a triggered update. The Adj-RIB-Out delta cache keeps
      // it to genuine changes only.
      this.propagate();
      this.vpn?.sync();
      this.vplsSpeaker?.sync();
      this.ipv6Speaker?.sync();
      this.evpnSpeaker?.sync();
    }
    this.followSessionStates();
  }

  private followSessionStates(): void {
    const keep = new Set<string>();
    for (const [ip, cfg] of this.config.neighbors) {
      keep.add(ip);
      const state = this.neighborState(ip);
      const prev = this.neighbors.view().find((n) => n.id === ip);
      const ps = this.peers.get(ip);
      this.neighbors.upsert(ip, ip, ps ? 'session' : 'unresolved',
        state, cfg.remoteAs !== undefined ? `AS${cfg.remoteAs}` : undefined);
      if (prev?.state !== state) {
        this.publishNeighborState(ip, prev?.state, state, cfg.remoteAs);
      }
    }
    this.neighbors.retainOnly(keep);
  }

  private neighborState(ip: string): NeighborFsmState {
    const ps = this.peers.get(ip);
    if (ps?.session.isEstablished()) return 'Established';
    if (ps) return mapFsm(ps.session.state);
    // No live session: Active if we reached it over TCP but peering failed
    // (e.g. no reciprocal config), Idle if it is not a cabled BGP peer.
    return this.attempted.has(ip) ? 'Active' : 'Idle';
  }

  protected computeRoutes(_peers: RoutingPeer[]): RibRoute[] {
    return this.contributedRoutes();
  }

  // Routes/table read live from the Adj-RIB-In so they are correct
  // regardless of the order in which routers converge between rounds.
  override getContributedRoutes(): RibRoute[] {
    return this.isEnabled() ? this.contributedRoutes() : [];
  }

  pathTable(): readonly BgpPathRow[] {
    if (!this.isEnabled()) return [];
    const best = new Set(this.computeLocRib().map(pathIdentity));
    return this.everyPath().map(entry => pathRow(entry, best.has(pathIdentity(entry)), this.standingOf(entry)))
      .sort((left, right) => ipToUint32(left.network) - ipToUint32(right.network) || left.prefixLength - right.prefixLength
        || Number(right.best) - Number(left.best));
  }

  pathsFrom(peerIp: string, stage: 'accepted' | 'received'): readonly BgpPathRow[] {
    const peer = this.peers.get(peerIp);
    if (peer === undefined) return [];
    const best = new Set(this.computeLocRib().map(pathIdentity));
    return [...(stage === 'accepted' ? peer.adjRibIn : peer.received).values()]
      .map(entry => pathRow(entry, best.has(pathIdentity(entry)), this.standingOf(entry)));
  }

  sessionTimersOf(peerIp: string): { readonly holdSec: number; readonly keepaliveSec: number } | null {
    const session = this.peers.get(peerIp)?.session;
    return session?.isEstablished() ? { holdSec: session.holdTimeSec, keepaliveSec: session.keepaliveSec } : null;
  }

  peersReceiving(network: string, prefixLength: number): readonly string[] {
    return [...this.peers].filter(([, peer]) =>
      [...peer.adjRibOut.values()].some(({ nlri }) => nlri.network === network && nlri.prefixLength === prefixLength)).map(([ip]) => ip);
  }

  /** BGP table rows for `show ip bgp` — real Loc-RIB, no fabrication. */
  getBgpTable(): BgpTableRow[] {
    if (!this.isEnabled()) return [];
    return this.computeLocRib().map((e) => ({
      network: e.network, mask: e.mask, nextHop: e.nextHop,
      asPath: e.asPath, weight: e.weight, localPref: e.localPref,
      origin: 'i' as const,
    })).sort((a, b) => String(a.network).localeCompare(String(b.network)));
  }

  private closeAndAnnounce(ip: string, ps: { session: BgpSession }, ceaseSubcode: number): void {
    const previous = this.neighbors.view().find((n) => n.id === ip)?.state;
    ps.session.close(ceaseSubcode);
    const current = this.neighbors.view().find((n) => n.id === ip)?.state;
    if (current === undefined || current === previous) this.publishNeighborState(ip, previous, 'Idle', this.config.neighbors.get(ip)?.remoteAs);
  }

  private publishNeighborState(
    ip: string, oldState: string | undefined, newState: string, remoteAs?: number,
  ): void {
    if ((oldState ?? 'Idle') === newState) return;
    this.bus?.publish({
      topic: 'bgp.neighbor.state-changed',
      payload: {
        deviceId: this.deviceId, neighborIp: ip,
        oldState: oldState ?? 'Idle', newState, remoteAs: remoteAs ?? null,
        lastError: this.peerLastError(ip),
      },
    });
  }
}

/** Map the session FSM to the generic neighbour view (non-established). */
function mapFsm(s: BgpFsmState): NeighborFsmState {
  switch (s) {
    case 'Established': return 'Established';
    case 'OpenConfirm': return 'OpenConfirm';
    case 'OpenSent': return 'OpenSent';
    case 'Connect': return 'Connect';
    // Idle here means "attempted but not up" (the entry exists) — the peer
    // is a cabled speaker we could not finish peering with: Active.
    default: return 'Active';
  }
}

/** One row of the local BGP table (for `show ip bgp`). */
export interface BgpTableRow {
  network: IPAddress;
  mask: SubnetMask;
  nextHop: IPAddress | null;
  asPath: number[];
  weight: number;
  localPref: number;
  origin: 'i';
}
