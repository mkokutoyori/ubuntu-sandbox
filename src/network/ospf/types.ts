/**
 * OSPF Types - RFC 2328 (OSPFv2) and RFC 5340 (OSPFv3)
 *
 * Core data structures for OSPF protocol simulation:
 *   - Neighbor state machine (RFC 2328 §10.1)
 *   - LSA types and Link State Database
 *   - SPF (Dijkstra) algorithm data structures
 *   - Area configuration
 *   - Hello/DD/LSR/LSU/LSAck packet types
 *
 * OSPF operates directly over IP (protocol 89).
 * Multicast addresses:
 *   - 224.0.0.5 (AllSPFRouters) — all OSPF routers
 *   - 224.0.0.6 (AllDRouters) — DR and BDR only
 *   - ff02::5 (OSPFv3 AllSPFRouters)
 *   - ff02::6 (OSPFv3 AllDRouters)
 */

import { IPAddress, SubnetMask, IPv6Address } from '../core/types';
import type { NetworkPdu } from '../core/NetworkPdu';

// ─── OSPF Constants ──────────────────────────────────────────────────

export const OSPF_PROTOCOL_NUMBER = 89;
export const OSPF_VERSION_2 = 2;
export const OSPF_VERSION_3 = 3;

/** Multicast addresses */
export const OSPF_ALL_SPF_ROUTERS = new IPAddress('224.0.0.5');
export const OSPF_ALL_DR_ROUTERS = new IPAddress('224.0.0.6');

/** Default timers (seconds) */
export const OSPF_DEFAULT_HELLO_INTERVAL = 10;
export const OSPF_DEFAULT_DEAD_INTERVAL = 40;
export const OSPF_DEFAULT_RETRANSMIT_INTERVAL = 5;
export const OSPF_DEFAULT_TRANSMIT_DELAY = 1;
export const OSPF_VIRTUAL_LINK_TTL = 255;

/** LSA ages */
export const OSPF_MAX_AGE = 3600;      // 1 hour
export const OSPF_LS_REFRESH_TIME = 1800; // 30 minutes
export const OSPF_MIN_LS_INTERVAL = 5;
export const OSPF_MIN_LS_ARRIVAL = 1;

/** SPF scheduling */
export const OSPF_SPF_DELAY = 200;  // ms initial delay
export const OSPF_SPF_HOLD = 1000;  // ms hold interval

/** Administrative distances */
export const OSPF_AD_INTRA_AREA = 110;
export const OSPF_AD_INTER_AREA = 110;
export const OSPF_AD_EXTERNAL = 110;

/** Metric */
export const OSPF_DEFAULT_REFERENCE_BANDWIDTH = 100_000_000; // 100 Mbps (in bps)
export const OSPF_INFINITY_METRIC = 0xFFFFFF;

// ─── Area Types ──────────────────────────────────────────────────────

export type OSPFAreaType = 'normal' | 'stub' | 'totally-stubby' | 'nssa';

/** A single area range entry (Cisco: `area X range <network> <mask> [not-advertise]`) */
export interface OSPFAreaRange {
  /** Summary network address */
  network: string;
  /** Summary network mask */
  mask: string;
  /** If false the range is suppressed (not-advertise); default true */
  advertise: boolean;
}

export interface OSPFPacketStats {
  rxHello: number; txHello: number;
  rxDBD: number; txDBD: number;
  rxLSR: number; txLSR: number;
  rxLSU: number; txLSU: number;
  rxLSAck: number; txLSAck: number;
  rxChecksumErrors: number;
  lastReset: number;
}

export interface OSPFArea {
  /** Area ID (e.g., "0.0.0.0" for backbone) */
  areaId: string;
  /** Area type */
  type: OSPFAreaType;
  /** Interfaces in this area */
  interfaces: string[];
  /** Is this the backbone area? */
  isBackbone: boolean;
  ranges?: OSPFAreaRange[];
  nssaNoSummary?: boolean;
  nssaDefaultInfoOriginate?: boolean;
  nssaDefaultMetric?: number;
  nssaDefaultMetricType?: 1 | 2;
  nssaRedistributes?: boolean;
  defaultCost?: number;
  authentication?: 'simple' | 'message-digest' | 'null';
}

export const OSPF_BACKBONE_AREA = '0.0.0.0';

export function parseAreaId(areaId: string): string | null {
  const raw = areaId?.trim();
  if (!raw) return null;

  if (/^\d+$/.test(raw)) {
    const n = Number(raw);
    if (!Number.isInteger(n) || n < 0 || n > 0xFFFFFFFF) return null;
    return [n >>> 24, (n >>> 16) & 255, (n >>> 8) & 255, n & 255].join('.');
  }

  const octets = raw.split('.');
  if (octets.length !== 4) return null;
  const values = octets.map((o) => (/^\d{1,3}$/.test(o) ? Number(o) : NaN));
  if (values.some((v) => !Number.isInteger(v) || v < 0 || v > 255)) return null;
  return values.join('.');
}

export function normalizeAreaId(areaId: string): string {
  return parseAreaId(areaId) ?? areaId;
}

export function isAreaId(areaId: string): boolean {
  return parseAreaId(areaId) !== null;
}

export function areasEqual(a: string, b: string): boolean {
  return normalizeAreaId(a) === normalizeAreaId(b);
}

export function isBackboneAreaId(areaId: string): boolean {
  return normalizeAreaId(areaId) === OSPF_BACKBONE_AREA;
}

// ─── Neighbor State Machine (RFC 2328 §10.1) ────────────────────────

export type OSPFNeighborState =
  | 'Down'
  | 'Attempt'
  | 'Init'
  | 'TwoWay'
  | 'ExStart'
  | 'Exchange'
  | 'Loading'
  | 'Full';

export type OSPFNeighborEvent =
  | 'HelloReceived'
  | 'Start'
  | 'TwoWayReceived'
  | 'NegotiationDone'
  | 'ExchangeDone'
  | 'BadLSReq'
  | 'LoadingDone'
  | 'AdjOK'
  | 'SeqNumberMismatch'
  | 'OneWay'
  | 'KillNbr'
  | 'InactivityTimer'
  | 'LLDown';

export interface OSPFNeighbor {
  /** Neighbor's Router ID */
  routerId: string;
  /** Neighbor's IP address (source of Hello) */
  ipAddress: string;
  /** Interface on which we see this neighbor */
  iface: string;
  /** Current state */
  state: OSPFNeighborState;
  /** Neighbor's priority */
  priority: number;
  /** Neighbor's Designated Router */
  neighborDR: string;
  /** Neighbor's Backup Designated Router */
  neighborBDR: string;
  /** Dead timer handle */
  /** Dead timer token (TimerSet handle, opaque to callers). */
  deadTimer: symbol | null;
  /** DD sequence number */
  ddSeqNumber: number;
  /** Is this neighbor the master in DD exchange? */
  isMaster: boolean;
  /** Link State Request list (LSAs we need from this neighbor) */
  lsRequestList: LSAHeader[];
  /** Link State Retransmission list */
  lsRetransmissionList: LSA[];
  /** Database Description summary list */
  dbSummaryList: LSAHeader[];
  /** Timestamp of last hello received */
  lastHelloReceived: number;
  /** Options field from Hello */
  options: number;
  interfaceId?: number;
  stateChanges?: number;
  fullSince?: number;
  authSequence?: number;
  authKeyId?: number;
  /** DD retransmission timer handle (RFC 2328 §10.6) */
  ddRetransmitTimer: symbol | null;
  /** LSR retransmission timer handle (RFC 2328 §10.9) */
  lsrRetransmitTimer: symbol | null;
  lsuRetransmitTimer?: symbol | null;
  lsuResent?: OSPFLsuResentCount;
  opaqueCapable?: boolean;
  helping?: NeighborHelp;
  /** Last DD packet sent (for retransmission on timeout) */
  lastSentDD: OSPFDDPacket | null;
  describedAll?: boolean;
}

export interface NeighborHelp {
  readonly endsAt: number;
  readonly reason: GracefulRestartReason;
  readonly fullSince?: number;
  heardOneWay: boolean;
}

export function announcedAsFull(neighbor: OSPFNeighbor | undefined): boolean {
  return neighbor !== undefined && (neighbor.state === 'Full' || neighbor.helping !== undefined);
}

export interface OSPFLsuResentCount {
  packets: number;
  lastLength: number;
  maxLength: number;
}

export interface OSPFLsuRetransmission extends OSPFLsuResentCount {
  queue: readonly LSA[];
  dueInMs: number | null;
}

// ─── Interface State Machine (RFC 2328 §9.1) ────────────────────────

export type OSPFInterfaceState =
  | 'Down'
  | 'Loopback'
  | 'Waiting'
  | 'PointToPoint'
  | 'DROther'
  | 'Backup'
  | 'DR';

export type OSPFNetworkType =
  | 'broadcast'
  | 'point-to-point'
  | 'nbma'
  | 'point-to-multipoint'
  /**
   * Le type qu'OSPF donne LUI-MÊME à une interface de bouclage, et qui
   * manquait ici. Il n'est pas configurable : `ip ospf network` en
   * choisit un autre, il ne choisit pas celui-ci. Ses conséquences ne
   * sont pas cosmétiques — une interface de ce type n'élit pas de DR,
   * n'émet pas de Hello et est annoncée comme HÔTE ISOLÉ en /32, quel
   * que soit le masque configuré. Sans lui, une loopback était déclarée
   * `broadcast`, donc DR d'elle-même.
   */
  | 'loopback';

export interface OspfKeyRing {
  sendKeys(): ReadonlyMap<number, string>;
  acceptedKey(id: number): string | undefined;
}

export interface OSPFInterfaceOptions {
  cost?: number;
  priority?: number;
  networkType?: OSPFNetworkType;
  helloInterval?: number;
  deadInterval?: number;
  /** Interface MTU in bytes (default 1500) */
  mtu?: number;
  /** One-way propagation delay in ms (default 0 = synchronous) */
  propagationDelayMs?: number;
  /** Interface bandwidth in bps (overrides the heuristic derived from the name) */
  bandwidthBps?: number;
  authType?: number;
  authKey?: string;
  md5Keys?: ReadonlyMap<number, string>;
  keyRing?: OspfKeyRing;
  interfaceId?: number;
  instanceId?: number;
  addresses?: readonly OSPFv3InterfaceAddress[];
  retransmitInterval?: number;
  transmitDelay?: number;
  mtuIgnore?: boolean;
  helloMultiplier?: number;
  withholdsLsas?: boolean;
  unicastNeighbors?: readonly OspfUnicastNeighbor[];
}

export interface OspfUnicastNeighbor {
  readonly address: string;
  readonly pollIntervalSec: number;
  readonly cost?: number;
}

export interface OSPFInterface {
  /** Interface name (e.g., GigabitEthernet0/0) */
  name: string;
  /** IP address of the interface */
  ipAddress: string;
  /** Subnet mask */
  mask: string;
  /** Area ID this interface belongs to */
  areaId: string;
  /** Current interface state */
  state: OSPFInterfaceState;
  /** Network type */
  networkType: OSPFNetworkType;
  /** Hello interval (seconds) */
  helloInterval: number;
  /** Dead interval (seconds) */
  deadInterval: number;
  /** Retransmit interval (seconds) */
  retransmitInterval: number;
  /** Transmit delay (seconds) */
  transmitDelay: number;
  /** Router priority (0 = never become DR) */
  priority: number;
  /** Designated Router IP address (or "0.0.0.0" if none) */
  dr: string;
  /** Backup Designated Router IP address (or "0.0.0.0" if none) */
  bdr: string;
  /** OSPF cost (metric) */
  cost: number;
  costExplicit?: boolean;
  /** Hello timer handle */
  helloTimer: symbol | null;
  helloArmedAt?: number;
  /** Wait timer handle (for DR election) */
  waitTimer: symbol | null;
  /** Neighbors seen on this interface */
  neighbors: Map<string, OSPFNeighbor>;
  /** Is this interface passive (no hellos sent)? */
  passive: boolean;
  /** Authentication type: 0=none, 1=simple, 2=MD5 */
  authType: number;
  /** Authentication key */
  authKey: string;
  md5Keys?: Map<number, string>;
  keyRing?: OspfKeyRing;
  /** Interface MTU in bytes (used for DD/LSR/LSU fragmentation) */
  mtu: number;
  mtuIgnore?: boolean;
  helloMultiplier?: number;
  withholdsLsas?: boolean;
  unicastNeighbors?: readonly OspfUnicastNeighbor[];
  lastPolledAt?: Map<string, number>;
  /** One-way propagation delay in milliseconds (0 = synchronous delivery) */
  propagationDelayMs: number;
}

// ─── LSA Types (RFC 2328 §12) ───────────────────────────────────────

export type LSAType =
  | 1   // Router-LSA
  | 2   // Network-LSA
  | 3   // Summary-LSA (IP network)
  | 4   // Summary-LSA (ASBR)
  | 5   // AS-External-LSA
  | 7  // NSSA-External-LSA (RFC 3101)
  | 9
  | OSPFv3LSAType;

export type OSPFv3LSAType = 0x0008 | 0x000b | 0x2001 | 0x2002 | 0x2003 | 0x2004 | 0x2007 | 0x2009 | 0x4005;

export interface LSAHeader {
  /** LSA Age (seconds, 0-3600) */
  lsAge: number;
  /** Options field */
  options: number;
  /** LSA Type (1-5) */
  lsType: LSAType;
  /** Link State ID */
  linkStateId: string;
  /** Advertising Router (Router ID) */
  advertisingRouter: string;
  /** Sequence number (for LSA comparison) */
  lsSequenceNumber: number;
  /** Checksum */
  checksum: number;
  /** Length in bytes */
  length: number;
}

/** Router-LSA Link Types (RFC 2328 §12.4.1.1) */
export type RouterLinkType =
  | 1  // Point-to-point connection to another router
  | 2  // Connection to a transit network
  | 3  // Connection to a stub network
  | 4; // Virtual link

export interface RouterLSALink {
  /** Link ID (meaning depends on type) */
  linkId: string;
  /** Link Data (meaning depends on type) */
  linkData: string;
  /** Link type */
  type: RouterLinkType;
  /** Number of TOS metrics */
  numTOS: number;
  /** Metric for this link */
  metric: number;
}

/** Type 1: Router-LSA */
export interface RouterLSA extends LSAHeader {
  lsType: 1;
  /** Flags: V=virtual link endpoint, E=ASBR, B=ABR */
  flags: number;
  /** Number of links */
  numLinks: number;
  /** Links described by this router */
  links: RouterLSALink[];
}

/** Type 2: Network-LSA */
export interface NetworkLSA extends LSAHeader {
  lsType: 2;
  /** Network mask */
  networkMask: string;
  /** Attached routers (Router IDs) */
  attachedRouters: string[];
}

/** Type 3: Summary-LSA (network) */
export interface SummaryLSA extends LSAHeader {
  lsType: 3;
  /** Network mask */
  networkMask: string;
  /** Metric */
  metric: number;
}

/** Type 4: Summary-LSA (ASBR) */
export interface ASBRSummaryLSA extends LSAHeader {
  lsType: 4;
  /** Network mask (0.0.0.0 for ASBR) */
  networkMask: string;
  /** Metric to reach ASBR */
  metric: number;
}

/** Type 5: AS-External-LSA */
export interface ExternalLSA extends LSAHeader {
  lsType: 5;
  /** Network mask */
  networkMask: string;
  /** Metric type: 1=comparable to internal, 2=larger than any internal */
  metricType: 1 | 2;
  /** External metric */
  metric: number;
  /** Forwarding address ("0.0.0.0" = use advertising router) */
  forwardingAddress: string;
  /** External route tag */
  externalRouteTag: number;
}

/** Type 7: NSSA-External-LSA (RFC 3101) — same structure as ExternalLSA but area-scoped */
export interface NSSAExternalLSA extends LSAHeader {
  lsType: 7;
  /** Network mask */
  networkMask: string;
  /** Metric type: 1=comparable to internal, 2=larger than any internal */
  metricType: 1 | 2;
  /** External metric */
  metric: number;
  /** Forwarding address ("0.0.0.0" = use advertising router) */
  forwardingAddress: string;
  /** External route tag */
  externalRouteTag: number;
}

export type GracefulRestartReason = 0 | 1 | 2 | 3;

export interface GraceLSA extends LSAHeader {
  lsType: 9 | 0x000b;
  gracePeriodSec: number;
  reason: GracefulRestartReason;
  interfaceAddress?: string;
}

export type LSA = GraceLSA | RouterLSA | NetworkLSA | SummaryLSA | ASBRSummaryLSA | ExternalLSA | NSSAExternalLSA | OSPFv3LSA;

// ─── OSPFv3 LSA Types (RFC 5340) ─────────────────────────────────────────

export interface OSPFv3Prefix {
  /** IPv6 prefix string (e.g. "2001:db8::") */
  prefix: string;
  /** Prefix length in bits */
  prefixLen: number;
  /** Metric for this prefix */
  metric: number;
  /** Prefix options (NU, LA, P, DN bits) */
  prefixOptions: number;
}

export type OSPFv3RouterLinkType = 1 | 2 | 4;

export interface OSPFv3RouterLink {
  type: OSPFv3RouterLinkType;
  metric: number;
  interfaceId: number;
  neighborInterfaceId: number;
  neighborRouterId: string;
}

export interface OSPFv3RouterLSA extends LSAHeader {
  lsType: 0x2001;
  flags: number;
  links: OSPFv3RouterLink[];
}

export interface OSPFv3NetworkLSA extends LSAHeader {
  lsType: 0x2002;
  attachedRouters: string[];
}

export interface OSPFv3InterAreaPrefixLSA extends LSAHeader {
  lsType: 0x2003;
  metric: number;
  prefix: string;
  prefixLen: number;
  prefixOptions: number;
}

export interface OSPFv3InterAreaRouterLSA extends LSAHeader {
  lsType: 0x2004;
  metric: number;
  destinationRouterId: string;
}

export interface OSPFv3ExternalLSA extends LSAHeader {
  lsType: 0x4005 | 0x2007;
  metricType: 1 | 2;
  metric: number;
  prefix: string;
  prefixLen: number;
  prefixOptions: number;
  forwardingAddress: string;
  externalRouteTag: number;
}

export type OSPFv3LSA = OSPFv3RouterLSA | OSPFv3NetworkLSA | OSPFv3InterAreaPrefixLSA | OSPFv3InterAreaRouterLSA
  | OSPFv3ExternalLSA | OSPFv3LinkLSA | OSPFv3IntraAreaPrefixLSA;

export const OSPFV3_PREFIX_LA = 0x02;
export const OSPFV3_ALL_SPF_ROUTERS = 'ff02::5';
export const OSPFV3_ALL_DR_ROUTERS = 'ff02::6';

/** OSPFv3 Link-LSA (Type 0x0008) — link-scoped, one per interface */
export interface OSPFv3LinkLSA extends LSAHeader {
  lsAge: number;
  /** LSA type = 0x0008 */
  lsType: 0x0008;
  /** Link State ID = interface ID */
  linkStateId: string;
  /** Advertising Router ID */
  advertisingRouter: string;
  lsSequenceNumber: number;
  checksum: number;
  length: number;
  /** Router priority for this interface */
  priority: number;
  /** Options (V6, E, R bits) */
  options: number;
  /** IPv6 link-local address of the interface */
  linkLocalAddress: string;
  /** List of IPv6 prefixes reachable via this link */
  prefixes: OSPFv3Prefix[];
}

/** OSPFv3 Intra-Area-Prefix-LSA (Type 0x2009) — area-scoped */
export interface OSPFv3IntraAreaPrefixLSA extends LSAHeader {
  lsAge: number;
  /** LSA type = 0x2009 */
  lsType: 0x2009;
  /** Link State ID (0 when referencing Router-LSA, DR IP when referencing Network-LSA) */
  linkStateId: string;
  /** Advertising Router ID */
  advertisingRouter: string;
  lsSequenceNumber: number;
  checksum: number;
  length: number;
  /** Number of IPv6 prefixes */
  numPrefixes: number;
  /** Type of the referenced LSA (0x2001=Router, 0x2002=Network) */
  referencedLSType: number;
  /** Link State ID of the referenced LSA */
  referencedLSId: string;
  /** Advertising Router of the referenced LSA */
  referencedAdvRouter: string;
  /** IPv6 prefixes */
  prefixes: OSPFv3Prefix[];
}

// ─── Link State Database ─────────────────────────────────────────────

/** Key for LSDB: "type:linkStateId:advertisingRouter" */
export type LSDBKey = string;

export function makeLSDBKey(lsType: number, linkStateId: string, advertisingRouter: string): LSDBKey {
  return `${lsType}:${linkStateId}:${advertisingRouter}`;
}

export interface LSDB {
  /** Per-area databases */
  areas: Map<string, Map<LSDBKey, LSA>>;
  /** AS-external LSAs (type 5, not area-specific) */
  external: Map<LSDBKey, ExternalLSA>;
  links?: Map<LSDBKey, OSPFv3LinkLSA>;
}

export function createEmptyLSDB(): LSDB {
  return {
    areas: new Map(),
    external: new Map(),
  };
}

// ─── OSPF Packet Types (RFC 2328 §A.3) ─────────────────────────────

export type OSPFPacketType = 1 | 2 | 3 | 4 | 5;
// 1 = Hello, 2 = Database Description, 3 = Link State Request,
// 4 = Link State Update, 5 = Link State Acknowledgment

export interface OSPFPacketHeader extends NetworkPdu {
  type: 'ospf';
  /** OSPF version (2 or 3) */
  version: number;
  /** Packet type (1-5) */
  packetType: OSPFPacketType;
  /** Router ID of the sender */
  routerId: string;
  /** Area ID */
  areaId: string;
  instanceId?: number;
  /** Authentication type (v2 only — 0 null, 1 simple password, 2 cryptographic) */
  authType?: number;
  /** Auth data — stamped at egress, validated at ingress (RFC 2328 §8.2). */
  authKey?: string;
  authKeyId?: number;
  authSequence?: number;
  authDigest?: string;
}

/** Type 1: Hello Packet (RFC 2328 §A.3.2) */
export interface OSPFHelloPacket extends OSPFPacketHeader {
  packetType: 1;
  /** Network mask of the interface */
  networkMask: string;
  /** Hello interval (seconds) */
  helloInterval: number;
  /** Options field */
  options: number;
  /** Router priority */
  priority: number;
  /** Dead interval (seconds) */
  deadInterval: number;
  /** Designated Router */
  designatedRouter: string;
  /** Backup Designated Router */
  backupDesignatedRouter: string;
  /** List of neighbor Router IDs seen in recent Hellos */
  neighbors: string[];
}

/** Type 2: Database Description Packet */
export interface OSPFDDPacket extends OSPFPacketHeader {
  packetType: 2;
  /** Interface MTU */
  interfaceMTU: number;
  /** Options */
  options: number;
  /** Flags: I=Init, M=More, MS=Master/Slave */
  flags: number;
  /** DD sequence number */
  ddSequenceNumber: number;
  /** LSA headers */
  lsaHeaders: LSAHeader[];
}

/** DD Flags */
export const DD_FLAG_INIT = 0x04;
export const DD_FLAG_MORE = 0x02;
export const DD_FLAG_MASTER = 0x01;

/** Type 3: Link State Request Packet */
export interface OSPFLSRequestPacket extends OSPFPacketHeader {
  packetType: 3;
  /** Requested LSAs */
  requests: Array<{
    lsType: LSAType;
    linkStateId: string;
    advertisingRouter: string;
  }>;
}

/** Type 4: Link State Update Packet */
export interface OSPFLSUpdatePacket extends OSPFPacketHeader {
  packetType: 4;
  /** Number of LSAs */
  numLSAs: number;
  /** LSAs */
  lsas: LSA[];
}

/** Type 5: Link State Acknowledgment Packet */
export interface OSPFLSAckPacket extends OSPFPacketHeader {
  packetType: 5;
  /** Acknowledged LSA headers */
  lsaHeaders: LSAHeader[];
}

export type OSPFPacket =
  | OSPFHelloPacket
  | OSPFDDPacket
  | OSPFLSRequestPacket
  | OSPFLSUpdatePacket
  | OSPFLSAckPacket;

// ─── SPF Calculation Structures ──────────────────────────────────────

export interface SPFVertex {
  /** Vertex ID (Router ID or network IP) */
  id: string;
  /** Vertex type */
  type: 'router' | 'network';
  /** Distance from root */
  distance: number;
  /** Parent vertex in SPF tree */
  parent: SPFVertex | null;
  /** Associated LSA */
  lsa: RouterLSA | NetworkLSA | OSPFv3RouterLSA | OSPFv3NetworkLSA;
  /** Next-hop IP address */
  nextHop: string | null;
  /** Outgoing interface */
  outInterface: string | null;
}

// ─── OSPF Configuration ─────────────────────────────────────────────

export interface OSPFConfig {
  /** Our Router ID (usually highest loopback or interface IP) */
  routerId: string;
  /** Process ID (local significance only) */
  processId: number;
  /** Areas configured */
  areas: Map<string, OSPFArea>;
  /** Network statements: which interfaces participate */
  networks: Array<{
    network: string;
    wildcard: string;
    areaId: string;
  }>;
  /** Reference bandwidth for cost calculation (bps) */
  referenceBandwidth: number;
  /** Default information originate */
  defaultInformationOriginate: boolean;
  /** Redistribute connected */
  redistributeConnected: boolean;
  /** Redistribute static */
  redistributeStatic: boolean;
  redistributeRip: boolean;
  /** Passive interfaces (no hellos sent) */
  passiveInterfaces: Set<string>;
  passiveInterfaceDefault?: boolean;
  /** Log adjacency changes */
  logAdjacencyChanges: boolean;
  logAdjacencyChangesDetail: boolean;
  /** Auto-cost reference bandwidth (Kbps for Cisco) */
  autoCostReferenceBandwidth: number;
  abrRequiresBackbone?: boolean;
}

export const OSPF_ROUTER_ID_ABSENT = '0.0.0.0';

export const DEFAULT_ADJACENCY_LOGGING = { logAdjacencyChanges: true, logAdjacencyChangesDetail: false } as const;

export function adjacencyChangeIsLogged(
  config: Pick<OSPFConfig, 'logAdjacencyChanges' | 'logAdjacencyChangesDetail'>,
  from: OSPFNeighborState,
  to: OSPFNeighborState,
): boolean {
  if (!config.logAdjacencyChanges) return false;
  return config.logAdjacencyChangesDetail || from === 'Full' || to === 'Full';
}

const ADJACENCY_STATE_NAMES: Readonly<Record<OSPFNeighborState, string>> = {
  Down: 'DOWN', Attempt: 'ATTEMPT', Init: 'INIT', TwoWay: '2WAY', ExStart: 'EXSTART', Exchange: 'EXCHANGE', Loading: 'LOADING', Full: 'FULL',
};

const ADJACENCY_EVENT_NAMES: Readonly<Partial<Record<OSPFNeighborEvent, string>>> = {
  HelloReceived: 'Received Hello',
  TwoWayReceived: '2-Way Received',
  AdjOK: 'AdjOK?',
  NegotiationDone: 'Negotiation Done',
  ExchangeDone: 'Exchange Done',
  LoadingDone: 'Loading Done',
  OneWay: '1-Way',
  InactivityTimer: 'Neighbor Down: Dead timer expired',
  KillNbr: 'Neighbor Down: Interface down or detached',
  LLDown: 'Neighbor Down: Interface down or detached',
};

export interface AdjacencyChange {
  readonly processId: number;
  readonly neighborId: string;
  readonly iface: string;
  readonly oldState: OSPFNeighborState;
  readonly newState: OSPFNeighborState;
  readonly event: OSPFNeighborEvent;
}

export function adjacencyChangeText(change: AdjacencyChange): string {
  const { processId, neighborId, iface, newState } = change;
  const [oldState, event] = newState === 'Full' ? (['Loading', 'LoadingDone'] as const) : ([change.oldState, change.event] as const);
  return `Process ${processId}, Nbr ${neighborId} on ${iface} from ${ADJACENCY_STATE_NAMES[oldState]} to ${ADJACENCY_STATE_NAMES[newState]}, ${ADJACENCY_EVENT_NAMES[event] ?? event}`;
}

export function createDefaultOSPFConfig(processId: number = 1): OSPFConfig {
  return {
    routerId: OSPF_ROUTER_ID_ABSENT,
    processId,
    areas: new Map(),
    networks: [],
    referenceBandwidth: OSPF_DEFAULT_REFERENCE_BANDWIDTH,
    defaultInformationOriginate: false,
    redistributeConnected: false,
    redistributeStatic: false,
    redistributeRip: false,
    passiveInterfaces: new Set(),
    logAdjacencyChanges: true,
    logAdjacencyChangesDetail: false,
    autoCostReferenceBandwidth: 100, // 100 Mbps in Mbps
  };
}

// ─── OSPFv3 Extensions (RFC 5340) ────────────────────────────────────

export interface OSPFv3Config extends OSPFConfig {
  /** IPv6 enabled */
  ipv6: true;
}

export interface OSPFv3Interface extends OSPFInterface {
  instanceId: number;
  interfaceId: number;
  addresses: readonly OSPFv3InterfaceAddress[];
}

export interface OSPFv3InterfaceAddress {
  address: string;
  prefixLen: number;
}

/** OSPFv3 Hello Packet */
export interface OSPFv3HelloPacket extends OSPFPacketHeader {
  version: 3;
  packetType: 1;
  /** Interface ID of the sender */
  interfaceId: number;
  /** Router priority */
  priority: number;
  /** Options (V6, E, R bits) */
  options: number;
  /** Hello interval */
  helloInterval: number;
  /** Dead interval */
  deadInterval: number;
  /** DR Router ID (not IP like v2) */
  designatedRouter: string;
  /** BDR Router ID */
  backupDesignatedRouter: string;
  /** Neighbor Router IDs */
  neighbors: string[];
}

// ─── OSPF Route Entry ────────────────────────────────────────────────

export type OSPFRouteType = 'intra-area' | 'inter-area' | 'external-type1' | 'external-type2'
  | 'nssa-external-type1' | 'nssa-external-type2';

export interface OSPFRouteEntry {
  /** Destination network */
  network: string;
  /** Subnet mask */
  mask: string;
  /** Route type */
  routeType: OSPFRouteType;
  /** Area where this route was learned (for intra/inter) */
  areaId: string;
  /** Primary next-hop IP (first ECMP path) */
  nextHop: string;
  /** Primary outgoing interface (first ECMP path) */
  iface: string;
  /** OSPF metric (cost) */
  cost: number;
  /** For type-2 external: path cost to ASBR (for tie-breaking) */
  type2Cost?: number;
  /** Advertising Router ID */
  advertisingRouter: string;
  /** ECMP: all equal-cost next-hop IPs (includes primary nextHop) */
  nextHops?: string[];
  /** ECMP: all equal-cost outgoing interfaces (includes primary iface) */
  ifaces?: string[];
}

// ─── Initial LSA Sequence Number ─────────────────────────────────────

export const OSPF_INITIAL_SEQUENCE_NUMBER = 0x80000001;
export const OSPF_MAX_SEQUENCE_NUMBER = 0x7FFFFFFF;
