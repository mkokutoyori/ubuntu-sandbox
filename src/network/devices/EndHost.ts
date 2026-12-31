/**
 * EndHost - Base class for end-user devices (PCs, servers)
 *
 * Implements the full L2/L3 network stack shared by all end-hosts:
 * - ARP resolution (RFC 826)
 * - IPv4 packet handling with proper encapsulation (RFC 791)
 * - ICMP echo request/reply (RFC 792)
 * - Default gateway for inter-subnet communication
 * - Real RTT measurement using PathClock.now()
 *
 * Subclasses (LinuxPC, WindowsPC) only implement terminal commands
 * and OS-specific output formatting.
 *
 * Encapsulation:
 *   Ethernet Frame
 *     ├─ ARP Packet (etherType 0x0806) — direct L2
 *     └─ IPv4 Packet (etherType 0x0800)
 *          └─ ICMP Packet (protocol 1)
 */

import { registerDeviceFamily } from './deviceFamilies';
import { reusePortHash } from '@/network/core/reusePortHash';
import { yieldWhenSliceIsSpent } from '@/events/CooperativeYield';
import { millisecondsSinceUtcMidnight, simulationNowMs } from '@/network/core/SystemClock';

import { PathClock } from '../core/time/PathClock';
import { awaitQuotedIcmpError, collectTraceHops, type TraceHopHooks, type TraceProbeOutcome } from './host/traceHops';
import { armEchoWait, type EchoOutcome } from './host/echoWait';
import { dhcpv6WireLength } from '../dhcpv6/Dhcpv6Codec';
import { Equipment } from '../equipment/Equipment';
import { buildEchoReply, ECHO_DATA_BYTES, ICMP_ECHO_HEADER_BYTES } from '../icmp/IcmpEcho';
import { stampAtHost } from '../layers/internet/Ipv4Options';
import {
  classifyIpv4Destination, decrementForForwarding, invalidSourceFor, ipv4HeaderProblem,
  addressesOnLink, connectedPrefixesOfPort, isDirectedBroadcast, martianSource, type ConnectedIpv4Prefix,
} from '../layers/internet/InternetLayer';
import { HOST_REDIRECT_POLICY, RedirectLimiter, redirectIsAcceptable, redirectIsDue, type RedirectPolicy } from '../layers/internet/IcmpRedirect';
import { linkDestinationFor } from '../layers/internet/Ipv4Egress';
import {
  newProtocolCounters, countIcmpIn, countIcmpOut, countIcmp6In, countIcmp6Out, tcpCounterName,
  type ProtocolCounters, type TcpCounterSuffix,
} from '../layers/internet/ProtocolCounters';
import { ipv6HeaderProblem, ipv6PacketBytes } from '../layers/internet/Ipv6Ingress';
import {
  fragmentIPv6, IPv6Reassembler, ipv6FragmentOf, ipv6SendRefusal, IPV6_REASSEMBLY_TIMEOUT_MS,
  IPV6_REASSEMBLY_HIGH_THRESHOLD_BYTES,
} from '../layers/internet/Ipv6Fragmentation';
import { Port } from '../hardware/Port';
import type { IPv4AddressOrigin, IPv6AddressEntry } from '../hardware/Port';
import { SocketTable } from '../core/SocketTable';
import {
  TcpStack, TCP_SOMAXCONN, DUAL_STACK, IPV4_ONLY, ipFamilyOf, wildcardAddressOf,
  type IpFamily, type TcpOptionPolicy, type TcpMibSink, type OwnerExit, type TcpEgress, type TcpOrigination,
  type TcpExchangeOptions, type TcpSocket,
  type TcpOpenAttempt,
} from '../tcp/TcpStack';
import { RFC_RETRY_POLICY, type TcpRetryPolicy } from '../tcp/TcpRetryPolicy';
import type { TcpEcnPolicy } from '../tcp/TcpEcn';
import type { ListenerIdentity } from '../tcp/ListenerSocketSink';
import { deliverIcmpv4ErrorToTcp, deliverIcmpv6ErrorToTcp } from '../tcp/IcmpErrorDelivery';
import type { DiffServField, HopLimit, TimeToLive, TtlFloor } from '../core/IpHeaderFields';
import type { TcpSegment, TcpDialFailure, TcpWireOutcome } from '../tcp/types';
import type { UdpChecksumInput } from '@/network/layers/transport/UdpChecksum';
import { isDialFailure, noFlags } from '../tcp/types';
import { computeUdpChecksum, stampUdpChecksum, stampUdpLiteChecksum } from '@/network/layers/transport/UdpChecksum';
import { UdpLiteEndpoint, type UdpLiteHost } from './udp/UdpLiteEndpoint';
import {
  acceptUdpDatagram, UDP_MAX_PAYLOAD_OVER_IPV4, UDP_MAX_PAYLOAD_OVER_IPV6,
} from '@/network/layers/transport/UdpInput';
import { bogusChecksum } from '@/network/layers/transport/L4Checksum';
import { dialTcp, parseDialAddress, type DialAddress } from '../tcp/dial';
import { PortNumber, PORT_ANY } from '../core/ports/PortNumber';
import { TimerSet } from '@/events/TimerSet';
import type { IEventBus } from '@/events/EventBus';
import { getDefaultScheduler, type IScheduler } from '@/events/Scheduler';
import { waitForEvent, WaitForEventTimeoutError } from '@/events/waitForEvent';
import {
  NeighborCache,
  NDP_MAX_MULTICAST_SOLICIT,
  DEFAULT_NEIGHBOR_PARAMETERS,
  type NeighborCacheEntry,
  type NeighborParameters,
} from './host/NeighborCache';
import {
  HostSignalStore,
  makeReadonlyHostObservables,
  projectArpTable,
  projectNdpTable,
  projectHostRoutes,
  type HostObservables,
} from './host/observables';
import { HostSignalRefreshActor } from './host/actors';
import {
  EthernetFrame, IPv4Packet, MACAddress, IPAddress, SubnetMask,
  ARPPacket, ICMPPacket, UDPPacket, type IPv4Option, type UDPLitePacket,
  ETHERTYPE_ARP, ETHERTYPE_IPV4, ETHERTYPE_IPV6,
  ICMPV6_PARAMETER_PROBLEM,
  IP_PROTO_ICMP, IP_PROTO_ICMPV6, IP_PROTO_TCP, IP_PROTO_UDP, IP_PROTO_UDPLITE, IP_PROTO_IPV6_FRAGMENT,
  nextIPv6FragmentId, createIPv4Packet, verifyIPv4Checksum, computeIPv4Checksum, ipv4HeaderBytesFor,
  // IPv6 types
  IPv6Address, IPv6Packet, ICMPv6Packet, NDPNeighborSolicitation, NDPNeighborAdvertisement,
  NDPRouterAdvertisement, NDPOptionPrefixInfo, NDPOptionMTU,
  createIPv6Packet, createNeighborSolicitation, createNeighborAdvertisement,
  createICMPv6EchoRequest, createICMPv6EchoReply, createRouterSolicitation, icmpv6TypeNumber,
  IPV6_ALL_NODES_MULTICAST, IPV6_ALL_ROUTERS_MULTICAST, addressTextWithoutScope,
} from '../core/types';
import {
  DEFAULT_IPV4_TTL, ipv4HeaderOptionsOf, requiresNamedInterface, sendOnNamedInterface,
  type Ipv4SendRequest,
} from '../layers/internet/Ipv4Egress';
import { selectIpv6SourceAddress } from '../layers/internet/Ipv6Egress';
import { RFC6724_POLICY, type DestinationPolicy, type DestinationSelectionPort } from '../layers/internet/DestinationSelection';
import {
  UDP_OVER_IPV4_HEADER_BYTES, UDP_OVER_IPV6_HEADER_BYTES, udpPayloadLength, type UdpEmissionOptions, type UdpSendRequest,
} from '../layers/transport/UdpEgress';
import type { HostIcmpEchoFailedPayload, HostIcmpEchoReplyPayload, HostIcmpUnreachablePayload } from './host/events';
import { icmpUnreachablePayload, icmpv6UnreachablePayload } from './host/icmpUnreachablePayload';
import type { IcmpExtensionObject } from '../icmp/IcmpExtensions';
import { Logger } from '../core/Logger';
import { strerror, type Errno } from '../core/Errno';
import { MTU } from '../core/constants';
import { PacketQueue } from '../core/PacketQueue';
import {
  buildICMPError,
  mayGenerateICMPError,
  icmpv6ErrorLength, mayGenerateICMPv6Error,
  ICMP_FRAG_REASSEMBLY_TIME_EXCEEDED,
  ICMP_UNREACH_NET,
  ICMP_UNREACH_PROTO,
  ICMP_UNREACH_PORT,
  ICMP_UNREACH_FRAG_NEEDED,
  ICMPV6_UNREACH_ADDRESS,
  ICMPV6_UNREACH_NO_ROUTE,
  ICMPV6_UNREACH_NOT_NEIGHBOUR,
  ICMPV6_EXCEEDED_HOP_LIMIT,
  ICMPV6_UNREACH_PORT,
  ICMPV6_EXCEEDED_REASSEMBLY,
  icmp6ReportOf,
  ICMPV6_PARAMPROB_HEADER_FIELD,
  ICMPV6_PARAMPROB_UNKNOWN_NEXT_HEADER,
  ICMP_TTL_EXPIRED_IN_TRANSIT,
  ICMP_REDIRECT_CODES,
  ICMP_REDIRECT_HOST,
  answersWithTcpReset,
  rejectTypeOf,
  udpSocketErrorFor,
  udpSocketErrorForV6,
  type Icmp6ErrorReport,
  type ICMPErrorType,
  type IcmpErrorQuote,
  RFC792_ICMP_ERROR_QUOTE,
} from '../core/IcmpErrors';
import { fragmentIPv4, fragmentKey, IPv4Reassembler, IPV4_FLAG_DF, ipv4SendRefusal, isIPv4Fragment } from '../core/Ipv4Fragmentation';
import { isMulticastIpv4 } from '../core/ip';
import { DNS_PORT } from '../dns/transport/DnsUdpTransport';
import { encodeDnsMessage, decodeDnsMessage } from '../dns/wire/DnsMessageCodec';
import type { DnsMessage } from '../dns/wire/DnsMessage';
import {
  nextDnsTransactionId,
  buildLegacyQueryMessage,
} from '../dns/compat/DnsWireCompat';
import type { DnsQueryOptions } from '../dns/compat/DnsWireCompat';
import { queryDnsOverTcp } from '../dns/transport/DnsTcpTransport';
import { queryDnsOverTls, DOT_PORT } from '../dns/transport/DnsTlsTransport';
import { queryDnsOverHttps, exchangeDnsOverHttps, DOH_PORT, DOH_PLAIN_PORT, type DnsHttpsPlan } from '../dns/transport/DnsHttpsTransport';
import { CertificateVerifier } from '../pki/CertificateVerifier';
import { HardwareProfile } from './host/hardware';
import { bootIdFor, machineIdFor } from './host/hardware/HardwareIdentity';
import { HostLifecycle } from './host/lifecycle';
import { SystemIdentity } from './host/identity';
import { DHCPClient } from '../dhcp/DHCPClient';
import { DHCPPacket, DHCP_WIRE_BYTES } from '../dhcp/DHCPPacket';
import { addressAnswersOnLink } from '../arp/AddressProbe';
import { WireDhcpChannel } from '../dhcp/DhcpServerChannel';
import { dhcpClientFrame, isDhcpReplyFor } from '../dhcp/DhcpClientFrame';
import type { DhcpIpEmission, DhcpUnicastTarget } from '../dhcp/types';
import { ISC_DHCLIENT_PERSONALITY } from '../dhcp/DhcpClientPersonality';
import type { DHCPClientIfaceState } from '../dhcp/types';
import {
  DHCPv6Packet, DHCPV6_OPTION, DHCPV6_STATUS, DHCPV6_IRT_DEFAULT, DHCPV6_IRT_INFINITY, DHCPV6_IRT_MINIMUM,
} from '../dhcpv6/DHCPv6Packet';
import { verifyReconfigure } from '../dhcpv6/Dhcpv6Reconfigure';
import { IP_PROTO_GRE } from '../gre/types';
import { IP_PROTO_ESP } from '../core/types';
import { IP_PROTO_IGMP } from '../igmp/types';
import { IgmpHostAgent } from '../igmp/IgmpHostAgent';
import { LldpAgent } from '../lldp/LldpAgent';
import { MvrpAgent } from '../mvrp/MvrpAgent';
import { MVRP_ETHERTYPE } from '../mvrp/MvrpPdu';
import { ETHERTYPE_LLDP, LLDP_MULTICAST_MAC } from '../lldp/types';
import type { LldpNeighbor } from '../lldp/LldpAgent';
import { sendDynamicUpdate } from '../dns/update/DynamicUpdateClient';
import { DnsClass, RRType } from '../dns/wire/RRType';
import { makeARecord } from '../dns/wire/ResourceRecord';

export interface GreDecapsulator {
  handleIp(inPort: string, srcIp: IPAddress, ipPkt: IPv4Packet): IPv4Packet | null;
}

// ─── Internal Types ────────────────────────────────────────────────

import type { ARPEntry } from '../core/types';
import { PortBindingPolicy } from '../core/ports/PortBindingPolicy';
import { VlanSubInterfaceTable, type VlanSubInterface } from '../layers/link/vlan/VlanSubInterfaces';
import type { ArrivalMacHeader } from '../layers/link/LinkLayer';

const CLIENT_DDNS_TTL = 1200;

interface OwnForwardDnsName {
  readonly zone: string;
  readonly server: string;
  readonly fqdn: string;
  readonly address: string;
}
export type { ARPEntry } from '../core/types';

/** Linux reachable time default (RFC 4861 §10): 30 seconds */
const NEIGHBOR_QUEUE_TIMEOUT_MS = 2000;
const NEIGHBOR_RETRANSMIT_MS = 1000;
const UNSPECIFIED_IPV4 = '0.0.0.0';
export const ARP_REACHABLE_TIME_MS = 30_000;
export const ARP_GC_STALE_TIME_MS = 60_000;
export const ARP_AGING_INTERVAL_MS = 5_000;
export const ARP_MCAST_SOLICIT = 3;
export const ARP_RETRANS_TIME_MS = 1_000;
export const ARP_DELAY_FIRST_PROBE_MS = 5_000;
export const ARP_UCAST_SOLICIT = 3;

/** Compute NUD (Neighbor Unreachability Detection) state from an ARP entry. */
export function getNUDState(entry: ARPEntry): string {
  if (entry.type === 'static') return 'PERMANENT';
  if (entry.type === 'failed') return 'FAILED';
  if (entry.probing !== undefined) return entry.probing.state === 'delay' ? 'DELAY' : 'PROBE';
  return simulationNowMs() - entry.timestamp < ARP_REACHABLE_TIME_MS ? 'REACHABLE' : 'STALE';
}

export interface IcmpRedirectNotice {
  from: IPAddress;
  gateway: IPAddress;
  code: number;
}

export interface PingResult {
  success: boolean;
  rttMs: number;
  ttl: number;
  ipId?: number;
  tos?: number;
  ipLen?: number;
  /** ICMP error message (e.g. "Time to live exceeded", "Destination unreachable") */
  error?: string;
  icmp6?: Icmp6ErrorReport;
  localError?: LocalSocketError;
  sendError?: Errno;
  seq: number;
  bytes: number;
  fromIP: string;
  redirects?: IcmpRedirectNotice[];
  replyOptions?: readonly IPv4Option[];
}

export interface TracerouteProbeResult {
  responded: boolean;
  rttMs?: number;
  ip?: string;
  unreachable?: boolean;
  icmpCode?: number;
  icmpType?: number;
  code?: HostIcmpUnreachablePayload['code'];
  extensions?: readonly IcmpExtensionObject[];
}

export type TraceProbeMethod =
  | { kind: 'icmp'; tos?: number }
  | { kind: 'default-udp'; port: number; tos?: number }
  | { kind: 'udp'; port: number; tos?: number }
  | { kind: 'tcp'; port: number; tos?: number }
  | { kind: 'raw'; protocol: number; tos?: number };

const LOOPBACK_ECHO_MTU = 65536;
const LOOPBACK_ECHO_RTT_MS = 0.01;

type LocalDelivery = 'delivered' | 'send-dropped' | 'send-rejected' | 'lost';

interface LoopbackLeg<P extends IPv4Packet | IPv6Packet> {
  readonly delivery: LocalDelivery;
  readonly packet: P;
}

interface OriginRoute {
  readonly iface: string;
  readonly nextHopIP: IPAddress;
  readonly source?: IPAddress | null;
}

type NeighbourResolver = (route: OriginRoute) => Promise<MACAddress | null>;

type Refusal = 'dropped' | 'rejected' | 'unroutable';

type Origination =
  | { readonly outcome: 'refused'; readonly packet: IPv4Packet; readonly refusal: Refusal; readonly unanswered: boolean }
  | { readonly outcome: 'lost'; readonly packet: IPv4Packet }
  | { readonly outcome: 'looped'; readonly packet: IPv4Packet }
  | { readonly outcome: 'routed'; readonly packet: IPv4Packet; readonly route: OriginRoute };

interface EchoSettlement {
  readonly id: number;
  readonly seq: number;
  readonly target: string;
  readonly sentAt: number;
  readonly timeoutMs: number;
  readonly bytes: number;
  readonly sendError?: Errno;
  readonly minimumRttMs?: number;
}

export interface ArpSocketPacket { readonly packet: ARPPacket; readonly unicast: boolean }

export interface RawArpSocket {
  send(packet: ARPPacket, destination: MACAddress): void;
  close(): void;
}

export interface EchoRoute {
  source: IPAddress | null;
  iface: string;
  mtu: number;
  mtuLocked: boolean;
}

export interface RouteException {
  readonly gateway: IPAddress | null;
  readonly mtu: number | null;
  readonly locked: boolean;
  readonly expiresInMs: number;
}

interface StoredRouteException {
  readonly redirect: { readonly gateway: IPAddress; readonly replaces: IPAddress; readonly iface: string } | null;
  readonly mtu: number | null;
  readonly locked: boolean;
  readonly expiresAt: number;
}

const MIN_PMTU = 552;
const PMTU_EXPIRES_MS = 600_000;
const REDIRECT_EXPIRES_MS = 300_000;

class IcmpErrorReply extends Error {
  constructor(message: string, readonly report?: Icmp6ErrorReport, readonly sendError?: Errno) {
    super(message);
  }
}

class SendRefusedError extends Error {
  constructor(readonly errno: Errno) {
    super(strerror(errno));
  }
}

class NeighbourUnreachableError extends Error {
  constructor(readonly source: IPAddress) {
    super(`Destination unreachable from ${source} code 1`);
  }
}

class LocalSendError extends Error {
  constructor(readonly failure: LocalSocketError) {
    super(strerror(failure.errno));
  }
}

export interface EchoOptions {
  dataSize?: number;
  tos?: number;
  df?: boolean;
  firstSeq?: number;
  ident?: number;
  socket?: TraceSocketOptions;
  pauseAfterErrorReplyMs?: number;
  ipOptions?: readonly IPv4Option[];
  pattern?: readonly number[];
}

export interface Echo6Options {
  dataSize?: number;
  pattern?: readonly number[];
  neverFragment?: boolean;
  hopLimit?: number;
  trafficClass?: number;
  flowLabel?: number;
  sourceIp?: IPv6Address;
  firstSeq?: number;
  ident?: number;
  pauseAfterErrorReplyMs?: number;
}

export interface RouterDiscoveryEvent {
  portName: string;
  packet: IPv6Packet;
  message: ICMPv6Packet;
}

export interface TraceSocketOptions {
  iface?: string;
  sourceIp?: IPAddress;
  sourceIp6?: IPv6Address;
  flowLabel?: number;
  sourcePort?: number;
  dontFragment?: boolean;
  direct?: boolean;
}

export type LocalSocketError = { readonly origin: 'local'; readonly errno: Errno; readonly mtu?: number };

export type UdpErrorReport =
  | LocalSocketError
  | {
    readonly origin: 'icmp'; readonly from: string; readonly errno: Errno;
    readonly timeExceeded: boolean; readonly mtu?: number; readonly replyTtl?: number; readonly rttMs: number;
  }
  | { readonly origin: 'none' };

const TRACE_UDP_DATA_BYTES = 32;
const TRACE_RAW_DATA_BYTES = 40;
const IPV6_NEXT_HEADER_OFFSET = 6;
const LOCAL_DELIVERY_RTT_MS = 0.02;
const ICMP_TYPE_TIME_EXCEEDED_VALUE = 11;

export interface TracerouteHopResult {
  hop: number;
  ip?: string;
  rttMs?: number;
  timeout: boolean;
  unreachable?: boolean;
  icmpCode?: number;
  probes: TracerouteProbeResult[];
}

// ─── UDP socket layer (RFC 768) ──────────────────────────────────────

/** A UDP datagram as delivered to a bound listener. */
export interface UdpDelivery {
  /** Interface the datagram arrived on ('lo' for local delivery). */
  inPort: string;
  sourceIP: IPAddress | IPv6Address;
  destinationIP: IPAddress | IPv6Address;
  udp: UDPPacket;
  /** Ethernet source MAC of the frame; undefined for loopback delivery. */
  sourceMAC?: string;
  ipOptions?: readonly IPv4Option[];
}

/** Callback invoked for every datagram delivered to a bound UDP port. */
export type UdpListener = (delivery: UdpDelivery) => void;

export interface UdpConnectOptions {
  localPort?: number;
  onDatagram?: UdpListener;
  source?: IPAddress | IPv6Address;
  processName?: string;
  pid?: number;
  uid?: number;
  ttl?: TimeToLive | HopLimit;
  diffServ?: DiffServField;
}

export interface TcpExchangeSocketOptions {
  sourcePort?: PortNumber;
  sourceIP?: IPAddress | IPv6Address;
  ttl?: TimeToLive | HopLimit;
  diffServ?: DiffServField;
  ttlFloor?: TtlFloor;
  shutdownWrite?: boolean;
  owner?: { pid: number; service?: string };
  halfOpen?: TcpSocket;
  keepHalfOpen?: boolean;
  allowHalfOpen?: boolean;
}

export interface ConnectedUdpSocket {
  readonly localPort: number;
  send(payload: Uint8Array): Errno | null;
  peekError(): Errno | null;
  close(): void;
}

interface ConnectedUdpPeer {
  readonly remote: string;
  readonly remotePort: number;
  pendingError: Errno | null;
}

// ─── IPv6 Neighbor Cache (RFC 4861) ─────────────────────────────────


export type { NeighborState, NeighborCacheEntry } from './host/NeighborCache';

// ─── IPv6 Routing Table Entry ────────────────────────────────────────

export interface HostIPv6RouteEntry {
  /** Network prefix */
  prefix: IPv6Address;
  /** Prefix length (0-128) */
  prefixLength: number;
  /** Next-hop IPv6 address (null for on-link) */
  nextHop: IPv6Address | null;
  /** Outgoing interface */
  iface: string;
  /** Route type */
  type: 'connected' | 'static' | 'default' | 'ra';
  learnedFrom?: 'ra';
  /** Metric */
  metric: number;
  expiresAtMs?: number;
  expiresInMs?: number;
  preference?: number;
}

// ─── Routing Table Types ──────────────────────────────────────────

export interface RouteRemovalFilter {
  readonly nextHop?: IPAddress | null;
  readonly metric?: number;
  readonly iface?: string;
}

export interface RouteAttributes {
  readonly protocol: string;
  readonly preferredSource?: IPAddress;
}

function survivesRemoval(route: HostRouteEntry, filter: RouteRemovalFilter): boolean {
  if (filter.nextHop === null && route.nextHop !== null) return true;
  if (filter.nextHop instanceof IPAddress && route.nextHop?.equals(filter.nextHop) !== true) return true;
  if (filter.metric !== undefined && route.metric !== filter.metric) return true;
  return filter.iface !== undefined && route.iface !== filter.iface;
}

export interface HostRouteEntry {
  /** Network destination (e.g. 192.168.2.0) */
  network: IPAddress;
  /** Subnet mask (e.g. 255.255.255.0) */
  mask: SubnetMask;
  /** Next-hop IP (null for directly connected — use destination directly) */
  nextHop: IPAddress | null;
  /** Outgoing interface name (e.g. eth0) */
  iface: string;
  /** Route type */
  type: 'connected' | 'static' | 'default';
  /** Metric (lower = preferred when prefix lengths are equal) */
  metric: number;
  /** Routing table this route belongs to; omitted/254 = main. */
  table?: number;
  /**
   * The route's interface has no carrier. Linux keeps such a route in the
   * table and flags it rather than withdrawing it — withdrawal is what
   * taking the interface administratively down does. `ip route` renders
   * the flag as a trailing `linkdown`.
   */
  linkdown?: boolean;
  preferredSource?: IPAddress;
  protocol?: string;
}

/** A policy-routing rule (`ip rule`): selects which table a lookup uses. */
export interface HostPolicyRule {
  priority: number;
  fromNetwork?: IPAddress;
  fromMask?: SubnetMask;
  toNetwork?: IPAddress;
  toMask?: SubnetMask;
  fwmark?: number;
  inverted?: boolean;
  suppressPrefixLength?: number;
  table: number;
}

export type HostPolicyRuleSpec = Omit<HostPolicyRule, 'priority'> & { priority?: number };

/**
 * Interfaces with no wire behind them. They never lose carrier, so the
 * link-derived route rules must not touch their routes.
 */
function isVirtualHostInterface(name: string): boolean {
  return /^(lo|dummy|tun|tap|gre|sit|br|bond|virbr|docker|veth)/i.test(name);
}

function pickBestRouteInTable(destInt: number, table: HostRouteEntry[]): HostRouteEntry | null {
  let bestRoute: HostRouteEntry | null = null;
  let bestPrefix = -1;
  for (const route of table) {
    const netInt = route.network.toUint32();
    const maskInt = route.mask.toUint32();
    const prefix = route.mask.toCIDR();
    if ((destInt & maskInt) === (netInt & maskInt)) {
      if (prefix > bestPrefix
        || (prefix === bestPrefix && bestRoute && route.metric < bestRoute.metric)) {
        bestPrefix = prefix;
        bestRoute = route;
      }
    }
  }
  return bestRoute;
}

/** `--to-destination`/`--to-source` as iptables/ip6tables accept them: a bare "ip" or "ip:port". */
// ─── EndHost ───────────────────────────────────────────────────────

export interface Dhcpv6ClientLease {
  serverDuid: string;
  iaid: number;
  address: string | null;
  prefix: { prefix: string; prefixLength: number } | null;
  t1: number;
  t2: number;
  preferredLifetime: number;
  validLifetime: number;
  serverUnicast: string | null;
  reconfigureKey: string | null;
}

export interface Dhcpv6InformationState {
  serverDuid: string;
  refreshSeconds: number;
  reconfigureKey: string | null;
}

const ICMP_TIMESTAMP_BYTES = 12;

const TRACE_IDENT_MEMORY = 64;

export interface RouterAdvertisementAcceptance {
  readonly accepted: boolean;
  readonly defaultRouter: boolean;
  readonly prefixInformation: boolean;
  readonly autoconfigure: boolean;
  readonly routerPreference: boolean;
  readonly linkMtu: boolean;
  readonly routeInformation: { readonly minPrefixLength: number; readonly maxPrefixLength: number } | null;
}

const ACCEPT_EVERY_ROUTER_ADVERTISEMENT: RouterAdvertisementAcceptance = {
  accepted: true, defaultRouter: true, prefixInformation: true, autoconfigure: true,
  routerPreference: true, linkMtu: true, routeInformation: { minPrefixLength: 0, maxPrefixLength: 128 },
};

const RA_DEFAULT_ROUTE_METRIC = 1024;
const RA_PREFIX_ROUTE_METRIC = 256;
const INFINITE_LIFETIME = 0xffffffff;

export interface DnsExchange {
  immediate(): DnsMessage | null;
  late(timeoutMs: number): Promise<DnsMessage | null>;
  close(): void;
}

export interface SealedDatagram {
  readonly packets: readonly IPv4Packet[];
  readonly pathMtu: number | null;
}

export interface OpenedDatagram {
  readonly packet: IPv4Packet;
  readonly arrival?: ArrivalMacHeader;
}

export abstract class EndHost extends Equipment {
  // ─── Socket Table (L4) ──────────────────────────────────────────
  /** Per-device socket table — tracks listening and established sockets */
  protected readonly socketTable: SocketTable = new SocketTable();

  /**
   * Les entrées `LISTEN` que le sink de `TcpStack` a posées lui-même.
   * Il ne retire que celles-là : les `socketTable.bind()` manuels qui
   * subsistent gardent exactement leur cycle de vie, si bien que cette
   * passe ne peut faire disparaître aucune ligne de `ss`.
   */
  private readonly sinkOwnedListeners = new Set<string>();

  /** Bound UDP ports → datagram listeners (RFC 768 socket layer). */
  private readonly udpListeners: Map<number, UdpListener> = new Map();
  protected udpLite: UdpLiteEndpoint | null = null;

  // ─── Hardware inventory ─────────────────────────────────────────
  /**
   * Faithful model of the host's physical hardware — CPU, memory, storage,
   * NICs, firmware. The single source of truth behind `lscpu`, `free`,
   * `/proc/*`, `dmidecode` and Windows `systeminfo`. Initialised from a
   * role-appropriate preset; replaceable via {@link setHardware}.
   */
  protected hardware: HardwareProfile;

  /**
   * Power & boot state machine — the source of truth for the host's boot
   * time and uptime, driving `uptime`, `w` and the `systeminfo` boot lines.
   */
  protected readonly lifecycle: HostLifecycle;

  /**
   * System identity & configuration — OS release, kernel, machine-id, time
   * zone and locale. The source of truth behind `uname`, `hostnamectl`,
   * `timedatectl`, `/etc/os-release`, `/etc/machine-id` and `/proc/version`.
   */
  protected readonly identity: SystemIdentity;

  kernelIdentity(): SystemIdentity['kernel'] {
    return this.identity.kernel;
  }

  // ─── IPv4 State ─────────────────────────────────────────────────
  /** ARP cache: IP string → { mac, iface, timestamp } */
  protected arpTable: Map<string, ARPEntry> = new Map();
  /** Packets held while the next hop's link-layer address is resolved. */
  protected readonly fwdQueue = new PacketQueue<IPv4Packet, string>();
  protected readonly ndpQueue = new PacketQueue<IPv6Packet, string>();
  private readonly inFlightNdpSolicitations: Set<string> = new Set();
  /** In-flight ARP solicitations for forwarding — dedup signal for
   *  fwdQueueAndResolve (replaces the pendingARPs map after Phase 5.5). */
  private readonly inFlightFwdARPs = new Map<string, number>();
  /** Reassembles fragments of datagrams addressed to this host (RFC 791 §3.2). */
  private readonly ipv4Reassembler = new IPv4Reassembler(
    (firstFragment, ingressPort) => {
      this.protocolCounters.ipReasmFails++;
      if (!firstFragment || !this.isLocalAddress(firstFragment.destinationIP)) return;
      this.sendICMPError(ingressPort ?? '', firstFragment, 'time-exceeded',
        ICMP_FRAG_REASSEMBLY_TIME_EXCEEDED);
    });
  private readonly ipv6Reassembler = new IPv6Reassembler({
    highThresholdBytes: () => this.ipv6FragmentHighThresholdBytes,
  });
  private readonly ipv6ReassemblyTimers = new Map<string, symbol>();

  protected get ipv6FragmentTimeoutMs(): number { return IPV6_REASSEMBLY_TIMEOUT_MS; }
  protected get ipv6FragmentHighThresholdBytes(): number { return IPV6_REASSEMBLY_HIGH_THRESHOLD_BYTES; }

  /** Monotonically increasing ICMP echo identifier */
  protected pingIdCounter: number = 0;
  /** Default gateway IP (set via `ip route add default via ...` or `route add`) */
  protected defaultGateway: IPAddress | null = null;
  /** Full routing table (connected + static + default) with LPM support */
  private _routingTable: HostRouteEntry[] = [];

  protected get routingTable(): HostRouteEntry[] { return this._routingTable; }

  protected set routingTable(table: HostRouteEntry[]) {
    this._routingTable = table;
    this.noteRoutesChanged();
  }

  protected addRouteEntry(entry: HostRouteEntry): void {
    this._routingTable.push(entry);
    this.noteRoutesChanged();
  }

  private noteRoutesChanged(): void {
    if (!this.hostSignalStore || !this.tcpv2 || !this.neighborCache) return;
    this._refreshRoutesSignal();
    this._refreshHostStatsSignal();
  }
  /** Non-main routing tables (`ip route add ... table <ID>`), keyed by table ID. */
  protected policyRoutingTables: Map<number, HostRouteEntry[]> = new Map();
  /** Policy-routing rules (`ip rule`), sorted ascending by priority. */
  protected policyRules: HostPolicyRule[] = [
    { priority: 0, table: 255 },
    { priority: 32766, table: 254 },
    { priority: 32767, table: 253 },
  ];

  // ─── IPv6 State (RFC 4861, RFC 8200) ─────────────────────────────
  protected readonly neighborCache = new NeighborCache(() => this.getScheduler(), {
    parameters: (iface) => this.neighborParameters(iface),
    onLearned: (ip, entry) => this.emitNdpLearned({
      ip, mac: entry.mac.toString(), iface: entry.iface,
    }),
    sendUnicastSolicit: (ip, entry) => this.sendUnicastNeighborSolicit(ip, entry),
  });
  /** Default IPv6 gateway (learned from RA or configured) */
  protected defaultGateway6: IPv6Address | null = null;
  /** IPv6 routing table */
  protected ipv6RoutingTable: HostIPv6RouteEntry[] = [];

  protected readonly tcpv2: TcpStack;
  protected readonly portBindingPolicy: PortBindingPolicy;

  // ─── DHCP Client (RFC 2131) ─────────────────────────────────────
  protected dhcpClient: DHCPClient;
  /** Track DHCP-configured interfaces for 'dynamic' display */
  protected dhcpInterfaces: Set<string> = new Set();

  // ─── IP Forwarding / NAT (for NAT-T topologies) ──────────────────
  /** Whether IPv4 forwarding is enabled (sysctl net.ipv4.ip_forward=1) */
  protected ipForwardEnabled: boolean = false;

  private broadcastEchoIgnored = true;
  private everyEchoIgnored = false;
  private bogusIcmpErrorsIgnored = true;

  private readonly protocolCounters: ProtocolCounters = newProtocolCounters();

  /**
   * Les datagrammes que cette machine RELAIE. MIB-II compte un relais
   * dans `ipForwDatagrams` et l'exclut d'`ipOutRequests` ; la file
   * d'attente ARP portant les deux origines, l'appartenance se marque
   * sur le datagramme lui-meme.
   */
  private readonly forwardedDatagrams = new WeakSet<IPv4Packet>();

  getProtocolCounters(): ProtocolCounters { return this.protocolCounters; }

  private bumpTcp(suffix: TcpCounterSuffix, family: IpFamily, by = 1): void {
    this.protocolCounters[tcpCounterName(suffix, family)] += by;
  }

  private readonly tcpMib: TcpMibSink = {
    activeOpen: (family) => this.bumpTcp('ActiveOpens', family),
    passiveOpen: (family) => this.bumpTcp('PassiveOpens', family),
    attemptFail: (family) => this.bumpTcp('AttemptFails', family),
    establishedReset: (family) => this.bumpTcp('EstabResets', family),
    establishedEntered: (family) => this.bumpTcp('CurrEstab', family),
    establishedLeft: (family) => this.bumpTcp('CurrEstab', family, -1),
    segmentIn: (family) => this.bumpTcp('InSegs', family),
    segmentOut: (family) => this.bumpTcp('OutSegs', family),
    retransmitted: (family) => this.bumpTcp('RetransSegs', family),
    inError: (checksum, family) => {
      this.bumpTcp('InErrs', family);
      if (checksum) this.bumpTcp('InCsumErrors', family);
    },
    outReset: (family) => this.bumpTcp('OutRsts', family),
  };

  ignoresBroadcastEcho(): boolean { return this.broadcastEchoIgnored; }
  setIgnoresBroadcastEcho(on: boolean): void { this.broadcastEchoIgnored = on; }
  ignoresEveryEcho(): boolean { return this.everyEchoIgnored; }
  setIgnoresEveryEcho(on: boolean): void { this.everyEchoIgnored = on; }
  ignoresBogusIcmpErrors(): boolean { return this.bogusIcmpErrorsIgnored; }
  setIgnoresBogusIcmpErrors(on: boolean): void { this.bogusIcmpErrorsIgnored = on; }

  protected kernelWarning(_message: string, _priority: 'warning' | 'info' = 'warning'): void {}

  /** Set by subclasses that own a real GreAgent, to decapsulate inbound GRE. */
  protected greAgent: GreDecapsulator | null = null;

  /**
   * Receiver-side IGMP (RFC 2236 §3). Lazily built so a host that never
   * joins a group carries no multicast state at all.
   */
  private _igmpHostAgent: IgmpHostAgent | null = null;
  private _lldpAgent: LldpAgent | null = null;
  private _mvrpAgent: MvrpAgent | null = null;

  /**
   * IPv4 host model (RFC 1122 §3.3.4.2).
   * - 'weak': accept packets destined to ANY local address, whatever the
   *   ingress interface — the Linux default behaviour.
   * - 'strong': only accept packets destined to the address of the ingress
   *   interface — the Windows (Vista+) default behaviour.
   */
  protected hostModel: 'weak' | 'strong' = 'weak';

  /** Default TTL for outgoing packets (Linux=64, Windows=128) */
  protected abstract readonly defaultTTL: number;
  protected abstract resolveHostForCommand(targetStr: string): Promise<IPAddress | null>;
  /**
   * IPv6 counterpart of `resolveHostForCommand` — default is a literal-only
   * parse (matches the historical `ping6`/`ping -6` behavior). Overridden
   * by `LinuxMachine` to also consult `/etc/hosts`/DNS via NSS, the same
   * way the IPv4 path already does.
   */
  protected async resolveHost6ForCommand(targetStr: string): Promise<IPv6Address | null> {
    try { return new IPv6Address(targetStr); } catch { return null; }
  }
  /** Default Hop Limit for IPv6 (typically same as TTL) */
  protected get defaultHopLimit(): number { return this.defaultTTL; }
  protected hopLimitTowards(_destination: IPv6Address): number { return this.defaultHopLimit; }
  protected neighborParameters(_iface: string): NeighborParameters { return DEFAULT_NEIGHBOR_PARAMETERS; }
  protected adoptAdvertisedLinkParameters(_portName: string, _advertisement: NDPRouterAdvertisement): void {}
  protected get udpDiscoversPathMtu(): boolean { return false; }
  protected tcpConnectDestination(remoteIp: string): string {
    return remoteIp;
  }

  protected get tcpEcnPolicy(): TcpEcnPolicy { return 'off'; }
  protected get tcpEcnFallsBack(): boolean { return true; }
  protected get tcpOptionPolicy(): TcpOptionPolicy { return { sack: true, timestamps: true, windowScaling: true }; }
  protected get tcpRestartsAfterIdle(): boolean { return true; }
  protected get tcpTimeWaitReuse(): number | null { return null; }
  protected get tcpFinWaitTimeoutMs(): number | null { return null; }
  protected get tcpRetryPolicy(): TcpRetryPolicy { return RFC_RETRY_POLICY; }
  protected get tcpListenBacklogLimit(): number { return TCP_SOMAXCONN; }

  // ─── Reactive plumbing (Phase 5) ──────────────────────────────────
  /** Owns scheduler-driven timers (ARP aging, echo waits). */
  protected readonly hostTimers = new TimerSet(() => this.getScheduler());
  /** Engine-private writable signal store. */
  private readonly hostSignalStore = new HostSignalStore();
  /** Read-only observables (arp, ndp, routes, tcp, stats). */
  readonly observables: HostObservables = makeReadonlyHostObservables(this.hostSignalStore);
  /** Bundled signal-refresh actor. */
  private hostSignalRefreshActor: HostSignalRefreshActor | null = null;

  // Counters that feed the host stats signal.
  private icmpEchosSent = 0;
  private icmpEchosReceived = 0;
  private icmpTimeouts = 0;
  private arpRequestsSent = 0;

  /** Optional scheduler override (Phase 5 — falls back to default). */
  private hostScheduler: IScheduler | null = null;
  setScheduler(scheduler: IScheduler | null): void {
    this.hostScheduler = scheduler;
    this.fwdQueue.setScheduler(scheduler);
    this.ndpQueue.setScheduler(scheduler);
  }
  protected getScheduler(): IScheduler {
    return this.hostScheduler ?? super.getScheduler();
  }

  /** Common host identity stamped on every `host.*` event. */
  protected hostRef() {
    return { deviceId: this.id, hostname: this.hostname };
  }

  override setEventBus(bus: IEventBus | null): void {
    super.setEventBus(bus);
    if (this.hostSignalRefreshActor) this.attachHostActors();
  }

  // ─── IGMP (receiver side, RFC 2236 §3) ───────────────────────────

  getIgmpHostAgent(): IgmpHostAgent {
    if (!this._igmpHostAgent) {
      this._igmpHostAgent = new IgmpHostAgent({
        id: this.id, name: this.name,
        getHostname: () => this.getHostname(),
        getPort: (n: string) => this.ports.get(n),
        sendFrame: (p: string, f: EthernetFrame) => { this.sendFrame(p, f); },
        sendIpv4Packet: (request) => this.sendIpv4Packet(request),
      }, () => this.getBus());
    }
    return this._igmpHostAgent;
  }

  // ─── LLDP (IEEE 802.1AB) ─────────────────────────────────────────

  /**
   * Un poste Linux parle LLDP comme n'importe quel équipement du LAN :
   * c'est ce qui lui permet de découvrir le commutateur auquel il est
   * câblé, et c'est ce que `networkctl lldp` affiche. Le moteur est le
   * même que celui des switches et des routeurs, seul l'hôte change
   * (`docs/PRD-networkctl.md` §7).
   */
  getLldpAgent(): LldpAgent {
    if (!this._lldpAgent) {
      this._lldpAgent = new LldpAgent({
        sendOnLink: (request: import('../layers/link/LinkLayer').LinkSendRequest) =>
          this.getLinkLayer().send(request),
        id: this.id, name: this.name,
        getHostname: () => this.getHostname(),
        getType: () => this.getType(),
        getPort: (n: string) => this.ports.get(n),
        getPorts: () => [...this.ports.values()],
        sendFrame: (p: string, f: EthernetFrame) => { this.sendFrame(p, f); },
        systemDescription: () => this.lldpSystemDescription(),
      } as never, () => this.getBus(), () => this.getScheduler());
      // networkd écoute par défaut (`LLDP=yes`) mais n'émet pas
      // (`EmitLLDP=no`) : un poste voit le commutateur auquel il est
      // câblé sans rien configurer, et n'encombre pas le LAN pour autant.
      // C'est l'inverse du défaut Cisco, où `lldp run` ouvre les deux.
      // L'émission se coupe AVANT l'activation : `setEnabled(true)` annonce
      // immédiatement, et une annonce partie ne se rattrape pas.
      for (const port of this.ports.values()) {
        this._lldpAgent.setPortTransmit(port.getName(), false);
      }
      this._lldpAgent.setEnabled(true);
      this._lldpAgent.start();
    }
    return this._lldpAgent;
  }

  getMvrpAgent(): MvrpAgent {
    if (!this._mvrpAgent) {
      this._mvrpAgent = new MvrpAgent({
        id: this.id,
        name: this.name,
        getHostname: () => this.getHostname(),
        getPort: (n: string) => this.ports.get(n),
        portNames: () => this.ports.keys(),
        sendOnLink: (request) => this.getLinkLayer().send(request),
        onVlanRegistered: () => {},
        onVlanDeregistered: () => {},
      }, () => this.getBus(), () => this.getScheduler());
      this._mvrpAgent.setEnabled(true);
      this._mvrpAgent.start();
    }
    return this._mvrpAgent;
  }

  protected declareVlanOverMvrp(parentPort: string, vid: number): void {
    const agent = this.getMvrpAgent();
    agent.configurePort(parentPort, { enabled: true, applicantOnly: true });
    agent.registerVlanMemberOn(parentPort, vid);
  }

  protected withdrawVlanFromMvrp(parentPort: string, vid: number): void {
    this._mvrpAgent?.deregisterVlanMemberOn(parentPort, vid);
  }

  protected lldpSystemDescription(): string { return this.getType(); }

  /** `EmitLLDP=` de systemd.network(5) — l'hôte annonce sa présence. */
  setLldpEmission(on: boolean): void {
    const agent = this.getLldpAgent();
    for (const port of this.ports.values()) agent.setPortTransmit(port.getName(), on);
    if (on) agent.advertiseAll('config-change');
  }

  /** Voisins LLDP, tous ports confondus ou sur un seul. */
  getLldpNeighbors(iface?: string): LldpNeighbor[] {
    const agent = this.getLldpAgent();
    return iface ? agent.getNeighborsOnPort(iface) : agent.getNeighbors();
  }

  /**
   * Join an IPv4 multicast group on an interface — the real receiver-side
   * action, emitting a genuine Membership Report on the wire.
   */
  joinMulticastGroup(iface: string, group: string): boolean {
    return this.getIgmpHostAgent().join(iface, group);
  }

  leaveMulticastGroup(iface: string, group: string): boolean {
    return this.getIgmpHostAgent().leave(iface, group);
  }

  listMulticastGroups(iface?: string): Array<{ iface: string; group: string }> {
    const all = this.getIgmpHostAgent().listMemberships();
    return (iface ? all.filter(m => m.iface === iface) : all)
      .map(({ iface: i, group }) => ({ iface: i, group }));
  }

  /**
   * Les groupes IPv6 auxquels chaque interface est abonnée.
   *
   * IPv6 n'a pas d'IGMP : l'équivalent est MLD (RFC 2710/3810), qui
   * n'existe pas ici. L'appartenance est donc tenue localement — ce qui
   * suffit à la RÉCEPTION, seul rôle qu'elle joue tant qu'aucun
   * commutateur ne fait de MLD snooping. Un routeur qui parle OSPFv3
   * s'abonne ainsi à `ff02::5`, exactement comme un vrai.
   */
  private ipv6Groups = new Map<string, Set<string>>();

  joinIPv6Group(iface: string, group: string): boolean {
    let g: IPv6Address;
    try { g = new IPv6Address(group); } catch { return false; }
    if (!g.isMulticast()) return false;
    if (!this.ports.has(iface)) return false;
    const cle = g.toString();
    const set = this.ipv6Groups.get(iface) ?? new Set<string>();
    set.add(cle);
    this.ipv6Groups.set(iface, set);
    return true;
  }

  learnIpv6Neighbor(iface: string, address: IPv6Address, mac: string): void {
    this.neighborCache.learnFromSource(address.toString(), new MACAddress(mac), iface, false);
  }

  leaveIPv6Group(iface: string, group: string): boolean {
    let g: IPv6Address;
    try { g = new IPv6Address(group); } catch { return false; }
    return this.ipv6Groups.get(iface)?.delete(g.toString()) ?? false;
  }

  listIPv6Groups(iface?: string): Array<{ iface: string; group: string }> {
    const out: Array<{ iface: string; group: string }> = [];
    for (const [i, set] of this.ipv6Groups) {
      if (iface && i !== iface) continue;
      for (const group of set) out.push({ iface: i, group });
    }
    return out;
  }

  protected isJoinedIPv6Group(iface: string, group: IPv6Address): boolean {
    return this.ipv6Groups.get(iface)?.has(group.toString()) ?? false;
  }

  /**
   * Send to an IPv6 group — what this stack was missing.
   *
   * `sendUdpDatagram6` resolved the next hop by NDP, which can never
   * succeed for `ff02::5`: a group has no neighbour to solicit. The
   * Ethernet destination DERIVES from the address (RFC 2464 §7), as on
   * the IPv4 side.
   *
   * The send happens on EVERY operational link carrying an address — a
   * group has no route — and the hop limit is 1 for link scope.
   */
  public sendIPv6ToGroup(
    group: IPv6Address,
    protocol: number,
    payload: unknown,
    payloadLength: number,
    iface?: string,
  ): boolean {
    if (!group.isMulticast()) return false;
    const dstMAC = group.toMulticastMAC();
    // A GROUP's scope is its second nibble (RFC 4291 §2.7), not the
    // `fe80::/10` prefix: `isLinkLocal()` is false for `ff02::5`.
    const onLink = group.isLinkLocalScopeMulticast();
    const hopLimit = onLink ? 1 : this.defaultHopLimit;
    let sent = false;
    for (const [name, port] of this.ports) {
      if (name === 'lo') continue;
      if (iface && name !== iface) continue;
      if (!port.isOperationallyUp() || !port.isIPv6Enabled()) continue;
      // A packet to a link-scoped group sources from the interface's
      // link-local address: that is what the neighbour replies to.
      const srcIP = onLink
        ? (port.getLinkLocalIPv6() ?? port.getGlobalIPv6())
        : (port.getGlobalIPv6() ?? port.getLinkLocalIPv6());
      if (!srcIP) continue;
      const charge = protocol === IP_PROTO_UDP && (payload as UDPPacket | undefined)?.type === 'udp'
        ? stampUdpChecksum(payload as UDPPacket, srcIP.toString(), group.toString())
        : protocol === IP_PROTO_UDPLITE && (payload as UDPLitePacket | undefined)?.type === 'udplite'
          ? stampUdpLiteChecksum(payload as UDPLitePacket, payloadLength, srcIP.toString(), group.toString())
          : payload;
      const ipPkt = createIPv6Packet(srcIP, group, protocol, hopLimit, charge, payloadLength);
      if (this.firewallFilter6(name, ipPkt, 'out') !== 'accept') continue;
      this.sendFrame(name, {
        srcMAC: port.getMAC(), dstMAC, etherType: ETHERTYPE_IPV6, payload: ipPkt,
      });
      sent = true;
    }
    return sent;
  }

  /** Attach (or rebind) the host signal-refresh actor to the current bus. */
  protected attachHostActors(): void {
    this.hostSignalRefreshActor?.stop();
    this.hostSignalRefreshActor = new HostSignalRefreshActor(this.getBus(), {
      getId: () => this.id,
      _refreshArpSignal: () => this._refreshArpSignal(),
      _refreshNdpSignal: () => this._refreshNdpSignal(),
      _refreshRoutesSignal: () => this._refreshRoutesSignal(),
      _refreshTcpSignal: () => this._refreshTcpSignal(),
      _refreshHostStatsSignal: () => this._refreshHostStatsSignal(),
    });
    this.hostSignalRefreshActor.start();
    this.startArpAgingTimer();
  }

  private arpAgingTimer: symbol | null = null;

  private startArpAgingTimer(): void {
    if (this.arpAgingTimer !== null) return;
    this.arpAgingTimer = this.hostTimers.setInterval(
      () => this.ageArpEntries(),
      ARP_AGING_INTERVAL_MS,
    );
  }

  private stopArpAgingTimer(): void {
    if (this.arpAgingTimer === null) return;
    this.hostTimers.clear(this.arpAgingTimer);
    this.arpAgingTimer = null;
  }

  protected ageArpEntries(): void {
    const now = simulationNowMs();
    let purged = false;
    for (const [ip, entry] of this.arpTable) {
      if (entry.type !== 'failed') continue;
      if (now - entry.timestamp > ARP_GC_STALE_TIME_MS) {
        this.arpTable.delete(ip);
        purged = true;
      }
    }
    if (purged) this._refreshArpSignal();
  }

  // ─── Actor-API: signal refresh helpers ─────────────────────────────

  /** [actor-API] Refresh the ARP signal from `this.arpTable`. */
  _refreshArpSignal(): void {
    this.hostSignalStore.arp.set(projectArpTable(this.arpTable));
  }

  /** [actor-API] Refresh the NDP signal from `this.neighborCache`. */
  _refreshNdpSignal(): void {
    this.hostSignalStore.ndp.set(projectNdpTable(this.neighborCache.snapshot()));
  }

  /** [actor-API] Refresh the routes signal from `this.routingTable`. */
  _refreshRoutesSignal(): void {
    this.hostSignalStore.routes.set(projectHostRoutes(this.routingTable));
  }

  /** [actor-API] Refresh the TCP listeners + connections signals. */
  _refreshTcpSignal(): void {
    const listeners = this.tcpv2.listListeners().map((l) => ({ ip: l.localIp, port: l.localPort }));
    this.hostSignalStore.tcpListeners.set(listeners);
    const sockets = this.tcpv2.listSockets().map((s) => ({
      localIp: s.localIp, localPort: s.localPort,
      remoteIp: s.remoteIp, remotePort: s.remotePort,
      side: s.passive ? 'server' as const : 'client' as const,
    }));
    this.hostSignalStore.tcpConnections.set(sockets);
  }

  /** [actor-API] Refresh the aggregate stats signal. */
  _refreshHostStatsSignal(): void {
    this.hostSignalStore.stats.set({
      arpCacheSize: this.arpTable.size,
      ndpCacheSize: this.neighborCache.size,
      routeCount: this.routingTable.length,
      tcpListeners: this.tcpv2.listListeners().length,
      tcpConnections: this.tcpv2.socketCount(),
      icmpEchosSent: this.icmpEchosSent,
      icmpEchosReceived: this.icmpEchosReceived,
      icmpTimeouts: this.icmpTimeouts,
      arpRequestsSent: this.arpRequestsSent,
    });
  }

  /** Bus emission helper for ICMP echo sent counter. */
  protected emitIcmpEchoSent(payload: {
    fromIp: string; toIp: string; id: number; seq: number; ttl: number; size: number;
  }): void {
    this.icmpEchosSent++;
    this.getBus().publish({
      topic: 'host.icmp.echo-sent',
      payload: { ...this.hostRef(), ...payload },
    });
    Logger.info(
      this.id, 'icmp:echo-sent',
      `${this.name}: ICMP echo #${payload.seq} → ${payload.toIp} (id=${payload.id}, ttl=${payload.ttl}, ${payload.size}B)`,
      payload,
    );
  }

  /** Bus emission helper for ICMP echo reply received. */
  protected emitIcmpEchoReply(payload: {
    fromIp: string; toIp: string; id: number; seq: number; ttl: number; rttMs: number;
    ipId?: number; tos?: number; ipLen?: number; options?: readonly IPv4Option[];
  }): void {
    this.icmpEchosReceived++;
    this.getBus().publish({
      topic: 'host.icmp.echo-reply',
      payload: { ...this.hostRef(), ...payload },
    });
    Logger.info(
      this.id, 'icmp:echo-reply',
      `${this.name}: ICMP reply from ${payload.fromIp} id=${payload.id} seq=${payload.seq} ttl=${payload.ttl} rtt=${payload.rttMs}ms`,
      payload,
    );
  }

  /** Bus emission helper for ICMP echo timeout. */
  protected emitIcmpEchoTimeout(payload: { toIp: string; id: number; seq: number }): void {
    this.icmpTimeouts++;
    this.getBus().publish({
      topic: 'host.icmp.echo-timeout',
      payload: { ...this.hostRef(), ...payload },
    });
    Logger.warn(
      this.id, 'icmp:echo-timeout',
      `${this.name}: ICMP timeout for ${payload.toIp} id=${payload.id} seq=${payload.seq}`,
      payload,
    );
  }

  private readonly traceIdents = new Set<number>();

  /** Bus emission helper for ICMP echo failed (TTL exceeded / unreachable). */
  protected emitIcmpEchoFailed(payload: {
    fromIp: string; toIp: string; id: number; seq: number; reason: string; icmp6?: Icmp6ErrorReport;
  }): void {
    this.getBus().publish({
      topic: 'host.icmp.echo-failed',
      payload: { ...this.hostRef(), ...payload },
    });
    if (payload.id === -1 || this.traceIdents.has(payload.id)) return;
    Logger.warn(
      this.id, 'icmp:echo-failed',
      `${this.name}: ICMP echo to ${payload.toIp} failed (${payload.reason}) id=${payload.id} seq=${payload.seq}`,
      payload,
    );
  }

  private publishIcmpUnreachable(ipPkt: IPv4Packet, icmp: ICMPPacket): void {
    this.getBus().publish({
      topic: 'host.icmp.unreachable',
      payload: icmpUnreachablePayload(this.hostRef(), ipPkt, icmp),
    });
  }

  private publishIcmpv6Unreachable(ipv6: IPv6Packet, icmpv6: ICMPv6Packet): void {
    this.getBus().publish({
      topic: 'host.icmp.unreachable',
      payload: icmpv6UnreachablePayload(this.hostRef(), ipv6, icmpv6),
    });
  }

  /** Bus emission helper for ARP entry learned. */
  protected emitArpLearned(payload: {
    ip: string; mac: string; iface: string; source: 'reply' | 'gratuitous' | 'request' | 'static';
  }): void {
    this.getBus().publish({
      topic: 'host.arp.entry-learned',
      payload: { ...this.hostRef(), ...payload },
    });
  }

  private readonly solicitedNeighbours = new Set<string>();

  private readonly addressesUnderProbe = new Map<string, { readonly iface: string; answered: boolean }>();

  protected acceptsUnsolicitedArp(_iface: string, _sender: IPAddress, _gratuitousOrReply: boolean): boolean {
    return false;
  }

  protected announcesAssignedAddress(): boolean {
    return true;
  }

  /** Bus emission helper for ARP request sent. */
  protected emitArpRequestSent(iface: string, targetIp: string): void {
    this.solicitedNeighbours.add(targetIp);
    this.arpRequestsSent++;
    this.getBus().publish({
      topic: 'host.arp.request-sent',
      payload: { ...this.hostRef(), iface, targetIp },
    });
    Logger.info(
      this.id, 'arp:request',
      `${this.name}: who-has ${targetIp} (via ${iface})`,
      { iface, targetIp },
    );
  }

  /** Bus emission helper for NDP entry learned (IPv6 equivalent of ARP learn). */
  protected emitNdpLearned(payload: { ip: string; mac: string; iface: string }): void {
    this.getBus().publish({
      topic: 'host.ndp.entry-learned',
      payload: { ...this.hostRef(), ...payload },
    });
  }

  /** Bus emission helper for host.routing.route-added. */
  protected emitRouteAdded(payload: {
    destination: string; mask: string; gateway: string | null; iface: string;
    metric: number; type: string;
  }): void {
    this.getBus().publish({
      topic: 'host.routing.route-added',
      payload: { ...this.hostRef(), ...payload },
    });
  }

  /** Bus emission helper for host.routing.route-removed. */
  protected emitRouteRemoved(payload: { destination: string; mask: string; iface: string }): void {
    this.getBus().publish({
      topic: 'host.routing.route-removed',
      payload: { ...this.hostRef(), ...payload },
    });
  }

  constructor(type: any, name: string, x: number, y: number) {
    super(type, name, x, y);
    const hostBase = {
      sendOnLink: (request: import('../layers/link/LinkLayer').LinkSendRequest) =>
        this.getLinkLayer().send(request),
      id: this.id, name: this.name,
      getHostname: () => this.getHostname(),
      getPort: (n: string) => this.getPort(n),
      getPorts: () => this.getPorts(),
      isLocalAddress: (ip: IPAddress) => this.isLocalAddress(ip),
      isLocalAddress6: (ip: IPv6Address) => this.isLocalAddress6(ip),
      sendFrame: (p: string, f: EthernetFrame) => { this.sendFrame(p, f); },
      resolveRoute: (targetIp: string) => {
        const addr = IPAddress.tryParse(targetIp);
        if (!addr) return null;
        const r = this.resolveRoute(addr);
        if (!r) return null;
        return { iface: r.port.getName(), nextHopIp: r.nextHopIP.toString(), sourceIp: r.source?.toString() };
      },
      resolveRoute6: (targetIp: string) => {
        const r = this.resolveIPv6Route(new IPv6Address(targetIp));
        if (!r) return null;
        return { iface: r.port.getName(), nextHopIp: r.nextHopIP.toString() };
      },
      localAddress6: (iface: string, remoteIp: string) => {
        const port = this.getPort(iface);
        if (!port) return null;
        const src = selectIpv6SourceAddress(port, new IPv6Address(remoteIp));
        return src ? src.toString() : null;
      },
      sendIpv4FrameArpAware: (outPortName: string, ipPkt: IPv4Packet, nextHopIP: IPAddress) =>
        this.sendIpv4FrameArpAware(outPortName, ipPkt, nextHopIP),
      sendIpv6FrameNdpAware: (outPortName: string, ipPkt: IPv6Packet, nextHopIP: IPv6Address) =>
        this.sendIpv6FrameNdpAware(outPortName, ipPkt, nextHopIP),
      adviseNegative: (nextHopIp: string) => this.reprobeNeighbour(nextHopIp),
      neighbourResolved: (nextHopIp: string) => this.resolvedNeighbour(nextHopIp) !== undefined,
      neighbourPatienceMs: () => {
        const { attempts, spacingMs } = this.arpSolicitPolicy(NEIGHBOR_QUEUE_TIMEOUT_MS);
        return attempts * spacingMs;
      },
      originate: (packet: IPv4Packet | IPv6Packet, egress: TcpEgress | null) => this.originateSegment(packet, egress),
      defaultTtl: (family: string) => family === 'ipv6' ? this.defaultHopLimit : this.defaultTTL,
      pathMtu: (remoteIp: string, linkMtu: number) => {
        const destination = remoteIp.includes(':') ? IPv6Address.tryParse(remoteIp) : IPAddress.tryParse(remoteIp);
        return destination ? this.pathMtuTo(destination, linkMtu) : linkMtu;
      },
      ecnPolicy: () => this.tcpEcnPolicy,
      connectDestination: (remoteIp) => this.tcpConnectDestination(remoteIp),
      ecnFallback: () => this.tcpEcnFallsBack,
      optionPolicy: () => this.tcpOptionPolicy,
      restartsAfterIdle: () => this.tcpRestartsAfterIdle,
      timeWaitReuse: () => this.tcpTimeWaitReuse,
      finWaitTimeoutMs: () => this.tcpFinWaitTimeoutMs,
      retryPolicy: () => this.tcpRetryPolicy,
      listenBacklogLimit: () => this.tcpListenBacklogLimit,
      mib: this.tcpMib,
      nowMs: () => this.getSystemClockMs(),
    };
    this.tcpv2 = new TcpStack(hostBase, () => this.getBus(), () => this.getScheduler());
    this.tcpv2.setClosedPortAnswers((portName) => this.answersForClosedPorts(portName));
    this.tcpv2.start();
    this.attachListenerProjection();
    const platform = String(type).includes('windows') ? 'windows' : 'linux';
    this.portBindingPolicy = platform === 'windows' ? PortBindingPolicy.windows() : PortBindingPolicy.linux();
    this.socketTable.setBindingPolicy(this.portBindingPolicy);
    this.tcpv2.setBindingPolicy(this.portBindingPolicy);
    this.hardware = HardwareProfile.defaultFor(
      String(type).includes('server') ? 'server' : 'workstation',
      platform,
    );
    this.hardware.identify(this.name);
    this.lifecycle = new HostLifecycle(this.getMonotonicClockMs());
    this.lifecycle.bindClock(() => this.getMonotonicClockMs(), () => this.getSystemClockMs());
    this.lifecycle.attachBus(this.getBus(), this.id, name);
    this.identity = String(type).includes('windows')
      ? (String(type).includes('server') ? SystemIdentity.windowsServer() : SystemIdentity.windows())
      : SystemIdentity.ubuntu();
    this.identity.machineId = machineIdFor(this.name);
    this.identity.bootId = bootIdFor(this.name);
    this.identity.attachBus(this.getBus(), this.id);
    this.attachHostActors();
    this.dhcpClient = new DHCPClient(
      (iface: string) => {
        const port = this.ports.get(iface);
        return port ? port.getMAC().toString() : '00:00:00:00:00:00';
      },
      (iface: string, ip: string, mask: string, gateway: string | null, origin: IPv4AddressOrigin = 'dhcp') => {
        this.configureInterface(iface, new IPAddress(ip), new SubnetMask(mask), origin);
        // A configuration that carries no router option — APIPA, or a pool
        // without `default-router` — takes the DHCP-installed gateway away
        // with it. A gateway the operator set by hand is not the client's
        // to remove.
        if (gateway) this.setDefaultGateway(new IPAddress(gateway), 'dhcp');
        else if (this.defaultGatewayOrigin === 'dhcp') this.clearDefaultGateway();
        this.dhcpInterfaces.add(iface);
        this.onDhcpLeaseConfigured(iface);
        this.registerOwnForwardDnsName(iface);
      },
      (iface: string) => {
        this.withdrawOwnForwardDnsName(this.ownForwardDnsRegistration(iface));
        const port = this.ports.get(iface);
        if (port) port.clearIP();
        // Remove connected route for this interface
        this.routingTable = this.routingTable.filter(
          r => !(r.type === 'connected' && r.iface === iface)
        );
        this.defaultGateway = null;
        this.defaultGatewayOrigin = null;
        this.routingTable = this.routingTable.filter(r => r.type !== 'default');
        this.dhcpInterfaces.delete(iface);
        this.onDhcpLeaseReleased(iface);
      },
    );
    this.dhcpClient.setClock(() => this.getSystemClockMs());
    this.dhcpClient.setBroadcastFlag(false);
    this.dhcpClient.setPersonality(ISC_DHCLIENT_PERSONALITY);
    this.dhcpClient.setLinkLocalAutoconfiguration(() => this.linkLocalAutoconfigurationEnabled());
    this.dhcpClient.setLinkLocalProber((iface, ip) => this.addressAnsweredOnLink(iface, ip));
    this.dhcpClient.setLinkLocalAnnouncer((iface, ip) => { this.sendGratuitousArp(iface, new IPAddress(ip)); });
    this.dhcpClient.setEventBus(this.getBus());
    this.dhcpClient.setHostnameProvider(() => this.getHostname());
    this.dhcpClient.setForwardRegistrationPolicy(() => this.registersOwnForwardDns());
    this.dhcpClient.setWireChannelFactory((iface) => this.getDhcpWireChannel(iface));
    this.dhcpClient.setServerObservationRecorder((iface, serverIp, serverMac) => {
      if (!serverMac || serverIp === '0.0.0.0') return;
      try {
        this.arpTable.set(serverIp, {
          mac: new MACAddress(serverMac),
          iface,
          timestamp: simulationNowMs(),
          type: 'dynamic',
        });
      } catch { /* malformed MAC */ }
    });
  }

  private dhcpWireChannels = new Map<string, WireDhcpChannel>();

  private getDhcpWireChannel(iface: string): WireDhcpChannel | null {
    const port = this.ports.get(iface);
    if (!port) return null;
    let channel = this.dhcpWireChannels.get(iface);
    if (!channel) {
      channel = new WireDhcpChannel(iface, (ifc, pkt, target) => this.sendWireDhcpFrame(ifc, pkt, target));
      this.dhcpWireChannels.set(iface, channel);
      this.ensureDhcpUdp68Listener();
    }
    return channel;
  }

  /**
   * Single UDP/68 listener feeding the per-interface wire channels.
   * All client-side RFC 2131 validation (xid, chaddr, expected message
   * type) lives in WireDhcpChannel.exchange().
   */
  private ensureDhcpUdp68Listener(): void {
    if (this.udpListeners.has(68)) return;
    this.udpListeners.set(68, (dgram) => {
      const pkt = dgram.udp.payload;
      if (pkt instanceof DHCPPacket) {
        this.dhcpWireChannels.get(dgram.inPort)?.deliver(pkt, dgram.sourceMAC);
      }
    });
  }

  protected onDhcpLeaseConfigured(_iface: string): void {}

  protected registersOwnForwardDns(): boolean { return false; }

  private ownForwardDnsRegistration(iface: string): OwnForwardDnsName | null {
    if (!this.registersOwnForwardDns()) return null;
    const lease = this.dhcpClient.getState(iface)?.lease;
    if (!lease) return null;
    const zone = (lease.domainName ?? '').trim();
    const server = lease.dnsServers[0];
    const label = this.getHostname().split('.')[0].trim();
    if (!zone || !server || !label) return null;
    return { zone, server, fqdn: `${label}.${zone}`, address: lease.ipAddress };
  }

  private registerOwnForwardDnsName(iface: string): void {
    const own = this.ownForwardDnsRegistration(iface);
    if (!own) return;
    void sendDynamicUpdate(this, new IPAddress(own.server), {
      zone: own.zone,
      zoneClass: DnsClass.IN,
      prerequisites: [],
      updates: [
        { kind: 'delete-rrset', name: own.fqdn, type: RRType.A },
        { kind: 'add', record: makeARecord(own.fqdn, CLIENT_DDNS_TTL, own.address) },
      ],
    });
  }

  private withdrawOwnForwardDnsName(own: OwnForwardDnsName | null): void {
    if (!own) return;
    void sendDynamicUpdate(this, new IPAddress(own.server), {
      zone: own.zone,
      zoneClass: DnsClass.IN,
      prerequisites: [],
      updates: [
        { kind: 'delete-record', record: makeARecord(own.fqdn, 0, own.address) },
      ],
    });
  }

  /**
   * The v6 counterpart of the hook above. The DHCPv6 client read only
   * the address from its REPLY, so the name servers and domain it
   * carried were dropped on arrival.
   */
  protected onDhcpv6LeaseConfigured(
    _iface: string, _dnsServers: readonly string[], _domainName: string | null,
  ): void {}

  private sendWireDhcpFrame(iface: string, pkt: DHCPPacket, target?: DhcpUnicastTarget): void {
    const port = this.ports.get(iface);
    if (!port) return;
    this.sendFrame(iface, dhcpClientFrame(pkt, port.getMAC(), target, this.dhcpIpEmission()));
  }

  protected dhcpIpEmission(): DhcpIpEmission { return { ttl: this.defaultTTL }; }

  protected onDhcpLeaseReleased(_iface: string): void {}

  // ─── DHCPv6 client (RFC 8415) ─────────────────────────────────
  // A one-shot SOLICIT->ADVERTISE->REQUEST->REPLY exchange rather than a
  // full stateful FSM (no RENEW/REBIND background timers) — enough for a
  // client to obtain a real, wire-negotiated address from a DHCPv6Server.
  private dhcpv6Inbox: Map<string, DHCPv6Packet[]> = new Map();
  private dhcpv6XidCounter = 1;
  private dhcpv6Leases: Map<string, Dhcpv6ClientLease> = new Map();
  private dhcpv6Information: Map<string, Dhcpv6InformationState> = new Map();
  private dhcpv6InformationTimers: Map<string, number> = new Map();
  private dhcpv6Busy = false;
  private dhcpv6ReconfigureCounters = { accepted: 0, discarded: 0 };

  getDhcpv6ReconfigureCounters(): Readonly<{ accepted: number; discarded: number }> {
    return { ...this.dhcpv6ReconfigureCounters };
  }

  getDhcpv6Information(iface: string): Readonly<Dhcpv6InformationState> | null {
    return this.dhcpv6Information.get(iface) ?? null;
  }

  private handleDhcpv6Reconfigure(iface: string, pkt: DHCPv6Packet, destination: IPAddress | IPv6Address): void {
    const discard = () => { this.dhcpv6ReconfigureCounters.discarded++; };
    if (this.dhcpv6Busy) return;
    const lease = this.dhcpv6Leases.get(iface);
    const info = this.dhcpv6Information.get(iface);
    const serverDuid = lease?.serverDuid ?? info?.serverDuid ?? null;
    const key = lease?.reconfigureKey ?? info?.reconfigureKey ?? null;
    if (!key || destination instanceof IPv6Address === false || (destination as IPv6Address).isMulticast()) return discard();
    if (pkt.serverDuid !== serverDuid || pkt.clientDuid !== this.buildDhcpv6ClientDuid(iface)) return discard();
    if (!pkt.reconfigureMessage || !verifyReconfigure(pkt, key)) return discard();
    this.dhcpv6ReconfigureCounters.accepted++;
    this.dhcpv6Busy = true;
    try {
      if (pkt.reconfigureMessage === 'RENEW') this.renewDhcpv6Lease(iface);
      else if (pkt.reconfigureMessage === 'REBIND') this.rebindDhcpv6Lease(iface);
      else this.fetchDhcpv6Information(iface);
    } finally {
      this.dhcpv6Busy = false;
    }
  }

  private ensureDhcpv6Udp546Listener(): void {
    if (this.udpListeners.has(546)) return;
    this.udpListeners.set(546, (dgram) => {
      const pkt = dgram.udp.payload;
      if (pkt instanceof DHCPv6Packet && pkt.msgType === 'RECONFIGURE') {
        this.handleDhcpv6Reconfigure(dgram.inPort, pkt, dgram.destinationIP);
        return;
      }
      if (pkt instanceof DHCPv6Packet) {
        const box = this.dhcpv6Inbox.get(dgram.inPort) ?? [];
        box.push(pkt);
        this.dhcpv6Inbox.set(dgram.inPort, box);
      }
    });
  }

  private buildDhcpv6ClientDuid(iface: string): string {
    return `00:03:00:01:${this.ports.get(iface)!.getMAC().toString()}`;
  }

  private sendDhcpv6Frame(iface: string, pkt: DHCPv6Packet, unicastTo: string | null = null): void {
    const port = this.ports.get(iface);
    const srcIp = port?.getLinkLocalIPv6();
    if (!port || !srcIp) return;
    if (unicastTo) this.resolveNdpSync(new IPv6Address(unicastTo));
    if (unicastTo && this.neighborCache.get(unicastTo) && this.sendUdpDatagram6(new IPv6Address(unicastTo), 547, 546, pkt, dhcpv6WireLength(pkt))) return;
    const dst = new IPv6Address('ff02::1:2');
    const udp: UDPPacket = {
      type: 'udp', sourcePort: 546, destinationPort: 547, length: 8 + dhcpv6WireLength(pkt), checksum: 0, payload: pkt,
    };
    const ipPkt = createIPv6Packet(
      srcIp, dst, IP_PROTO_UDP, 1,
      stampUdpChecksum(udp, srcIp.toString(), dst.toString()), udp.length);
    this.sendFrame(iface, {
      srcMAC: port.getMAC(), dstMAC: dst.toMulticastMAC(), etherType: ETHERTYPE_IPV6, payload: ipPkt,
    });
  }

  /**
   * Fetch a DHCPv6 lease because an advertisement asked for one. Skipped
   * when the interface already holds one: an advertisement arrives on
   * every solicitation and every link-up.
   */
  private requestDhcpv6LeaseIfNeeded(iface: string): void {
    const port = this.ports.get(iface);
    if (!port) return;
    if (port.getIPv6Addresses().some((e) => e.origin === 'dhcpv6')) return;
    try { this.requestDhcpv6Lease(iface); } catch { /* pas de serveur : on reste sans bail */ }
  }

  /**
   * Fetch the other configuration once per interface, for the O flag.
   * An attempt that brought nothing back does not count: marking it
   * would leave a host that booted before its server silent for good,
   * whereas the M flag's guard — already holding a lease — self-corrects.
   */
  private requestDhcpv6InfoIfNeeded(iface: string): void {
    if (this.dhcpv6InfoRequested.has(iface)) return;
    try {
      if (this.fetchDhcpv6Information(iface) === null) return;
    } catch { return; }
    this.dhcpv6InfoRequested.add(iface);
  }

  private dhcpv6InfoRequested = new Set<string>();

  /**
   * Stateless DHCPv6: INFORMATION-REQUEST → REPLY (RFC 8415 §18.2.6).
   * No IA and no lease — the client asks for no address and the server
   * retains nothing.
   */
  requestDhcpv6Information(iface: string, verbose = false): string {
    const port = this.ports.get(iface);
    if (!port) return verbose ? `${iface}: no such interface` : '';

    const servers = this.fetchDhcpv6Information(iface);
    if (!verbose) return '';
    if (servers === null) {
      return ['DHCPv6 INFORMATION-REQUEST', 'No DHCPv6 REPLY received'].join('\n');
    }
    return ['DHCPv6 INFORMATION-REQUEST', servers.length > 0
      ? `DHCPv6 REPLY with nameserver ${servers.join(', ')}`
      : 'DHCPv6 REPLY with no configuration'].join('\n');
  }

  /** The exchange itself; `null` when no REPLY came back. */
  private fetchDhcpv6Information(iface: string): readonly string[] | null {
    const port = this.ports.get(iface);
    if (!port) return null;
    if (!port.isIPv6Enabled()) port.enableIPv6();
    this.ensureDhcpv6Udp546Listener();

    const clientDuid = this.buildDhcpv6ClientDuid(iface);
    const request = DHCPv6Packet.createInformationRequest(clientDuid, this.nextDhcpv6Xid());
    request.optionRequest = [DHCPV6_OPTION.DNS_SERVERS, DHCPV6_OPTION.DOMAIN_LIST, DHCPV6_OPTION.INFORMATION_REFRESH_TIME];
    request.reconfigureAccept = true;
    const reply = this.exchangeDhcpv6(iface, request);
    if (!reply) return null;

    const advertised = reply.informationRefreshTime ?? DHCPV6_IRT_DEFAULT;
    const refreshSeconds = advertised === DHCPV6_IRT_INFINITY ? advertised : Math.max(DHCPV6_IRT_MINIMUM, advertised);
    this.dhcpv6Information.set(iface, {
      serverDuid: reply.serverDuid!, refreshSeconds,
      reconfigureKey: reply.reconfigureAccept && reply.authentication?.type === 1 ? reply.authentication.value : null,
    });
    this.scheduleDhcpv6InformationRefresh(iface, refreshSeconds);
    this.onDhcpv6LeaseConfigured(iface, reply.dnsServers ?? [], reply.domainList?.[0] ?? null);
    return reply.dnsServers ?? [];
  }

  private scheduleDhcpv6InformationRefresh(iface: string, seconds: number): void {
    const previous = this.dhcpv6InformationTimers.get(iface);
    if (previous !== undefined) this.getScheduler().clear(previous);
    this.dhcpv6InformationTimers.delete(iface);
    if (seconds === DHCPV6_IRT_INFINITY) return;
    this.dhcpv6InformationTimers.set(iface, this.getScheduler().setTimeout(() => {
      this.dhcpv6InformationTimers.delete(iface);
      this.fetchDhcpv6Information(iface);
    }, seconds * 1000));
  }

  /** Real DHCPv6 SOLICIT->ADVERTISE->REQUEST->REPLY (or SOLICIT->REPLY with Rapid Commit). Returns a verbose transcript, or '' on failure/no verbose. */
  requestDhcpv6Lease(iface: string, verbose = false, options: { rapidCommit?: boolean; prefixDelegation?: boolean } = {}): string {
    const port = this.ports.get(iface);
    if (!port) return verbose ? `${iface}: no such interface` : '';
    if (!port.isIPv6Enabled()) port.enableIPv6();
    this.ensureDhcpv6Udp546Listener();

    const clientDuid = this.buildDhcpv6ClientDuid(iface);
    const iaid = 1;
    const xid = this.nextDhcpv6Xid();
    const lines: string[] = [];

    const solicit = DHCPv6Packet.createSolicit(clientDuid, iaid, xid);
    solicit.rapidCommit = options.rapidCommit === true;
    solicit.optionRequest = [DHCPV6_OPTION.DNS_SERVERS, DHCPV6_OPTION.DOMAIN_LIST];
    solicit.reconfigureAccept = true;
    if (options.prefixDelegation) solicit.prefixDelegations = [{ iaid, t1: 0, t2: 0, prefixes: [] }];
    this.dhcpv6Inbox.set(iface, []);
    this.sendDhcpv6Frame(iface, solicit);
    if (verbose) lines.push('DHCPv6 SOLICIT');

    let reply = (this.dhcpv6Inbox.get(iface) ?? [])
      .find(p => p.msgType === 'REPLY' && p.transactionId === xid && p.rapidCommit);
    if (!reply) {
      const advertise = (this.dhcpv6Inbox.get(iface) ?? [])
        .find(p => p.msgType === 'ADVERTISE' && p.transactionId === xid
          && (p.ia?.addresses[0] || p.prefixDelegations[0]?.prefixes[0]));
      if (!advertise) return verbose ? [...lines, 'No DHCPv6 ADVERTISE received'].join('\n') : '';
      if (verbose) lines.push(`DHCPv6 ADVERTISE of ${advertise.ia?.addresses[0]?.address ?? advertise.prefixDelegations[0].prefixes[0].prefix}`);

      const request = DHCPv6Packet.createClientMessage(
        'REQUEST', clientDuid, advertise.serverDuid, xid, advertise.ias.map(ia => ({ ...ia })),
        advertise.prefixDelegations.map(pd => ({ ...pd })));
      request.optionRequest = solicit.optionRequest;
      request.reconfigureAccept = true;
      this.dhcpv6Inbox.set(iface, []);
      this.sendDhcpv6Frame(iface, request, advertise.serverUnicast);
      if (verbose) lines.push('DHCPv6 REQUEST');
      reply = (this.dhcpv6Inbox.get(iface) ?? [])
        .find(p => p.msgType === 'REPLY' && p.transactionId === xid);
      if (!reply) return verbose ? [...lines, 'No DHCPv6 REPLY received'].join('\n') : '';
    }

    const granted = reply.ia?.addresses[0];
    const delegated = reply.prefixDelegations[0]?.prefixes[0];
    if (!granted && !delegated) return verbose ? [...lines, 'No DHCPv6 REPLY received'].join('\n') : '';
    this.dhcpv6Leases.set(iface, {
      serverDuid: reply.serverDuid!, iaid,
      address: granted?.address ?? null,
      prefix: delegated ? { prefix: delegated.prefix, prefixLength: delegated.prefixLength } : null,
      t1: reply.ia?.t1 ?? reply.prefixDelegations[0]?.t1 ?? 0,
      t2: reply.ia?.t2 ?? reply.prefixDelegations[0]?.t2 ?? 0,
      preferredLifetime: granted?.preferredLifetime ?? delegated?.preferredLifetime ?? 0,
      validLifetime: granted?.validLifetime ?? delegated?.validLifetime ?? 0,
      serverUnicast: reply.serverUnicast,
      reconfigureKey: reply.reconfigureAccept && reply.authentication?.type === 1 ? reply.authentication.value : null,
    });
    if (granted) {
      port.addDHCPv6Address(new IPv6Address(granted.address), 64);
      if (verbose) lines.push(`DHCPv6 REPLY of ${granted.address}${reply.rapidCommit ? ' (rapid commit)' : ''}`);
    }
    if (delegated && verbose) lines.push(`DHCPv6 REPLY prefix ${delegated.prefix}/${delegated.prefixLength}`);
    this.onDhcpv6LeaseConfigured(
      iface, reply.dnsServers ?? [], reply.domainList?.[0] ?? null);
    return lines.join('\n');
  }

  getDhcpv6Lease(iface: string): Readonly<Dhcpv6ClientLease> | null {
    return this.dhcpv6Leases.get(iface) ?? null;
  }

  private nextDhcpv6Xid(): number {
    return (this.dhcpv6XidCounter = (this.dhcpv6XidCounter + 1) & 0xffffff);
  }

  private exchangeDhcpv6(iface: string, pkt: DHCPv6Packet, unicastTo: string | null = null): DHCPv6Packet | null {
    this.ensureDhcpv6Udp546Listener();
    this.dhcpv6Inbox.set(iface, []);
    this.sendDhcpv6Frame(iface, pkt, unicastTo);
    return (this.dhcpv6Inbox.get(iface) ?? [])
      .find(p => p.msgType === 'REPLY' && p.transactionId === pkt.transactionId) ?? null;
  }

  private leaseMessage(
    msgType: 'CONFIRM' | 'RENEW' | 'REBIND' | 'RELEASE' | 'DECLINE', iface: string,
  ): { packet: DHCPv6Packet; lease: Dhcpv6ClientLease } | null {
    const lease = this.dhcpv6Leases.get(iface);
    if (!lease) return null;
    const withServer = msgType === 'RENEW' || msgType === 'RELEASE' || msgType === 'DECLINE';
    const ias = lease.address ? [{
      iaid: lease.iaid, t1: 0, t2: 0,
      addresses: [{ address: lease.address, preferredLifetime: 0, validLifetime: 0 }],
    }] : [];
    const pds = lease.prefix ? [{
      iaid: lease.iaid, t1: 0, t2: 0,
      prefixes: [{ ...lease.prefix, preferredLifetime: 0, validLifetime: 0 }],
    }] : [];
    const packet = DHCPv6Packet.createClientMessage(
      msgType, this.buildDhcpv6ClientDuid(iface), withServer ? lease.serverDuid : null,
      this.nextDhcpv6Xid(), ias, pds);
    return { packet, lease };
  }

  private applyLeaseReply(iface: string, lease: Dhcpv6ClientLease, reply: DHCPv6Packet): 'extended' | 'lost' | 'unchanged' {
    const port = this.ports.get(iface);
    const ia = reply.ias.find(candidate => candidate.iaid === lease.iaid);
    const pd = reply.prefixDelegations.find(candidate => candidate.iaid === lease.iaid);
    const address = ia?.addresses.find(candidate => candidate.address === lease.address);
    const prefix = pd?.prefixes.find(candidate => candidate.prefix === lease.prefix?.prefix);
    const addressGone = lease.address !== null && (!address || address.validLifetime === 0);
    const prefixGone = lease.prefix !== null && (!prefix || prefix.validLifetime === 0);
    if (addressGone && prefixGone || (addressGone && lease.prefix === null) || (prefixGone && lease.address === null)) {
      if (lease.address && port) port.removeIPv6Address(new IPv6Address(lease.address));
      this.dhcpv6Leases.delete(iface);
      return 'lost';
    }
    const source = address ?? prefix;
    if (!source) return 'unchanged';
    lease.preferredLifetime = source.preferredLifetime;
    lease.validLifetime = source.validLifetime;
    lease.t1 = (address ? ia : pd)!.t1;
    lease.t2 = (address ? ia : pd)!.t2;
    return 'extended';
  }

  renewDhcpv6Lease(iface: string): 'extended' | 'lost' | 'unchanged' | 'no-reply' | 'no-lease' {
    const built = this.leaseMessage('RENEW', iface);
    if (!built) return 'no-lease';
    const reply = this.exchangeDhcpv6(iface, built.packet, built.lease.serverUnicast);
    return reply ? this.settleLeaseReply(iface, built.lease, reply) : 'no-reply';
  }

  rebindDhcpv6Lease(iface: string): 'extended' | 'lost' | 'unchanged' | 'no-reply' | 'no-lease' {
    const built = this.leaseMessage('REBIND', iface);
    if (!built) return 'no-lease';
    const reply = this.exchangeDhcpv6(iface, built.packet);
    return reply ? this.settleLeaseReply(iface, built.lease, reply) : 'no-reply';
  }

  private settleLeaseReply(iface: string, lease: Dhcpv6ClientLease, reply: DHCPv6Packet): 'extended' | 'lost' | 'unchanged' {
    const noBinding = reply.ias.some(ia => ia.statusCode === DHCPV6_STATUS.NoBinding)
      || reply.prefixDelegations.some(pd => pd.statusCode === DHCPV6_STATUS.NoBinding);
    if (!noBinding) return this.applyLeaseReply(iface, lease, reply);
    const port = this.ports.get(iface);
    const request = DHCPv6Packet.createClientMessage(
      'REQUEST', this.buildDhcpv6ClientDuid(iface), lease.serverDuid, this.nextDhcpv6Xid(),
      lease.address ? [{ iaid: lease.iaid, t1: 0, t2: 0, addresses: [{ address: lease.address, preferredLifetime: 0, validLifetime: 0 }] }] : [],
      lease.prefix ? [{ iaid: lease.iaid, t1: 0, t2: 0, prefixes: [{ ...lease.prefix, preferredLifetime: 0, validLifetime: 0 }] }] : []);
    const granted = this.exchangeDhcpv6(iface, request, lease.serverUnicast);
    const address = granted?.ias.find(ia => ia.iaid === lease.iaid)?.addresses[0];
    const prefix = granted?.prefixDelegations.find(pd => pd.iaid === lease.iaid)?.prefixes[0];
    if (!address && !prefix) {
      if (lease.address && port) port.removeIPv6Address(new IPv6Address(lease.address));
      this.dhcpv6Leases.delete(iface);
      return 'lost';
    }
    if (lease.address && address && address.address !== lease.address && port) {
      port.removeIPv6Address(new IPv6Address(lease.address));
      port.addDHCPv6Address(new IPv6Address(address.address), 64);
      lease.address = address.address;
    }
    if (prefix) lease.prefix = { prefix: prefix.prefix, prefixLength: prefix.prefixLength };
    const source = address ?? prefix!;
    lease.preferredLifetime = source.preferredLifetime;
    lease.validLifetime = source.validLifetime;
    return 'extended';
  }

  confirmDhcpv6Lease(iface: string): 'success' | 'not-on-link' | 'no-reply' | 'no-lease' {
    const built = this.leaseMessage('CONFIRM', iface);
    if (!built) return 'no-lease';
    const reply = this.exchangeDhcpv6(iface, built.packet);
    if (!reply) return 'no-reply';
    if (reply.statusCode === DHCPV6_STATUS.NotOnLink) {
      const port = this.ports.get(iface);
      if (built.lease.address && port) port.removeIPv6Address(new IPv6Address(built.lease.address));
      this.dhcpv6Leases.delete(iface);
      return 'not-on-link';
    }
    return 'success';
  }

  releaseDhcpv6Lease(iface: string): boolean {
    return this.relinquishDhcpv6Lease('RELEASE', iface);
  }

  declineDhcpv6Lease(iface: string): boolean {
    return this.relinquishDhcpv6Lease('DECLINE', iface);
  }

  private relinquishDhcpv6Lease(msgType: 'RELEASE' | 'DECLINE', iface: string): boolean {
    const built = this.leaseMessage(msgType, iface);
    if (!built) return false;
    const reply = this.exchangeDhcpv6(iface, built.packet, built.lease.serverUnicast);
    const port = this.ports.get(iface);
    if (built.lease.address && port) port.removeIPv6Address(new IPv6Address(built.lease.address));
    this.dhcpv6Leases.delete(iface);
    return reply !== null && (reply.statusCode ?? DHCPV6_STATUS.Success) === DHCPV6_STATUS.Success;
  }

  // ─── Hardware inventory ─────────────────────────────────────────

  /** The host's hardware inventory (CPU, memory, storage, NICs, firmware). */
  getHardware(): HardwareProfile {
    return this.hardware;
  }

  /** Replace the hardware inventory — e.g. to model a differently-specced host. */
  setHardware(profile: HardwareProfile): void {
    this.hardware = profile;
  }

  // ─── Power & boot lifecycle ─────────────────────────────────────

  /** The host's power & boot state machine. */
  getLifecycle(): HostLifecycle {
    return this.lifecycle;
  }

  override getUptimeMs(): number { return this.lifecycle.uptimeMs(); }

  /** Power the host on — also advances the lifecycle `off → running`. */
  override powerOn(): void {
    const wasOn = this.getIsPoweredOn();
    super.powerOn();
    if (!wasOn) this.lifecycle.powerOn();
  }

  /** Power the host off — also drives the lifecycle to `off`. */
  override powerOff(): void {
    const wasOn = this.getIsPoweredOn();
    super.powerOff();
    if (wasOn) this.lifecycle.powerOff();
    this.stopArpAgingTimer();
    this.neighborCache.stop();
    this.discardIpv6Reassembly();
  }

  // ─── System identity ────────────────────────────────────────────

  /** The host's system identity & configuration (OS, kernel, locale, …). */
  getIdentity(): SystemIdentity {
    return this.identity;
  }

  // ─── Interface Configuration ───────────────────────────────────

  getInterface(name: string): Port | undefined { return this.getPort(name); }
  getInterfaces(): Port[] { return this.getPorts(); }

  /**
   * Configure an IP on an interface. Automatically adds a connected route.
   */
  configureInterface(ifName: string, ip: IPAddress, mask: SubnetMask, origin: IPv4AddressOrigin = 'manual'): boolean {
    const port = this.ports.get(ifName);
    if (!port) return false;

    port.configureIP(ip, mask, origin);

    // Remove old connected route for this interface
    this.routingTable = this.routingTable.filter(
      r => !(r.type === 'connected' && r.iface === ifName)
    );

    const networkOctets = (port.getPeerAddress() ?? ip).getOctets().map((o, i) => o & mask.getOctets()[i]);
    if (!port.isLoopback()) {
      this.addRouteEntry({
        network: new IPAddress(networkOctets),
        mask,
        nextHop: null,
        iface: ifName,
        type: 'connected',
        metric: 0,
      });
    }

    Logger.info(this.id, 'host:interface-config',
      `${this.name}: ${ifName} configured ${ip}/${mask.toCIDR()}`);

    this.getBus().publish({
      topic: 'host.address.changed',
      payload: { ...this.hostRef(), iface: ifName, ip: ip.toString(), cidr: mask.toCIDR(), added: true },
    });

    if (this.announcesAssignedAddress()) this.sendGratuitousArp(ifName, ip, 'request');

    return true;
  }

  addSecondaryInterfaceIP(ifName: string, ip: IPAddress, mask: SubnetMask): boolean {
    const port = this.ports.get(ifName);
    if (!port) return false;
    port.addSecondaryIP(ip, mask);
    this.getBus().publish({
      topic: 'host.address.changed',
      payload: { ...this.hostRef(), iface: ifName, ip: ip.toString(), cidr: mask.toCIDR(), added: true },
    });
    return true;
  }

  /**
   * Broadcast an unsolicited ARP announcement for `ip` on `ifName` — RFC 5227
   * gratuitous ARP. `mode` picks the wire opcode: 'request' is the common
   * convention (used automatically by {@link configureInterface}); 'reply'
   * matches real `arping -A`, which announces via an unsolicited ARP REPLY
   * instead. Returns false if the interface has no cable attached.
   */
  sendGratuitousArp(ifName: string, ip: IPAddress, mode: 'request' | 'reply' = 'request', target: IPAddress = ip): boolean {
    const port = this.ports.get(ifName);
    if (!port || !port.isConnected()) return false;
    const gratuitousARP: ARPPacket = {
      type: 'arp',
      operation: mode,
      senderMAC: port.getMAC(),
      senderIP: ip,
      targetMAC: MACAddress.broadcast(),
      targetIP: target,
    };
    this.sendFrame(ifName, {
      srcMAC: port.getMAC(),
      dstMAC: MACAddress.broadcast(),
      etherType: ETHERTYPE_ARP,
      payload: gratuitousARP,
    });
    Logger.info(this.id, 'arp:gratuitous',
      `${this.name}: gratuitous ARP ${mode} for ${ip} on ${ifName}`);
    return true;
  }

  protected addressAnsweredOnLink(ifName: string, candidate: string): boolean {
    const port = this.ports.get(ifName);
    const target = IPAddress.tryParse(candidate);
    if (!port || !port.isConnected() || target === null) return false;
    const probe = { iface: ifName, answered: false };
    this.addressesUnderProbe.set(candidate, probe);
    this.sendFrame(ifName, {
      srcMAC: port.getMAC(),
      dstMAC: MACAddress.broadcast(),
      etherType: ETHERTYPE_ARP,
      payload: {
        type: 'arp', operation: 'request', senderMAC: port.getMAC(), senderIP: new IPAddress(UNSPECIFIED_IPV4),
        targetMAC: MACAddress.broadcast(), targetIP: target,
      } satisfies ARPPacket,
    });
    this.addressesUnderProbe.delete(candidate);
    return probe.answered;
  }

  /**
   * Remove the IPv4 configuration from an interface: clears the address
   * AND drops the connected route {@link configureInterface} added, so the
   * routing table stops advertising a network the interface no longer owns.
   *
   * Mirror of {@link configureInterface}. Every "remove address" path —
   * `netsh interface ip delete address` (cmd) and `Remove-NetIPAddress`
   * (PowerShell) — must funnel through here so both shells observe the same
   * routing table (single source of truth). Previously these paths only
   * called `port.clearIP()`, leaving a stale `connected` route behind that
   * `route print` and `Get-NetRoute` both kept showing after the IP was gone.
   */
  unconfigureInterface(ifName: string): boolean {
    const port = this.ports.get(ifName);
    if (!port) return false;

    const oldIP = port.getIPAddress();
    const oldMask = port.getSubnetMask();
    port.clearIP();

    // Drop the connected route this interface contributed.
    this.routingTable = this.routingTable.filter(
      r => !(r.type === 'connected' && r.iface === ifName)
    );

    if (oldIP) {
      Logger.info(this.id, 'host:interface-config',
        `${this.name}: ${ifName} address cleared`);
      this.getBus().publish({
        topic: 'host.address.changed',
        payload: { ...this.hostRef(), iface: ifName, ip: oldIP.toString(),
                   cidr: oldMask?.toCIDR() ?? 0, added: false },
      });
    }

    return true;
  }

  // ─── Default Gateway ──────────────────────────────────────────

  getDefaultGateway(): IPAddress | null { return this.defaultGateway; }

  /**
   * Who installed the current default gateway. The DHCP client owns the one
   * it installed and takes it back when the lease stops carrying a router
   * option; everything else is the operator's and survives.
   */
  protected defaultGatewayOrigin: 'static' | 'dhcp' | null = null;

  setDefaultGateway(gw: IPAddress, origin: 'static' | 'dhcp' = 'static', metric = 0): void {
    this.defaultGateway = gw;
    this.defaultGatewayOrigin = origin;

    const previousDefault = this.routingTable.find(r => r.type === 'default');
    this.routingTable = this.routingTable.filter(r => r.type !== 'default');

    const gwIface = this.gatewayInterface(gw);

    this.addRouteEntry({
      network: new IPAddress('0.0.0.0'),
      mask: new SubnetMask('0.0.0.0'),
      nextHop: gw,
      iface: gwIface,
      type: 'default',
      metric,
    });

    Logger.info(this.id, 'host:gateway', `${this.name}: default gateway set to ${gw}`);

    const unchanged = previousDefault !== undefined
      && previousDefault.nextHop?.equals(gw) === true
      && previousDefault.iface === gwIface
      && previousDefault.metric === metric;
    if (unchanged) return;
    if (previousDefault) {
      this.emitRouteRemoved({
        destination: '0.0.0.0', mask: '0.0.0.0', iface: previousDefault.iface,
      });
    }
    this.emitRouteAdded({
      destination: '0.0.0.0', mask: '0.0.0.0',
      gateway: gw.toString(), iface: gwIface, metric, type: 'default',
    });
  }

  addDefaultRouteEntry(gw: IPAddress, metric: number, mode: 'add' | 'append' | 'replace'): boolean {
    const sameMetric = this.routingTable.find(r => r.type === 'default' && r.metric === metric);
    if (sameMetric && mode === 'add') return false;
    if (sameMetric && mode === 'replace') this.removeDefaultRouteEntry({ metric });
    const gwIface = this.gatewayInterface(gw);
    this.addRouteEntry({
      network: new IPAddress('0.0.0.0'), mask: new SubnetMask('0.0.0.0'),
      nextHop: gw, iface: gwIface, type: 'default', metric,
    });
    this.defaultGatewayOrigin = 'static';
    this.refreshDefaultGateway();
    this.emitRouteAdded({
      destination: '0.0.0.0', mask: '0.0.0.0',
      gateway: gw.toString(), iface: gwIface, metric, type: 'default',
    });
    return true;
  }

  removeDefaultRouteEntry(filter: RouteRemovalFilter = {}): boolean {
    const victim = this.routingTable.find((route) => route.type === 'default' && !survivesRemoval(route, filter));
    if (!victim) return false;
    this.routingTable = this.routingTable.filter(r => r !== victim);
    this.refreshDefaultGateway();
    this.emitRouteRemoved({ destination: '0.0.0.0', mask: '0.0.0.0', iface: victim.iface });
    return true;
  }

  private refreshDefaultGateway(): void {
    const best = this.routingTable
      .filter(r => r.type === 'default')
      .reduce<HostRouteEntry | null>((low, r) => (low === null || r.metric < low.metric ? r : low), null);
    this.defaultGateway = best?.nextHop ?? null;
    if (!best) this.defaultGatewayOrigin = null;
  }

  gatewayReachable(gw: IPAddress, iface?: string): boolean {
    return this.gatewayInterface(gw, iface) !== '';
  }

  private gatewayInterface(gw: IPAddress, iface?: string): string {
    for (const [name, port] of this.ports) {
      if (iface !== undefined && name !== iface) continue;
      const ip = port.getIPAddress();
      const mask = port.getSubnetMask();
      if (ip && mask && ip.isInSameSubnet(gw, mask)) return port.getName();
    }
    return this.buildFullRoutingTable().find((route) => route.nextHop === null && (iface === undefined || route.iface === iface) && route.network.isInSameSubnet(gw, route.mask))?.iface ?? '';
  }

  clearDefaultGateway(): void {
    this.defaultGateway = null;
    this.defaultGatewayOrigin = null;
    const previousDefault = this.routingTable.find(r => r.type === 'default');
    this.routingTable = this.routingTable.filter(r => r.type !== 'default');
    if (previousDefault) {
      this.emitRouteRemoved({
        destination: '0.0.0.0', mask: '0.0.0.0', iface: previousDefault.iface,
      });
    }
  }

  // ─── DHCP Client API ──────────────────────────────────────────

  /** Expose the per-device socket table (used by netstat/ss commands). */
  getSocketTable(): SocketTable { return this.socketTable; }

  /** `TftpEndpoint` — the one member the port needs that reaching through `getSocketTable()` would have made a two-step. */
  allocateEphemeralPort(): number { return this.socketTable.allocateEphemeralPort(); }

  /**
   * docs/PRD-Sockets-Une-Seule-Verite.md §P1 — une écoute réelle
   * s'inscrit d'elle-même dans la table que lisent `ss`, `netstat`,
   * `lsof`, `/proc/net/tcp` et `nmap`.
   *
   * Deux tables, deux clés : `TcpStack` clave par `ip:port`,
   * `SocketTable` par `protocole:famille:port` — l'adresse n'entre pas
   * dans la sienne. Deux écoutes sur le même port et des adresses
   * différentes sont donc légales pour l'une et `EADDRINUSE` pour
   * l'autre ; on consulte avant de lier, et on se tait plutôt que de
   * lever.
   */
  private attachListenerProjection(): void {
    this.tcpv2.attachSocketSink({
      announce: (localIp, localPort, identity, boundDevice, bound, dualStack) => {
        if (this.socketTable.isAddressBound('tcp', localIp, localPort) && identity.reusePort !== true) return;
        try {
          const entry = this.socketTable.bind(
            'tcp', localIp, localPort, identity.pid, identity.processName, identity.banner,
            { boundDevice, serviceName: identity.service, ownerUid: identity.uid, reusePort: identity.reusePort, dualStack },
          );
          if (bound) entry.state = 'BOUND';
          this.sinkOwnedListeners.add(`${localIp}:${localPort}:${identity.pid ?? ''}`);
        } catch { /* déjà annoncé par ailleurs — l'entrée existante fait foi */ }
      },
      promote: (localIp, localPort, ownerPid) => {
        this.socketTable.setListenerState('tcp', localIp, localPort, 'LISTEN', ownerPid);
      },
      withdraw: (localIp, localPort, ownerPid) => {
        if (!this.sinkOwnedListeners.delete(`${localIp}:${localPort}:${ownerPid ?? ''}`)) return;
        this.socketTable.unbind('tcp', localIp, localPort, ownerPid);
      },
    });
  }

  getDHCPClient(): DHCPClient { return this.dhcpClient; }

  getDHCPState(iface: string): { state: string; xid?: number } {
    const s = this.dhcpClient.getState(iface);
    return { state: s.state, xid: s.xid };
  }

  getDHCPLogs(iface: string): string {
    return this.dhcpClient.getLogs(iface);
  }

  getMACAddress(iface: string): MACAddress {
    const port = this.ports.get(iface);
    if (!port) throw new Error(`Interface ${iface} not found`);
    return port.getMAC();
  }

  setMACAddress(iface: string, mac: MACAddress): void {
    const port = this.ports.get(iface);
    if (!port) throw new Error(`Interface ${iface} not found`);
    port.setMAC(mac);
  }

  isDHCPConfigured(iface: string): boolean {
    return this.dhcpInterfaces.has(iface);
  }

  dhcpLeaseRemainingSec(iface: string): number | null {
    const lease = this.isDHCPConfigured(iface) ? this.dhcpClient.getState(iface).lease : null;
    if (!lease) return null;
    return Math.max(0, Math.floor((lease.expiration - this.getSystemClockMs()) / 1000));
  }

  disableDhcpOnInterface(iface: string): void {
    this.dhcpInterfaces.delete(iface);
  }

  /**
   * Kept as the entry point `dhclient` / `ipconfig /renew` call before a
   * lease request, but it no longer discovers anything: a client finds
   * its server by the broadcast DISCOVER it puts on the wire, and a
   * server several L3 hops away by the relay agent that unicasts that
   * DISCOVER to its `ip helper-address`. Both are real frame paths.
   *
   * It used to walk the global equipment registry instead — resolving
   * the cabled neighbour, then every helper address, then (for an
   * uncabled host) every device in the simulation — and hand the client
   * a direct object handle to the server. That let a client hold a lease
   * from a server it had no physical path to.
   *
   * docs/PRD-Frame-Only-Refactor.md P5.
   */
  autoDiscoverDHCPServers(): void {
    this.dhcpClient.clearServers();
  }

  // ─── Routing Table Management ──────────────────────────────────

  getRoutingTable(): HostRouteEntry[] {
    return this.buildFullRoutingTable();
  }

  /**
   * Add a static route.
   * Returns true if the route was added successfully.
   */
  addStaticRoute(network: IPAddress, mask: SubnetMask, nextHop: IPAddress, metric: number = 100): boolean {
    // Find the interface the next-hop is reachable through
    const gwIface = this.gatewayInterface(nextHop);
    if (!gwIface) {
      Logger.warn(this.id, 'host:route-add-fail',
        `${this.name}: next-hop ${nextHop} not reachable`);
      return false;
    }

    this.addRouteEntry({
      network, mask, nextHop,
      iface: gwIface,
      type: 'static',
      metric,
    });

    Logger.info(this.id, 'host:route-add',
      `${this.name}: static route ${network}/${mask.toCIDR()} via ${nextHop} metric ${metric}`);
    this.emitRouteAdded({
      destination: network.toString(), mask: mask.toString(),
      gateway: nextHop.toString(), iface: gwIface, metric, type: 'static',
    });
    return true;
  }

  /** Add an on-link (directly-connected) static route via an interface, no gateway. */
  addDeviceRoute(network: IPAddress, mask: SubnetMask, iface: string, metric: number = 0): boolean {
    if (!this.ports.has(iface)) return false;
    this.addRouteEntry({ network, mask, nextHop: null, iface, type: 'static', metric });
    Logger.info(this.id, 'host:route-add',
      `${this.name}: on-link route ${network}/${mask.toCIDR()} dev ${iface} metric ${metric}`);
    this.emitRouteAdded({
      destination: network.toString(), mask: mask.toString(),
      gateway: null, iface, metric, type: 'static',
    });
    return true;
  }

  /**
   * Remove a route by network/mask match.
   * Returns true if a route was removed.
   */
  removeRoute(
    network: IPAddress,
    mask: SubnetMask,
    filter: RouteRemovalFilter = {},
  ): boolean {
    const removed = this.routingTable.find((route) => route.type === 'static'
      && route.network.equals(network) && route.mask.toCIDR() === mask.toCIDR() && !survivesRemoval(route, filter));
    this.routingTable = this.routingTable.filter((route) => route !== removed);
    if (removed) {
      this.emitRouteRemoved({
        destination: network.toString(), mask: mask.toString(), iface: removed.iface,
      });
    }
    return removed !== undefined;
  }

  // ─── Policy routing (`ip rule` + `ip route ... table <ID>`) ──────

  /** All routes visible in a given table; 254 (or main's real ID) is the existing main table. */
  getRoutingTableFor(tableId: number): HostRouteEntry[] {
    if (tableId === 254) return this.getRoutingTable();
    return [...(this.policyRoutingTables.get(tableId) ?? [])];
  }

  private tableArray(tableId: number): HostRouteEntry[] {
    let arr = this.policyRoutingTables.get(tableId);
    if (!arr) { arr = []; this.policyRoutingTables.set(tableId, arr); }
    return arr;
  }

  addStaticRouteToTable(
    tableId: number, network: IPAddress, mask: SubnetMask, nextHop: IPAddress, metric: number = 100,
    preferredSource?: IPAddress,
  ): boolean {
    if (tableId === 254) return this.addStaticRoute(network, mask, nextHop, metric);
    const gwIface = this.gatewayInterface(nextHop);
    if (!gwIface) return false;
    this.tableArray(tableId).push({
      network, mask, nextHop, iface: gwIface, type: 'static', metric, table: tableId,
      ...(preferredSource === undefined ? {} : { preferredSource }),
    });
    return true;
  }

  stampRoute(tableId: number, network: IPAddress, mask: SubnetMask, attributes: RouteAttributes): void {
    const table = tableId === 254 ? this._routingTable : this.tableArray(tableId);
    const added = table.filter((route) => route.type !== 'connected' && route.network.equals(network) && route.mask.toCIDR() === mask.toCIDR()).pop();
    if (added !== undefined) Object.assign(added, attributes);
  }

  addDeviceRouteToTable(
    tableId: number, network: IPAddress, mask: SubnetMask, iface: string, metric: number = 0,
  ): boolean {
    if (tableId === 254) return this.addDeviceRoute(network, mask, iface, metric);
    if (!this.ports.has(iface)) return false;
    this.tableArray(tableId).push({
      network, mask, nextHop: null, iface, type: 'static', metric, table: tableId,
    });
    return true;
  }

  removeRouteFromTable(
    tableId: number, network: IPAddress, mask: SubnetMask,
    filter: RouteRemovalFilter = {},
  ): boolean {
    if (tableId === 254) return this.removeRoute(network, mask, filter);
    const arr = this.policyRoutingTables.get(tableId);
    if (!arr) return false;
    const victim = arr.find((route) => route.network.equals(network) && route.mask.toCIDR() === mask.toCIDR() && !survivesRemoval(route, filter));
    const removed = victim !== undefined;
    this.policyRoutingTables.set(tableId, arr.filter((route) => route !== victim));
    return removed;
  }

  addPolicyRule({ priority, ...rule }: HostPolicyRuleSpec): void {
    const second = this.policyRules[1]?.priority ?? 0;
    this.policyRules.push({ ...rule, priority: priority ?? Math.max(0, second - 1) });
    this.policyRules.sort((a, b) => a.priority - b.priority);
  }

  removePolicyRule(priority: number): boolean {
    const before = this.policyRules.length;
    this.policyRules = this.policyRules.filter(r => r.priority !== priority);
    return this.policyRules.length !== before;
  }

  getPolicyRules(): HostPolicyRule[] {
    return [...this.policyRules];
  }

  /** Resolve a route consulting `ip rule` policy: first matching rule's table wins. */
  resolveRouteFromTable(
    targetIP: IPAddress, fromIP: IPAddress | null,
  ): { iface: string; nextHopIP: IPAddress; table: number; source?: IPAddress } | null {
    const found = this.routeByRules(targetIP, fromIP);
    if (found === null) return null;
    const nextHopIP = this.redirectedNextHop(targetIP, found.route) ?? found.route.nextHop ?? targetIP;
    return { iface: found.route.iface, nextHopIP, table: found.table, source: found.route.preferredSource };
  }

  protected egressMark = 0;

  protected withEgressMark<T>(mark: number, send: () => T): T {
    const outer = this.egressMark;
    this.egressMark = mark;
    try {
      return send();
    } finally {
      this.egressMark = outer;
    }
  }

  private selectedByRule(rule: HostPolicyRule, targetIP: IPAddress, fromIP: IPAddress | null, mark: number): boolean {
    const within = (address: IPAddress | null, network?: IPAddress, mask?: SubnetMask): boolean => network === undefined || mask === undefined
      || (address !== null && address.networkAddress(mask).equals(network.networkAddress(mask)));
    return (rule.fwmark === undefined || rule.fwmark === mark)
      && within(fromIP, rule.fromNetwork, rule.fromMask) && within(targetIP, rule.toNetwork, rule.toMask);
  }

  protected routeByRules(
    targetIP: IPAddress, fromIP: IPAddress | null, iface?: string, mark = this.egressMark,
  ): { route: HostRouteEntry; table: number } | null {
    const destInt = targetIP.toUint32();
    for (const rule of this.policyRules) {
      if (this.selectedByRule(rule, targetIP, fromIP, mark) === (rule.inverted === true)) continue;
      const table = this.getRoutingTableFor(rule.table).filter((route) => iface === undefined || route.iface === iface);
      const best = pickBestRouteInTable(destInt, table);
      const suppressed = best !== null && rule.suppressPrefixLength !== undefined && best.mask.toCIDR() <= rule.suppressPrefixLength;
      if (best && !suppressed) return { route: best, table: rule.table };
    }
    return null;
  }

  protected forgetRoutesThrough(iface: string): void {
    this.routingTable = this.routingTable.filter((route) => route.iface !== iface);
    for (const [id, table] of this.policyRoutingTables) this.policyRoutingTables.set(id, table.filter((route) => route.iface !== iface));
  }

  installTunnelRoute(network: IPAddress, mask: SubnetMask, nextHop: IPAddress | null, iface: string, metric: number): void {
    this.routingTable = [{ network, mask, nextHop, iface, type: 'static', metric }, ...this.routingTable];
  }

  removeTunnelRoute(network: IPAddress, mask: SubnetMask, iface: string): boolean {
    const before = this.routingTable.length;
    this.routingTable = this.routingTable.filter(route => !(route.type === 'static' && route.iface === iface
      && route.network.equals(network) && route.mask.toCIDR() === mask.toCIDR()));
    return this.routingTable.length !== before;
  }

  // ─── ARP Table ─────────────────────────────────────────────────

  getARPTable(): Map<string, MACAddress> {
    const result = new Map<string, MACAddress>();
    for (const [ip, entry] of this.arpTable) {
      result.set(ip, entry.mac);
    }
    return result;
  }

  getARPTableWithInterface(): Map<string, ARPEntry> {
    return new Map(this.arpTable);
  }

  private resolvedNeighbour(nextHop: string): ARPEntry | undefined {
    const entry = this.arpTable.get(nextHop);
    return entry === undefined || entry.type === 'failed' ? undefined : entry;
  }

  protected neighbourProbing(): boolean {
    return false;
  }

  private usedNeighbour(ip: string, entry: ARPEntry): void {
    if (!this.neighbourProbing() || entry.type !== 'dynamic' || entry.probing !== undefined) return;
    const now = simulationNowMs();
    if (now - entry.timestamp < ARP_REACHABLE_TIME_MS) return;
    entry.probing = { state: 'delay', since: now };
    this.hostTimers.setTimeout(() => this.probeNeighbour(ip, entry, 0), ARP_DELAY_FIRST_PROBE_MS);
  }

  private probeNeighbour(ip: string, entry: ARPEntry, tries: number): void {
    if (this.arpTable.get(ip) !== entry) return;
    if (tries >= ARP_UCAST_SOLICIT) {
      this.arpTable.set(ip, { mac: entry.mac, iface: entry.iface, timestamp: simulationNowMs(), type: 'failed' });
      return;
    }
    const port = this.ports.get(entry.iface);
    const myIP = port?.getIPAddress();
    if (port && myIP) {
      entry.probing = { state: 'probe', since: simulationNowMs() };
      this.sendFrame(entry.iface, {
        srcMAC: port.getMAC(),
        dstMAC: entry.mac,
        etherType: ETHERTYPE_ARP,
        payload: {
          type: 'arp', operation: 'request',
          senderMAC: port.getMAC(), senderIP: myIP, targetMAC: entry.mac, targetIP: new IPAddress(ip),
        },
      });
    }
    this.hostTimers.setTimeout(() => this.probeNeighbour(ip, entry, tries + 1), ARP_RETRANS_TIME_MS);
  }

  /** Return ARP table with full entry details (type, iface, mac, timestamp). */
  getARPTableFull(): Map<string, ARPEntry> {
    return new Map(this.arpTable);
  }

  /** Add a static ARP entry. Overwrites any existing entry for the same IP. */
  addStaticARP(ip: IPAddress, mac: MACAddress, iface: string): void {
    const key = ip.toString();
    this.arpTable.set(key, {
      mac,
      iface,
      timestamp: simulationNowMs(),
      type: 'static',
    });
    this.emitArpLearned({ ip: key, mac: mac.toString(), iface, source: 'static' });
  }

  /** Delete a single ARP entry by IP. Returns true if an entry was removed. */
  deleteARP(ip: IPAddress): boolean {
    return this.arpTable.delete(ip.toString());
  }

  /** Clear all ARP entries (both static and dynamic). */
  clearARPTable(): void {
    this.arpTable.clear();
  }

  // ─── Frame Handling (L2 → L3 dispatch) ────────────────────────

  protected receiveSlowProtocol(_portName: string, _frame: EthernetFrame): void {
  }


  protected readonly vlanSubInterfaces = new VlanSubInterfaceTable();

  protected registerVlanSubInterface(name: string, parent: string, vid: number): void {
    this.vlanSubInterfaces.register(name, parent, vid);
  }

  protected unregisterVlanSubInterface(name: string): void {
    this.vlanSubInterfaces.unregister(name);
  }

  getVlanSubInterface(name: string): VlanSubInterface | undefined {
    return this.vlanSubInterfaces.get(name);
  }

  override sendFrame(portName: string, frame: EthernetFrame): boolean {
    if (frame.etherType === ETHERTYPE_IPV4) {
      const ipPkt = frame.payload as IPv4Packet;
      if (ipPkt && ipPkt.type === 'ipv4' && !this.forwardedDatagrams.has(ipPkt)) {
        this.countLocallyOriginated(ipPkt);
        const leaving = this.natLocalPostRouting(portName, ipPkt);
        if (leaving === null) return false;
        if (leaving !== ipPkt) return this.transmitFrame(portName, { ...frame, payload: leaving });
      }
    } else if (frame.etherType === ETHERTYPE_IPV6) {
      const ipv6 = frame.payload as IPv6Packet;
      if (ipv6 && ipv6.type === 'ipv6') {
        this.countLocallyOriginated6(ipv6);
        const pieces = this.fragmentsForEgress6(portName, ipv6);
        if (pieces.length > 1) {
          let sent = true;
          for (const piece of pieces) sent = this.transmitFrame(portName, { ...frame, payload: piece }) && sent;
          return sent;
        }
      }
    }
    return this.transmitFrame(portName, frame);
  }

  private fragmentsForEgress6(portName: string, packet: IPv6Packet): IPv6Packet[] {
    if (packet.nextHeader === IP_PROTO_TCP || packet.nextHeader === IP_PROTO_IPV6_FRAGMENT) return [packet];
    const port = this.ports.get(portName);
    if (!port) return [packet];
    const mtu = this.pathMtuTo(packet.destinationIP, port.getIPv6MTU());
    const pieces = fragmentIPv6(packet, mtu, nextIPv6FragmentId);
    if (pieces.length === 1) return pieces;
    this.protocolCounters.ip6FragOKs++;
    this.protocolCounters.ip6FragCreates += pieces.length;
    return pieces;
  }

  private transmitFrame(portName: string, frame: EthernetFrame): boolean {
    const tagged = this.vlanSubInterfaces.egress(portName, frame);
    if (!tagged) return super.sendFrame(portName, frame);
    const sent = super.sendFrame(tagged.parent, tagged.frame);
    this.getPort(portName)?.recordOutboundFrame(frame);
    return sent;
  }

  protected handleFrame(portName: string, frame: EthernetFrame): void {
    if (frame.dot1q && !this.vlanSubInterfaces.has(portName)) {
      const claimed = this.vlanSubInterfaces.ingress(this.aggregateIngressPort(portName) ?? portName, frame);
      if (!claimed) return;
      const subPort = this.getPort(claimed.iface);
      if (subPort) subPort.receiveFrame(claimed.frame);
      else this.handleFrame(claimed.iface, claimed.frame);
      return;
    }
    const port = this.ports.get(portName);
    if (!port) return;

    const delivery = this.getLinkLayer().deliver(portName, frame);
    if (!delivery) return;

    if (delivery.wasLinkMulticast && frame.etherType === ETHERTYPE_IPV4) {
      const ipv4 = frame.payload as IPv4Packet;
      const group = ipv4.destinationIP.toString();
      if (isMulticastIpv4(group)
        && !this.getIgmpHostAgent().acceptsGroup(portName, group)) {
        return;
      }
    }

    if (delivery.wasLinkMulticast && frame.etherType === ETHERTYPE_IPV6) {
      const ipv6 = frame.payload as IPv6Packet;
      if (!this.shouldAcceptIPv6Multicast(port, ipv6.destinationIP)) {
        return;
      }
    }

    if (frame.etherType === ETHERTYPE_LLDP
      && frame.dstMAC.toString().toLowerCase() === LLDP_MULTICAST_MAC.toLowerCase()) {
      this.getLldpAgent().handleFrame(portName, frame);
      return;
    }

    if (frame.etherType === MVRP_ETHERTYPE && this._mvrpAgent?.handleFrame(portName, frame)) return;

    if (frame.etherType === 0x8809) {
      this.receiveSlowProtocol(portName, frame);
      return;
    }

    const logical = this.aggregateIngressPort(portName);
    if (logical !== undefined && frame.srcMAC.equals(port.getMAC())) return;
    const iface = logical ?? portName;

    if (frame.etherType === ETHERTYPE_ARP) {
      const packet = frame.payload as ARPPacket;
      for (const socket of [...this.arpSockets]) if (socket.iface === iface) socket.receive({ packet, unicast: !frame.dstMAC.isBroadcast() });
      this.handleARP(iface, packet);
    } else if (frame.etherType === ETHERTYPE_IPV4) {
      this.handleIPv4(iface, frame.payload as IPv4Packet, frame.srcMAC.toString(), { source: frame.srcMAC, destination: frame.dstMAC });
    } else if (frame.etherType === ETHERTYPE_IPV6) {
      this.handleIPv6(iface, frame.payload as IPv6Packet, { source: frame.srcMAC, destination: frame.dstMAC });
    }
  }

  /**
   * Check if we should accept an IPv6 multicast packet.
   * We accept: all-nodes (ff02::1), all-routers (ff02::2 for routers),
   * and solicited-node multicast for any of our unicast addresses.
   */
  private shouldAcceptIPv6Multicast(port: Port, destIP: IPv6Address): boolean {
    // All-nodes multicast (ff02::1)
    if (destIP.isAllNodesMulticast()) return true;

    // Un groupe auquel CETTE interface s'est abonnée. Sans cela, un
    // routeur qui rejoint `ff02::5` recevait bien la trame — le filtre
    // L2 la laisse monter, la MAC étant celle du groupe — et la jetait
    // ici faute d'être « pour lui ».
    if (this.isJoinedIPv6Group(port.getName(), destIP)) return true;

    // Solicited-node multicast — check if any of our addresses match
    if (destIP.isSolicitedNodeMulticast()) {
      const destHextets = destIP.getHextets();
      const low24 = ((destHextets[6] & 0xff) << 16) | destHextets[7];

      for (const entry of port.getIPv6Addresses()) {
        const addrHextets = entry.address.getHextets();
        const addrLow24 = ((addrHextets[6] & 0xff) << 16) | addrHextets[7];
        if (low24 === addrLow24) return true;
      }
    }

    return false;
  }

  // ─── ARP Handling (RFC 826) ──────────────────────────────────

  private handleARP(portName: string, arp: ARPPacket): void {
    if (!arp || arp.type !== 'arp') return;

    const port = this.ports.get(portName);
    if (!port) return;

    const sender = arp.senderIP.toString();
    const probe = this.addressesUnderProbe.get(sender);
    if (probe !== undefined && probe.iface === portName) probe.answered = true;
    const existing = this.arpTable.get(sender);
    const isGratuitous = arp.operation === 'request' && arp.senderIP.equals(arp.targetIP);
    const learns = existing !== undefined
      || this.solicitedNeighbours.has(sender)
      || (arp.operation === 'request' && this.answersArpFor(port, arp.targetIP, arp.senderIP))
      || this.acceptsUnsolicitedArp(portName, arp.senderIP, isGratuitous || arp.operation === 'reply');
    if (!arp.senderIP.isUnspecified() && learns && (!existing || existing.type !== 'static')) {
      this.solicitedNeighbours.delete(sender);
      this.arpTable.set(sender, {
        mac: arp.senderMAC,
        iface: portName,
        timestamp: simulationNowMs(),
        type: 'dynamic',
      });
      this.emitArpLearned({
        ip: arp.senderIP.toString(),
        mac: arp.senderMAC.toString(),
        iface: portName,
        source: isGratuitous ? 'gratuitous' : (arp.operation === 'request' ? 'request' : 'reply'),
      });
    }

    const myIP = port.getIPAddress();
    if (!myIP) return;

    if (arp.senderIP.equals(myIP) && !arp.senderMAC.equals(port.getMAC())) {
      this.getBus().publish({
        topic: 'host.arp.ip-conflict',
        payload: {
          ...this.hostRef(),
          iface: portName,
          ip: myIP.toString(),
          foreignMac: arp.senderMAC.toString(),
          localMac: port.getMAC().toString(),
        },
      });
      if (myIP.isLinkLocal()) this.dhcpClient.handleLinkLocalConflict(portName);
    }

    if (arp.operation === 'request' && this.answersArpFor(port, arp.targetIP, arp.senderIP)) {
      Logger.info(this.id, 'arp:reply', `${this.name}: ARP reply for ${arp.targetIP} via ${portName}`);

      const reply: ARPPacket = {
        type: 'arp',
        operation: 'reply',
        senderMAC: port.getMAC(),
        senderIP: arp.targetIP,
        targetMAC: arp.senderMAC,
        targetIP: arp.senderIP,
      };

      this.getLinkLayer().send({
        iface: portName,
        destination: arp.targetIP.isLinkLocal() ? MACAddress.broadcast() : arp.senderMAC,
        etherType: ETHERTYPE_ARP,
        payload: reply,
      });
    } else if (arp.operation === 'reply') {
      // ARP reply → resolveARP() now awaits host.arp.entry-learned via the
      // reactive bus (see Phase 5.5). The receive handler only needs to flush
      // queued forwarded packets that were waiting for this resolution.
      this.flushFwdQueue(arp.senderIP.toString(), arp.senderMAC);
    }
  }

  protected answersArpFor(port: Port, target: IPAddress, _sender: IPAddress): boolean {
    if (target.isLoopback()) return false;
    if (port.ownsIPv4(target)) return true;
    return this.hostModel === 'weak' && this.getPortOwningIP(target) !== null;
  }

  /** Send queued forwarded packets now that ARP has been resolved. */
  private flushFwdQueue(resolvedIP: string, resolvedMAC: MACAddress): void {
    this.inFlightFwdARPs.delete(resolvedIP);
    this.fwdQueue.flush(resolvedIP, (pkt, iface) => {
      const outPort = this.ports.get(iface);
      if (!outPort) return;
      this.sendFrame(iface, {
        srcMAC: outPort.getMAC(), dstMAC: resolvedMAC,
        etherType: ETHERTYPE_IPV4, payload: pkt,
      });
    });
  }

  // ─── Firewall Hook ─────────────────────────────────────────────

  /**
   * `--reject-with` of the rule that produced the most recent 'reject'
   * verdict, if the subclass's firewall engine tracks one (iptables does).
   * Set by the subclass override of `firewallFilter`/`firewallFilter6`
   * right before returning 'reject', consumed and cleared by
   * `sendICMPReject`. `null` means "use the default" (admin-prohibited).
   */
  protected lastRejectWith: string | null = null;

  /**
   * Firewall hook for incoming packets. Override in subclasses to implement
   * real packet filtering (e.g. Linux UFW, Windows Firewall).
   * Return 'accept' to allow, 'drop' to silently discard, 'reject' to drop + ICMP error.
   * Default: accept all.
   */
  protected firewallFilter(
    _portName: string, _ipPkt: IPv4Packet, _direction: 'in' | 'out' | 'forward',
    _outPortName?: string, _arrival?: ArrivalMacHeader,
  ): 'accept' | 'drop' | 'reject' {
    return 'accept';
  }

  protected firewallFilter6(
    _portName: string, _ipv6Pkt: IPv6Packet, _direction: 'in' | 'out' | 'forward',
    _outPortName?: string, _arrival?: ArrivalMacHeader,
  ): 'accept' | 'drop' | 'reject' {
    return 'accept';
  }

  protected natPreRouting(_inPort: string, ipPkt: IPv4Packet): IPv4Packet | null {
    return ipPkt;
  }

  protected natLocalIn(_inPort: string, ipPkt: IPv4Packet): IPv4Packet | null {
    return ipPkt;
  }

  protected natPostRouting(
    _inPort: string | undefined, _outPort: Port, _nextHop: IPAddress, _received: IPv4Packet, outgoing: IPv4Packet,
  ): IPv4Packet | null {
    return outgoing;
  }

  protected natOutput(_outPort: string, ipPkt: IPv4Packet): IPv4Packet | null {
    return ipPkt;
  }

  protected natLocalPostRouting(_outPort: string, ipPkt: IPv4Packet): IPv4Packet | null {
    return ipPkt;
  }

  protected confirmForwarded(_ipPkt: IPv4Packet): boolean {
    return true;
  }

  /**
   * Evaluate ip6tables PREROUTING DNAT rules for a packet destined to this
   * host itself, before local delivery. There is no IPv6 counterpart to
   * `evaluateNat`/POSTROUTING here: end hosts don't forward IPv6 packets
   * (see `handleIPv6`), so a SNAT/MASQUERADE hook would have no call site —
   * NAT66 in this simulator is scoped to locally-destined DNAT only.
   * Subclasses override to implement ip6tables nat PREROUTING chain.
   * Returns null (no DNAT) by default.
   */
  protected evaluatePreRouting6(
    _inPort: string, _ipv6Pkt: IPv6Packet,
  ): { action: string; address?: string } | null {
    return null;
  }

  /**
   * Extract port info from an IPv4 packet for firewall evaluation.
   */
  protected extractPorts(ipPkt: IPv4Packet): { srcPort: number; dstPort: number } {
    if ((ipPkt.protocol === IP_PROTO_TCP || ipPkt.protocol === IP_PROTO_UDP
      || ipPkt.protocol === IP_PROTO_UDPLITE) && ipPkt.payload) {
      const transport = ipPkt.payload as UDPPacket;
      return { srcPort: transport.sourcePort ?? 0, dstPort: transport.destinationPort ?? 0 };
    }
    return { srcPort: 0, dstPort: 0 };
  }

  // ─── IPv4 Handling (RFC 791) ──────────────────────────────────

  /** Return the port that owns the given unicast IPv4 address, if any. */
  /**
   * Le port qui porte cette adresse — la primaire OU une secondaire.
   *
   * Seule la primaire était consultée, si bien qu'une machine ne se
   * reconnaissait pas dans ses propres adresses ajoutées par
   * `ip addr add` : un ping vers l'une d'elles partait résoudre une MAC
   * sur le lien et échouait, au lieu de boucler dans le noyau. `Port`
   * portait déjà le prédicat exact (`ownsIPv4`), consulté par le plan de
   * données ; c'est ici qu'il manquait.
   */
  protected getPortOwningIP(ip: IPAddress): Port | null {
    for (const [, port] of this.ports) {
      if (port.ownsIPv4(ip)) return port;
    }
    return null;
  }

  protected getPortOwningIPv6(ip: IPv6Address): Port | null {
    for (const [, port] of this.ports) {
      if (port.isIPv6Enabled() && port.hasIPv6Address(ip)) return port;
    }
    return null;
  }

  private ownsElsewhere6(ip: IPv6Address): boolean {
    return this.hostModel === 'weak' && !ip.isLinkLocal() && this.getPortOwningIPv6(ip) !== null;
  }

  isLocalAddress(ip: IPAddress): boolean {
    return ip.isLoopback() || this.getPortOwningIP(ip) !== null;
  }

  isLocalAddress6(ip: IPv6Address): boolean {
    return ip.isLoopback() || this.getPortOwningIPv6(ip) !== null;
  }

  /**
   * Decide whether a destination address is "ours" for local delivery,
   * honouring the configured host model (RFC 1122 §3.3.4.2): the weak model
   * (Linux) accepts packets for any local address on any interface, the
   * strong model (Windows) only for the ingress interface address.
   * Loopback destinations are always local.
   */
  protected isLocalDestination(inPort: string, destination: IPAddress): boolean {
    if (destination.isLoopback()) return true;
    const inIP = this.ports.get(inPort)?.getIPAddress();
    if (inIP && inIP.equals(destination)) return true;
    if (this.hostModel === 'weak') return this.getPortOwningIP(destination) !== null;
    return false;
  }

  private handleIPv4(portName: string, ipPkt: IPv4Packet, srcMac?: string, arrival?: ArrivalMacHeader): void {
    if (!ipPkt || ipPkt.type !== 'ipv4') return;

    this.protocolCounters.ipInReceives++;
    const headerProblem = ipv4HeaderProblem(ipPkt);
    if (headerProblem) {
      this.protocolCounters.ipInHdrErrors++;
      Logger.warn(this.id, `ipv4:${headerProblem}-fail`,
        `${this.name}: IPv4 header ${headerProblem}, dropping packet`);
      return;
    }

    // IGMP is addressed to a multicast group, never to this host's own
    // address, so it has to be picked off before the local/forward split.
    if (ipPkt.protocol === IP_PROTO_IGMP) {
      this.getIgmpHostAgent().handleIp(portName, ipPkt);
      return;
    }

    if (ipPkt.largestFragmentBytes !== undefined) {
      ipPkt = { ...ipPkt };
      delete ipPkt.largestFragmentBytes;
    }

    if (isIPv4Fragment(ipPkt) && this.defragmentsBeforeRouting()) {
      const whole = this.reassembleIpv4(portName, ipPkt);
      if (whole === null) return;
      ipPkt = whole;
    }

    const arrived = this.natPreRouting(portName, ipPkt);
    if (arrived === null) return;
    ipPkt = arrived;

    // Check if packet is for us
    const port = this.ports.get(portName);
    if (!port) return;

    const isForUs = this.isLocalDestination(portName, ipPkt.destinationIP);
    if (!isForUs && isDhcpReplyFor(ipPkt, port.getMAC())) {
      this.deliverUDP(portName, ipPkt, true, srcMac);
      return;
    }
    if (portName !== 'lo' && this.rejectsBySourceRoute(portName, ipPkt, arrival)) {
      Logger.info(this.id, 'ipv4:rp-filter',
        `${this.name}: reverse path filter dropped ${ipPkt.sourceIP} → ${ipPkt.destinationIP} on ${portName}`);
      return;
    }

    // Also accept if destination is the broadcast for our subnet, or the
    // limited broadcast 255.255.255.255 — RFC 1122 §3.3.6 requires accepting
    // it even on an unconfigured interface (DHCP clients depend on this).
    const destClass = classifyIpv4Destination(ipPkt.destinationIP);
    const isBroadcast = destClass === 'limited-broadcast'
      || isDirectedBroadcast(ipPkt.destinationIP, connectedPrefixesOfPort(port));
    // Un datagramme multicast n'est adressé à personne en particulier :
    // sans cette branche il tombait dans le « pas pour nous » et l'hôte
    // le jetait, alors que le filtre L2 l'avait justement laissé monter
    // parce que la carte est abonnée au groupe.
    const isMulticast = destClass === 'multicast' || destClass === 'link-local-multicast';

    if (isForUs || isBroadcast || isMulticast) {
      // RFC 791 §3.2: reassemble before filtering/dispatch — a non-first
      // fragment carries no L4 header for the firewall or upper layer to
      // inspect, so hold it here until the full datagram is back together.
      const reassembled = this.reassembleIpv4(portName, ipPkt);
      if (!reassembled) return;
      ipPkt = reassembled;

      // ── Firewall: filter incoming packets ──
      const verdict = this.firewallFilter(portName, ipPkt, 'in', undefined, arrival);
      if (verdict === 'drop' || verdict === 'reject') {
        Logger.info(this.id, 'ipv4:firewall-blocked',
          `${this.name}: firewall ${verdict} ${ipPkt.sourceIP} → ${ipPkt.destinationIP} on ${portName}`);
        if (verdict === 'reject') {
          this.sendICMPReject(portName, ipPkt);
        }
        return;
      }

      const delivered = this.natLocalIn(portName, ipPkt);
      if (delivered === null) return;
      ipPkt = delivered;

      if (ipPkt.protocol !== IP_PROTO_ESP && !this.admitsBySecurityPolicy('in', ipPkt, portName, arrival)) return;

      this.protocolCounters.ipInDelivers++;
      this.dispatchUpward(portName, ipPkt, !!isBroadcast || isMulticast, srcMac, arrival);
      return;
    }

    // IP forwarding (NAT gateway mode)
    if (this.ipForwardEnabled) {
      this.forwardIPv4(portName, ipPkt, arrival);
    }
    // Otherwise: End hosts don't forward — drop packets not addressed to them
  }

  protected rejectsBySourceRoute(_portName: string, _packet: IPv4Packet, _arrival?: ArrivalMacHeader): boolean {
    return false;
  }

  protected defragmentsBeforeRouting(): boolean {
    return false;
  }

  private reassembleIpv4(portName: string, ipPkt: IPv4Packet): IPv4Packet | null {
    if (!isIPv4Fragment(ipPkt)) return ipPkt;
    this.protocolCounters.ipReasmReqds++;
    if (this.ipv4Reassembler.overlaps(ipPkt)) {
      this.ipv4Reassembler.forget(fragmentKey(ipPkt));
      this.protocolCounters.ipReasmFails++;
      return null;
    }
    const whole = this.ipv4Reassembler.add(ipPkt, undefined, portName);
    if (whole !== null) this.protocolCounters.ipReasmOKs++;
    return whole;
  }

  private dispatchUpward(
    portName: string, ipPkt: IPv4Packet, groupAddressed: boolean, srcMac?: string, arrival?: ArrivalMacHeader,
  ): void {
    if (ipPkt.protocol === IP_PROTO_ICMP) {
      this.handleICMP(portName, ipPkt);
    } else if (ipPkt.protocol === IP_PROTO_TCP) {
      this.tcpv2.handleIp(portName, ipPkt.sourceIP, ipPkt);
    } else if (ipPkt.protocol === IP_PROTO_UDP) {
      // Un multicast sans écouteur se jette en silence, comme un
      // broadcast : répondre « port injoignable » à un groupe
      // désignerait un coupable qui n'a rien demandé.
      const carried = this.espInUdp(ipPkt);
      if (carried !== null && this.deliverEsp(portName, carried, srcMac, arrival)) return;
      this.deliverUDP(portName, ipPkt, groupAddressed, srcMac);
    } else if (ipPkt.protocol === IP_PROTO_UDPLITE && this.udpLite) {
      this.udpLite.receive4(portName, ipPkt, groupAddressed, srcMac);
    } else if (ipPkt.protocol === IP_PROTO_GRE && this.greAgent) {
      const inner = this.greAgent.handleIp(portName, ipPkt.sourceIP, ipPkt);
      if (inner) this.handleIPv4(portName, inner, srcMac);
    } else if (ipPkt.protocol === IP_PROTO_ESP && this.deliverEsp(portName, ipPkt, srcMac, arrival)) {
      return;
    } else {
      this.protocolCounters.ipInUnknownProtos++;
      if (mayGenerateICMPError(ipPkt) && !groupAddressed) {
        this.sendICMPError(
          portName, ipPkt, 'destination-unreachable', ICMP_UNREACH_PROTO);
      }
    }
  }

  /** Forward an IPv4 packet when ipForwardEnabled is true (NAT gateway). */
  private forwardIPv4(inPort: string, ipPkt: IPv4Packet, arrival?: ArrivalMacHeader): void {
    if (!this.admitsBySecurityPolicy('fwd', ipPkt, inPort, arrival)) return;
    const martien = martianSource(ipPkt.sourceIP);
    if (martien) {
      Logger.warn(this.id, 'ipv4:martian-source',
        `${this.name}: martian source ${ipPkt.sourceIP} (${martien}) to `
        + `${ipPkt.destinationIP} on ${inPort}, dropping`);
      return;
    }
    const decision = decrementForForwarding(ipPkt);
    if (decision.kind === 'expired') {
      // RFC 792: a forwarding node MUST send Time Exceeded (Type 11, Code 0)
      // back to the source — this is what makes this hop visible to traceroute.
      Logger.info(this.id, 'ipv4:ttl-expired',
        `${this.name}: TTL expired for ${ipPkt.sourceIP} → ${ipPkt.destinationIP}`);
      this.sendICMPError(inPort, ipPkt, 'time-exceeded', ICMP_TTL_EXPIRED_IN_TRANSIT);
      return;
    }

    const route = this.resolveRoute(ipPkt.destinationIP);
    if (!route) {
      Logger.info(this.id, 'ipv4:no-route',
        `${this.name}: no route to ${ipPkt.destinationIP}`);
      this.sendICMPError(inPort, ipPkt, 'destination-unreachable', ICMP_UNREACH_NET);
      return;
    }

    const outPortName = route.port.getName();
    const effectiveMtu = route.port.getMTU();
    if (ipPkt.totalLength > effectiveMtu && (ipPkt.flags & IPV4_FLAG_DF) !== 0
      && (ipPkt.largestFragmentBytes === undefined || ipPkt.largestFragmentBytes > effectiveMtu)) {
      Logger.info(this.id, 'ipv4:mtu-exceeded',
        `${this.name}: packet ${ipPkt.totalLength} > MTU ${effectiveMtu}, DF=1`);
      this.sendICMPError(inPort, ipPkt, 'destination-unreachable', ICMP_UNREACH_FRAG_NEEDED, effectiveMtu);
      return;
    }

    if (route.iface === inPort) this.redirectSenderIfDue(inPort, route.nextHopIP, decision.packet);

    // ── Firewall: filter forwarded packets (FORWARD chain) ──
    const verdict = this.firewallFilter(inPort, ipPkt, 'forward', outPortName, arrival);
    if (verdict === 'drop' || verdict === 'reject') {
      Logger.info(this.id, 'ipv4:firewall-forward-blocked',
        `${this.name}: firewall ${verdict} FORWARD ${ipPkt.sourceIP} → ${ipPkt.destinationIP} on ${inPort}→${outPortName}`);
      if (verdict === 'reject') {
        this.sendICMPReject(inPort, ipPkt);
      }
      return;
    }

    const admitted = this.mangledByFilter(decision.packet, route.port);
    const fwdPkt = this.natPostRouting(inPort, route.port, route.nextHopIP, ipPkt, admitted);
    if (fwdPkt === null || !this.confirmForwarded(ipPkt)) return;

    const sealed = this.xfrmOutput(fwdPkt, outPortName);
    if (sealed !== null) {
      if (sealed.pathMtu !== null) {
        this.sendICMPError(inPort, ipPkt, 'destination-unreachable', ICMP_UNREACH_FRAG_NEEDED, sealed.pathMtu);
        return;
      }
      if (sealed.packets.length > 0) this.protocolCounters.ipForwDatagrams++;
      for (const outer of sealed.packets) this.originateSealed(outer);
      return;
    }

    const outgoingFragments = fragmentIPv4(fwdPkt, Math.min(effectiveMtu, fwdPkt.largestFragmentBytes ?? effectiveMtu));
    if (outgoingFragments.length > 1) {
      this.protocolCounters.ipFragOKs++;
      this.protocolCounters.ipFragCreates += outgoingFragments.length;
    }

    const nextHopMAC = this.resolvedNeighbour(route.nextHopIP.toString());
    this.protocolCounters.ipForwDatagrams++;
    for (const frag of outgoingFragments) this.forwardedDatagrams.add(frag);
    if (nextHopMAC) {
      for (const frag of outgoingFragments) {
        this.sendFrame(outPortName, {
          srcMAC: route.port.getMAC(),
          dstMAC: nextHopMAC.mac,
          etherType: ETHERTYPE_IPV4,
          payload: frag,
        });
      }
    } else {
      // Queue packets and send ARP request (async resolution for forwarded packets)
      for (const frag of outgoingFragments) this.fwdQueueAndResolve(frag, outPortName, route.nextHopIP, route.port);
    }
  }

  protected askUnansweredNeighboursAgain(): void {
    this.inFlightFwdARPs.clear();
  }

  /** Queue a forwarded packet and send an ARP request for the next hop. */
  private fwdQueueAndResolve(pkt: IPv4Packet, outPort: string, nextHopIP: IPAddress, port: Port): void {
    const key = nextHopIP.toString();
    this.fwdQueue.enqueue(pkt, outPort, key, NEIGHBOR_QUEUE_TIMEOUT_MS,
      (hop) => this.inFlightFwdARPs.delete(hop));

    // Send ARP request if not already in flight for this next hop.
    const askedAt = this.inFlightFwdARPs.get(key);
    const now = this.getScheduler().now();
    if (askedAt === undefined || now - askedAt >= NEIGHBOR_RETRANSMIT_MS) {
      this.inFlightFwdARPs.set(key, now);
      const myIP = port.getIPAddress();
      if (!myIP) return;
      const arpReq: ARPPacket = {
        type: 'arp', operation: 'request',
        senderMAC: port.getMAC(), senderIP: myIP,
        targetMAC: MACAddress.broadcast(), targetIP: nextHopIP,
      };
      this.emitArpRequestSent(outPort, key);
      this.getLinkLayer().send({
        iface: outPort,
        destination: MACAddress.broadcast(),
        etherType: ETHERTYPE_ARP, payload: arpReq,
      });
    }
  }

  /**
   * ARP-aware IPv4 frame send — the same "cached? send now : queue +
   * resolve" model `sendUdpDatagram`/router forwarding already use,
   * instead of blasting straight to the broadcast MAC on a cold ARP
   * cache (audit 03, MAJEUR: transversal ARP shortcut). `nextHopIP` is
   * the on-link address whose MAC actually needs resolving — the
   * destination itself for a directly-connected peer, or the gateway
   * for anything a caller has already resolved a route for.
   */
  public sourceAddressFor(destination: IPAddress): IPAddress | null {
    if (requiresNamedInterface(destination)) return null;
    return this.resolveRoute(destination)?.source ?? null;
  }

  public sendIpv4Packet(request: Ipv4SendRequest): boolean {
    const ttl = request.ttl ?? DEFAULT_IPV4_TTL;
    const options = ipv4HeaderOptionsOf(request);

    if (requiresNamedInterface(request.destination)) {
      return sendOnNamedInterface({
        getPort: (name) => this.getPort(name),
        sendFrame: (name, frame) => this.originateOnLink(name, frame.payload as IPv4Packet),
      }, request);
    }

    const route = this.resolveRoute(request.destination, request.iface);
    if (!route || !route.port.isOperationallyUp()) {
      this.protocolCounters.ipOutNoRoutes++;
      return false;
    }
    const source = request.source ?? route.source;
    if (!source) return false;

    return this.dispatchOrigination(this.originate(
      createIPv4Packet(source, request.destination, request.protocol, ttl,
        request.payload, request.payloadBytes, options),
      route));
  }

  private originateOnLink(iface: string, packet: IPv4Packet): boolean {
    return this.dispatchOrigination(this.originate(packet, { iface, nextHopIP: packet.destinationIP }));
  }

  private countLocallyOriginated(ipPkt: IPv4Packet): void {
    this.protocolCounters.ipOutRequests++;
    if (ipPkt.protocol === IP_PROTO_ICMP) {
      const icmp = ipPkt.payload as ICMPPacket;
      if (icmp && icmp.type === 'icmp') countIcmpOut(this.protocolCounters, icmp.icmpType);
    } else if (ipPkt.protocol === IP_PROTO_UDP) {
      this.protocolCounters.udpOutDatagrams++;
    } else if (ipPkt.protocol === IP_PROTO_UDPLITE) {
      this.protocolCounters.udpLiteOutDatagrams++;
    }
  }

  private countLocallyOriginated6(ipPkt: IPv6Packet): void {
    const counters = this.protocolCounters;
    const octets = ipv6PacketBytes(ipPkt);
    counters.ip6OutRequests++;
    counters.ip6OutOctets += octets;
    if (ipPkt.destinationIP.isMulticast()) {
      counters.ip6OutMcastPkts++;
      counters.ip6OutMcastOctets += octets;
    }
    if (ipPkt.nextHeader === IP_PROTO_ICMPV6) {
      const icmp = ipPkt.payload as ICMPv6Packet;
      if (icmp && icmp.type === 'icmpv6') countIcmp6Out(counters, icmpv6TypeNumber(icmp.icmpType));
    } else if (ipPkt.nextHeader === IP_PROTO_UDP) {
      counters.udp6OutDatagrams++;
    } else if (ipPkt.nextHeader === IP_PROTO_UDPLITE) {
      counters.udpLite6OutDatagrams++;
    }
  }

  private countReceived6(ipPkt: IPv6Packet): void {
    const counters = this.protocolCounters;
    counters.ip6InReceives++;
    counters.ip6InOctets += ipv6PacketBytes(ipPkt);
    switch (ipPkt.trafficClass & 0b11) {
      case 0b00: counters.ip6InNoECTPkts++; break;
      case 0b01: counters.ip6InECT1Pkts++; break;
      case 0b10: counters.ip6InECT0Pkts++; break;
      default: counters.ip6InCEPkts++;
    }
  }

  private countLoopbackLeg(packet: IPv4Packet | IPv6Packet, step: 'sent' | 'delivered'): void {
    if (step === 'sent') {
      this.ports.get('lo')?.carryLoopback(packet.type === 'ipv6' ? ipv6PacketBytes(packet) : packet.totalLength);
    }
    if (packet.type === 'ipv6') {
      if (step === 'sent') {
        this.countLocallyOriginated6(packet);
        this.countReceived6(packet);
      } else {
        this.protocolCounters.ip6InDelivers++;
      }
      return;
    }
    if (step === 'sent') {
      this.countLocallyOriginated(packet);
      this.protocolCounters.ipInReceives++;
    } else {
      this.protocolCounters.ipInDelivers++;
    }
  }

  private connectedIpv4Prefixes(): ConnectedIpv4Prefix[] {
    const out: ConnectedIpv4Prefix[] = [];
    for (const [, port] of this.ports) out.push(...connectedPrefixesOfPort(port));
    return out;
  }

  protected xfrmOutput(_packet: IPv4Packet, _outPort: string): SealedDatagram | null {
    return null;
  }

  protected xfrmInput(_packet: IPv4Packet, _arrival?: ArrivalMacHeader): OpenedDatagram | null | undefined {
    return undefined;
  }

  protected espInUdp(_packet: IPv4Packet): IPv4Packet | null {
    return null;
  }

  protected admitsBySecurityPolicy(
    _direction: 'in' | 'fwd', _packet: IPv4Packet, _inPort: string, _arrival?: ArrivalMacHeader,
  ): boolean {
    return true;
  }

  private deliverEsp(portName: string, packet: IPv4Packet, srcMac?: string, arrival?: ArrivalMacHeader): boolean {
    const opened = this.xfrmInput(packet, arrival);
    if (opened === undefined) return false;
    if (opened !== null) this.handleIPv4(portName, opened.packet, srcMac, opened.arrival);
    return true;
  }

  private originateSealed(outer: IPv4Packet): void {
    const route = this.resolveRoute(outer.destinationIP);
    if (route !== null) this.dispatchOrigination(this.originate(outer, route));
  }

  public sendIpv4FrameArpAware(outPortName: string, ipPkt: IPv4Packet, nextHopIP: IPAddress): void {
    const port = this.getPort(outPortName);
    if (!port) return;
    const leaving = this.natLocalPostRouting(outPortName, ipPkt);
    if (leaving === null) return;
    const sealed = this.xfrmOutput(leaving, outPortName);
    if (sealed !== null) {
      if (sealed.pathMtu !== null) this.recordPathMtu(leaving.destinationIP, sealed.pathMtu);
      for (const outer of sealed.packets) this.originateSealed(outer);
      return;
    }
    const packets = this.fragmentsForEgress(leaving, port.getMTU());
    if (!packets) return;
    for (const packet of packets) this.sendIpv4DatagramArpAware(outPortName, port, packet, nextHopIP);
  }

  protected readonly ipTunnels = new Map<string, (packet: IPv4Packet) => boolean>();

  registerIpTunnel(portName: string, transmit: (packet: IPv4Packet) => boolean): void {
    this.ipTunnels.set(portName, transmit);
  }

  unregisterIpTunnel(portName: string): void {
    this.ipTunnels.delete(portName);
  }

  receiveFromIpTunnel(portName: string, packet: IPv4Packet): void {
    this.handleIPv4(portName, packet);
  }

  private sendIpv4DatagramArpAware(outPortName: string, port: Port, ipPkt: IPv4Packet, nextHopIP: IPAddress): void {
    const tunnel = this.ipTunnels.get(outPortName);
    if (tunnel !== undefined) {
      tunnel(ipPkt);
      return;
    }
    const surLien = linkDestinationFor(nextHopIP, this.connectedIpv4Prefixes());
    if (surLien) {
      this.sendFrame(outPortName, {
        srcMAC: port.getMAC(), dstMAC: surLien,
        etherType: ETHERTYPE_IPV4, payload: ipPkt,
      });
      return;
    }
    const cached = this.resolvedNeighbour(nextHopIP.toString());
    if (cached) {
      this.usedNeighbour(nextHopIP.toString(), cached);
      this.sendFrame(outPortName, {
        srcMAC: port.getMAC(), dstMAC: cached.mac,
        etherType: ETHERTYPE_IPV4, payload: ipPkt,
      });
    } else {
      this.fwdQueueAndResolve(ipPkt, outPortName, nextHopIP, port);
    }
  }

  /**
   * NDP-aware IPv6 frame send — same rationale as {@link sendIpv4FrameArpAware}.
   */
  public sendIpv6FrameNdpAware(outPortName: string, ipPkt: IPv6Packet, nextHopIP: IPv6Address): void {
    const port = this.getPort(outPortName);
    if (!port) return;
    const cached = this.neighborCache.get(nextHopIP.toString());
    if (cached) {
      this.sendFrame(outPortName, {
        srcMAC: port.getMAC(), dstMAC: cached.mac,
        etherType: ETHERTYPE_IPV6, payload: ipPkt,
      });
      return;
    }
    this.ndpQueueAndResolve(ipPkt, outPortName, nextHopIP);
  }

  private ndpQueueAndResolve(pkt: IPv6Packet, outPort: string, nextHopIP: IPv6Address): void {
    const key = nextHopIP.toString();
    this.ndpQueue.enqueue(pkt, outPort, key, NEIGHBOR_QUEUE_TIMEOUT_MS,
      (hop) => this.inFlightNdpSolicitations.delete(hop));
    if (this.inFlightNdpSolicitations.has(key)) return;
    this.inFlightNdpSolicitations.add(key);
    this.sendNeighborSolicitation(outPort, nextHopIP);
  }

  /** Send queued packets now that NDP has resolved the neighbour. */
  private flushNdpQueue(resolvedIP: string, resolvedMAC: MACAddress): void {
    this.inFlightNdpSolicitations.delete(resolvedIP);
    this.ndpQueue.flush(resolvedIP, (pkt, iface) => {
      const outPort = this.ports.get(iface);
      if (!outPort) return;
      this.sendFrame(iface, {
        srcMAC: outPort.getMAC(), dstMAC: resolvedMAC,
        etherType: ETHERTYPE_IPV6, payload: pkt,
      });
    });
  }

  // ─── ICMP Handling (RFC 792) ──────────────────────────────────

  private dropsBogusIcmpError(portName: string, ipPkt: IPv4Packet, icmp: ICMPPacket): boolean {
    const original = icmp.originalPacket?.destinationIP;
    const port = this.ports.get(portName);
    if (this.bogusIcmpErrorsIgnored || original === undefined || port === undefined) return false;
    const toBroadcast = classifyIpv4Destination(original) === 'limited-broadcast'
      || isDirectedBroadcast(original, connectedPrefixesOfPort(port));
    if (!toBroadcast) return false;
    const type = icmp.icmpType === 'time-exceeded' ? 11 : 3;
    this.kernelWarning(`icmp: ${ipPkt.sourceIP} sent an invalid ICMP type ${type}, code ${icmp.code} error to a broadcast: ${original} on ${portName}`);
    return true;
  }

  private handleICMP(portName: string, ipPkt: IPv4Packet): void {
    const icmp = ipPkt.payload as ICMPPacket;
    if (!icmp || icmp.type !== 'icmp') return;

    countIcmpIn(this.protocolCounters, icmp.icmpType);
    if (icmp.icmpType === 'echo-request') {
      if (this.everyEchoIgnored) return;
      if (this.broadcastEchoIgnored && !this.isLocalAddress(ipPkt.destinationIP)) return;
      this.sendEchoReply(portName, ipPkt, icmp);
    } else if (icmp.icmpType === 'echo-reply') {
      // Phase 5.6: settle the awaiting `sendPing` promise via the bus.
      // The awaiter computes its own rtt; we pass 0 as a sentinel so capture
      // actors can still record the reply.
      this.emitIcmpEchoReply({
        fromIp: ipPkt.sourceIP.toString(),
        toIp: ipPkt.destinationIP.toString(),
        id: icmp.id,
        seq: icmp.sequence,
        ttl: ipPkt.ttl,
        rttMs: 0,
        ipId: ipPkt.identification,
        tos: ipPkt.tos,
        ipLen: ipPkt.totalLength,
        ...(ipPkt.options === undefined ? {} : { options: this.stampedAtEndpoint(ipPkt, ipPkt.destinationIP).options }),
      });
    } else if (icmp.icmpType === 'timestamp-request') {
      if (this.answersIcmpTimestamp()) this.sendTimestampReply(portName, ipPkt, icmp);
    } else if (icmp.icmpType === 'timestamp-reply') {
      this.getBus().publish({
        topic: 'host.icmp.timestamp-reply',
        payload: { ...this.hostRef(), fromIp: ipPkt.sourceIP.toString(), id: icmp.id, seq: icmp.sequence },
      });
    } else if (icmp.icmpType === 'time-exceeded' || icmp.icmpType === 'destination-unreachable') {
      if (this.dropsBogusIcmpError(portName, ipPkt, icmp)) return;
      const reason = icmp.icmpType === 'time-exceeded'
        ? `Time to live exceeded (from ${ipPkt.sourceIP})`
        : `Destination unreachable (from ${ipPkt.sourceIP}) code ${icmp.code}`
          + (icmp.mtu !== undefined ? ` mtu ${icmp.mtu}` : '');

      this.publishIcmpUnreachable(ipPkt, icmp);
      this.reportUdpSocketError(icmp);
      if (icmp.icmpType === 'destination-unreachable' && icmp.code === ICMP_UNREACH_FRAG_NEEDED
        && icmp.mtu !== undefined && icmp.originalPacket
        && this.isLocalAddress(icmp.originalPacket.sourceIP)) {
        this.recordPathMtu(icmp.originalPacket.destinationIP, icmp.mtu);
      }

      deliverIcmpv4ErrorToTcp(this.tcpv2, ipPkt, icmp);

      // Phase 5.6: emit host.icmp.echo-failed so awaiting `sendPing` promises
      // can settle through `waitForEvent`. Carries the original id/seq so the
      // awaiter can filter precisely.
      if (icmp.originalPacket) {
        const origICMP = icmp.originalPacket.payload as ICMPPacket;
        if (origICMP && origICMP.type === 'icmp' && origICMP.icmpType === 'echo-request') {
          this.emitIcmpEchoFailed({
            fromIp: ipPkt.sourceIP.toString(),
            toIp: icmp.originalPacket.destinationIP.toString(),
            id: origICMP.id,
            seq: origICMP.sequence,
            reason,
          });
        }
        return;
      }

      // Fallback: no original packet — emit a wildcard echo-failed
      // (id=-1, seq=-1) so listeners can still observe a failure.
      this.emitIcmpEchoFailed({
        fromIp: ipPkt.sourceIP.toString(),
        toIp: '',
        id: -1,
        seq: -1,
        reason,
      });
    } else if (icmp.icmpType === 'redirect' && icmp.gateway && icmp.originalPacket) {
      this.acceptRedirect(portName, ipPkt.sourceIP, icmp.gateway, icmp.originalPacket.destinationIP, icmp.code);
      const echo = icmp.originalPacket.payload as ICMPPacket | undefined;
      if (echo?.type === 'icmp' && echo.icmpType === 'echo-request') {
        this.getBus().publish({
          topic: 'host.icmp.echo-redirected',
          payload: {
            ...this.hostRef(),
            fromIp: ipPkt.sourceIP.toString(),
            gateway: icmp.gateway.toString(),
            code: icmp.code,
            toIp: icmp.originalPacket.destinationIP.toString(),
            id: echo.id,
            seq: echo.sequence,
          },
        });
      }
    }
  }

  protected echoReplyFlags(request: IPv4Packet): number {
    return request.flags;
  }

  protected stampsRecordedOptionsAtEndpoints(): boolean {
    return false;
  }

  private stampedAtEndpoint(packet: IPv4Packet, address: IPAddress): IPv4Packet {
    return this.stampsRecordedOptionsAtEndpoints() && packet.options !== undefined
      ? stampAtHost(packet, address, this.millisecondsSinceMidnight())
      : packet;
  }

  protected echoReplyTos(_request: IPv4Packet): number {
    return 0;
  }

  protected echoReplyTrafficClass(_request: IPv6Packet): number {
    return 0;
  }

  protected answersIcmpTimestamp(): boolean {
    return false;
  }

  private millisecondsSinceMidnight(): number {
    return millisecondsSinceUtcMidnight(this.getSystemClockMs());
  }

  private sendTimestampReply(portName: string, requestIP: IPv4Packet, request: ICMPPacket): void {
    const myIP = requestIP.destinationIP;
    if (!this.ports.has(portName) || !this.getPortOwningIP(myIP)) return;
    const reply: ICMPPacket = {
      type: 'icmp', icmpType: 'timestamp-reply', code: 0,
      id: request.id, sequence: request.sequence, dataSize: request.dataSize,
      timestamps: {
        originate: request.timestamps?.originate ?? 0,
        receive: this.millisecondsSinceMidnight(),
        transmit: this.millisecondsSinceMidnight(),
      },
    };
    const replyIP = createIPv4Packet(
      myIP, requestIP.sourceIP, IP_PROTO_ICMP, this.defaultTTL, reply, 8 + request.dataSize,
    );
    const route = this.resolveRoute(replyIP.destinationIP);
    if (!route) return;
    const outPortName = route.port.getName();
    const verdict = this.firewallFilter(outPortName, replyIP, 'out');
    if (verdict === 'drop' || verdict === 'reject') return;
    this.sendIpv4FrameArpAware(outPortName, replyIP, route.nextHopIP);
  }

  private sendEchoReply(portName: string, requestIP: IPv4Packet, requestICMP: ICMPPacket): void {
    if (portName === 'lo') {
      const reply = buildEchoReply(
        requestIP, requestICMP, requestIP.destinationIP, this.defaultTTL, this.echoReplyFlags(requestIP), this.echoReplyTos(requestIP),
        this.millisecondsSinceMidnight(),
      );
      const leg = this.loopLocal(reply);
      if (leg.delivery === 'delivered') this.handleICMP('lo', leg.packet);
      return;
    }
    const port = this.ports.get(portName);
    if (!port) return;
    // RFC 1122 §3.2.2.6: the reply is sourced from the address the request
    // was sent to when it is one of ours (weak host model: possibly another
    // interface). For broadcast-directed echoes, fall back to the address
    // of the receiving interface.
    const myIP = this.getPortOwningIP(requestIP.destinationIP)
      ? requestIP.destinationIP
      : port.getIPAddress();
    if (!myIP) return;

    const replyIP = buildEchoReply(
      this.stampedAtEndpoint(requestIP, myIP), requestICMP, myIP, this.defaultTTL, this.echoReplyFlags(requestIP), this.echoReplyTos(requestIP),
      this.millisecondsSinceMidnight(),
    );

    // Route the reply — source may be on a different subnet (via default gateway)
    const route = this.resolveRoute(replyIP.destinationIP);
    if (!route) return;

    const outPortName = route.port.getName();

    // Firewall: filter outgoing reply
    const verdict = this.firewallFilter(outPortName, replyIP, 'out');
    if (verdict === 'drop' || verdict === 'reject') return;

    this.sendIpv4FrameArpAware(outPortName, replyIP, route.nextHopIP);
  }

  protected filtersLoopbackTraffic(): boolean {
    return true;
  }

  private loopLocal(packet: IPv4Packet): LoopbackLeg<IPv4Packet>;
  private loopLocal(packet: IPv6Packet): LoopbackLeg<IPv6Packet>;
  private loopLocal(packet: IPv4Packet | IPv6Packet): LoopbackLeg<IPv4Packet | IPv6Packet>;
  private loopLocal(packet: IPv4Packet | IPv6Packet): LoopbackLeg<IPv4Packet | IPv6Packet> {
    const filtered = this.filtersLoopbackTraffic();
    const verdictAt = (direction: 'out' | 'in', carried: IPv4Packet | IPv6Packet): 'accept' | 'drop' | 'reject' => {
      if (!filtered) return 'accept';
      return carried.type === 'ipv6'
        ? this.firewallFilter6('lo', carried, direction)
        : this.firewallFilter('lo', carried, direction);
    };
    const rejected = (offending: IPv4Packet | IPv6Packet): void => {
      if (offending.type === 'ipv6') this.sendIpv6Reject('lo', offending);
      else this.sendICMPReject('lo', offending);
    };
    const leaving = verdictAt('out', packet);
    if (leaving !== 'accept') {
      if (leaving === 'reject') rejected(packet);
      return { delivery: leaving === 'drop' ? 'send-dropped' : 'send-rejected', packet };
    }
    const posted = packet.type === 'ipv6' ? packet : this.natLocalPostRouting('lo', packet);
    if (posted === null) return { delivery: 'send-dropped', packet };
    this.countLoopbackLeg(posted, 'sent');
    const arriving = verdictAt('in', posted);
    if (arriving !== 'accept') {
      if (arriving === 'reject') rejected(posted);
      return { delivery: 'lost', packet: posted };
    }
    const received = posted.type === 'ipv6' ? posted : this.natLocalIn('lo', posted);
    if (received === null) return { delivery: 'lost', packet: posted };
    this.countLoopbackLeg(received, 'delivered');
    return { delivery: 'delivered', packet: received };
  }

  /**
   * Send the ICMP error (or TCP RST) that a firewall REJECT verdict implies.
   * Honors `--reject-with` when the firewall engine set `lastRejectWith`
   * (iptables does); falls back to the historical default
   * (destination-unreachable/admin-prohibited) when unset, exactly as
   * before this existed. `tcp-reset` only applies to TCP packets — a
   * mismatched combination (e.g. configured on a UDP rule) falls back to
   * the default ICMP error rather than silently doing nothing.
   */
  private sendICMPReject(portName: string, offendingPkt: IPv4Packet): void {
    const rejectWith = this.lastRejectWith;
    this.lastRejectWith = null;

    if (this.rejectWithReset(offendingPkt, rejectWith)) return;

    this.sendICMPError(portName, offendingPkt, 'destination-unreachable', this.rejectCode(4, rejectWith));
  }

  private rejectWithReset(packet: IPv4Packet | IPv6Packet, rejectWith: string | null): boolean {
    const family = packet.type === 'ipv6' ? 6 : 4;
    const protocol = packet.type === 'ipv6' ? packet.nextHeader : packet.protocol;
    if (rejectWith === null || protocol !== IP_PROTO_TCP || !answersWithTcpReset(family, rejectWith)) return false;
    this.tcpv2.sendResetForSegment(packet.destinationIP.toString(), packet.sourceIP.toString(), packet.payload as TcpSegment);
    return true;
  }

  private rejectCode(family: 4 | 6, rejectWith: string | null): number {
    const code = rejectWith === null ? null : rejectTypeOf(family, rejectWith)?.code ?? null;
    return code ?? (family === 6 ? ICMPV6_UNREACH_PORT : ICMP_UNREACH_PORT);
  }

  private originate(packet: IPv4Packet, route: OriginRoute | null): Origination {
    const translated = this.natOutput(route?.iface ?? 'lo', packet);
    if (translated === null) return { outcome: 'refused', packet, refusal: 'dropped', unanswered: false };
    const moved = !translated.destinationIP.equals(packet.destinationIP);
    if (moved ? this.isLocalAddress(translated.destinationIP) : route === null) {
      const leg = this.loopLocal(translated);
      if (leg.delivery === 'delivered') return { outcome: 'looped', packet: leg.packet };
      if (leg.delivery === 'lost') return { outcome: 'lost', packet: leg.packet };
      return {
        outcome: 'refused', packet: leg.packet, unanswered: false,
        refusal: leg.delivery === 'send-rejected' ? 'rejected' : 'dropped',
      };
    }
    const via = moved ? this.resolveRoute(translated.destinationIP) : route;
    if (via === null) return { outcome: 'refused', packet: translated, refusal: 'unroutable', unanswered: false };
    const verdict = this.firewallFilter(via.iface, translated, 'out');
    if (verdict !== 'accept') {
      return {
        outcome: 'refused', packet: translated,
        refusal: verdict === 'reject' ? 'rejected' : 'dropped', unanswered: verdict === 'reject',
      };
    }
    const egress = this.getPort(via.iface);
    return { outcome: 'routed', packet: egress ? this.mangledByFilter(translated, egress) : translated, route: via };
  }

  private dispatchOrigination(origin: Origination): boolean {
    switch (origin.outcome) {
      case 'refused': return false;
      case 'lost': return true;
      case 'looped':
        this.dispatchUpward('lo', origin.packet, false);
        return true;
      case 'routed':
        this.sendIpv4FrameArpAware(origin.route.iface, origin.packet, origin.route.nextHopIP);
        return true;
    }
  }

  private originateSegment(packet: IPv4Packet | IPv6Packet, egress: TcpEgress | null): TcpOrigination {
    if (packet.type === 'ipv6') return this.originateSegment6(packet, egress);
    const route = egress === null ? null : {
      iface: egress.name, nextHopIP: new IPAddress(egress.nextHopIp ?? packet.destinationIP.toString()),
    };
    const origin = this.originate(packet, route);
    switch (origin.outcome) {
      case 'refused':
        if (origin.unanswered) this.rejectOutgoing(origin.packet);
        return { outcome: 'refused' };
      case 'lost': return { outcome: 'lost', packet: origin.packet };
      case 'looped': return { outcome: 'looped', packet: origin.packet };
      case 'routed':
        return { outcome: 'routed', packet: origin.packet, egress: origin.route.iface, nextHopIp: origin.route.nextHopIP.toString() };
    }
  }

  private originateSegment6(packet: IPv6Packet, egress: TcpEgress | null): TcpOrigination {
    if (egress === null) {
      const leg = this.loopLocal(packet);
      if (leg.delivery === 'delivered') return { outcome: 'looped', packet: leg.packet };
      return leg.delivery === 'lost' ? { outcome: 'lost', packet: leg.packet } : { outcome: 'refused' };
    }
    const verdict = this.firewallFilter6(egress.name, packet, 'out');
    if (verdict === 'reject') this.rejectOutgoing(packet);
    if (verdict !== 'accept') return { outcome: 'refused' };
    const port = this.getPort(egress.name);
    return {
      outcome: 'routed', packet: port ? this.mangledByFilter(packet, port) : packet,
      egress: egress.name, nextHopIp: egress.nextHopIp ?? packet.destinationIP.toString(),
    };
  }

  private rejectOutgoing(packet: IPv4Packet | IPv6Packet): void {
    const rejectWith = this.lastRejectWith;
    this.lastRejectWith = null;
    if (this.rejectWithReset(packet, rejectWith)) return;
    if (packet.type === 'ipv6') {
      this.sendICMPv6Error('lo', packet, 'destination-unreachable', this.rejectCode(6, rejectWith), {}, packet.sourceIP);
    } else {
      this.sendICMPError('lo', packet, 'destination-unreachable', this.rejectCode(4, rejectWith), undefined, packet.sourceIP);
    }
  }

  private sendIpv6Reject(portName: string, offendingPkt: IPv6Packet): void {
    const rejectWith = this.lastRejectWith;
    this.lastRejectWith = null;
    if (this.rejectWithReset(offendingPkt, rejectWith)) return;
    this.sendICMPv6Unreachable(portName, offendingPkt, this.rejectCode(6, rejectWith));
  }

  /**
   * Send an ICMP error message (Time Exceeded / Destination Unreachable)
   * back to the source of the offending packet.
   *
   * RFC 1122 §3.2.2 guards apply (no error about an error, a broadcast, …).
   * RFC 1812 §4.3.2.7: the error is routed like any other packet — looked up
   * in the routing table rather than blindly reflected on the ingress port.
   * Sourced from the ingress interface IP when it has one (the address the
   * sender was actually talking to), otherwise from the egress interface.
   */
  protected icmpErrorQuote(): IcmpErrorQuote {
    return RFC792_ICMP_ERROR_QUOTE;
  }

  protected sendICMPError(
    inPort: string,
    offendingPkt: IPv4Packet,
    icmpType: ICMPErrorType,
    code: number,
    nextHopMTU?: number,
    errorSource?: IPAddress,
  ): void {
    if (!mayGenerateICMPError(offendingPkt)) return;

    if (this.isLocalAddress(offendingPkt.sourceIP)) {
      const looped = buildICMPError(errorSource ?? offendingPkt.destinationIP, offendingPkt, icmpType, code, this.defaultTTL, {
        nextHopMTU, quote: this.icmpErrorQuote(),
      });
      const leg = this.loopLocal(looped);
      if (leg.delivery === 'delivered') this.handleICMP('lo', leg.packet);
      return;
    }

    const route = this.resolveRoute(offendingPkt.sourceIP);
    if (!route) return; // no route back to source — silently drop

    const srcIP = this.ports.get(inPort)?.getIPAddress() ?? route.port.getIPAddress();
    if (!srcIP) return;

    const errorIP = buildICMPError(srcIP, offendingPkt, icmpType, code, this.defaultTTL, {
      nextHopMTU, quote: this.icmpErrorQuote(),
    });

    this.emitRoutedIcmpError(route, errorIP);
  }

  private emitRoutedIcmpError(route: { port: Port; nextHopIP: IPAddress }, errorIP: IPv4Packet): void {
    const outPortName = route.port.getName();
    const verdict = this.firewallFilter(outPortName, errorIP, 'out');
    if (verdict === 'drop' || verdict === 'reject') return;

    this.sendIpv4FrameArpAware(outPortName, errorIP, route.nextHopIP);
  }

  protected redirectPolicy(): RedirectPolicy {
    return HOST_REDIRECT_POLICY;
  }

  private readonly redirectLimiter = new RedirectLimiter();

  private redirectSenderIfDue(inPort: string, gateway: IPAddress, forwarded: IPv4Packet): void {
    const arrival = this.ports.get(inPort);
    if (arrival === undefined) return;
    const towardSource = this.bestHostRoute(forwarded.sourceIP, inPort);
    const configuredGateway = this.bestHostRoute(forwarded.destinationIP)?.nextHop ?? null;
    const due = redirectIsDue(this.redirectPolicy(), {
      iface: inPort,
      sourceIsDirectlyConnected: towardSource !== null && towardSource.nextHop === null,
      sourceOnLinkWithGateway: addressesOnLink(connectedPrefixesOfPort(arrival), forwarded.sourceIP, configuredGateway),
    });
    if (!due || !this.redirectLimiter.admit(forwarded.sourceIP, this.getScheduler().now())) return;
    if (!mayGenerateICMPError(forwarded)) return;
    const route = this.resolveRoute(forwarded.sourceIP);
    const source = route?.port.addressToward(route.nextHopIP) ?? null;
    if (route === null || source === null) return;
    this.emitRoutedIcmpError(route, buildICMPError(source, forwarded, 'redirect', ICMP_REDIRECT_HOST, this.defaultTTL, {
      gateway, quote: this.icmpErrorQuote(),
    }));
  }

  // ─── TCP Transport (RFC 793) ───────────────────────────────────

  /**
   * Register a TCP server listener on the given port.
   * The handler is called synchronously (within the SYN handler) with the
   * new server-side TcpConnection so it can set up onData() before data arrives.
   */
  public getTcpStack(): TcpStack { return this.tcpv2; }

  protected addPort(port: Port): void {
    super.addPort(port);
    port.onLinkChange((state) => {
      if (state === 'down') { this.abortSessionsBrokenByLinkLoss(); return; }
      this.solicitRouters(port);
    });
  }

  /**
   * RFC 4861 §6.3.7: an interface coming up solicits the link's routers
   * rather than waiting for the next unsolicited advertisement, which
   * may be hundreds of seconds away.
   */
  private solicitRouters(port: Port): void {
    if (!port.isIPv6Enabled() || !port.getLinkLocalIPv6()) return;
    this.sendRouterSolicitation(port.getName());
  }

  /** True when a peer address still has a usable egress interface. */
  private canReachPeer(remoteIp: string): boolean {
    if (remoteIp === '' || remoteIp.includes(':')) return true;
    let addr: IPAddress;
    try {
      addr = new IPAddress(remoteIp);
    } catch {
      return true;
    }
    if (this.isLocalAddress(addr)) return true;
    const route = this.resolveRoute(addr);
    return route !== null && this.isInterfaceOperationallyUp(route.iface, route.port);
  }

  /**
   * A link went down: every established connection that can no longer
   * reach its peer is torn down, the way a real stack drops sessions
   * whose path disappeared. Listeners keep their bound ports
   * (docs/PRD-Link-State.md §2.1 P5).
   */
  protected abortSessionsBrokenByLinkLoss(): number {
    return this.tcpv2.abortUnreachableSockets((ip) => this.canReachPeer(ip));
  }

  /**
   * PRD-TCP.md P2 — genuinely waits for the handshake to resolve instead
   * of judging it in the same synchronous tick. A SYN lost on a lossy
   * link now gets a real chance to succeed via P1's RTO retransmission
   * (the caller's `await` simply takes longer); the promise only settles
   * once the socket actually opens or actually closes (RST/timeout).
   * Already-resolved cases (instant established/refused, the common
   * loss-free path every existing caller exercises) still resolve on the
   * same tick — this is additive latency for the failure path only.
   */
  public async tcpConnect(dstIp: string, dstPort: number): Promise<import('../tcp/TcpStack').TcpSocket | null> {
    const destination = parseDialAddress(dstIp);
    const port = PortNumber.isValid(dstPort) ? PortNumber.of(dstPort) : null;
    if (!destination || !port) return null;
    const outcome = await this.tcpDial(destination, port);
    return isDialFailure(outcome) ? null : outcome;
  }

  /**
   * Le meme appel que `tcpConnect`, qui NOMME l'echec au lieu de rendre un
   * `null` muet. Un RST et un paquet jete ne se diagnostiquent pas de la
   * meme facon — la distinction est celle que `connectOutcome` tire deja,
   * et `refused`/`timeout` sont lus au meme endroit pour que les deux ne
   * puissent pas se contredire.
   */
  public tcpDial(
    destination: DialAddress, port: PortNumber,
  ): Promise<import('../tcp/TcpStack').TcpSocket | TcpDialFailure> {
    return dialTcp(this.tcpv2, destination, port);
  }

  // ─── UDP Transport (RFC 768) ───────────────────────────────────

  /**
   * Bind a UDP port and register a datagram listener (socket-style API).
   * The binding is recorded in the socket table so `netstat`/`ss` show it.
   * Throws EADDRINUSE when the port is already bound (Fail Fast).
   */
  public addressAnswersOnLink(iface: string, target: IPAddress): boolean {
    const port = this.ports.get(iface);
    if (!port) return false;
    return addressAnswersOnLink({
      sendOnLink: (request) => this.getLinkLayer().send(request),
      arpRequestSent: (iface, target) => this.emitArpRequestSent(iface, target),
      hasNeighbour: (ip) => this.resolvedNeighbour(ip) !== undefined,
      neighbourMac: (ip) => this.resolvedNeighbour(ip)?.mac,
      answersEcho: (from, send) => {
        let vu = false;
        const stop = this.getBus().subscribe('host.icmp.echo-reply', (e) => {
          if ((e.payload as { fromIp?: string }).fromIp === from) vu = true;
        });
        try { send(); } finally { stop(); }
        return vu;
      },
    }, iface, port, target);
  }

  public udpBind(
    port: number, listener: UdpListener, processName?: string,
    owner: {
      pid?: number; uid?: number; service?: string; families?: readonly IpFamily[]; reusePort?: boolean;
      acceptsDestination?: (destination: IPAddress | IPv6Address) => boolean;
    } = {},
  ): number | false {
    let bound = port;
    const taken: IpFamily[] = [];
    try {
      bound = port === PORT_ANY ? this.socketTable.allocateEphemeralPort() : port;
      for (const family of owner.families ?? IPV4_ONLY) {
        this.socketTable.bind('udp', wildcardAddressOf(family), bound, owner.pid, processName, undefined,
          { ownerUid: owner.uid, serviceName: owner.service, reusePort: owner.reusePort });
        taken.push(family);
      }
    } catch (error) {
      for (const family of taken) this.socketTable.unbind('udp', wildcardAddressOf(family), bound, owner.pid);
      if (error instanceof Error && error.message.startsWith('EADDRINUSE')) return false;
      throw error;
    }
    if (owner.reusePort === true) {
      const members = this.udpReusePortGroups.get(bound) ?? [];
      members.push({ pid: owner.pid, listener });
      this.udpReusePortGroups.set(bound, members);
      this.udpListeners.set(bound, members[0].listener);
    } else this.udpListeners.set(bound, listener);
    if (owner.acceptsDestination !== undefined) this.udpDestinationFilters.set(bound, owner.acceptsDestination);
    return bound;
  }

  private readonly udpDestinationFilters = new Map<number, (destination: IPAddress | IPv6Address) => boolean>();

  private readonly udpReusePortGroups = new Map<number, Array<{ pid: number | undefined; listener: UdpListener }>>();

  private readonly udpAddressListeners = new Map<string, { listener: UdpListener; boundDevice: string | null }>();

  private readonly connectedUdpPeers = new Map<number, ConnectedUdpPeer>();

  private readonly routeExceptions = new Map<string, StoredRouteException>();

  private liveRouteException(destination: IPAddress | IPv6Address): StoredRouteException | null {
    const key = addressTextWithoutScope(destination);
    const entry = this.routeExceptions.get(key);
    if (!entry) return null;
    if (entry.expiresAt <= this.getScheduler().now()) {
      this.routeExceptions.delete(key);
      return null;
    }
    return entry;
  }

  public routeException(destination: IPAddress | IPv6Address): RouteException | null {
    const entry = this.liveRouteException(destination);
    if (!entry) return null;
    return {
      gateway: entry.redirect?.gateway ?? null,
      mtu: entry.mtu,
      locked: entry.locked,
      expiresInMs: entry.expiresAt - this.getScheduler().now(),
    };
  }

  public flushRouteExceptions(): void {
    this.routeExceptions.clear();
  }

  protected mangledByFilter<P extends IPv4Packet | IPv6Packet>(packet: P, _egress: Port): P {
    return packet;
  }

  protected pathMtuTo(destination: IPAddress | IPv6Address, linkMtu: number): number {
    const mtu = this.liveRouteException(destination)?.mtu;
    return mtu ? Math.min(linkMtu, mtu) : linkMtu;
  }

  private recordPathMtu(destination: IPAddress, reported: number): void {
    const route = this.resolveRoute(destination);
    if (!route) return;
    const current = this.pathMtuTo(destination, route.port.getMTU());
    if (current < reported) return;
    const locked = reported < MIN_PMTU;
    this.routeExceptions.set(addressTextWithoutScope(destination), {
      redirect: this.liveRouteException(destination)?.redirect ?? null,
      mtu: locked ? Math.min(current, MIN_PMTU) : reported,
      locked,
      expiresAt: this.getScheduler().now() + PMTU_EXPIRES_MS,
    });
  }

  private recordPathMtu6(destination: IPv6Address, reported: number): void {
    if (reported < MTU.MIN_IPV6) return;
    const route = this.resolveIPv6Route(destination);
    if (!route) return;
    if (reported >= this.pathMtuTo(destination, route.port.getMTU())) return;
    this.routeExceptions.set(addressTextWithoutScope(destination), {
      redirect: null,
      mtu: reported,
      locked: false,
      expiresAt: this.getScheduler().now() + PMTU_EXPIRES_MS,
    });
  }

  private acceptRedirect(arrivedOn: string, oldGateway: IPAddress, newGateway: IPAddress, destination: IPAddress, code: number): void {
    if (!ICMP_REDIRECT_CODES.has(code & 7)) return;
    const route = this.resolveRoute(destination);
    if (!route || route.nextHopIP.equals(destination) || !route.nextHopIP.equals(oldGateway)) return;
    const arrival = this.ports.get(arrivedOn);
    if (arrival === undefined) return;
    const accepted = redirectIsAcceptable(this.redirectPolicy(), {
      arrivedOn,
      forwarding: this.ipForwardEnabled,
      oldGateway,
      newGateway,
      newGatewayUsable: this.isUnicastGateway(newGateway) && this.resolveRoute(newGateway) !== null,
      newGatewayOnLinkWithOld: addressesOnLink(connectedPrefixesOfPort(arrival), newGateway, oldGateway),
      newGatewayListed: this.buildFullRoutingTable().some((entry) => entry.iface === arrivedOn && entry.nextHop?.equals(newGateway) === true),
    });
    if (!accepted) return;

    const neighbour = this.resolvedNeighbour(newGateway.toString());
    if (!neighbour || neighbour.iface !== route.iface) {
      this.sendArpRequest(route.port, newGateway);
      return;
    }

    const fibRoute = this.bestHostRoute(destination);
    if (!fibRoute?.nextHop) return;
    const previous = this.liveRouteException(destination);
    this.routeExceptions.set(addressTextWithoutScope(destination), {
      redirect: { gateway: newGateway, replaces: fibRoute.nextHop, iface: fibRoute.iface },
      mtu: previous?.mtu ?? null,
      locked: previous?.locked ?? false,
      expiresAt: this.getScheduler().now() + REDIRECT_EXPIRES_MS,
    });
    Logger.info(this.id, 'icmp:redirect',
      `${this.name}: ICMP Redirect from ${oldGateway} — use ${newGateway} for ${destination}`);
  }

  private isUnicastGateway(gateway: IPAddress): boolean {
    return classifyIpv4Destination(gateway) === 'unicast'
      && gateway.getOctets()[0] !== 0
      && !this.isLocalAddress(gateway)
      && !isDirectedBroadcast(gateway, this.connectedIpv4Prefixes());
  }

  private redirectedNextHop(targetIP: IPAddress, route: HostRouteEntry): IPAddress | null {
    if (!route.nextHop) return null;
    const redirect = this.liveRouteException(targetIP)?.redirect;
    if (!redirect || redirect.iface !== route.iface || !redirect.replaces.equals(route.nextHop)) return null;
    return redirect.gateway;
  }

  private fragmentsForEgress(ipPkt: IPv4Packet, linkMtu: number): IPv4Packet[] | null {
    const mtu = this.pathMtuTo(ipPkt.destinationIP, linkMtu);
    if (ipPkt.totalLength <= mtu) return [ipPkt];
    if ((ipPkt.flags & IPV4_FLAG_DF) !== 0) {
      this.protocolCounters.ipFragFails++;
      this.sendICMPError('lo', ipPkt, 'destination-unreachable', ICMP_UNREACH_FRAG_NEEDED, mtu);
      return null;
    }
    const fragments = fragmentIPv4(ipPkt, mtu);
    this.protocolCounters.ipFragOKs++;
    this.protocolCounters.ipFragCreates += fragments.length;
    return fragments;
  }

  public udpListen(
    port: number, processName: string, owner: { pid?: number; uid?: number; reusePort?: boolean },
    onDatagram?: (payload: Uint8Array, from: { address: string; port: number }) => void, address?: string,
  ): Errno | null {
    const listener: UdpListener = onDatagram === undefined ? () => undefined : (delivery) => {
      const payload = delivery.udp.payload;
      const from = { address: delivery.sourceIP.toString(), port: delivery.udp.sourcePort };
      if (payload instanceof Uint8Array) onDatagram(payload, from);
      else if (typeof payload === 'string') onDatagram(new TextEncoder().encode(payload), from);
    };
    try {
      if (address !== undefined && address !== '0.0.0.0' && address !== '::') {
        this.udpBindAddress(address, port, listener, processName, undefined, owner);
        return null;
      }
      return this.udpBind(port, listener, processName, owner) === false ? 'EADDRINUSE' : null;
    } catch (error) {
      if (error instanceof Error && error.message.startsWith('EACCES')) return 'EACCES';
      if (error instanceof Error && error.message.startsWith('EADDRINUSE')) return 'EADDRINUSE';
      throw error;
    }
  }

  public udpConnect(
    remote: IPAddress | IPv6Address, remotePort: number,
    options: UdpConnectOptions = {},
  ): ConnectedUdpSocket | Errno {
    const reachable = remote instanceof IPv6Address
      ? this.isLocalAddress6(remote) || this.resolveIPv6Route(remote) !== null
      : remote.isLoopback() || this.isLocalAddress(remote) || this.resolveRoute(remote) !== null;
    if (!reachable) return 'ENETUNREACH';
    if (options.source !== undefined) {
      if ((options.source instanceof IPv6Address) !== (remote instanceof IPv6Address)) return 'EAFNOSUPPORT';
      const owned = options.source instanceof IPv6Address
        ? this.isLocalAddress6(options.source)
        : options.source.isLoopback() || this.isLocalAddress(options.source);
      if (!owned) return 'EADDRNOTAVAIL';
    }
    let localPort: number | false;
    try {
      localPort = this.udpBind(options.localPort ?? PORT_ANY, options.onDatagram ?? (() => undefined), options.processName,
        { pid: options.pid, uid: options.uid });
    } catch (error) {
      if (error instanceof Error && error.message.startsWith('EACCES')) return 'EACCES';
      throw error;
    }
    if (localPort === false) return 'EADDRINUSE';
    const peer: ConnectedUdpPeer = { remote: addressTextWithoutScope(remote), remotePort, pendingError: null };
    this.connectedUdpPeers.set(localPort, peer);
    const sourceText = options.source !== undefined ? addressTextWithoutScope(options.source)
      : remote instanceof IPAddress ? (remote.isLoopback() ? peer.remote : this.sourceAddressFor(remote)?.toString() ?? null) : null;
    const wildcard = wildcardAddressOf(remote instanceof IPv6Address ? 'ipv6' : 'ipv4');
    const bound = this.socketTable.findByLocalPort(localPort, 'udp');
    const connectedFrom = sourceText !== null && bound !== undefined
      && this.socketTable.connectDatagram(bound.id, sourceText, peer.remote, remotePort) ? sourceText : wildcard;
    return {
      localPort,
      peekError: () => peer.pendingError,
      send: (payload) => {
        const pending = peer.pendingError;
        if (pending !== null) {
          peer.pendingError = null;
          return pending;
        }
        if (remote instanceof IPv6Address) {
          if (payload.length > UDP_MAX_PAYLOAD_OVER_IPV6) return 'EMSGSIZE';
          return this.sendUdpDatagram6(remote, remotePort, localPort, payload, payload.length, {
            ...(options.source instanceof IPv6Address ? { sourceIp: options.source } : {}),
            ...(options.ttl === undefined ? {} : { hopLimit: options.ttl.value }),
            ...(options.diffServ === undefined ? {} : { trafficClass: options.diffServ.value }),
          }) ? null : 'ENETUNREACH';
        }
        if (payload.length > UDP_MAX_PAYLOAD_OVER_IPV4) return 'EMSGSIZE';
        const sent = this.sendUdpDatagram(
          remote, remotePort, localPort, payload, payload.length, {
            ...(options.source instanceof IPAddress ? { sourceIp: options.source } : {}),
            ...(options.ttl === undefined ? {} : { ttl: options.ttl.value }),
            ...(options.diffServ === undefined ? {} : { tos: options.diffServ.value }),
          });
        return sent ? null : 'ENETUNREACH';
      },
      close: () => {
        this.connectedUdpPeers.delete(localPort);
        this.socketTable.unbind('udp', connectedFrom, localPort);
        this.udpClose(localPort);
      },
    };
  }

  private reportUdpSocketError(icmp: ICMPPacket): void {
    const original = icmp.originalPacket;
    const datagram = original?.payload as UDPPacket | undefined;
    if (!original || datagram?.type !== 'udp') return;
    const peer = this.connectedUdpPeers.get(datagram.sourcePort);
    if (!peer || peer.remote !== addressTextWithoutScope(original.destinationIP) || peer.remotePort !== datagram.destinationPort) return;
    const error = udpSocketErrorFor(icmp.icmpType, icmp.code);
    if (error?.fatal) peer.pendingError = error.errno;
  }

  private reportUdpSocketError6(icmpv6: ICMPv6Packet): void {
    const invoking = icmpv6.invokingPacket;
    const datagram = invoking?.payload as UDPPacket | undefined;
    if (!invoking || datagram?.type !== 'udp') return;
    const peer = this.connectedUdpPeers.get(datagram.sourcePort);
    if (!peer || peer.remote !== addressTextWithoutScope(invoking.destinationIP) || peer.remotePort !== datagram.destinationPort) return;
    const error = udpSocketErrorForV6(icmpv6.icmpType, icmpv6.code);
    if (error?.fatal) peer.pendingError = error.errno;
  }

  protected enableUdpLite(): UdpLiteEndpoint {
    const host: UdpLiteHost = {
      id: this.id,
      name: this.name,
      counters: this.protocolCounters,
      socketTable: this.socketTable,
      defaultTtl: () => this.defaultTTL,
      hopLimitTowards: (destination) => this.hopLimitTowards(destination),
      isLocalAddress: (address) => this.isLocalAddress(address),
      isLocalAddress6: (address) => this.isLocalAddress6(address),
      hasInvalidSource: (packet) => this.hasInvalidSource(packet),
      emitIpv4: (destination, build, route) => this.emitIpv4(destination, build, route),
      emitIpv4ToGroup: (group, build, iface) => this.emitIpv4ToGroup(group, build, iface),
      emitIpv6: (destination, build) => this.emitIpv6(destination, build),
      emitIpv6ToGroup: (group, payload, payloadLength, iface) =>
        this.sendIPv6ToGroup(group, IP_PROTO_UDPLITE, payload, payloadLength, iface),
      replyPortUnreachable: (portName, offending) => this.refuseClosedUdpPort(portName, offending),
      replyPortUnreachable6: (portName, offending) => this.refuseClosedUdpPort6(portName, offending),
      countLoopbackDatagram: (packet) => {
        this.countLoopbackLeg(packet, 'sent');
        this.countLoopbackLeg(packet, 'delivered');
      },
    };
    this.udpLite = new UdpLiteEndpoint(host);
    return this.udpLite;
  }

  getUdpLite(): UdpLiteEndpoint | null {
    return this.udpLite;
  }

  public neighbourUnresolved(target: IPAddress | IPv6Address): boolean {
    if (target instanceof IPv6Address) {
      const route6 = this.resolveIPv6Route(target);
      return route6 !== null && !route6.nextHopIP.isLoopback()
        && !this.neighborCache.get(route6.nextHopIP.toString());
    }
    if (target.isLoopback() || this.isLocalAddress(target)) return false;
    const route = this.resolveRoute(target);
    return route !== null && this.resolvedNeighbour(route.nextHopIP.toString()) === undefined;
  }

  /**
   * Lie un service à UNE adresse plutôt qu'à tout le port. Le port reste
   * disponible pour un service lié à `0.0.0.0`, ce qui est la cohabitation
   * réelle entre systemd-resolved (127.0.0.53:53) et un serveur DNS local.
   */
  public udpBindAddress(
    address: string, port: number, listener: UdpListener, processName?: string, boundDevice?: string,
    owner: { pid?: number; uid?: number } = {},
  ): number {
    if (boundDevice !== undefined && !this.ports.has(boundDevice)) {
      throw new Error(`ENODEV: No such device ${boundDevice}`);
    }
    const bound = port === PORT_ANY ? this.socketTable.allocateEphemeralPort() : port;
    this.socketTable.bind('udp', address, bound, owner.pid, processName, undefined,
      { ownerUid: owner.uid, ...(boundDevice === undefined ? {} : { boundDevice }) });
    this.udpAddressListeners.set(`${address}:${bound}`, { listener, boundDevice: boundDevice ?? null });
    return bound;
  }

  public udpCloseAddress(address: string, port: number): void {
    this.udpAddressListeners.delete(`${address}:${port}`);
    this.socketTable.unbind('udp', address, port);
  }

  /**
   * Le demon qui porte les repondeurs de nom de lien — mDNS et LLMNR.
   * C'est une propriete de la PLATEFORME et non du protocole : sous
   * Linux les deux vivent dans `systemd-resolved`, sous Windows dans le
   * `svchost` du service de client DNS.
   */
  public resolverIdentity(): ListenerIdentity { return { processName: 'systemd-resolved' }; }

  public isUdpPortServed(port: number): boolean {
    return this.udpListeners.has(port);
  }

  public udpClose(port: number, family?: IpFamily, ownerPid?: number): void {
    for (const each of family === undefined ? DUAL_STACK : [family]) {
      this.socketTable.unbind('udp', wildcardAddressOf(each), port, ownerPid);
    }
    const group = this.udpReusePortGroups.get(port);
    if (group !== undefined && ownerPid !== undefined) {
      const remaining = group.filter((member) => member.pid !== ownerPid);
      if (remaining.length > 0) {
        this.udpReusePortGroups.set(port, remaining);
        this.udpListeners.set(port, remaining[0].listener);
        return;
      }
      this.udpReusePortGroups.delete(port);
    }
    const stillHeld = this.socketTable.getAll().some((entry) => entry.protocol === 'udp'
      && entry.localPort === port && entry.localAddress === wildcardAddressOf(ipFamilyOf(entry.localAddress)));
    if (!stillHeld) {
      this.udpListeners.delete(port);
      this.udpDestinationFilters.delete(port);
    }
  }

  public reapProcessSockets(pid: number, processName: string | undefined, exit: OwnerExit): number[] {
    const stack = this.getTcpStack();
    stack.closeSocketsOwnedBy(pid, exit);
    const outliving = new Set(stack.listSockets()
      .map((socket) => `${socket.localPort}|${socket.remoteIp}|${socket.remotePort}`));
    const closedListeners: number[] = [];
    for (const sock of this.socketTable.getAll()) {
      const matchesByPid = sock.pid === pid;
      const matchesByName = processName && sock.pid === undefined && sock.processName === processName;
      if (!matchesByPid && !matchesByName) continue;
      if (sock.remoteAddress === '*') {
        if (sock.protocol === 'udp') {
          const family = ipFamilyOf(sock.localAddress);
          if (sock.localAddress === wildcardAddressOf(family)) this.udpClose(sock.localPort, family, sock.reusePort === true ? sock.pid : undefined);
          else this.udpCloseAddress(sock.localAddress, sock.localPort);
          continue;
        }
        this.socketTable.unbind(sock.protocol, sock.localAddress, sock.localPort, sock.pid);
        if (sock.protocol === 'tcp' && (sock.state === 'LISTEN' || sock.state === 'BOUND')) {
          stack.closeListener(sock.localPort, sock.localAddress, sock.reusePort === true ? sock.pid : undefined);
          closedListeners.push(sock.localPort);
        }
      } else if (outliving.has(`${sock.localPort}|${sock.remoteAddress}|${sock.remotePort}`)) {
        sock.pid = undefined;
        sock.processName = undefined;
        sock.serviceName = undefined;
        sock.uid = undefined;
      } else {
        this.socketTable.removeConnection(sock);
      }
    }
    return closedListeners;
  }

  /**
   * Send a UDP datagram, routed through the host routing table like any
   * locally-originated traffic (firewall OUTPUT chain included). Datagrams
   * for loopback or an address we own are delivered locally without
   * touching the wire. Returns false when there is no route or no source
   * address (caller maps that to ENETUNREACH-style errors).
   */
  public sendUdpDatagram(request: UdpSendRequest): boolean;
  public sendUdpDatagram(
    destinationIP: IPAddress,
    destinationPort: number,
    sourcePort: number,
    payload: unknown,
    payloadBytes?: number,
    options?: UdpEmissionOptions,
  ): boolean;
  public sendUdpDatagram(
    first: IPAddress | UdpSendRequest,
    port?: number,
    source?: number,
    body?: unknown,
    bytes: number = 0,
    opts: UdpEmissionOptions = {},
  ): boolean {
    if (!(first instanceof IPAddress)) {
      // `UdpSendRequest.ttl` etait declare et JETE sur ce chemin, alors
      // que `buildUdpOverIpv4` — l'autre implantation de la meme offre —
      // l'honore : deux ecritures d'un meme envoi, dont une seule lisait
      // le champ.
      return this.emitUdpDatagram(
        first.destination, first.destinationPort, first.sourcePort,
        first.payload, first.payloadBytes,
        {
          iface: first.iface, ttl: first.ttl, tos: first.tos, sourceIp: first.source,
          ...(first.dontFragment === undefined ? {} : { df: first.dontFragment }),
          ...(first.ipOptions === undefined ? {} : { ipOptions: first.ipOptions }),
        });
    }
    return this.emitUdpDatagram(first, port as number, source as number, body, bytes, opts);
  }

  private emitUdpDatagram(
    destinationIP: IPAddress,
    destinationPort: number,
    sourcePort: number,
    payload: unknown,
    payloadBytes: number = 0,
    options: UdpEmissionOptions = {},
  ): boolean {
    const carried = udpPayloadLength(payload, payloadBytes);
    if (carried > UDP_MAX_PAYLOAD_OVER_IPV4) return false;
    const ipBytes = ipv4HeaderBytesFor(options.ipOptions) + 8 + carried;

    const udpBase = { type: 'udp' as const, sourcePort, destinationPort, length: 8 + carried, payload };
    const dontFragment = options.df ?? this.udpDefaultDontFragment(destinationIP, ipBytes, options.iface);
    const flags = dontFragment ? IPV4_FLAG_DF : 0;

    // Local delivery (loopback or own address) — like a real kernel, this
    // never reaches the wire.
    if (this.isLocalAddress(destinationIP)) {
      const srcStr = destinationIP.toString();
      const udp: UDPPacket = { ...udpBase, checksum: computeUdpChecksum(udpBase, srcStr, srcStr) };
      const localPkt = createIPv4Packet(
        destinationIP, destinationIP, IP_PROTO_UDP, this.defaultTTL, udp, udp.length, { flags },
      );
      return this.dispatchOrigination(this.originate(localPkt, null));
    }

    // Multicast et broadcast limité n'ont ni route ni voisin à résoudre :
    // la MAC se déduit du groupe (RFC 1112 §6.4), et la trame part sur le
    // lien. Sans cette branche, `resolveRoute` échouait et l'hôte ne
    // pouvait rien émettre vers un groupe — pas même un groupe rejoint.
    if (isMulticastIpv4(destinationIP.toString())
      || destinationIP.toString() === '255.255.255.255') {
      return this.emitIpv4ToGroup(destinationIP, (srcIP, ttl) => {
        const udp: UDPPacket = {
          ...udpBase,
          checksum: computeUdpChecksum(udpBase, srcIP.toString(), destinationIP.toString()),
        };
        return createIPv4Packet(
          srcIP, destinationIP, IP_PROTO_UDP, ttl, udp, udp.length, { flags },
        );
      }, options.iface);
    }

    return this.emitIpv4(destinationIP, (srcIP) => {
      const sum = computeUdpChecksum(udpBase, srcIP.toString(), destinationIP.toString());
      const udp: UDPPacket = {
        ...udpBase,
        checksum: options.badChecksum ? bogusChecksum(sum, IP_PROTO_UDP) : sum,
      };
      return createIPv4Packet(
        srcIP, destinationIP, IP_PROTO_UDP, options.ttl ?? this.defaultTTL,
        udp, udp.length, {
          flags,
          ...(options.tos === undefined ? {} : { tos: options.tos }),
          ...(options.ipOptions === undefined ? {} : { ipOptions: [...options.ipOptions] }),
        },
      );
    }, { iface: options.iface, source: options.sourceIp });
  }

  public emitIpv4(
    destination: IPAddress, build: (source: IPAddress) => IPv4Packet,
    route: { iface?: string; source?: IPAddress },
  ): boolean {
    const resolved = this.resolveRoute(destination, route.iface);
    if (!resolved) return false;
    const source = route.source ?? resolved.source;
    if (!source) return false;
    return this.dispatchOrigination(this.originate(build(source), resolved));
  }

  private udpDefaultDontFragment(destination: IPAddress, ipTotalLength: number, iface?: string): boolean {
    if (!this.udpDiscoversPathMtu) return false;
    if (this.isLocalAddress(destination)) return ipTotalLength <= this.loopbackMtu();
    const route = this.resolveRoute(destination, iface);
    if (!route) return false;
    if (this.liveRouteException(destination)?.locked) return false;
    return ipTotalLength <= this.pathMtuTo(destination, route.port.getMTU());
  }

  /**
   * A single crafted ICMP echo request with an optional forged source
   * address and TTL — what `hping3 -1` (and its `-a`/`--spoof`) puts on the
   * wire. It reaches the wire exactly like `emitUdpDatagram`'s unicast tail
   * (route, ARP, out filter), but composes an ICMP echo and never waits for
   * a reply: a forged source means the answer, if any, goes elsewhere.
   * Returns whether a frame left this host.
   */
  public sendCraftedIcmpEcho(
    destinationIP: IPAddress,
    options: { sourceIp?: IPAddress; ttl?: number; id?: number; sequence?: number; dataSize?: number } = {},
  ): boolean {
    return this.sendCraftedIcmp(destinationIP, 'echo-request', options.dataSize ?? 0, options);
  }

  public sendCraftedIcmpTimestamp(
    destinationIP: IPAddress,
    options: { sourceIp?: IPAddress; ttl?: number; id?: number; sequence?: number } = {},
  ): boolean {
    return this.sendCraftedIcmp(destinationIP, 'timestamp-request', ICMP_TIMESTAMP_BYTES, options);
  }

  private sendCraftedIcmp(
    destinationIP: IPAddress,
    icmpType: 'echo-request' | 'timestamp-request',
    dataSize: number,
    options: { sourceIp?: IPAddress; ttl?: number; id?: number; sequence?: number },
  ): boolean {
    return this.emitIpv4(destinationIP, (srcIP) => {
      const icmp: ICMPPacket = {
        type: 'icmp', icmpType, code: 0,
        id: options.id ?? ((++this.pingIdCounter) & 0xffff), sequence: options.sequence ?? 0, dataSize,
        ...(icmpType === 'timestamp-request'
          ? { timestamps: { originate: this.millisecondsSinceMidnight(), receive: 0, transmit: 0 } }
          : {}),
      };
      return createIPv4Packet(
        srcIP, destinationIP, IP_PROTO_ICMP, options.ttl ?? this.defaultTTL, icmp, 8 + dataSize,
      );
    }, { source: options.sourceIp });
  }

  /**
   * Émission vers un groupe (ou le broadcast limité). Sans interface
   * nommée, la trame part sur chaque lien monté qui porte une adresse —
   * c'est le comportement d'un démon qui a rejoint le groupe sur tous ses
   * liens, et c'est ce dont LLMNR et mDNS ont besoin.
   */
  public emitIpv4ToGroup(
    group: IPAddress,
    build: (source: IPAddress, ttl: number) => IPv4Packet,
    iface?: string,
  ): boolean {
    const isLimitedBroadcast = group.toString() === '255.255.255.255';

    let sent = false;
    for (const [name, port] of this.ports) {
      if (name === 'lo') continue;
      if (iface && name !== iface) continue;
      if (!port.isOperationallyUp()) continue;
      const srcIP = port.getIPAddress();
      if (!srcIP) continue;

      // TTL 1 : un groupe en 224.0.0.0/24 ne franchit jamais le lien
      // (RFC 1112 §6.1), et c'est exactement ce que LLMNR et mDNS
      // attendent.
      const ttl = isLimitedBroadcast || group.toString().startsWith('224.0.0.')
        ? 1 : this.defaultTTL;
      if (this.originateOnLink(name, build(srcIP, ttl))) sent = true;
    }
    return sent;
  }

  public sendUdpDatagramTo(
    destinationIP: IPAddress | IPv6Address,
    destinationPort: number,
    sourcePort: number,
    payload: unknown,
    payloadBytes: number = 0,
  ): boolean {
    return destinationIP instanceof IPv6Address
      ? this.sendUdpDatagram6(destinationIP, destinationPort, sourcePort, payload, payloadBytes)
      : this.sendUdpDatagram(destinationIP, destinationPort, sourcePort, payload, payloadBytes);
  }

  public scheduleTimer(callback: () => void, delayMs: number): number {
    return this.getScheduler().setTimeout(callback, delayMs);
  }

  public sendUdpDatagram6OnLink(
    iface: string, destinationIP: IPv6Address, destinationPort: number, sourcePort: number,
    payload: unknown, payloadBytes: number = 0,
  ): boolean {
    const port = this.ports.get(iface);
    const neighbour = this.neighborCache.get(destinationIP.toString());
    if (!port || !neighbour) return false;
    const srcIP = destinationIP.isLinkLocal()
      ? port.getLinkLocalIPv6()
      : selectIpv6SourceAddress(port, destinationIP);
    if (!srcIP) return false;
    const udp: UDPPacket = {
      type: 'udp', sourcePort, destinationPort, length: 8 + udpPayloadLength(payload, payloadBytes),
      checksum: 0, payload,
    };
    const ipPkt = createIPv6Packet(
      srcIP, destinationIP, IP_PROTO_UDP, this.hopLimitTowards(destinationIP),
      stampUdpChecksum(udp, srcIP.toString(), destinationIP.toString()), udp.length);
    if (this.firewallFilter6(iface, ipPkt, 'out') !== 'accept') return false;
    this.sendFrame(iface, {
      srcMAC: port.getMAC(), dstMAC: neighbour.mac, etherType: ETHERTYPE_IPV6, payload: ipPkt,
    });
    return true;
  }

  public sourceAddress6For(destination: IPv6Address): IPv6Address | null {
    const route = this.resolveIPv6Route(destination);
    return route === null ? null : selectIpv6SourceAddress(route.port, destination);
  }

  public sendUdpDatagram6(
    destinationIP: IPv6Address,
    destinationPort: number,
    sourcePort: number,
    payload: unknown,
    payloadBytes: number = 0,
    options: { hopLimit?: number; trafficClass?: number; flowLabel?: number; sourceIp?: IPv6Address; iface?: string } = {},
  ): boolean {
    const udp: UDPPacket = {
      type: 'udp', sourcePort, destinationPort,
      length: 8 + udpPayloadLength(payload, payloadBytes), checksum: 0, payload,
    };
    const hopLimit = options.hopLimit ?? this.hopLimitTowards(destinationIP);
    const marked = (packet: IPv6Packet): IPv6Packet => ({
      ...packet,
      ...(options.trafficClass === undefined ? {} : { trafficClass: options.trafficClass }),
      ...(options.flowLabel === undefined ? {} : { flowLabel: options.flowLabel }),
    });

    if (this.isLocalAddress6(destinationIP)) {
      const origin = options.sourceIp ?? destinationIP;
      const localPkt = marked(createIPv6Packet(
        origin, destinationIP, IP_PROTO_UDP, hopLimit,
        stampUdpChecksum(udp, origin.toString(), destinationIP.toString()),
        udp.length,
      ));
      const { delivery } = this.loopLocal(localPkt);
      if (delivery === 'delivered') this.deliverUDP6('lo', localPkt);
      return delivery !== 'send-dropped' && delivery !== 'send-rejected';
    }

    // A group has neither route nor neighbour, so resolving it by NDP
    // could never succeed and every multicast send failed silently.
    if (destinationIP.isMulticast()) {
      return this.sendIPv6ToGroup(destinationIP, IP_PROTO_UDP, udp, udp.length);
    }

    return this.emitIpv6(destinationIP, (srcIP) => marked(createIPv6Packet(
      srcIP, destinationIP, IP_PROTO_UDP, hopLimit,
      stampUdpChecksum(udp, srcIP.toString(), destinationIP.toString()), udp.length,
    )), options.sourceIp, options.iface);
  }

  public emitIpv6(
    destination: IPv6Address, build: (source: IPv6Address) => IPv6Packet, forcedSource?: IPv6Address, iface?: string,
  ): boolean {
    const route = this.resolveIPv6Route(destination, iface);
    if (!route) {
      this.protocolCounters.ip6OutNoRoutes++;
      return false;
    }
    const srcIP = forcedSource ?? selectIpv6SourceAddress(route.port, destination);
    if (!srcIP) return false;

    const ipPkt = build(srcIP);

    const outPortName = route.port.getName();
    if (this.firewallFilter6(outPortName, ipPkt, 'out') !== 'accept') return false;

    const cached = this.neighborCache.get(route.nextHopIP.toString());
    if (cached) {
      this.sendFrame(outPortName, {
        srcMAC: route.port.getMAC(), dstMAC: cached.mac,
        etherType: ETHERTYPE_IPV6, payload: ipPkt,
      });
    } else {
      void this.resolveNDP(outPortName, route.nextHopIP).then((mac) => {
        this.sendFrame(outPortName, {
          srcMAC: route.port.getMAC(), dstMAC: mac,
          etherType: ETHERTYPE_IPV6, payload: ipPkt,
        });
      }).catch(() => {});
    }
    return true;
  }

  /**
   * Deliver a locally-addressed UDP datagram to its bound listener.
   * RFC 1122 §4.1.3.1: a datagram for a port with no listener elicits
   * ICMP Destination Unreachable Code 3 (port unreachable) — never for
   * broadcast-directed datagrams.
   */
  private hasInvalidSource(ipPkt: IPv4Packet): boolean {
    return invalidSourceFor(ipPkt.sourceIP, ipPkt.destinationIP, this.connectedIpv4Prefixes()) !== null
      || this.isLocalAddress(ipPkt.sourceIP);
  }

  protected boundAddressHearsBroadcasts(): boolean {
    return false;
  }

  private broadcastListenerOn(portName: string, destination: IPAddress | IPv6Address, port: number) {
    if (!this.boundAddressHearsBroadcasts() || !(destination instanceof IPAddress)) return undefined;
    const inbound = this.ports.get(portName);
    const mask = inbound?.getSubnetMask();
    const own = inbound?.getIPAddress();
    if (!own || !mask) return undefined;
    const broadcast = classifyIpv4Destination(destination) === 'limited-broadcast' || isDirectedBroadcast(destination, [{ address: own, mask }]);
    if (!broadcast) return undefined;
    return this.udpAddressListeners.get(`${own}:${port}`);
  }

  private dispatchUdpToListener(
    portName: string, udp: UDPPacket,
    sourceIP: IPAddress | IPv6Address, destinationIP: IPAddress | IPv6Address,
    sourceMAC?: string, ipOptions?: readonly IPv4Option[],
  ): boolean {
    // Un service lié à UNE adresse est consulté avant le port générique :
    // c'est ce qui permet à systemd-resolved de tenir 127.0.0.53:53 sans
    // interdire à dnsmasq ou bind9 de prendre 0.0.0.0:53, exactement comme
    // sur un Ubuntu réel.
    const bound = this.udpAddressListeners.get(`${destinationIP.toString()}:${udp.destinationPort}`)
      ?? this.broadcastListenerOn(portName, destinationIP, udp.destinationPort);
    if (bound && (bound.boundDevice === null || bound.boundDevice === portName)) {
      bound.listener({ inPort: portName, sourceIP, destinationIP, udp, sourceMAC, ipOptions });
      return true;
    }
    const group = this.udpReusePortGroups.get(udp.destinationPort);
    const listener = group !== undefined && group.length > 1
      ? group[reusePortHash(sourceIP.toString(), udp.sourcePort) % group.length].listener
      : this.udpListeners.get(udp.destinationPort);
    if (!listener) return false;
    const accepts = this.udpDestinationFilters.get(udp.destinationPort);
    if (accepts !== undefined && !accepts(destinationIP)) return false;
    listener({ inPort: portName, sourceIP, destinationIP, udp, sourceMAC, ipOptions });
    return true;
  }

  private deliverUDP(portName: string, ipPkt: IPv4Packet, wasBroadcast: boolean, srcMac?: string): void {
    const udp = ipPkt.payload as UDPPacket;
    if (!udp || udp.type !== 'udp') return;

    if (portName !== 'lo' && this.hasInvalidSource(ipPkt)) {
      this.protocolCounters.ipInAddrErrors++;
      Logger.warn(this.id, 'udp:invalid-source',
        `${this.name}: invalid source ${ipPkt.sourceIP} for UDP to ${ipPkt.destinationIP}, dropping`);
      return;
    }

    const verdict = acceptUdpDatagram(udp, {
      source: ipPkt.sourceIP.toString(), destination: ipPkt.destinationIP.toString(),
      availableBytes: ipPkt.totalLength - ipPkt.ihl * 4,
    });
    if (verdict.accepted === false) {
      this.protocolCounters.udpInErrors++;
      if (verdict.refusal === 'checksum-fail') this.protocolCounters.udpInCsumErrors++;
      Logger.warn(this.id, `udp:${verdict.refusal}`,
        `${this.name}: ${verdict.refusal} from ${ipPkt.sourceIP}:${udp.sourcePort}, dropping`);
      return;
    }

    if (this.dispatchUdpToListener(
      portName, verdict.datagram, ipPkt.sourceIP, ipPkt.destinationIP, srcMac, ipPkt.options)) {
      this.protocolCounters.udpInDatagrams++;
      return;
    }

    if (wasBroadcast) {
      this.protocolCounters.udpIgnoredMulti++;
      return;
    }
    this.protocolCounters.udpNoPorts++;
    this.refuseClosedUdpPort(portName, ipPkt);
  }

  protected answersForClosedPorts(_portName: string): boolean {
    return true;
  }

  private refuseClosedUdpPort(portName: string, offending: IPv4Packet): void {
    if (!this.answersForClosedPorts(portName)) return;
    Logger.info(this.id, 'udp:port-unreachable',
      `${this.name}: no listener on UDP ${(offending.payload as UDPPacket).destinationPort}, ` +
      `replying port unreachable to ${offending.sourceIP}`);
    this.sendICMPError(portName, offending, 'destination-unreachable', ICMP_UNREACH_PORT);
  }

  private refuseClosedUdpPort6(portName: string, offending: IPv6Packet): void {
    if (this.answersForClosedPorts(portName)) this.sendICMPv6Unreachable(portName, offending);
  }

  private deliverUDP6(portName: string, ipv6: IPv6Packet, sourceMac?: string): void {
    const udp = ipv6.payload as UDPPacket;
    if (!udp || udp.type !== 'udp') return;

    const verdict = acceptUdpDatagram(udp, {
      source: ipv6.sourceIP.toString(), destination: ipv6.destinationIP.toString(),
      availableBytes: ipv6.payloadLength,
    });
    if (verdict.accepted === false) {
      this.protocolCounters.udp6InErrors++;
      if (verdict.refusal === 'checksum-fail') this.protocolCounters.udp6InCsumErrors++;
      Logger.warn(this.id, `udp6:${verdict.refusal}`,
        `${this.name}: ${verdict.refusal} over IPv6, dropping`);
      return;
    }

    if (this.dispatchUdpToListener(
      portName, verdict.datagram, ipv6.sourceIP, ipv6.destinationIP, sourceMac)) {
      this.protocolCounters.udp6InDatagrams++;
      return;
    }

    if (ipv6.destinationIP.isMulticast()) {
      this.protocolCounters.udp6IgnoredMulti++;
      return;
    }
    this.protocolCounters.udp6NoPorts++;
    this.refuseClosedUdpPort6(portName, ipv6);
  }

  private sendICMPv6Unreachable(portName: string, offendingPkt: IPv6Packet, code: number = ICMPV6_UNREACH_PORT): void {
    this.sendICMPv6Error(portName, offendingPkt, 'destination-unreachable', code);
  }

  private sendICMPv6Error(
    portName: string, offendingPkt: IPv6Packet, icmpType: ICMPv6Packet['icmpType'], code: number,
    extra: { pointer?: number; mtu?: number } = {}, errorSource?: IPv6Address,
  ): void {
    if (!mayGenerateICMPv6Error(offendingPkt, icmpType)) return;
    if (this.isLocalAddress6(offendingPkt.sourceIP)) {
      const looped = createIPv6Packet(
        errorSource ?? offendingPkt.destinationIP, offendingPkt.sourceIP, IP_PROTO_ICMPV6, this.hopLimitTowards(offendingPkt.sourceIP),
        { type: 'icmpv6', icmpType, code, invokingPacket: offendingPkt, ...extra }, icmpv6ErrorLength(offendingPkt),
      );
      if (this.loopLocal(looped).delivery === 'delivered') this.handleICMPv6('lo', looped);
      return;
    }
    const port = this.ports.get(portName);
    if (!port || !port.isIPv6Enabled()) return;
    const srcIP = errorSource ?? offendingPkt.destinationIP;
    if (!srcIP) return;

    const icmpError: ICMPv6Packet = {
      type: 'icmpv6', icmpType, code, invokingPacket: offendingPkt, ...extra,
    };
    const errorPkt = createIPv6Packet(
      srcIP, offendingPkt.sourceIP, IP_PROTO_ICMPV6, this.hopLimitTowards(offendingPkt.sourceIP), icmpError, icmpv6ErrorLength(offendingPkt),
    );

    const route = this.resolveIPv6Route(offendingPkt.sourceIP);
    if (!route) return;
    if (this.firewallFilter6(route.port.getName(), errorPkt, 'out') !== 'accept') return;

    const cached = this.neighborCache.get(route.nextHopIP.toString());
    if (cached) {
      this.sendFrame(route.port.getName(), {
        srcMAC: route.port.getMAC(), dstMAC: cached.mac,
        etherType: ETHERTYPE_IPV6, payload: errorPkt,
      });
      return;
    }
    void this.resolveNDP(route.port.getName(), route.nextHopIP).then((mac) => {
      this.sendFrame(route.port.getName(), {
        srcMAC: route.port.getMAC(), dstMAC: mac,
        etherType: ETHERTYPE_IPV6, payload: errorPkt,
      });
    }).catch(() => {});
  }

  public async queryDnsServer(
    serverIP: IPAddress | IPv6Address,
    name: string,
    qtype: string,
    timeoutMs: number = 2000,
    options: DnsQueryOptions = {},
  ): Promise<DnsMessage | null> {
    const port = options.port ?? DNS_PORT;
    if (!options.tls && !options.https && !options.tcp) {
      const plan = this.dohPlanFor(serverIP);
      if (plan !== null) {
        const reply = await this.queryOverDohPlan(plan, serverIP, name, qtype, timeoutMs, options);
        if (reply !== null || !plan.allowFallbackToUdp) return reply;
      }
    }
    if (options.tls) {
      // RFC 7858 : port propre, poignée de main TLS 1.3 réelle. Le port 53
      // par défaut ne vaut pas ici — c'est 853 tant que l'appelant n'en
      // impose pas un autre.
      const query = buildLegacyQueryMessage(nextDnsTransactionId(), name, qtype, options);
      if (!query) return null;
      return queryDnsOverTls(this, serverIP, query, {
        port: options.port ?? DOT_PORT, timeoutMs,
        ...(options.onStreamFailure !== undefined ? { onStreamFailure: options.onStreamFailure } : {}),
        ...(options.tlsClientIdentity !== undefined ? { clientIdentity: options.tlsClientIdentity } : {}),
        ...(options.serverName !== undefined ? { serverName: options.serverName } : {}),
        ...(options.tlsAnchors !== undefined ? { anchors: options.tlsAnchors } : {}),
        ...(options.tlsVerify !== undefined ? { verifyPeer: options.tlsVerify } : {}),
        ...(options.onTlsVerifyFailure !== undefined ? { onVerifyFailure: options.onTlsVerifyFailure } : {}),
      });
    }
    if (options.https) {
      const query = buildLegacyQueryMessage(nextDnsTransactionId(), name, qtype, options);
      if (!query) return null;
      const verifier = new CertificateVerifier({
        trustAnchors: options.tlsAnchors ?? [], clock: () => this.getTcpStack().nowMs(),
      });
      return queryDnsOverHttps(this, serverIP, query, {
        verifier, verifyPeer: options.tlsVerify !== false,
        ...(options.tlsClientIdentity !== undefined ? { identity: options.tlsClientIdentity } : {}),
        ...(options.serverName !== undefined ? { serverName: options.serverName } : {}),
      }, {
        port: options.port ?? (options.https.plain === true ? DOH_PLAIN_PORT : DOH_PORT), timeoutMs,
        path: options.https.path, method: options.https.method, plain: options.https.plain === true,
        ...(options.onStreamFailure !== undefined ? { onStreamFailure: options.onStreamFailure } : {}),
        ...(options.serverName !== undefined ? { sni: options.serverName } : {}),
        ...(options.onTlsVerifyFailure !== undefined ? { onVerifyFailure: options.onTlsVerifyFailure } : {}),
        ...(options.onHttpFailure !== undefined ? { onHttpStatus: options.onHttpFailure } : {}),
      });
    }
    if (options.tcp) {
      const query = buildLegacyQueryMessage(nextDnsTransactionId(), name, qtype, options);
      if (!query) return null;
      return queryDnsOverTcp(this, serverIP, query, port, timeoutMs, undefined, options.onStreamFailure);
    }
    const wire = this.encodeDnsQuery(name, qtype, options);
    if (!wire) return null;
    options.onTransaction?.(wire.id);

    return new Promise<DnsMessage | null>((resolve) => {
      let timer: symbol | null = null;
      let settled = false;
      let connected: ConnectedUdpSocket | null = null;
      const finish = (result: DnsMessage | null) => {
        if (settled) return;
        settled = true;
        this.hostTimers.clear(timer);
        connected?.close();
        resolve(result);
      };

      const opened = this.udpConnect(serverIP, port, {
        processName: 'resolver',
        onDatagram: ({ udp }) => {
          const response = this.decodeDnsReply(udp.payload, wire.id);
          if (response) finish(response);
        },
      });
      if (typeof opened === 'string') {
        if (opened === 'ENETUNREACH') options.onUnreachable?.();
        resolve(null);
        return;
      }
      connected = opened;

      if (opened.send(wire.bytes) !== null) {
        finish(null);
        return;
      }
      if (opened.peekError() === 'ECONNREFUSED') {
        options.onTransportFailure?.('refused');
        finish(null);
        return;
      }
      timer = this.hostTimers.setTimeout(() => finish(null), timeoutMs);
    });
  }

  public openDnsExchange(
    serverIP: IPAddress | IPv6Address,
    name: string,
    qtype: string,
    options: Pick<DnsQueryOptions, 'onTransaction'> = {},
  ): DnsExchange | null {
    const wire = this.encodeDnsQuery(name, qtype);
    if (!wire) return null;
    options.onTransaction?.(wire.id);
    let sourcePort: number;
    try {
      sourcePort = this.socketTable.allocateEphemeralPort();
    } catch {
      return null;
    }
    let reply: DnsMessage | null = null;
    const waiting: Array<(message: DnsMessage) => void> = [];
    try {
      this.udpBind(sourcePort, ({ udp }) => {
        const response = this.decodeDnsReply(udp.payload, wire.id);
        if (!response) return;
        reply = response;
        for (const resume of waiting.splice(0)) resume(response);
      }, 'resolver');
    } catch {
      return null;
    }
    this.sendUdpDatagramTo(
      serverIP, DNS_PORT, sourcePort, wire.bytes, wire.bytes.length,
    );
    return {
      immediate: () => reply,
      late: (timeoutMs) => {
        if (reply !== null) return Promise.resolve(reply);
        return new Promise<DnsMessage | null>((resolve) => {
          const timer = this.hostTimers.setTimeout(() => resolve(null), timeoutMs);
          waiting.push((message) => {
            this.hostTimers.clear(timer);
            resolve(message);
          });
        });
      },
      close: () => this.udpClose(sourcePort),
    };
  }

  protected dohPlanFor(_server: IPAddress | IPv6Address): DnsHttpsPlan | null {
    return null;
  }

  private async queryOverDohPlan(
    plan: DnsHttpsPlan, serverIP: IPAddress | IPv6Address, name: string, qtype: string, timeoutMs: number,
    options: DnsQueryOptions,
  ): Promise<DnsMessage | null> {
    const query = buildLegacyQueryMessage(nextDnsTransactionId(), name, qtype, options);
    if (!query) return null;
    const verifier = new CertificateVerifier({ trustAnchors: plan.anchors, clock: () => this.getTcpStack().nowMs() });
    return queryDnsOverHttps(
      this, serverIP, query, { verifier, serverName: plan.target.host },
      { port: plan.target.port, path: plan.target.path, sni: plan.target.host, timeoutMs },
    );
  }

  private exchangeOverDohPlan(
    plan: DnsHttpsPlan, serverIP: IPAddress | IPv6Address, name: string, qtype: string, timeoutMs: number,
    options: DnsQueryOptions,
  ): DnsMessage | null {
    const query = buildLegacyQueryMessage(nextDnsTransactionId(), name, qtype, options);
    if (!query) return null;
    const verifier = new CertificateVerifier({ trustAnchors: plan.anchors, clock: () => this.getTcpStack().nowMs() });
    return exchangeDnsOverHttps(
      this, serverIP, query, { verifier, serverName: plan.target.host },
      { port: plan.target.port, path: plan.target.path, sni: plan.target.host, timeoutMs },
    );
  }

  public queryDnsServerSync(
    serverIP: IPAddress | IPv6Address,
    name: string,
    qtype: string,
  ): DnsMessage | null {
    const plan = this.dohPlanFor(serverIP);
    if (plan !== null) {
      const reply = this.exchangeOverDohPlan(plan, serverIP, name, qtype, 2000, {});
      if (reply !== null || !plan.allowFallbackToUdp) return reply;
    }
    const exchange = this.openDnsExchange(serverIP, name, qtype);
    if (exchange === null) return null;
    const reply = exchange.immediate();
    exchange.close();
    return reply;
  }

  private encodeDnsQuery(
    name: string,
    qtype: string,
    options: DnsQueryOptions = {},
  ): { id: number; bytes: Uint8Array } | null {
    const id = nextDnsTransactionId();
    const query = buildLegacyQueryMessage(id, name, qtype, options);
    if (!query) return null;
    try {
      return { id, bytes: encodeDnsMessage(query) };
    } catch {
      return null;
    }
  }

  private decodeDnsReply(payload: unknown, id: number): DnsMessage | null {
    if (!(payload instanceof Uint8Array)) return null;
    try {
      const message = decodeDnsMessage(payload);
      return message.id === id && message.flags.qr ? message : null;
    } catch {
      return null;
    }
  }

  // ─── ARP Resolution ────────────────────────────────────────────

  /**
   * Resolve an IP address to a MAC address via ARP.
   * Returns cached result if available, otherwise sends ARP request and waits.
   */
  protected async resolveARP(portName: string, targetIP: IPAddress, timeoutMs: number = 2000): Promise<MACAddress> {
    const cached = this.resolvedNeighbour(targetIP.toString());
    if (cached) return cached.mac;

    const port = this.ports.get(portName);
    if (!port) throw new Error('Port not found');
    if (!port.getIPAddress()) throw new Error('No IP configured');

    const learned = await this.probeArp(portName, targetIP, timeoutMs);
    if (learned) return learned;

    const targetIpStr = targetIP.toString();
    const prev = this.arpTable.get(targetIpStr);
    if (!prev || prev.type !== 'static') {
      this.arpTable.set(targetIpStr, {
        mac: MACAddress.broadcast(),
        iface: portName,
        timestamp: simulationNowMs(),
        type: 'failed',
      });
    }
    throw new Error('ARP timeout');
  }

  protected arpSolicitPolicy(timeoutMs: number): { readonly attempts: number; readonly spacingMs: number } {
    return { attempts: 1, spacingMs: timeoutMs };
  }

  private readonly arpSockets = new Set<{ readonly iface: string; readonly receive: (packet: ArpSocketPacket) => void }>();

  openArpSocket(iface: string, receive: (packet: ArpSocketPacket) => void): RawArpSocket {
    const socket = { iface, receive };
    this.arpSockets.add(socket);
    return {
      send: (packet, destination) => {
        this.sendFrame(iface, { srcMAC: packet.senderMAC, dstMAC: destination, etherType: ETHERTYPE_ARP, payload: packet });
      },
      close: () => { this.arpSockets.delete(socket); },
    };
  }

  async probeArp(portName: string, targetIP: IPAddress, timeoutMs: number): Promise<MACAddress | null> {
    const port = this.ports.get(portName);
    const myIP = port?.getIPAddress();
    if (!port || !myIP) return null;

    const targetIpStr = targetIP.toString();
    const policy = this.arpSolicitPolicy(timeoutMs);
    for (let attempt = 0; attempt < policy.attempts; attempt++) {
      const waitPromise = waitForEvent(
        this.getBus(),
        'host.arp.entry-learned',
        (p) => p.deviceId === this.id && p.ip === targetIpStr,
        { timeoutMs: policy.spacingMs, scheduler: this.getScheduler() },
      );

      const arpReq: ARPPacket = {
        type: 'arp',
        operation: 'request',
        senderMAC: port.getMAC(),
        senderIP: myIP,
        targetMAC: MACAddress.broadcast(),
        targetIP,
      };
      this.emitArpRequestSent(portName, targetIpStr);
      this.sendFrame(portName, {
        srcMAC: port.getMAC(),
        dstMAC: MACAddress.broadcast(),
        etherType: ETHERTYPE_ARP,
        payload: arpReq,
      });

      try {
        const learned = await waitPromise;
        return new MACAddress(learned.mac);
      } catch (err) {
        if (!(err instanceof WaitForEventTimeoutError)) throw err;
      }
    }
    return null;
  }

  private armEchoWait(
    probe: { id: number; seq: number; target: string; anySource: boolean }, timeoutMs: number,
  ): () => Promise<EchoOutcome> {
    return armEchoWait({ bus: this.getBus(), scheduler: this.getScheduler(), deviceId: this.id }, probe, timeoutMs);
  }

  // ─── Send Ping (ICMP Echo Request via IPv4) ───────────────────

  /**
   * Send a single ICMP echo request encapsulated in IPv4 and wait for reply.
   * Returns PingResult with real measured RTT.
   */
  protected async sendPing(
    route: OriginRoute,
    targetIP: IPAddress,
    neighbour: NeighbourResolver,
    seq: number = 1,
    timeoutMs: number = 2000,
    ttl?: number,
    opts?: EchoOptions,
  ): Promise<PingResult> {
    const port = this.ports.get(route.iface);
    if (!port) throw new Error('Port not found');
    const myIP = opts?.socket?.sourceIp ?? route.source ?? port.getIPAddress();
    if (!myIP) throw new Error('No IP configured');

    // No carrier means the kernel fails the send outright with EHOSTUNREACH
    // rather than waiting for a reply that can never come — real ping then
    // prints "From <src> icmp_seq=N Destination Host Unreachable" for every
    // probe, which is the visible failure a plain timeout never produces
    // (docs/PRD-Link-State.md §2.1 P3).
    if (!this.isInterfaceOperationallyUp(route.iface, port)) {
      throw new Error(`Destination unreachable from ${myIP}`);
    }

    const request = this.echoRequest(myIP, targetIP, seq, ttl, opts);
    const ipPkt = request.packet;
    const targetIpStr = targetIP.toString();
    const sentAt = PathClock.now();

    const toBroadcast = linkDestinationFor(targetIP, this.connectedIpv4Prefixes()) !== null;
    const outcome = this.armEchoWait({ id: request.id, seq, target: targetIpStr, anySource: toBroadcast }, timeoutMs);

    this.emitIcmpEchoSent({
      fromIp: myIP.toString(), toIp: targetIpStr,
      id: request.id, seq, ttl: ipPkt.ttl, size: request.icmpSize,
    });

    const origin = this.originate(ipPkt, route);
    const sendError = await this.carryEcho(origin, neighbour, myIP);

    return this.settleEcho(outcome, {
      id: request.id, seq, target: targetIpStr, sentAt, timeoutMs, bytes: request.icmpSize,
      sendError, ...this.loopbackRttFloor(origin),
    });
  }

  private loopbackRttFloor(origin: Origination): { minimumRttMs?: number } {
    return origin.outcome === 'looped' ? { minimumRttMs: LOOPBACK_ECHO_RTT_MS } : {};
  }

  private async carryEcho(origin: Origination, neighbour: NeighbourResolver, source: IPAddress): Promise<Errno | undefined> {
    switch (origin.outcome) {
      case 'refused':
        if (origin.refusal === 'dropped') throw new SendRefusedError('EPERM');
        if (origin.refusal === 'unroutable') throw new SendRefusedError('ENETUNREACH');
        if (origin.unanswered) this.rejectOutgoing(origin.packet);
        return 'EPERM';
      case 'lost':
        return undefined;
      case 'looped':
        this.dispatchOrigination(origin);
        return undefined;
      case 'routed':
        if (await neighbour(origin.route) === null) throw new NeighbourUnreachableError(source);
        this.dispatchOrigination(origin);
        return undefined;
    }
  }

  private resolutionSharedByBackToBackProbes(timeoutMs: number): NeighbourResolver {
    const resolutions = new Map<string, Promise<MACAddress | null>>();
    return (route) => {
      const key = route.nextHopIP.toString();
      let resolution = resolutions.get(key);
      if (resolution === undefined) {
        resolution = this.resolveNeighbour(route, timeoutMs);
        resolutions.set(key, resolution);
      }
      return resolution;
    };
  }

  private resolutionPerSpacedProbe(timeoutMs: number): NeighbourResolver {
    return (route) => this.resolveNeighbour(route, timeoutMs);
  }

  private async resolveNeighbour(route: OriginRoute, timeoutMs: number): Promise<MACAddress | null> {
    const tunnelPort = this.ipTunnels.has(route.iface) ? this.ports.get(route.iface) : undefined;
    if (tunnelPort !== undefined) return tunnelPort.getMAC();
    const onLink = linkDestinationFor(route.nextHopIP, this.connectedIpv4Prefixes());
    if (onLink !== null) return onLink;
    return this.resolveARP(route.iface, route.nextHopIP, timeoutMs).catch(() => null);
  }

  private loopbackMtu(): number {
    return this.ports.get('lo')?.getMTU() ?? LOOPBACK_ECHO_MTU;
  }

  private echoRequest(
    source: IPAddress, target: IPAddress, seq: number, ttl: number | undefined, opts?: EchoOptions,
  ): { id: number; packet: IPv4Packet; icmpSize: number } {
    const id = opts?.ident ?? this.allocateEchoIdent();
    return { id, ...this.echoPacket(id, source, target, seq, ttl, opts) };
  }

  protected echoPayload(_dataSize: number, _pattern?: readonly number[]): readonly number[] | undefined {
    return undefined;
  }

  private echoRefusal(
    port: Port, target: IPAddress, ttl: number | undefined, opts?: EchoOptions, source?: IPAddress | null,
  ): LocalSocketError | null {
    const { packet } = this.echoPacket(0, opts?.socket?.sourceIp ?? source ?? port.getIPAddress() ?? target, target, 0, ttl, opts);
    return ipv4SendRefusal(packet.totalLength, this.pathMtuTo(target, port.getMTU()), (packet.flags & IPV4_FLAG_DF) !== 0);
  }

  private echoPacket(
    id: number, source: IPAddress, target: IPAddress, seq: number, ttl: number | undefined, opts?: EchoOptions,
  ): { packet: IPv4Packet; icmpSize: number } {
    const dataSize = opts?.dataSize ?? 56;
    const data = this.echoPayload(dataSize, opts?.pattern);
    const icmp: ICMPPacket = {
      type: 'icmp', icmpType: 'echo-request', code: 0,
      id, sequence: seq, dataSize,
      ...(data === undefined ? {} : { data }),
    };
    const icmpSize = 8 + dataSize;
    const built = createIPv4Packet(
      source, target, IP_PROTO_ICMP, ttl ?? this.defaultTTL, icmp, icmpSize,
      {
        ...(opts?.df === undefined ? {} : { flags: opts.df ? IPV4_FLAG_DF : 0b000 }), tos: opts?.tos,
        ...(opts?.ipOptions === undefined || opts.ipOptions.length === 0 ? {} : { ipOptions: [...opts.ipOptions] }),
      },
    );
    return { packet: this.stampedAtEndpoint(built, source), icmpSize };
  }

  private async settleEcho(outcome: () => Promise<EchoOutcome>, probe: EchoSettlement): Promise<PingResult> {
    try {
      const winner = await outcome();
      if (winner.kind === 'failed') throw new IcmpErrorReply(winner.r.reason, winner.r.icmp6, probe.sendError);
      const rtt = Math.max(PathClock.now() - probe.sentAt, probe.minimumRttMs ?? 0);
      if (rtt > probe.timeoutMs) throw new Error('timeout');
      return {
        success: true,
        rttMs: rtt,
        ttl: winner.r.ttl,
        seq: probe.seq,
        bytes: probe.bytes,
        fromIP: probe.target,
        ...(winner.r.ipId === undefined ? {} : { ipId: winner.r.ipId }),
        ...(winner.r.tos === undefined ? {} : { tos: winner.r.tos }),
        ...(winner.r.ipLen === undefined ? {} : { ipLen: winner.r.ipLen }),
        ...(winner.r.options === undefined ? {} : { replyOptions: winner.r.options }),
      };
    } catch (err) {
      if (err instanceof WaitForEventTimeoutError) {
        this.emitIcmpEchoTimeout({ toIp: probe.target, id: probe.id, seq: probe.seq });
        throw new Error('timeout');
      }
      throw err;
    }
  }

  private async sendLocalPing(
    target: IPAddress, neighbour: NeighbourResolver, seq: number, timeoutMs: number, ttl: number | undefined, opts?: EchoOptions,
  ): Promise<PingResult> {
    const source = opts?.socket?.sourceIp ?? target;
    const request = this.echoRequest(source, target, seq, ttl, opts);
    const packet = request.packet;
    const targetText = target.toString();
    const sentAt = PathClock.now();
    const outcome = this.armEchoWait({ id: request.id, seq, target: targetText, anySource: false }, timeoutMs);
    this.emitIcmpEchoSent({
      fromIp: source.toString(), toIp: targetText, id: request.id, seq, ttl: packet.ttl, size: request.icmpSize,
    });

    const refusal = ipv4SendRefusal(packet.totalLength, this.loopbackMtu(), (packet.flags & IPV4_FLAG_DF) !== 0);
    if (refusal !== null) throw new LocalSendError(refusal);

    const origin = this.originate(packet, null);
    const sendError = await this.carryEcho(origin, neighbour, source);

    return this.settleEcho(outcome, {
      id: request.id, seq, target: targetText, sentAt, timeoutMs, bytes: request.icmpSize,
      sendError, ...this.loopbackRttFloor(origin),
    });
  }

  // ─── Route Resolution (LPM — Longest Prefix Match) ──────────────

  /**
   * Build the full routing table including dynamic connected routes
   * from ports that were configured directly (backward compatibility).
   */
  protected buildFullRoutingTable(): HostRouteEntry[] {
    // Connected routes are stored when the address is configured, so the
    // stored copy predates any later link change: the two link-derived
    // effects are applied here, on the way out, rather than left to a
    // snapshot taken before the cable moved. Loopback and virtual
    // interfaces are exempt — they have no wire to lose.
    const table: HostRouteEntry[] = [];
    for (const route of this.routingTable) {
      const port = this.ports.get(route.iface);
      if (!port || isVirtualHostInterface(route.iface)) { table.push(route); continue; }
      if (route.type === 'connected' && (!port.getIsUp() || port.isAdminDown())) continue;
      table.push(port.hasCarrier() ? route : { ...route, linkdown: true });
    }

    // Auto-detect connected routes from ports not already in the table.
    // An interface taken administratively down loses its connected route
    // outright, the way `ip link set dev eth0 down` flushes it; losing
    // carrier only flags the route (see HostRouteEntry.linkdown).
    for (const [, port] of this.ports) {
      const ip = port.getIPAddress();
      const mask = port.getSubnetMask();
      if (!ip || !mask) continue;
      if (!port.getIsUp() || port.isAdminDown()) continue;
      // Une interface de bouclage ne produit AUCUNE route dans la table
      // principale : sur un vrai Linux, `ip route` ne montre pas
      // 127.0.0.0/8 — cette route vit dans la table `local`, que
      // `ip route show table local` affiche seule. La joignabilité des
      // adresses portées par la boucle ne passe pas par une route mais
      // par `getPortOwningIP()`, qui court-circuite avant toute
      // résolution, exactement comme le noyau.
      if (port.isLoopback()) continue;

      const portName = port.getName();
      const alreadyExists = table.some(
        r => r.type === 'connected' && r.iface === portName
      );
      if (!alreadyExists) {
        const networkOctets = (port.getPeerAddress() ?? ip).getOctets().map((o, i) => o & mask.getOctets()[i]);
        table.push({
          network: new IPAddress(networkOctets),
          mask,
          nextHop: null,
          iface: portName,
          type: 'connected',
          metric: 0,
          linkdown: !port.hasCarrier(),
        });
      }

      // Seule l'adresse PRIMAIRE d'un port donnait une route, alors que
      // le noyau en pose une par adresse : `ip addr add 10.0.0.1/32 dev
      // lo` était accepté, l'adresse s'affichait, et un ping vers elle
      // répondait « Network is unreachable » — l'adresse existait sans
      // être joignable. Ce n'est pas propre à la boucle : toute adresse
      // secondaire, sur n'importe quelle interface, était dans ce cas.
      for (const sec of port.getSecondaryIPs()) {
        if (port.isLoopback() || sec.mask.toCIDR() === 32) continue;
        const secNet = new IPAddress(
          sec.ip.getOctets().map((o, i) => o & sec.mask.getOctets()[i]));
        const deja = table.some((r) => r.type === 'connected'
          && r.iface === portName
          && r.network.equals(secNet)
          && r.mask.toCIDR() === sec.mask.toCIDR());
        if (deja) continue;
        table.push({
          network: secNet,
          mask: sec.mask,
          nextHop: null,
          iface: portName,
          type: 'connected',
          metric: 0,
          linkdown: !port.hasCarrier(),
          preferredSource: sec.ip,
        });
      }
    }

    // Auto-detect default gateway not already in the table
    if (this.defaultGateway && !table.some(r => r.type === 'default')) {
      const gwIface = table.find((route) => route.type === 'connected' && route.network.isInSameSubnet(this.defaultGateway!, route.mask))?.iface ?? '';
      const gwPort = gwIface ? this.ports.get(gwIface) : undefined;
      table.push({
        network: new IPAddress('0.0.0.0'),
        mask: new SubnetMask('0.0.0.0'),
        nextHop: this.defaultGateway,
        iface: gwIface,
        type: 'default',
        metric: 0,
        linkdown: gwPort ? !gwPort.hasCarrier() : undefined,
      });
    }

    return table;
  }

  /**
   * Find the outgoing interface and next-hop for a given destination IP
   * using Longest Prefix Match (LPM).
   *
   * Algorithm:
   *   1. Compare destination against every route entry using (dest & mask) == (network & mask)
   *   2. Select the route with the longest prefix (most specific mask)
   *   3. If prefix lengths are equal, select the one with the lowest metric
   *
   * Returns: { port, nextHopIP } or null if unreachable.
   */
  protected resolveRoute(
    targetIP: IPAddress, iface?: string,
  ): { port: Port; iface: string; nextHopIP: IPAddress; source: IPAddress | null } | null {
    const bestRoute = this.routeByRules(targetIP, null, iface)?.route ?? null;
    if (!bestRoute) return null;

    const port = this.ports.get(bestRoute.iface);
    if (!port) return null;

    const nextHopIP = this.redirectedNextHop(targetIP, bestRoute) ?? bestRoute.nextHop ?? targetIP;

    return { port, iface: bestRoute.iface, nextHopIP, source: bestRoute.preferredSource ?? port.getIPAddress() };
  }

  private bestHostRoute(targetIP: IPAddress, iface?: string): HostRouteEntry | null {
    const table = this.buildFullRoutingTable().filter((route) => iface === undefined || route.iface === iface);
    return pickBestRouteInTable(targetIP.toUint32(), table);
  }

  /**
   * True when `portName` can actually carry traffic. Delegates to
   * `Port.isOperationallyUp()` by default; overridden by `LinuxMachine`
   * so a VLAN sub-interface (which is a real Linux construct but has no
   * `Cable` of its own — see `addVlanSubInterface`) correctly reflects
   * its parent interface's carrier instead of always reporting down.
   */
  protected isInterfaceOperationallyUp(portName: string, port: Port): boolean {
    const sub = this.vlanSubInterfaces.get(portName);
    if (!sub) return port.isOperationallyUp();
    const parent = this.ports.get(sub.parent);
    return port.getIsUp() && !port.isAdminDown() && !!parent?.isOperationallyUp();
  }

  protected linkLocalAutoconfigurationEnabled(): boolean {
    return false;
  }

  // ─── High-level Ping (used by terminal commands) ──────────────

  /**
   * Execute a full ping sequence: route lookup → ARP → ICMP echo × count.
   * Returns an array of PingResult (one per ping attempt).
   */
  allocateEchoIdent(): number {
    this.pingIdCounter++;
    return this.pingIdCounter;
  }

  protected async executePingSequence(
    targetIP: IPAddress,
    count: number = 4,
    timeoutMs: number = 2000,
    ttl?: number,
    callerOpts?: EchoOptions,
  ): Promise<PingResult[]> {
    const opts: EchoOptions = { ...callerOpts, ident: callerOpts?.ident ?? this.allocateEchoIdent() };
    const firstSeq = opts.firstSeq ?? 1;
    const neighbour = this.resolutionSharedByBackToBackProbes(timeoutMs);
    // Local delivery without touching the wire: loopback (127/8) and any
    // address owned by one of our interfaces (self-ping), like a real kernel.
    if (this.isLocalAddress(targetIP)) {
      return this.pingEach(
        count, firstSeq, opts?.pauseAfterErrorReplyMs, (seq) => this.sendLocalPing(targetIP, neighbour, seq, timeoutMs, ttl, opts),
        (seq) => this.collectEchoRedirects(targetIP, seq, opts?.ident),
      );
    }

    // Route resolution
    const route = this.traceRouteFor(targetIP, opts?.socket ?? {});
    if (!route) {
      return []; // Empty = unreachable, caller formats the error
    }

    const refusal = this.echoRefusal(route.port, targetIP, ttl, opts, route.source);
    if (refusal !== null) {
      return this.pingEach(count, firstSeq, opts?.pauseAfterErrorReplyMs, async () => { throw new LocalSendError(refusal); });
    }

    return this.pingEach(
      count, firstSeq, opts?.pauseAfterErrorReplyMs, (seq) => this.sendPing(route, targetIP, neighbour, seq, timeoutMs, ttl, opts),
      (seq) => this.collectEchoRedirects(targetIP, seq, opts?.ident),
    );
  }

  private async pingEach(
    count: number, firstSeq: number, pauseAfterErrorReplyMs: number | undefined,
    transmit: (seq: number) => Promise<PingResult>,
    observe: (seq: number) => { attachTo(result: PingResult): PingResult } = () => ({ attachTo: (result) => result }),
  ): Promise<PingResult[]> {
    const results: PingResult[] = [];
    for (let seq = firstSeq; seq < firstSeq + count; seq++) {
      const observed = observe(seq);
      await yieldWhenSliceIsSpent();
      try {
        results.push(observed.attachTo(await transmit(seq)));
      } catch (err: unknown) {
        results.push(observed.attachTo(this.failedProbe(seq, err)));
        if (err instanceof IcmpErrorReply && pauseAfterErrorReplyMs && seq < firstSeq + count - 1) {
          await this.getScheduler().delay(pauseAfterErrorReplyMs);
        }
      }
    }
    return results;
  }

  private collectEchoRedirects(
    target: IPAddress, seq: number, ident: number | undefined,
  ): { attachTo(result: PingResult): PingResult } {
    const notices: IcmpRedirectNotice[] = [];
    const targetText = target.toString();
    const stop = this.getBus().subscribe('host.icmp.echo-redirected', ({ payload }) => {
      if (payload.deviceId !== this.id || payload.seq !== seq || payload.toIp !== targetText) return;
      if (ident !== undefined && payload.id !== ident) return;
      notices.push({ from: new IPAddress(payload.fromIp), gateway: new IPAddress(payload.gateway), code: payload.code });
    });
    return {
      attachTo: (result) => {
        stop();
        return notices.length === 0 ? result : { ...result, redirects: notices };
      },
    };
  }

  async pingStreamInSession(
    targetStr: string,
    opts: {
      count: number;
      timeoutMs?: number;
      ttl?: number;
      intervalMs?: number;
      onResolved?: (ip: IPAddress, hostname?: string) => void;
      onResult: (result: PingResult) => void;
      shouldStop: () => boolean;
      sleep: (ms: number) => Promise<void>;
    },
  ): Promise<{ resolved: boolean; reason?: 'name' | 'unreachable' }> {
    const ip = await this.resolveHostForCommand(targetStr);
    if (!ip) return { resolved: false, reason: 'name' };
    opts.onResolved?.(ip, targetStr !== ip.toString() ? targetStr : undefined);
    const outcome = await this.executePingStream(ip, opts);
    return outcome.resolved ? { resolved: true } : { resolved: false, reason: 'unreachable' };
  }

  async pingStream6(
    target: IPv6Address,
    opts: {
      count: number;
      timeoutMs: number;
      intervalMs: number;
      echo?: Echo6Options;
      onResult: (result: PingResult | null) => void;
      shouldStop: () => boolean;
      sleep: (ms: number) => Promise<void>;
    },
  ): Promise<void> {
    for (let seq = 1; (opts.count <= 0 || seq <= opts.count) && !opts.shouldStop(); seq++) {
      const [result] = await this.executePing6Sequence(target, 1, opts.timeoutMs, { ...opts.echo, firstSeq: seq });
      opts.onResult(result ?? null);
      if (seq !== opts.count) await opts.sleep(opts.intervalMs);
    }
  }

  isBroadcastDestination(targetIP: IPAddress): boolean {
    return targetIP.toString() === '255.255.255.255'
      || isDirectedBroadcast(targetIP, this.connectedIpv4Prefixes());
  }

  destinationPolicy(): DestinationPolicy {
    return RFC6724_POLICY;
  }

  destinationSelectionPort(): DestinationSelectionPort {
    return {
      sourceFor: (destination) => {
        if (destination instanceof IPAddress) {
          if (this.isLocalAddress(destination)) return { address: destination };
          const egress = this.getEgressFor(destination);
          return egress === null ? null : { address: egress.sourceIp };
        }
        if (this.isLocalAddress6(destination)) return { address: destination };
        const route = this.resolveIPv6Route(destination);
        const source = route === null ? null : selectIpv6SourceAddress(route.port, destination);
        return source === null ? null : { address: source };
      },
    };
  }

  canReach6(targetIP: IPv6Address): boolean {
    return this.isLocalAddress6(targetIP) || this.resolveIPv6Route(targetIP) !== null;
  }

  echoRouteFor(targetIP: IPAddress, socket: TraceSocketOptions): EchoRoute | null {
    if (this.isLocalAddress(targetIP)) {
      return { source: socket.sourceIp ?? targetIP, iface: 'lo', mtu: this.loopbackMtu(), mtuLocked: false };
    }
    const route = this.traceRouteFor(targetIP, socket);
    if (route === null || !route.port.getIsUp()) return null;
    return {
      source: socket.sourceIp ?? route.source,
      iface: route.iface,
      mtu: this.pathMtuTo(targetIP, route.port.getMTU()),
      mtuLocked: this.routeException(targetIP)?.locked ?? false,
    };
  }

  getEgressIPFor(targetIP: IPAddress): IPAddress | null {
    return this.getEgressFor(targetIP)?.sourceIp ?? null;
  }

  /** True if `targetIP` is locally delivered (loopback/self) or a route exists to reach it. */
  hasRouteOrLocal(targetIP: IPAddress): boolean {
    if (this.isLocalAddress(targetIP)) return true;
    return this.resolveRoute(targetIP) !== null;
  }

  getEgressFor(targetIP: IPAddress): { sourceIp: IPAddress; interfaceName: string; nextHopIP: IPAddress } | null {
    const route = this.resolveRoute(targetIP);
    if (!route) return null;
    const sourceIp = route.source;
    if (!sourceIp) return null;
    return { sourceIp, interfaceName: route.port.getName(), nextHopIP: route.nextHopIP };
  }

  sendPingProbeSync(
    targetIP: IPAddress, opts?: { ttl?: number; dataSize?: number; df?: boolean },
  ): { success: boolean; rttMs: number; ttl: number; error?: string; localError?: LocalSocketError } {
    if (this.isLocalAddress(targetIP)) {
      return { success: true, rttMs: 0.02, ttl: this.defaultTTL };
    }
    const route = this.resolveRoute(targetIP);
    if (!route) return { success: false, rttMs: 0, ttl: 0 };
    const myIP = route.source;
    if (!myIP) return { success: false, rttMs: 0, ttl: 0 };

    const echoOptions: EchoOptions = { dataSize: opts?.dataSize, df: opts?.df };
    const localError = this.echoRefusal(route.port, targetIP, opts?.ttl, echoOptions, route.source);
    if (localError !== null) return { success: false, rttMs: 0, ttl: 0, localError };
    this.renewUnansweredSolicitation(targetIP);

    const seq = 1;
    const request = this.echoRequest(myIP, targetIP, seq, opts?.ttl, echoOptions);
    const id = request.id;
    const targetIpStr = targetIP.toString();

    let reply: { rttMs: number; ttl: number } | null = null;
    let failed: string | null = null;
    const unsubReply = this.getBus().subscribe('host.icmp.echo-reply', (e) => {
      const p = e.payload;
      if (p.deviceId === this.id && p.fromIp === targetIpStr && p.id === id && p.seq === seq) {
        reply = { rttMs: PathClock.now() - sentAt, ttl: p.ttl };
      }
    });
    const unsubFailed = this.getBus().subscribe('host.icmp.echo-failed', (e) => {
      const p = e.payload;
      if (p.deviceId === this.id && (p.id === -1 || (p.id === id && p.seq === seq))
          && (p.toIp === targetIpStr || p.toIp === '')) {
        failed = p.reason;
      }
    });

    const sentAt = PathClock.now();
    this.emitIcmpEchoSent({
      fromIp: myIP.toString(), toIp: targetIpStr,
      id, seq, ttl: request.packet.ttl, size: request.icmpSize,
    });

    const origin = this.originate(request.packet, route);
    if (origin.outcome === 'refused') {
      unsubReply(); unsubFailed();
      return { success: false, rttMs: 0, ttl: 0 };
    }

    this.dispatchOrigination(origin);

    unsubReply(); unsubFailed();
    if (reply) return { success: true, rttMs: (reply as { rttMs: number }).rttMs, ttl: (reply as { ttl: number }).ttl };
    const failure = failed as string | null;
    if (failure !== null) return { success: false, rttMs: 0, ttl: 0, error: failure };
    return { success: false, rttMs: 0, ttl: 0 };
  }

  sendPingProbeSync6(targetIP: IPv6Address): { success: boolean; rttMs: number; ttl: number } {
    if (this.isLocalAddress6(targetIP)) {
      return { success: true, rttMs: 0.02, ttl: this.defaultHopLimit };
    }
    const route = this.resolveIPv6Route(targetIP);
    if (!route) return { success: false, rttMs: 0, ttl: 0 };
    const source = selectIpv6SourceAddress(route.port, targetIP);
    if (!source) return { success: false, rttMs: 0, ttl: 0 };
    this.resolveNdpSync(targetIP);

    const request = this.echoRequest6(source, targetIP, 1);
    const targetText = targetIP.toString();
    const sentAt = PathClock.now();
    let reply: { rttMs: number; ttl: number } | null = null;
    const stopWatching = this.getBus().subscribe('host.icmp.echo-reply', (event) => {
      const payload = event.payload;
      if (payload.deviceId === this.id && payload.fromIp === targetText && payload.id === request.id && payload.seq === 1) {
        reply = { rttMs: PathClock.now() - sentAt, ttl: payload.ttl };
      }
    });
    this.emitIcmpEchoSent({
      fromIp: source.toString(), toIp: targetText, id: request.id, seq: 1,
      ttl: request.packet.hopLimit, size: request.packet.payloadLength,
    });
    if (this.firewallFilter6(route.port.getName(), request.packet, 'out') === 'accept') {
      this.sendIpv6FrameNdpAware(route.port.getName(), request.packet, route.nextHopIP);
    }
    stopWatching();
    return reply === null ? { success: false, rttMs: 0, ttl: 0 } : { success: true, ...(reply as { rttMs: number; ttl: number }) };
  }

  /** Vrai quand la route vers `targetIP` sort sans saut suivant : la cible EST le saut. */
  isDirectlyConnected(targetIP: IPAddress): boolean {
    const route = this.resolveRoute(targetIP);
    return route !== null && route.nextHopIP.equals(targetIP);
  }

  /** Pendant IPv6 de `isDirectlyConnected`. */
  isDirectlyConnected6(targetIP: IPv6Address): boolean {
    const route = this.resolveIPv6Route(targetIP);
    return route !== null && route.nextHopIP.equals(targetIP);
  }

  /**
   * L'adresse de couche lien d'une cible du MEME segment, MESUREE sur le
   * fil : la requete part toujours et c'est la REPONSE qui est lue, sans
   * consulter le cache. Un cache repond pour une machine qui n'est plus
   * la — donc une sonde qui le lirait declarerait vivant un hote eteint,
   * le faux positif qu'un scanner ne doit jamais rendre.
   *
   * Rend `null` des que la cible n'est pas directement connectee : il n'y
   * a alors aucune adresse d'ELLE a apprendre, seulement celle du routeur
   * qui y mene.
   */
  resolveLinkLayerAddress(targetIP: IPAddress): MACAddress | null {
    const route = this.resolveRoute(targetIP);
    if (!route || !route.nextHopIP.equals(targetIP)) return null;
    const wanted = targetIP.toString();
    let learned: MACAddress | null = null;
    const stop = this.getBus().subscribe('host.arp.entry-learned', (event) => {
      const p = event.payload;
      if (p.deviceId === this.id && p.ip === wanted) learned = new MACAddress(p.mac);
    });
    this.sendArpRequest(route.port, targetIP);
    stop();
    return learned;
  }

  /** Pendant IPv6 : la decouverte de voisin repond a la meme question. */
  resolveLinkLayerAddress6(targetIP: IPv6Address): MACAddress | null {
    const route = this.resolveIPv6Route(targetIP);
    if (!route || !route.nextHopIP.equals(targetIP)) return null;
    const wanted = targetIP.toString();
    let learned: MACAddress | null = null;
    const stop = this.getBus().subscribe('host.ndp.entry-learned', (event) => {
      const p = event.payload;
      if (p.deviceId === this.id && p.ip === wanted) learned = new MACAddress(p.mac);
    });
    this.sendNeighborSolicitation(route.port.getName(), targetIP);
    stop();
    return learned;
  }

  private reprobeNeighbour(nextHopIp: string): void {
    const target = IPAddress.tryParse(nextHopIp);
    if (!target) return;
    const route = this.resolveRoute(target);
    if (route && route.nextHopIP.equals(target)) this.sendArpRequest(route.port, target);
  }

  private sendArpRequest(port: Port, targetIP: IPAddress): void {
    const myIP = port.getIPAddress();
    if (!myIP) return;
    const arpReq: ARPPacket = {
      type: 'arp', operation: 'request',
      senderMAC: port.getMAC(), senderIP: myIP,
      targetMAC: MACAddress.broadcast(), targetIP,
    };
    this.emitArpRequestSent(port.getName(), targetIP.toString());
    this.sendFrame(port.getName(), {
      srcMAC: port.getMAC(), dstMAC: MACAddress.broadcast(),
      etherType: ETHERTYPE_ARP, payload: arpReq,
    });
  }

  private renewUnansweredSolicitation(targetIP: IPAddress): void {
    const nextHop = this.resolveRoute(targetIP)?.nextHopIP.toString();
    if (nextHop !== undefined) this.inFlightFwdARPs.delete(nextHop);
  }

  private resolveArpSync(targetIP: IPAddress): void {
    const route = this.resolveRoute(targetIP);
    if (!route) return;
    if (this.resolvedNeighbour(route.nextHopIP.toString())) return;
    this.sendArpRequest(route.port, route.nextHopIP);
  }

  /**
   * IPv6/NDP equivalent of `resolveArpSync()` — needed for the same reason:
   * `tcpConnectOutcome6()`/`tcpProbeSyncIPv6()` check `socket.state`
   * synchronously right after `connect()` returns, with no `await` anywhere
   * in between. `resolveNDP()` is `async` (its `.then()` continuation can
   * only run on a later microtask), so on a cold neighbor cache the SYN
   * itself wouldn't even be on the wire yet at the point those callers
   * inspect the socket — this sends the NS (and, since frame delivery in
   * this simulator is synchronous end-to-end, absorbs the NA reply) before
   * that check ever happens, exactly like the ARP warm-up already does.
   */
  private resolveNdpSync(targetIP: IPv6Address): void {
    const route = this.resolveIPv6Route(targetIP);
    if (!route) return;
    const nextHopIpStr = route.nextHopIP.toString();
    if (this.neighborCache.get(nextHopIpStr)) return;
    const port = route.port;
    const srcIP = route.nextHopIP.isLinkLocal()
      ? port.getLinkLocalIPv6()
      : (port.getGlobalIPv6() || port.getLinkLocalIPv6());
    if (!srcIP) return;
    const ns = createNeighborSolicitation(route.nextHopIP, port.getMAC());
    const nsPkt = createIPv6Packet(
      srcIP, route.nextHopIP.toSolicitedNodeMulticast(), IP_PROTO_ICMPV6, 255, ns, 24,
    );
    this.sendNeighbourDiscovery(port.getName(), nsPkt, route.nextHopIP.toSolicitedNodeMulticast().toMulticastMAC());
  }

  tcpProbeSync(targetIP: IPAddress, port: number): boolean {
    this.renewUnansweredSolicitation(targetIP);
    const socket = this.tcpv2.connect(targetIP.toString(), port);
    if (!socket) return false;
    const established = socket.everEstablished;
    socket.close();
    return established;
  }

  /**
   * Connect probe whose verdict is read from the wire: 'open',
   * 'refused' (RST or ICMP unreachable), 'timeout' (silent drop) or
   * 'unreachable' (no route resolves, so nothing was ever sent). Lets
   * clients (nc, telnet, ssh) distinguish a filtered port from a closed
   * one without inspecting the peer's firewall state.
   */
  tcpConnectOutcome(
    targetIP: IPAddress, port: number, sourcePort?: PortNumber, sourceIP?: IPAddress,
  ): TcpWireOutcome {
    return this.tcpExchange(targetIP, port, '', { sourcePort, sourceIP }).outcome;
  }

  tcpConnectOutcome6(targetIP: IPv6Address, port: number, sourcePort?: PortNumber): TcpWireOutcome {
    return this.tcpExchange(targetIP, port, '', { sourcePort }).outcome;
  }

  tcpExchange(
    targetIP: IPAddress | IPv6Address, port: number, payload: string,
    options: TcpExchangeSocketOptions = {},
  ): { outcome: TcpWireOutcome; received: string } {
    return this.tcpv2.exchange(targetIP.toString(), port, payload, this.tcpEgressOptions(targetIP, options));
  }

  tcpOpen(
    targetIP: IPAddress | IPv6Address, port: number,
    options: TcpExchangeSocketOptions = {},
  ): TcpOpenAttempt {
    return this.tcpv2.open(targetIP.toString(), port, this.tcpEgressOptions(targetIP, options));
  }

  private tcpEgressOptions(targetIP: IPAddress | IPv6Address, options: TcpExchangeSocketOptions): TcpExchangeOptions {
    if (options.sourceIP !== undefined && (options.sourceIP instanceof IPv6Address) !== (targetIP instanceof IPv6Address)) {
      throw new Error('TCP exchange: the source address is of another family than the destination (EAFNOSUPPORT)');
    }
    if (targetIP instanceof IPv6Address) this.resolveNdpSync(targetIP);
    else this.resolveArpSync(targetIP);
    return {
      localPort: options.sourcePort,
      localIp: options.sourceIP === undefined ? undefined : addressTextWithoutScope(options.sourceIP),
      ...(options.ttl === undefined ? {} : { ttl: options.ttl }),
      ...(options.diffServ === undefined ? {} : { diffServ: options.diffServ }),
      ...(options.ttlFloor === undefined ? {} : { ttlFloor: options.ttlFloor }),
      ...(options.shutdownWrite === undefined ? {} : { shutdownWrite: options.shutdownWrite }),
      ...(options.owner === undefined ? {} : { owner: options.owner }),
      ...(options.halfOpen === undefined ? {} : { halfOpen: options.halfOpen }),
      ...(options.keepHalfOpen === undefined ? {} : { keepHalfOpen: options.keepHalfOpen }),
      ...(options.allowHalfOpen === undefined ? {} : { allowHalfOpen: options.allowHalfOpen }),
    };
  }

  tcpProbeSyncIPv6(targetAddr: string, port: number): boolean {
    const bareTarget = targetAddr.split('%')[0];
    this.resolveNdpSync(new IPv6Address(bareTarget));
    return this.tcpv2.connectOutcome(bareTarget, port) === 'open';
  }

  async tracerouteStreamInSession(
    targetStr: string,
    opts: {
      maxHops?: number;
      probesPerHop?: number;
      firstTtl?: number;
      timeoutMs?: number;
      method?: TraceProbeMethod;
      socket?: TraceSocketOptions;
      onResolved?: (ip: IPAddress, hostname?: string) => void;
      onHop: (hop: TracerouteHopResult) => void;
      shouldStop: () => boolean;
    },
  ): Promise<{ resolved: boolean; routed: boolean }> {
    const ip = await this.resolveHostForCommand(targetStr);
    if (!ip) return { resolved: false, routed: false };
    opts.onResolved?.(ip, targetStr !== ip.toString() ? targetStr : undefined);
    const hops = await this.executeTraceroute(
      ip, opts.maxHops, opts.timeoutMs ?? 2000, opts.probesPerHop, opts.firstTtl,
      { onHop: opts.onHop, shouldStop: opts.shouldStop }, opts.method, opts.socket,
    );
    return { resolved: true, routed: hops.length > 0 };
  }

  async tracerouteStreamInSession6(
    targetStr: string,
    opts: {
      maxHops?: number;
      probesPerHop?: number;
      timeoutMs?: number;
      onResolved?: (ip: IPv6Address, hostname?: string) => void;
      onHop: (hop: TracerouteHopResult) => void;
      shouldStop: () => boolean;
    },
  ): Promise<{ resolved: boolean; routed: boolean }> {
    const ip = IPv6Address.tryParse(targetStr) ?? await this.resolveHost6ForCommand(targetStr);
    if (!ip) return { resolved: false, routed: false };
    opts.onResolved?.(ip, targetStr !== ip.toString() ? targetStr : undefined);
    const hops = await this.executeTraceroute6(
      ip, opts.maxHops, opts.timeoutMs ?? 2000, opts.probesPerHop, 1,
      { onHop: opts.onHop, shouldStop: opts.shouldStop },
    );
    return { resolved: true, routed: hops.length > 0 };
  }

  protected async executePingStream(
    targetIP: IPAddress,
    opts: {
      count: number;
      timeoutMs?: number;
      ttl?: number;
      intervalMs?: number;
      onResult: (result: PingResult) => void;
      shouldStop: () => boolean;
      sleep: (ms: number) => Promise<void>;
    },
  ): Promise<{ resolved: boolean }> {
    const { count, timeoutMs = 2000, ttl, intervalMs = 1000, onResult, shouldStop, sleep } = opts;
    const infinite = count <= 0;
    const isLast = (seq: number) => !infinite && seq >= count;

    if (this.isLocalAddress(targetIP)) {
      for (let seq = 1; (infinite || seq <= count) && !shouldStop(); seq++) {
        onResult({ success: true, rttMs: 0.02, ttl: this.defaultTTL, seq, bytes: 64, fromIP: targetIP.toString() });
        if (isLast(seq)) break;
        await sleep(intervalMs);
      }
      return { resolved: true };
    }

    const route = this.resolveRoute(targetIP);
    if (!route) return { resolved: false };

    const neighbour = this.resolutionPerSpacedProbe(timeoutMs);
    for (let seq = 1; (infinite || seq <= count) && !shouldStop(); seq++) {
      let result: PingResult;
      try {
        result = await this.sendPing(route, targetIP, neighbour, seq, timeoutMs, ttl);
      } catch (err: unknown) {
        const errorMsg = err instanceof Error ? err.message : String(err);
        result = { success: false, rttMs: 0, ttl: 0, seq, bytes: 0, fromIP: '', error: errorMsg };
      }
      onResult(result);
      if (isLast(seq) || shouldStop()) break;
      await sleep(intervalMs);
    }
    return { resolved: true };
  }

  // ─── Traceroute (uses TTL-limited packets) ────────────────────

  /**
   * Execute a traceroute: send ICMP echo with incrementing TTL.
   * Each router along the path returns ICMP Time Exceeded.
   * probesPerHop controls how many probes are sent per TTL value (default 3, like real Linux traceroute).
   */
  private tcpTraceProbe(
    targetIP: IPAddress | IPv6Address, port: number, ttl: number, tos: number | undefined, socket: TraceSocketOptions,
  ): TraceProbeOutcome {
    const flags = noFlags();
    flags.syn = true;
    const sentAt = PathClock.now();
    const detail = this.tcpv2.scanProbeDetail(targetIP.toString(), port, flags, {
      ttl,
      dontFragment: socket.dontFragment === true,
      ...(tos === undefined ? {} : { tos }),
      ...(socket.iface === undefined ? {} : { iface: socket.iface }),
      ...(socket.sourceIp === undefined && socket.sourceIp6 === undefined
        ? {} : { sourceIp: (socket.sourceIp ?? socket.sourceIp6)!.toString() }),
      ...(socket.sourcePort === undefined ? {} : { sourcePort: socket.sourcePort }),
    });
    const rttMs = PathClock.now() - sentAt;
    if (detail.reply === 'syn-ack' || detail.reply === 'rst' || detail.reply === 'rst-window') {
      return { timeout: false, reached: true, ip: targetIP.toString(), rttMs };
    }
    if (detail.icmpType === ICMP_TYPE_TIME_EXCEEDED_VALUE) {
      return { timeout: false, reached: false, ip: detail.icmpFrom, rttMs };
    }
    if (detail.reply === 'icmp-unreachable' || detail.reply === 'icmp-prohibited') {
      return {
        timeout: false, reached: false, ip: detail.icmpFrom, rttMs,
        unreachable: true, icmpCode: detail.icmpCode,
      };
    }
    return { timeout: true, reached: false };
  }

  private async udpTraceProbe(
    targetIP: IPAddress, port: number, sourcePort: number, ttl: number, timeoutMs: number,
    tos: number | undefined, socket: TraceSocketOptions,
  ): Promise<TraceProbeOutcome> {
    return this.awaitTraceError(
      targetIP, timeoutMs,
      (pl) => pl.origProtocol === IP_PROTO_UDP && pl.origDestPort === port,
      (code) => code === 'port-unreachable',
      () => this.sendUdpDatagram({
        destination: targetIP, destinationPort: port, sourcePort,
        payload: null, payloadBytes: TRACE_UDP_DATA_BYTES, ttl,
        dontFragment: socket.dontFragment === true,
        ...(tos === undefined ? {} : { tos }),
        ...(socket.iface === undefined ? {} : { iface: socket.iface }),
        ...(socket.sourceIp === undefined ? {} : { source: socket.sourceIp }),
      }),
    );
  }

  private async rawTraceProbe(
    targetIP: IPAddress, protocol: number, ttl: number, timeoutMs: number,
    tos: number | undefined, socket: TraceSocketOptions,
  ): Promise<TraceProbeOutcome> {
    return this.awaitTraceError(
      targetIP, timeoutMs,
      (pl) => pl.origProtocol === protocol,
      () => false,
      () => this.sendIpv4Packet({
        destination: targetIP, protocol,
        payload: new Uint8Array(TRACE_RAW_DATA_BYTES), payloadBytes: TRACE_RAW_DATA_BYTES, ttl,
        flags: socket.dontFragment === true ? IPV4_FLAG_DF : 0,
        ...(tos === undefined ? {} : { tos }),
        ...(socket.iface === undefined ? {} : { iface: socket.iface }),
        ...(socket.sourceIp === undefined ? {} : { source: socket.sourceIp }),
      }),
    );
  }

  private async awaitQuotedIcmpError(
    timeoutMs: number,
    quotesProbe: (pl: HostIcmpUnreachablePayload) => boolean,
    send: () => void,
  ): Promise<{ payload: HostIcmpUnreachablePayload; rttMs: number } | null> {
    return awaitQuotedIcmpError({ bus: this.getBus(), scheduler: this.getScheduler(), deviceId: this.id }, timeoutMs, quotesProbe, send);
  }

  public async udpErrorProbe(
    targetIP: IPAddress,
    options: { destinationPort: number; sourcePort: number; ttl: number; payloadBytes: number; timeoutMs: number },
  ): Promise<UdpErrorReport> {
    const local = this.isLocalAddress(targetIP);
    const route = local ? null : this.resolveRoute(targetIP);
    if (!local && !route) return { origin: 'local', errno: 'ENETUNREACH' };
    const pathMtu = local ? this.loopbackMtu() : this.pathMtuTo(targetIP, route!.port.getMTU());
    if (UDP_OVER_IPV4_HEADER_BYTES + options.payloadBytes > pathMtu) {
      return { origin: 'local', errno: 'EMSGSIZE', mtu: pathMtu };
    }
    const answer = await this.awaitQuotedIcmpError(
      options.timeoutMs,
      (pl) => pl.origProtocol === IP_PROTO_UDP && pl.origDestPort === options.destinationPort,
      () => this.sendUdpDatagram({
        destination: targetIP, destinationPort: options.destinationPort, sourcePort: options.sourcePort,
        payload: null, payloadBytes: options.payloadBytes, ttl: options.ttl, dontFragment: true,
      }),
    );
    if (answer === null) return { origin: 'none' };
    const { payload, rttMs } = answer;
    return this.udpErrorReportOf(
      payload, rttMs, udpSocketErrorFor(payload.icmpType ?? 'destination-unreachable', payload.icmpCode ?? 0));
  }

  public async udpErrorProbe6(
    targetIP: IPv6Address,
    options: { destinationPort: number; sourcePort: number; ttl: number; payloadBytes: number; timeoutMs: number },
  ): Promise<UdpErrorReport> {
    const local = this.isLocalAddress6(targetIP);
    const route = local ? null : this.resolveIPv6Route(targetIP);
    if (!local && !route) return { origin: 'local', errno: 'ENETUNREACH' };
    const pathMtu = local ? this.loopbackMtu() : this.pathMtuTo(targetIP, route!.port.getIPv6MTU());
    if (UDP_OVER_IPV6_HEADER_BYTES + options.payloadBytes > pathMtu) {
      return { origin: 'local', errno: 'EMSGSIZE', mtu: pathMtu };
    }
    const answer = await this.awaitQuotedIcmpError(
      options.timeoutMs,
      (pl) => pl.origProtocol === IP_PROTO_UDP && pl.origDestPort === options.destinationPort,
      () => this.sendUdpDatagram6(
        targetIP, options.destinationPort, options.sourcePort, null, options.payloadBytes, { hopLimit: options.ttl }),
    );
    if (answer === null) return { origin: 'none' };
    const { payload, rttMs } = answer;
    const kind = payload.code === 'frag-needed' ? 'packet-too-big' : payload.icmpType ?? 'destination-unreachable';
    return this.udpErrorReportOf(payload, rttMs, udpSocketErrorForV6(kind, payload.icmpCode ?? 0));
  }

  private udpErrorReportOf(
    payload: HostIcmpUnreachablePayload, rttMs: number, error: { errno: Errno } | null,
  ): UdpErrorReport {
    return {
      origin: 'icmp', from: payload.fromIp, errno: error?.errno ?? 'EHOSTUNREACH',
      timeExceeded: payload.icmpType === 'time-exceeded', rttMs,
      ...(payload.mtu === undefined ? {} : { mtu: payload.mtu }),
      ...(payload.ttl === undefined ? {} : { replyTtl: payload.ttl }),
    };
  }

  private rawTraceProbe6(
    targetIP: IPv6Address, protocol: number, hopLimit: number, timeoutMs: number, socket: TraceSocketOptions,
    marking: { trafficClass?: number; flowLabel?: number },
  ): Promise<TraceProbeOutcome> {
    return this.awaitTraceError(
      targetIP, timeoutMs,
      (pl) => pl.origProtocol === protocol,
      () => false,
      () => {
        this.emitIpv6(targetIP, (source) => ({
          ...createIPv6Packet(
            source, targetIP, protocol, hopLimit, new Uint8Array(TRACE_RAW_DATA_BYTES), TRACE_RAW_DATA_BYTES),
          ...marking,
        }), socket.sourceIp6, socket.iface);
      },
    );
  }

  private async awaitTraceError(
    targetIP: IPAddress | IPv6Address, timeoutMs: number,
    quotesProbe: (pl: { origProtocol?: number; origDestPort?: number }) => boolean,
    isArrival: (code: string) => boolean,
    send: () => void,
  ): Promise<TraceProbeOutcome> {
    const answer = await this.awaitQuotedIcmpError(timeoutMs, quotesProbe, send);
    if (answer === null) return { timeout: true, reached: false };
    const { payload: pl, rttMs } = answer;
    if (pl.code === 'ttl-exceeded') {
      return { timeout: false, reached: false, ip: pl.fromIp, rttMs, ...(pl.extensions ? { extensions: pl.extensions } : {}) };
    }
    if (isArrival(pl.code) && pl.fromIp === targetIP.toString()) {
      return { timeout: false, reached: true, ip: pl.fromIp, rttMs };
    }
    return {
      timeout: false, reached: pl.fromIp === targetIP.toString(), ip: pl.fromIp, rttMs,
      unreachable: true, icmpCode: pl.icmpCode,
      ...(pl.icmpType === 'parameter-problem' ? { icmpType: ICMPV6_PARAMETER_PROBLEM } : {}),
    };
  }

  canTraceTo(targetIP: IPAddress, socket: TraceSocketOptions): boolean {
    if (this.isLocalAddress(targetIP)) return true;
    return this.traceRouteFor(targetIP, socket) !== null;
  }

  private traceRouteFor(
    targetIP: IPAddress, socket: TraceSocketOptions,
  ): { port: Port; iface: string; nextHopIP: IPAddress; source: IPAddress | null } | null {
    const route = this.resolveRoute(targetIP, socket.iface);
    if (route === null || !socket.direct) return route;
    const onLink = [...this.ports.values()].find((port) => {
      if (socket.iface !== undefined && port.getName() !== socket.iface) return false;
      const address = port.getIPAddress();
      const mask = port.getSubnetMask();
      return address !== null && address !== undefined && mask !== null && mask !== undefined
        && address.networkAddress(mask).equals(targetIP.networkAddress(mask));
    });
    return onLink === undefined ? null : { port: onLink, iface: onLink.getName(), nextHopIP: targetIP, source: onLink.getIPAddress() };
  }

  protected async executeTraceroute(
    targetIP: IPAddress,
    maxHops: number = 30,
    timeoutMs: number = 2000,
    probesPerHop: number = 3,
    firstTtl: number = 1,
    hooks?: TraceHopHooks,
    method: TraceProbeMethod = { kind: 'icmp' },
    socket: TraceSocketOptions = {},
  ): Promise<TracerouteHopResult[]> {
    if (this.isLocalAddress(targetIP)) {
      const self = targetIP.toString();
      const hop: TracerouteHopResult = {
        hop: firstTtl, ip: self, timeout: false,
        probes: Array.from({ length: probesPerHop }, () => ({
          responded: true, rttMs: LOCAL_DELIVERY_RTT_MS, ip: self,
        })),
      };
      hooks?.onHop?.(hop);
      return [hop];
    }
    const route = this.traceRouteFor(targetIP, socket);
    if (!route) return [];

    const portName = route.port.getName();
    const myIP = socket.sourceIp ?? route.source!;

    try {
      await this.resolveARP(portName, route.nextHopIP, timeoutMs);
    } catch {
      return this.silentTraceHops({ firstTtl, maxHops, probesPerHop }, hooks);
    }

    let udpPort = method.kind === 'default-udp' ? method.port : 0;
    const traceIdent = this.allocateEchoIdent();
    this.traceIdents.add(traceIdent);
    if (this.traceIdents.size > TRACE_IDENT_MEMORY) this.traceIdents.delete(this.traceIdents.values().next().value as number);
    let traceSequence = 0;
    const sourcePort = socket.sourcePort ?? 32768 + (this.pingIdCounter % 28000);

    return collectTraceHops({ firstTtl, maxHops, probesPerHop }, hooks, async (ttl): Promise<TraceProbeOutcome> => {
      if (method.kind !== 'icmp') {
        const port = method.kind === 'default-udp' ? udpPort++ : method.kind === 'raw' ? 0 : method.port;
        return method.kind === 'tcp'
          ? this.tcpTraceProbe(targetIP, port, ttl, method.tos, socket)
          : method.kind === 'raw'
            ? this.rawTraceProbe(targetIP, method.protocol, ttl, timeoutMs, method.tos, socket)
            : this.udpTraceProbe(targetIP, port, sourcePort, ttl, timeoutMs, method.tos, socket);
      }
      const id = traceIdent;
      const seq = ++traceSequence & 0xffff;
      const targetIpStr = targetIP.toString();
      const sentAt = PathClock.now();

      const replyP = waitForEvent(
        this.getBus(),
        'host.icmp.echo-reply',
        (pl) => pl.deviceId === this.id && pl.fromIp === targetIpStr && pl.id === id && pl.seq === seq,
        { timeoutMs, scheduler: this.getScheduler() },
      );
      const failP = waitForEvent(
        this.getBus(),
        'host.icmp.echo-failed',
        (pl) => pl.deviceId === this.id && pl.id === id && pl.seq === seq,
        { timeoutMs, scheduler: this.getScheduler() },
      );

      const icmp: ICMPPacket = {
        type: 'icmp', icmpType: 'echo-request', code: 0,
        id, sequence: seq, dataSize: 56,
      };
      const ipPkt = createIPv4Packet(myIP, targetIP, IP_PROTO_ICMP, ttl, icmp, 64, {
        flags: socket.dontFragment === true ? IPV4_FLAG_DF : 0,
        ...(method.tos === undefined ? {} : { tos: method.tos }),
      });

      this.dispatchOrigination(this.originate(ipPkt, route));

      const replyOutcome = replyP.then((pl): TraceProbeOutcome => ({
        ip: pl.fromIp,
        rttMs: PathClock.now() - sentAt,
        timeout: false, reached: true,
      }));
      const failOutcome = failP.then((pl): TraceProbeOutcome => {
        const codeMatch = pl.reason.match(/code (\d+)/);
        const isUnreachable = pl.reason.includes('Destination unreachable');
        return {
          ip: pl.fromIp,
          rttMs: PathClock.now() - sentAt,
          timeout: false, reached: false,
          unreachable: isUnreachable,
          icmpCode: codeMatch ? parseInt(codeMatch[1], 10) : undefined,
        };
      });
      replyOutcome.catch(() => {});
      failOutcome.catch(() => {});

      const answered = await Promise.race([replyOutcome, failOutcome]).catch((err): TraceProbeOutcome => {
        if (err instanceof WaitForEventTimeoutError) return { timeout: true, reached: false };
        throw err;
      });
      return answered.rttMs !== undefined && answered.rttMs > timeoutMs
        ? { timeout: true, reached: false }
        : answered;
    });
  }

  protected async executeTraceroute6(
    targetIP: IPv6Address,
    maxHops: number = 30,
    timeoutMs: number = 2000,
    probesPerHop: number = 3,
    firstTtl: number = 1,
    hooks?: TraceHopHooks,
    method: TraceProbeMethod = { kind: 'icmp' },
    socket: TraceSocketOptions = {},
  ): Promise<TracerouteHopResult[]> {
    if (this.isLocalAddress6(targetIP)) {
      const self = targetIP.toString();
      const hop: TracerouteHopResult = {
        hop: firstTtl, ip: self, timeout: false,
        probes: Array.from({ length: probesPerHop }, () => ({
          responded: true, rttMs: LOCAL_DELIVERY_RTT_MS, ip: self,
        })),
      };
      hooks?.onHop?.(hop);
      return [hop];
    }
    const route = this.traceRoute6For(targetIP, socket);
    if (!route) return [];

    const portName = route.port.getName();
    const neighbour = this.neighbourWhenNeeded(portName, route.nextHopIP, timeoutMs);
    if (await neighbour() === null) return this.silentTraceHops({ firstTtl, maxHops, probesPerHop }, hooks);

    let udpPort = method.kind === 'default-udp' ? method.port : 0;
    const traceIdent = this.allocateEchoIdent();
    this.traceIdents.add(traceIdent);
    if (this.traceIdents.size > TRACE_IDENT_MEMORY) this.traceIdents.delete(this.traceIdents.values().next().value as number);
    let traceSequence = 0;
    const sourcePort = socket.sourcePort ?? 32768 + (this.pingIdCounter % 28000);
    const marking = {
      ...(method.tos === undefined ? {} : { trafficClass: method.tos }),
      ...(socket.flowLabel === undefined ? {} : { flowLabel: socket.flowLabel }),
      ...(socket.sourceIp6 === undefined ? {} : { sourceIp: socket.sourceIp6 }),
    };

    return collectTraceHops({ firstTtl, maxHops, probesPerHop }, hooks, async (ttl): Promise<TraceProbeOutcome> => {
      if (method.kind === 'tcp') return this.tcpTraceProbe(targetIP, method.port, ttl, method.tos, socket);
      if (method.kind === 'raw') return this.rawTraceProbe6(targetIP, method.protocol, ttl, timeoutMs, socket, marking);
      if (method.kind !== 'icmp') {
        const port = method.kind === 'default-udp' ? udpPort++ : method.port;
        return this.awaitTraceError(
          targetIP, timeoutMs,
          (pl) => pl.origProtocol === IP_PROTO_UDP && pl.origDestPort === port,
          (code) => code === 'port-unreachable',
          () => this.sendUdpDatagram6(targetIP, port, sourcePort, null, TRACE_UDP_DATA_BYTES, {
            ...marking, hopLimit: ttl, ...(socket.iface === undefined ? {} : { iface: socket.iface }),
          }),
        );
      }
      const seq = ++traceSequence & 0xffff;
      const echo = await this.sendPing6(portName, targetIP, neighbour, seq, timeoutMs, {
        ...marking, hopLimit: ttl, ident: traceIdent,
      }).catch((err) => this.failedProbe(seq, err));
      return this.traceOutcomeOfEcho6(echo);
    });
  }

  private traceOutcomeOfEcho6(echo: PingResult): TraceProbeOutcome {
    if (echo.success) return { timeout: false, reached: true, ip: echo.fromIP, rttMs: echo.rttMs };
    const report = echo.icmp6;
    if (report === undefined) return { timeout: true, reached: false };
    if (report.type === 'time-exceeded') return { timeout: false, reached: false, ip: report.from, rttMs: echo.rttMs };
    return {
      timeout: false, reached: false, ip: report.from, rttMs: echo.rttMs,
      unreachable: true, icmpCode: report.code,
    };
  }

  private traceRoute6For(
    target: IPv6Address, socket: TraceSocketOptions,
  ): { port: Port; nextHopIP: IPv6Address } | null {
    if (socket.direct !== true) return this.resolveIPv6Route(target, socket.iface);
    const onLink = this.ipv6RoutingTable.find((route) =>
      route.type === 'connected' && (socket.iface === undefined || route.iface === socket.iface)
      && target.isInSameSubnet(route.prefix, route.prefixLength));
    const port = onLink === undefined ? undefined : this.ports.get(onLink.iface);
    return port === undefined ? null : { port, nextHopIP: target };
  }

  canTraceTo6(target: IPv6Address, socket: TraceSocketOptions): boolean {
    return this.isLocalAddress6(target) || this.traceRoute6For(target, socket) !== null;
  }

  private silentTraceHops(
    range: { firstTtl: number; maxHops: number; probesPerHop: number },
    hooks: { onHop?: (hop: TracerouteHopResult) => void; shouldStop?: () => boolean } | undefined,
  ): TracerouteHopResult[] {
    const silent: TracerouteHopResult[] = [];
    for (let ttl = range.firstTtl; ttl <= range.maxHops; ttl++) {
      if (hooks?.shouldStop?.()) break;
      const hop: TracerouteHopResult = {
        hop: ttl, timeout: true,
        probes: Array.from({ length: range.probesPerHop }, () => ({ responded: false })),
      };
      silent.push(hop);
      hooks?.onHop?.(hop);
    }
    return silent;
  }

  // ═══════════════════════════════════════════════════════════════════
  // IPv6 Stack (RFC 8200, RFC 4861, RFC 4443)
  // ═══════════════════════════════════════════════════════════════════

  // ─── IPv6 Configuration ─────────────────────────────────────────

  /**
   * Enable IPv6 on an interface. Generates link-local address via EUI-64.
   */
  enableIPv6(ifName: string): boolean {
    const port = this.ports.get(ifName);
    if (!port) return false;
    port.enableIPv6();
    this.ensureLinkLocalRoute(ifName);
    return true;
  }

  /**
   * The interface's `fe80::/10` connected route.
   *
   * It was installed only by `enableIPv6()`, never by
   * `configureIPv6Interface()` — the path `ip -6 addr add` takes — so a
   * normally configured host could reach NO link-local address at all.
   * It was also pushed without a check, leaving duplicates.
   */
  private ensureLinkLocalRoute(ifName: string): void {
    const port = this.ports.get(ifName);
    if (!port?.getLinkLocalIPv6()) return;
    const prefix = new IPv6Address('fe80::');
    const deja = this.ipv6RoutingTable.some(
      (r) => r.type === 'connected' && r.iface === ifName
        && r.prefixLength === 10 && r.prefix.equals(prefix),
    );
    if (deja) return;
    this.ipv6RoutingTable.push({
      prefix, prefixLength: 10, nextHop: null,
      iface: ifName, type: 'connected', metric: 0,
    });
  }

  /**
   * Configure a static IPv6 address on an interface.
   */
  configureIPv6Interface(ifName: string, address: IPv6Address, prefixLength: number): boolean {
    const port = this.ports.get(ifName);
    if (!port) return false;

    port.configureIPv6(address, prefixLength);
    this.ensureLinkLocalRoute(ifName);

    // Add connected route for this prefix
    const networkPrefix = address.getNetworkPrefix(prefixLength);
    const existingRoute = this.ipv6RoutingTable.find(r =>
      r.type === 'connected' && r.iface === ifName
        && r.prefixLength === prefixLength && r.prefix.equals(networkPrefix)
    );

    if (!existingRoute) {
      this.ipv6RoutingTable.push({
        prefix: networkPrefix,
        prefixLength,
        nextHop: null,
        iface: ifName,
        type: 'connected',
        metric: 0,
      });
    }

    Logger.info(this.id, 'host:ipv6-config',
      `${this.name}: ${ifName} configured ${address}/${prefixLength}`);
    return true;
  }

  removeIPv6Interface(ifName: string, address: IPv6Address): boolean {
    const port = this.ports.get(ifName);
    if (!port) return false;
    const entry = port.getIPv6Addresses().find((e) => e.address.equals(address));
    if (!entry || !port.removeIPv6Address(address)) return false;
    this.withdrawUncoveredConnectedRoute(ifName, entry);
    Logger.info(this.id, 'host:ipv6-config',
      `${this.name}: ${ifName} removed ${address}/${entry.prefixLength}`);
    return true;
  }

  private withdrawUncoveredConnectedRoute(ifName: string, removed: IPv6AddressEntry): void {
    const port = this.ports.get(ifName);
    if (!port) return;
    const prefix = removed.address.getNetworkPrefix(removed.prefixLength);
    const stillCovered = port.getIPv6Addresses().some(
      (e) => e.prefixLength === removed.prefixLength
        && e.address.getNetworkPrefix(e.prefixLength).equals(prefix),
    );
    if (stillCovered) return;
    this.ipv6RoutingTable = this.ipv6RoutingTable.filter(
      (r) => !(r.type === 'connected' && r.iface === ifName
        && r.prefixLength === removed.prefixLength && r.prefix.equals(prefix)),
    );
  }

  // ─── IPv6 Routing Table ─────────────────────────────────────────

  getIPv6RoutingTable(): HostIPv6RouteEntry[] {
    this.purgeExpiredIPv6Routes();
    const now = this.simulatedNowMs();
    return this.ipv6RoutingTable.map((route) => route.expiresAtMs === undefined
      ? { ...route }
      : { ...route, expiresInMs: Math.max(0, route.expiresAtMs - now) });
  }

  private purgeExpiredIPv6Routes(): void {
    const now = this.simulatedNowMs();
    if (this.ipv6RoutingTable.every((route) => route.expiresAtMs === undefined || route.expiresAtMs > now)) return;
    this.ipv6RoutingTable = this.ipv6RoutingTable.filter(
      (route) => route.expiresAtMs === undefined || route.expiresAtMs > now);
    if (this.ipv6RoutingTable.every((route) => route.type !== 'default')) this.defaultGateway6 = null;
  }

  private expiryOf(lifetimeSeconds: number): number | undefined {
    return lifetimeSeconds === INFINITE_LIFETIME ? undefined : this.simulatedNowMs() + lifetimeSeconds * 1000;
  }

  private learnDefaultRouter(router: IPv6Address, lifetimeSeconds: number, preference: number): void {
    const known = this.ipv6RoutingTable.find((route) =>
      route.type === 'default' && route.learnedFrom === 'ra' && route.nextHop?.equals(router) === true);
    if (lifetimeSeconds === 0) {
      if (known === undefined) return;
      this.ipv6RoutingTable = this.ipv6RoutingTable.filter((route) => route !== known);
      if (this.ipv6RoutingTable.every((route) => route.type !== 'default')) this.defaultGateway6 = null;
      return;
    }
    if (known === undefined) {
      if (this.defaultGateway6) return;
      this.setDefaultGateway6(router, 'ra');
    }
    const entry = this.ipv6RoutingTable.find((route) =>
      route.type === 'default' && route.learnedFrom === 'ra' && route.nextHop?.equals(router) === true);
    if (entry === undefined) return;
    entry.expiresAtMs = this.expiryOf(lifetimeSeconds);
    entry.preference = preference;
  }

  private learnRaRoute(
    prefix: IPv6Address, prefixLength: number, nextHop: IPv6Address | null, iface: string,
    lifetimeSeconds: number, preference: number, metric: number,
  ): void {
    const network = prefix.getNetworkPrefix(prefixLength);
    const known = this.ipv6RoutingTable.find((route) =>
      route.type === 'ra' && route.iface === iface && route.prefixLength === prefixLength
      && route.prefix.equals(network) && (route.nextHop?.toString() ?? null) === (nextHop?.toString() ?? null));
    if (lifetimeSeconds === 0) {
      if (known !== undefined) this.ipv6RoutingTable = this.ipv6RoutingTable.filter((route) => route !== known);
      return;
    }
    if (known !== undefined) {
      known.expiresAtMs = this.expiryOf(lifetimeSeconds);
      known.preference = preference;
      return;
    }
    if (nextHop === null && this.ipv6RoutingTable.some((route) =>
      route.iface === iface && route.prefixLength === prefixLength && route.prefix.equals(network))) return;
    this.ipv6RoutingTable.push({
      prefix: network, prefixLength, nextHop, iface, type: 'ra', metric,
      expiresAtMs: this.expiryOf(lifetimeSeconds), preference,
    });
  }

  addIPv6StaticRoute(
    prefix: IPv6Address, prefixLength: number,
    nextHop: IPv6Address | null, iface: string, metric = 0,
  ): void {
    this.ipv6RoutingTable.push({
      prefix: prefix.getNetworkPrefix(prefixLength),
      prefixLength, nextHop, iface, type: 'static', metric,
    });
  }

  removeIPv6StaticRoute(
    prefix: IPv6Address, prefixLength: number, nextHop?: IPv6Address | null,
  ): boolean {
    const wanted = prefix.getNetworkPrefix(prefixLength);
    const before = this.ipv6RoutingTable.length;
    this.ipv6RoutingTable = this.ipv6RoutingTable.filter((route) => {
      if (route.type === 'connected') return true;
      if (route.prefixLength !== prefixLength || !route.prefix.equals(wanted)) return true;
      if (nextHop && !(route.nextHop?.equals(nextHop) ?? false)) return true;
      return false;
    });
    if (prefixLength === 0 && this.ipv6RoutingTable.every(r => r.type !== 'default')) {
      this.defaultGateway6 = null;
    }
    return this.ipv6RoutingTable.length !== before;
  }

  getDefaultGateway6(): IPv6Address | null {
    return this.defaultGateway6;
  }

  protected flushIPv6Routes(ifName: string): void {
    this.ipv6RoutingTable = this.ipv6RoutingTable.filter((route) => route.iface !== ifName);
    if (this.ipv6RoutingTable.every((route) => route.type !== 'default')) this.defaultGateway6 = null;
  }

  setDefaultGateway6(gw: IPv6Address, learnedFrom?: 'ra'): void {
    this.defaultGateway6 = gw;

    // Remove old default and add new
    this.ipv6RoutingTable = this.ipv6RoutingTable.filter(r => r.type !== 'default');

    // Find the interface the gateway is reachable through
    let gwIface = '';
    for (const [, port] of this.ports) {
      if (!port.isIPv6Enabled()) continue;
      // Check if gateway is link-local (must be on same link) or matches a prefix
      if (gw.isLinkLocal()) {
        // Link-local gateway — assume same interface if we have IPv6 enabled
        gwIface = port.getName();
        break;
      }
      for (const entry of port.getIPv6Addresses()) {
        if (entry.address.isInSameSubnet(gw, entry.prefixLength)) {
          gwIface = port.getName();
          break;
        }
      }
      if (gwIface) break;
    }

    this.ipv6RoutingTable.push({
      prefix: new IPv6Address('::'),
      prefixLength: 0,
      nextHop: gw,
      iface: gwIface,
      type: 'default',
      ...(learnedFrom === undefined ? {} : { learnedFrom }),
      metric: learnedFrom === 'ra' ? RA_DEFAULT_ROUTE_METRIC : 0,
    });

    Logger.info(this.id, 'host:ipv6-gateway', `${this.name}: default IPv6 gateway set to ${gw}`);
  }

  // ─── Neighbor Cache (NDP) ──────────────────────────────────────

  getNeighborCache(): Map<string, NeighborCacheEntry> {
    return this.neighborCache.snapshot();
  }

  addStaticNeighbor6(ip: IPv6Address, mac: MACAddress, iface: string): void {
    this.neighborCache.setStatic(ip.toString(), mac, iface);
  }

  removeNeighbor6(ip: IPv6Address): boolean {
    return this.neighborCache.remove(ip.toString());
  }

  clearNeighbors6(iface?: string): void {
    if (iface === undefined) { this.neighborCache.clear(); return; }
    for (const [ip, entry] of this.neighborCache.snapshot()) {
      if (entry.iface === iface) this.neighborCache.remove(ip);
    }
  }

  // ─── IPv6 Packet Handling ──────────────────────────────────────

  private handleIPv6(portName: string, ipv6: IPv6Packet, arrival?: ArrivalMacHeader): void {
    const sourceMac = arrival?.source.toString();
    if (!ipv6 || ipv6.type !== 'ipv6') return;

    this.countReceived6(ipv6);
    const port = this.ports.get(portName);
    if (!port || !port.isIPv6Enabled()) {
      this.protocolCounters.ip6InDiscards++;
      return;
    }

    const headerProblem = ipv6HeaderProblem(ipv6, portName === 'lo');
    if (headerProblem) {
      this.protocolCounters.ip6InHdrErrors++;
      Logger.warn(this.id, `ipv6:${headerProblem}`,
        `${this.name}: IPv6 ${headerProblem} ${ipv6.sourceIP} → ${ipv6.destinationIP}, dropping packet`);
      return;
    }
    if (ipv6.destinationIP.isMulticast()) {
      this.protocolCounters.ip6InMcastPkts++;
      this.protocolCounters.ip6InMcastOctets += ipv6PacketBytes(ipv6);
    }

    // ── PREROUTING: evaluate ip6tables DNAT rules before the local-
    // destination check, symmetrically to handleIPv4's evaluatePreRouting.
    const preNat6 = this.evaluatePreRouting6(portName, ipv6);
    if (preNat6?.action === 'DROP') return;
    if (preNat6 && preNat6.action === 'DNAT' && preNat6.address) {
      try {
        const newDst = new IPv6Address(preNat6.address.split(']:')[0].replace(/^\[/, ''));
        ipv6 = { ...ipv6, destinationIP: newDst };
      } catch { /* keep original */ }
    }

    // Check if packet is for us
    const isForUs = port.hasIPv6Address(ipv6.destinationIP) || this.ownsElsewhere6(ipv6.destinationIP);
    const isMulticast = ipv6.destinationIP.isMulticast();
    const isLoopback = ipv6.destinationIP.isLoopback();

    if (isForUs || isMulticast || isLoopback) {
      const whole = this.reassembleIPv6(portName, ipv6);
      if (whole === null) return;
      ipv6 = whole;
      if (ipv6.nextHeader === IP_PROTO_ICMPV6) {
        const icmpVerdict = this.firewallFilter6(portName, ipv6, 'in', undefined, arrival);
        if (icmpVerdict === 'drop') return;
        if (icmpVerdict === 'reject') {
          this.sendIpv6Reject(portName, ipv6);
          return;
        }
        this.protocolCounters.ip6InDelivers++;
        this.handleICMPv6(portName, ipv6);
        return;
      }
      const isUdpLite = ipv6.nextHeader === IP_PROTO_UDPLITE && this.udpLite !== null;
      const verdict = this.firewallFilter6(portName, ipv6, 'in', undefined, arrival);
      if (verdict === 'drop') return;
      if (verdict === 'reject') {
        this.sendIpv6Reject(portName, ipv6);
        return;
      }
      if (ipv6.nextHeader !== IP_PROTO_UDP && ipv6.nextHeader !== IP_PROTO_TCP && !isUdpLite) {
        this.protocolCounters.ip6InUnknownProtos++;
        this.sendICMPv6Error(portName, ipv6, 'parameter-problem', ICMPV6_PARAMPROB_UNKNOWN_NEXT_HEADER, {
          pointer: IPV6_NEXT_HEADER_OFFSET,
        });
        return;
      }

      this.protocolCounters.ip6InDelivers++;
      if (ipv6.nextHeader === IP_PROTO_UDP) {
        this.deliverUDP6(portName, ipv6, sourceMac);
      } else if (isUdpLite) {
        this.udpLite?.receive6(portName, ipv6, sourceMac);
      } else {
        this.tcpv2.handleIp6(portName, ipv6.sourceIP, ipv6);
      }
      return;
    }
    if (this.ipv6ForwardingEnabled()) {
      this.forwardIPv6(portName, ipv6, arrival);
      return;
    }
    this.protocolCounters.ip6InAddrErrors++;
  }

  protected ipv6ForwardingEnabled(): boolean {
    return false;
  }

  private forwardIPv6(inPort: string, ipv6: IPv6Packet, arrival?: ArrivalMacHeader): void {
    const counters = this.protocolCounters;
    if (ipv6.hopLimit <= 1) {
      counters.ip6InHdrErrors++;
      this.sendICMPv6Error(inPort, ipv6, 'time-exceeded', ICMPV6_EXCEEDED_HOP_LIMIT, {}, this.forwardErrorSource(inPort, ipv6));
      return;
    }
    const route = this.resolveIPv6Route(ipv6.destinationIP);
    if (!route) {
      counters.ip6InNoRoutes++;
      this.sendICMPv6Error(inPort, ipv6, 'destination-unreachable', ICMPV6_UNREACH_NO_ROUTE, {}, this.forwardErrorSource(inPort, ipv6));
      return;
    }
    const outPortName = route.port.getName();
    if (outPortName !== inPort) {
      const source = ipv6.sourceIP;
      if (source.isUnspecified() || source.isMulticast() || source.isLoopback()) {
        counters.ip6InAddrErrors++;
        return;
      }
      if (source.isLinkLocal()) {
        counters.ip6InAddrErrors++;
        this.sendICMPv6Error(inPort, ipv6, 'destination-unreachable', ICMPV6_UNREACH_NOT_NEIGHBOUR, {}, this.forwardErrorSource(inPort, ipv6));
        return;
      }
    }
    const mtu = Math.max(route.port.getIPv6MTU(), MTU.MIN_IPV6);
    if (ipv6PacketBytes(ipv6) > mtu) {
      counters.ip6InTooBigErrors++;
      this.sendICMPv6Error(inPort, ipv6, 'packet-too-big', 0, { mtu }, this.forwardErrorSource(inPort, ipv6));
      return;
    }
    const forwarded: IPv6Packet = { ...ipv6, hopLimit: ipv6.hopLimit - 1 };
    const verdict = this.firewallFilter6(inPort, forwarded, 'forward', outPortName, arrival);
    if (verdict === 'drop') return;
    if (verdict === 'reject') {
      this.sendIpv6Reject(inPort, ipv6);
      return;
    }
    counters.ip6OutForwDatagrams++;
    this.sendIpv6FrameNdpAware(outPortName, this.mangledByFilter(forwarded, route.port), route.nextHopIP);
  }

  private forwardErrorSource(inPort: string, offending: IPv6Packet): IPv6Address | undefined {
    const port = this.ports.get(inPort);
    return port ? selectIpv6SourceAddress(port, offending.sourceIP) ?? undefined : undefined;
  }

  private reassembleIPv6(portName: string, packet: IPv6Packet): IPv6Packet | null {
    if (ipv6FragmentOf(packet) === null) return packet;
    const counters = this.protocolCounters;
    counters.ip6ReasmReqds++;
    const outcome = this.ipv6Reassembler.add(packet, portName);
    switch (outcome.kind) {
      case 'passthrough':
        return outcome.packet;
      case 'atomic':
        counters.ip6ReasmOKs++;
        return outcome.packet;
      case 'refused':
        counters.ip6ReasmFails++;
        return null;
      case 'malformed':
        this.armIpv6ReassemblyTimer(outcome.key, outcome.created);
        counters.ip6InHdrErrors++;
        this.sendICMPv6Error(portName, packet, 'parameter-problem', ICMPV6_PARAMPROB_HEADER_FIELD, {
          pointer: outcome.pointer,
        });
        return null;
      case 'queued':
        this.armIpv6ReassemblyTimer(outcome.key, outcome.created);
        return null;
      case 'duplicate':
        return null;
      case 'discarded':
        this.disarmIpv6ReassemblyTimer(outcome.key);
        counters.ip6ReasmFails++;
        return null;
      case 'complete':
        this.disarmIpv6ReassemblyTimer(outcome.key);
        counters.ip6ReasmOKs++;
        return outcome.packet;
    }
  }

  private armIpv6ReassemblyTimer(key: string, created: boolean): void {
    if (!created) return;
    this.ipv6ReassemblyTimers.set(
      key, this.hostTimers.setTimeout(() => this.expireIpv6Reassembly(key), this.ipv6FragmentTimeoutMs));
  }

  private disarmIpv6ReassemblyTimer(key: string): void {
    const timer = this.ipv6ReassemblyTimers.get(key);
    if (timer === undefined) return;
    this.hostTimers.clear(timer);
    this.ipv6ReassemblyTimers.delete(key);
  }

  private expireIpv6Reassembly(key: string): void {
    this.ipv6ReassemblyTimers.delete(key);
    const expired = this.ipv6Reassembler.expire(key);
    if (expired === null) return;
    this.protocolCounters.ip6ReasmFails++;
    this.protocolCounters.ip6ReasmTimeout++;
    if (expired.first !== null) {
      this.sendICMPv6Error(expired.ingress, expired.first, 'time-exceeded', ICMPV6_EXCEEDED_REASSEMBLY);
    }
  }

  private discardIpv6Reassembly(): void {
    for (const timer of this.ipv6ReassemblyTimers.values()) this.hostTimers.clear(timer);
    this.ipv6ReassemblyTimers.clear();
    this.ipv6Reassembler.clear();
  }

  // ─── ICMPv6 Handling (RFC 4443, RFC 4861) ──────────────────────

  private handleICMPv6(portName: string, ipv6: IPv6Packet): void {
    const icmpv6 = ipv6.payload as ICMPv6Packet;
    if (!icmpv6 || icmpv6.type !== 'icmpv6') return;
    countIcmp6In(this.protocolCounters, icmpv6TypeNumber(icmpv6.icmpType));

    switch (icmpv6.icmpType) {
      case 'echo-request':
        this.handleICMPv6EchoRequest(portName, ipv6, icmpv6);
        break;
      case 'echo-reply':
        this.handleICMPv6EchoReply(ipv6, icmpv6);
        break;
      case 'neighbor-solicitation':
        this.handleNeighborSolicitation(portName, ipv6, icmpv6);
        break;
      case 'neighbor-advertisement':
        this.handleNeighborAdvertisement(portName, ipv6, icmpv6);
        break;
      case 'router-advertisement':
        this.handleRouterAdvertisement(portName, ipv6, icmpv6);
        this.notifyRouterDiscovery(portName, ipv6, icmpv6);
        break;
      case 'router-solicitation':
        if (this.ipv6ForwardingEnabled()) {
          this.learnSolicitingNeighbour(portName, ipv6, icmpv6);
          this.notifyRouterDiscovery(portName, ipv6, icmpv6);
        }
        break;
      case 'time-exceeded':
      case 'destination-unreachable':
      case 'packet-too-big':
      case 'parameter-problem':
        this.handleICMPv6Error(ipv6, icmpv6);
        break;
    }
  }

  private echoReply6(request: IPv6Packet, echo: ICMPv6Packet, source: IPv6Address): IPv6Packet {
    const dataSize = echo.dataSize ?? ECHO_DATA_BYTES;
    return createIPv6Packet(
      source,
      request.sourceIP,
      IP_PROTO_ICMPV6,
      this.hopLimitTowards(request.sourceIP),
      createICMPv6EchoReply(echo.id || 0, echo.sequence || 0, dataSize, echo.data),
      ICMP_ECHO_HEADER_BYTES + dataSize,
      { trafficClass: this.echoReplyTrafficClass(request) },
    );
  }

  private handleICMPv6EchoRequest(portName: string, ipv6: IPv6Packet, icmpv6: ICMPv6Packet): void {
    if (portName === 'lo') {
      const reply = this.echoReply6(ipv6, icmpv6, ipv6.destinationIP);
      if (this.loopLocal(reply).delivery === 'delivered') this.handleICMPv6('lo', reply);
      return;
    }
    const port = this.ports.get(portName);
    if (!port) return;

    // RFC 4443 §4.2: the source of an Echo Reply to a unicast request MUST
    // be the destination the request was addressed to.
    let srcIP: IPv6Address | null =
      port.hasIPv6Address(ipv6.destinationIP) || this.ownsElsewhere6(ipv6.destinationIP) ? ipv6.destinationIP : null;
    if (!srcIP) {
      srcIP = ipv6.destinationIP.isLinkLocal()
        ? port.getLinkLocalIPv6()
        : (port.getGlobalIPv6() || port.getLinkLocalIPv6());
    }
    if (!srcIP) return;

    const replyPkt = this.echoReply6(ipv6, icmpv6, srcIP);

    // Route the reply
    const route = this.resolveIPv6Route(ipv6.sourceIP);
    if (!route) return;
    if (this.firewallFilter6(route.port.getName(), replyPkt, 'out') !== 'accept') return;

    const send = (mac: MACAddress): void => {
      this.sendFrame(route.port.getName(), {
        srcMAC: route.port.getMAC(),
        dstMAC: mac,
        etherType: ETHERTYPE_IPV6,
        payload: replyPkt,
      });
    };

    const cached = this.neighborCache.markUsed(route.nextHopIP.toString());
    if (cached) {
      send(cached.mac);
    } else {
      // No neighbor entry — resolve it instead of silently dropping the
      // reply (RFC 4861 §7.2.2: queue the packet pending resolution).
      this.resolveNDP(route.port.getName(), route.nextHopIP)
        .then(send)
        .catch(() => { /* resolution failed: drop, as a real stack would */ });
    }
  }

  private handleICMPv6EchoReply(ipv6: IPv6Packet, icmpv6: ICMPv6Packet): void {
    this.neighborCache.confirmReachability(ipv6.sourceIP.toString());
    // Phase 5.7: settle the awaiting `sendPing6` via the bus. The awaiter
    // computes its own rtt; rttMs=0 is a sentinel here so capture actors
    // can still record the reply.
    this.emitIcmpEchoReply({
      fromIp: ipv6.sourceIP.toString(),
      toIp: ipv6.destinationIP.toString(),
      id: icmpv6.id ?? 0,
      seq: icmpv6.sequence ?? 0,
      ttl: ipv6.hopLimit,
      rttMs: 0,
    });
  }

  private handleICMPv6Error(ipv6: IPv6Packet, icmpv6: ICMPv6Packet): void {
    const packetTooBig = icmpv6.icmpType === 'packet-too-big';
    const reason = icmpv6.icmpType === 'time-exceeded'
      ? `Hop limit exceeded (from ${ipv6.sourceIP})`
      : packetTooBig
        ? `Packet too big (from ${ipv6.sourceIP}) mtu ${icmpv6.mtu ?? 0}`
        : icmpv6.icmpType === 'parameter-problem'
          ? `Parameter problem (from ${ipv6.sourceIP}) pointer ${icmpv6.pointer ?? 0}`
          : `Destination unreachable (from ${ipv6.sourceIP})`;

    this.publishIcmpv6Unreachable(ipv6, icmpv6);
    this.reportUdpSocketError6(icmpv6);
    const invoking = icmpv6.invokingPacket;
    if (packetTooBig && icmpv6.mtu !== undefined && invoking && this.isLocalAddress6(invoking.sourceIP)) {
      this.recordPathMtu6(invoking.destinationIP, icmpv6.mtu);
    }
    deliverIcmpv6ErrorToTcp(this.tcpv2, ipv6, icmpv6);

    const report = icmp6ReportOf(icmpv6, ipv6.sourceIP.toString()) ?? undefined;
    const echo = invoking?.payload as ICMPv6Packet | undefined;
    if (invoking && echo?.type === 'icmpv6' && echo.icmpType === 'echo-request') {
      this.emitIcmpEchoFailed({
        fromIp: ipv6.sourceIP.toString(),
        toIp: invoking.destinationIP.toString(),
        id: echo.id ?? 0,
        seq: echo.sequence ?? 0,
        reason,
        icmp6: report,
      });
      return;
    }
    if (packetTooBig || invoking !== undefined) return;

    this.emitIcmpEchoFailed({
      fromIp: ipv6.sourceIP.toString(),
      toIp: '',
      id: -1,
      seq: -1,
      reason,
      icmp6: report,
    });
  }

  // ─── NDP: Neighbor Solicitation (RFC 4861 §7.2.3) ───────────────

  private handleNeighborSolicitation(portName: string, ipv6: IPv6Packet, icmpv6: ICMPv6Packet): void {
    const ns = icmpv6.ndp as NDPNeighborSolicitation;
    if (!ns || ns.ndpType !== 'neighbor-solicitation') return;

    const port = this.ports.get(portName);
    if (!port) return;

    // Check if the target address is ours
    if (!port.hasIPv6Address(ns.targetAddress)) return;

    // Learn the source's link-layer address if provided
    const srcLLOpt = ns.options.find(o => o.optionType === 'source-link-layer');
    if (srcLLOpt && srcLLOpt.optionType === 'source-link-layer' && !ipv6.sourceIP.isUnspecified()) {
      this.neighborCache.learnFromSource(
        ipv6.sourceIP.toString(), srcLLOpt.address, portName, false);
    }

    // Send Neighbor Advertisement
    const na = createNeighborAdvertisement(ns.targetAddress, port.getMAC(), {
      router: false, // EndHosts are not routers
      solicited: true,
      override: true,
    });

    // Determine response destination and source
    let dstIP: IPv6Address;
    let dstMAC: MACAddress;

    if (ipv6.sourceIP.isUnspecified()) {
      // DAD probe — respond to all-nodes multicast
      dstIP = IPV6_ALL_NODES_MULTICAST;
      dstMAC = dstIP.toMulticastMAC();
    } else {
      // Normal NS — respond to source
      dstIP = ipv6.sourceIP;
      const cached = this.neighborCache.get(ipv6.sourceIP.toString());
      dstMAC = cached?.mac || (srcLLOpt as { address: MACAddress })?.address;
      if (!dstMAC) return; // Can't respond without knowing MAC
    }

    const naPkt = createIPv6Packet(
      ns.targetAddress,
      dstIP,
      IP_PROTO_ICMPV6,
      255, // NDP hop limit must be 255
      na,
      24, // NA size: 8 ICMPv6 + 16 target + option
    );

    if (!this.sendNeighbourDiscovery(portName, naPkt, dstMAC)) return;

    Logger.debug(this.id, 'ndp:na-sent',
      `${this.name}: NA for ${ns.targetAddress} sent to ${dstIP}`);
  }

  // ─── NDP: Neighbor Advertisement (RFC 4861 §7.2.5) ──────────────

  private handleNeighborAdvertisement(portName: string, ipv6: IPv6Packet, icmpv6: ICMPv6Packet): void {
    const na = icmpv6.ndp as NDPNeighborAdvertisement;
    if (!na || na.ndpType !== 'neighbor-advertisement') return;

    // Extract target link-layer address from options
    const tgtLLOpt = na.options.find(o => o.optionType === 'target-link-layer');
    if (!tgtLLOpt || tgtLLOpt.optionType !== 'target-link-layer') return;

    const mac = tgtLLOpt.address;
    const key = na.targetAddress.toString();

    this.neighborCache.learnFromAdvertisement(key, mac, portName, {
      solicited: na.solicitedFlag,
      isRouter: na.routerFlag,
      override: na.overrideFlag,
    });

    Logger.debug(this.id, 'ndp:na-received',
      `${this.name}: learned ${na.targetAddress} -> ${mac}`);

    this.flushNdpQueue(key, mac);
  }

  // ─── NDP: Router Advertisement (RFC 4861 §6.3.4) ────────────────

  protected routerAdvertisementAcceptance(_portName: string): RouterAdvertisementAcceptance {
    return ACCEPT_EVERY_ROUTER_ADVERTISEMENT;
  }

  private applyAdvertisedMtu(port: Port, ra: NDPRouterAdvertisement): void {
    const option = ra.options.find((o): o is NDPOptionMTU => o.optionType === 'mtu');
    if (option === undefined || option.mtu < MTU.MIN_IPV6 || option.mtu > port.getMTU()) return;
    port.setIPv6MTU(option.mtu);
  }

  private validRoutePreference(value: number | undefined): number {
    return value === -1 || value === 1 ? value : 0;
  }

  private handleRouterAdvertisement(portName: string, ipv6: IPv6Packet, icmpv6: ICMPv6Packet): void {
    const ra = icmpv6.ndp as NDPRouterAdvertisement;
    if (!ra || ra.ndpType !== 'router-advertisement') return;

    const port = this.ports.get(portName);
    if (!port) return;
    const acceptance = this.routerAdvertisementAcceptance(portName);

    // Learn router's link-layer address
    const srcLLOpt = ra.options.find(o => o.optionType === 'source-link-layer');
    if (srcLLOpt && srcLLOpt.optionType === 'source-link-layer') {
      this.neighborCache.learnFromSource(
        ipv6.sourceIP.toString(), srcLLOpt.address, portName, true);
    }

    // The zone index never travels: it is not part of the 128 bits
    // and means nothing to a peer. A real receiver records the
    // interface it heard the advertisement on.
    const router = new IPv6Address(ipv6.sourceIP.getHextets(), portName);
    const advertisedPreference = acceptance.routerPreference ? this.validRoutePreference(ra.routerPreference) : 0;
    if (acceptance.accepted && acceptance.defaultRouter) {
      this.learnDefaultRouter(router, ra.routerLifetime, advertisedPreference);
    }
    if (acceptance.accepted) this.adoptAdvertisedLinkParameters(portName, ra);
    if (acceptance.accepted && acceptance.linkMtu) this.applyAdvertisedMtu(port, ra);
    for (const opt of acceptance.accepted && acceptance.routeInformation !== null ? ra.options : []) {
      if (opt.optionType !== 'route-info') continue;
      const { minPrefixLength, maxPrefixLength } = acceptance.routeInformation!;
      if (opt.prefixLength > maxPrefixLength || opt.prefixLength < minPrefixLength) continue;
      const preference = acceptance.routerPreference ? this.validRoutePreference(opt.preference) : 0;
      if (opt.prefixLength === 0) {
        if (acceptance.defaultRouter) this.learnDefaultRouter(router, opt.lifetime, preference);
      } else {
        this.learnRaRoute(opt.prefix, opt.prefixLength, router, portName, opt.lifetime, preference, RA_DEFAULT_ROUTE_METRIC);
      }
    }

    // Process prefix information for SLAAC
    for (const opt of acceptance.accepted && acceptance.prefixInformation ? ra.options : []) {
      if (opt.optionType === 'prefix-info') {
        const prefixOpt = opt as NDPOptionPrefixInfo;

        if (prefixOpt.onLink && !prefixOpt.prefix.isLinkLocal()) {
          this.learnRaRoute(prefixOpt.prefix, prefixOpt.prefixLength, null, portName,
            prefixOpt.validLifetime, 0, RA_PREFIX_ROUTE_METRIC);
        }

        // Only process if Autonomous flag is set
        if (prefixOpt.autonomous && prefixOpt.prefixLength === 64) {
          // Generate address via SLAAC
          const slackAddr = acceptance.autoconfigure
            ? port.addSLAACAddress(prefixOpt.prefix, prefixOpt.prefixLength, {
              valid: prefixOpt.validLifetime, preferred: prefixOpt.preferredLifetime,
            })
            : prefixOpt.prefix;

          if (acceptance.autoconfigure) {
            Logger.info(this.id, 'slaac',
              `${this.name}: SLAAC configured ${slackAddr}/${prefixOpt.prefixLength}`);
          }
        }
      }
    }

    // RFC 4861 §4.2 / RFC 8415 §5: the M flag tells the host to fetch an
    // address by DHCPv6. The prefix's A flag stays independent
    // (RFC 4862 §5.5.3), so both addresses may legitimately coexist.
    if (!acceptance.accepted) return;
    if (ra.managedFlag) this.requestDhcpv6LeaseIfNeeded(portName);
    // The O flag alone (RFC 4861 §4.2): no address wanted, only the
    // other configuration. Under M the full lease already carries it.
    else if (ra.otherConfigFlag) this.requestDhcpv6InfoIfNeeded(portName);
  }

  // ─── NDP Resolution (IPv6 equivalent of ARP) ────────────────────

  /**
   * Resolve an IPv6 address to a MAC address via NDP.
   * Returns cached result if available, otherwise sends NS and waits.
   */
  /**
   * Une sollicitation de voisin, emise et rien de plus. `resolveNDP` la
   * repete en attendant la reponse ; `sendIpv6FrameNdpAware` l'emet une
   * fois et met son paquet en file, comme le fait le chemin ARP.
   */
  protected sendNeighborSolicitation(portName: string, targetIP: IPv6Address): boolean {
    const port = this.ports.get(portName);
    if (!port || !port.isIPv6Enabled()) return false;
    const srcIP = targetIP.isLinkLocal()
      ? port.getLinkLocalIPv6()
      : (port.getGlobalIPv6() || port.getLinkLocalIPv6());
    if (!srcIP) return false;

    const ns = createNeighborSolicitation(targetIP, port.getMAC());
    const nsPkt = createIPv6Packet(
      srcIP, targetIP.toSolicitedNodeMulticast(), IP_PROTO_ICMPV6, 255, ns, 24);
    return this.sendNeighbourDiscovery(portName, nsPkt, targetIP.toSolicitedNodeMulticast().toMulticastMAC());
  }

  private sendNeighbourDiscovery(portName: string, packet: IPv6Packet, dstMAC: MACAddress): boolean {
    const port = this.ports.get(portName);
    if (!port) return false;
    const verdict = this.firewallFilter6(portName, packet, 'out');
    if (verdict === 'reject') this.rejectOutgoing(packet);
    if (verdict !== 'accept') return false;
    this.sendFrame(portName, { srcMAC: port.getMAC(), dstMAC, etherType: ETHERTYPE_IPV6, payload: packet });
    return true;
  }

  protected async resolveNDP(portName: string, targetIP: IPv6Address, timeoutMs: number = 2000): Promise<MACAddress> {
    const cached = this.neighborCache.markUsed(targetIP.toString());
    if (cached && cached.state !== 'incomplete') return cached.mac;

    const port = this.ports.get(portName);
    if (!port || !port.isIPv6Enabled()) throw new Error('IPv6 not enabled');

    // RFC 4861 §7.2.2: the NS source SHOULD be the address the pending
    // traffic uses, so the target's cache maps THAT address to our MAC
    // (a link-local-only NS would leave the peer unable to reply to our
    // global address without a resolution round of its own).
    const srcIP = targetIP.isLinkLocal()
      ? port.getLinkLocalIPv6()
      : (port.getGlobalIPv6() || port.getLinkLocalIPv6());
    if (!srcIP) throw new Error('No IPv6 source address');

    const targetIpStr = targetIP.toString();
    const attempts = Math.min(
      NDP_MAX_MULTICAST_SOLICIT,
      Math.max(1, Math.round(timeoutMs / this.neighborParameters(portName).retransTimerMs)),
    );
    const perAttemptMs = Math.max(1, Math.floor(timeoutMs / attempts));

    for (let attempt = 1; attempt <= attempts; attempt++) {
      const waitPromise = waitForEvent(
        this.getBus(),
        'host.ndp.entry-learned',
        (p) => p.deviceId === this.id && p.ip === targetIpStr,
        { timeoutMs: perAttemptMs, scheduler: this.getScheduler() },
      );

      this.sendNeighborSolicitation(portName, targetIP);

      Logger.debug(this.id, 'ndp:ns-sent',
        `${this.name}: NS for ${targetIP} sent (attempt ${attempt}/${attempts})`);

      try {
        const learned = await waitPromise;
        return new MACAddress(learned.mac);
      } catch (err) {
        if (!(err instanceof WaitForEventTimeoutError)) throw err;
      }
    }
    throw new Error('NDP timeout');
  }

  private sendUnicastNeighborSolicit(ip: string, entry: NeighborCacheEntry): void {
    const port = this.ports.get(entry.iface);
    if (!port || !port.isIPv6Enabled()) return;
    const targetIP = new IPv6Address(ip);
    const srcIP = targetIP.isLinkLocal()
      ? port.getLinkLocalIPv6()
      : (port.getGlobalIPv6() || port.getLinkLocalIPv6());
    if (!srcIP) return;

    const ns = createNeighborSolicitation(targetIP, port.getMAC());
    const nsPkt = createIPv6Packet(srcIP, targetIP, IP_PROTO_ICMPV6, 255, ns, 24);
    this.sendNeighbourDiscovery(entry.iface, nsPkt, entry.mac);
  }

  // ─── IPv6 Route Resolution (LPM) ────────────────────────────────

  protected resolveIPv6Route(targetIP: IPv6Address, iface?: string): { port: Port; nextHopIP: IPv6Address } | null {
    let bestRoute: HostIPv6RouteEntry | null = null;
    let bestPrefix = -1;

    this.purgeExpiredIPv6Routes();
    for (const route of this.ipv6RoutingTable) {
      if (iface !== undefined && route.iface !== iface) continue;
      if (targetIP.isInSameSubnet(route.prefix, route.prefixLength)) {
        if (route.prefixLength > bestPrefix ||
            (route.prefixLength === bestPrefix && bestRoute && route.metric < bestRoute.metric)) {
          bestPrefix = route.prefixLength;
          bestRoute = route;
        }
      }
    }

    if (!bestRoute) return null;

    const port = this.ports.get(bestRoute.iface);
    if (!port) return null;

    // For connected routes (nextHop is null), use destination directly if on-link,
    // or use link-local address for NDP resolution
    const nextHopIP = bestRoute.nextHop || targetIP;

    return { port, nextHopIP };
  }

  // ─── Send IPv6 Ping ────────────────────────────────────────────

  protected async sendPing6(
    portName: string,
    targetIP: IPv6Address,
    neighbour: () => Promise<MACAddress | null>,
    seq: number = 1,
    timeoutMs: number = 2000,
    opts?: Echo6Options,
  ): Promise<PingResult> {
    const port = this.ports.get(portName);
    if (!port || !port.isIPv6Enabled()) throw new Error('IPv6 not enabled');

    const srcIP = opts?.sourceIp ?? selectIpv6SourceAddress(port, targetIP);

    if (!srcIP) throw new Error('No IPv6 address');

    if (!this.isInterfaceOperationallyUp(portName, port)) {
      throw new Error(`Destination unreachable from ${srcIP}`);
    }

    const request = this.echoRequest6(srcIP, targetIP, seq, opts);
    const ipPkt = request.packet;
    const targetIpStr = targetIP.toString();
    const sentAt = PathClock.now();

    const outcome = this.armEchoWait({ id: request.id, seq, target: targetIpStr, anySource: false }, timeoutMs);

    this.emitIcmpEchoSent({
      fromIp: srcIP.toString(), toIp: targetIpStr, id: request.id, seq, ttl: ipPkt.hopLimit, size: ipPkt.payloadLength,
    });

    const verdict = this.firewallFilter6(portName, ipPkt, 'out');
    if (verdict === 'drop') throw new SendRefusedError('EPERM');
    if (verdict === 'reject') {
      this.rejectOutgoing(ipPkt);
    } else {
      const targetMAC = await neighbour();
      if (targetMAC === null) {
        throw new IcmpErrorReply(
          `Destination unreachable (from ${srcIP})`,
          { from: srcIP.toString(), type: 'destination-unreachable', code: ICMPV6_UNREACH_ADDRESS },
        );
      }
      this.sendFrame(portName, {
        srcMAC: port.getMAC(), dstMAC: targetMAC,
        etherType: ETHERTYPE_IPV6, payload: ipPkt,
      });
    }

    return this.settleEcho(outcome, {
      id: request.id, seq, target: targetIpStr, sentAt, timeoutMs, bytes: ipPkt.payloadLength,
      sendError: verdict === 'reject' ? 'EPERM' : undefined,
    });
  }

  private neighbourWhenNeeded(portName: string, nextHop: IPv6Address, timeoutMs: number): () => Promise<MACAddress | null> {
    let resolution: Promise<MACAddress | null> | undefined;
    return () => resolution ??= this.resolveNDP(portName, nextHop, timeoutMs).catch(() => null);
  }

  private echoRefusal6(port: Port, target: IPv6Address, opts?: Echo6Options): LocalSocketError | null {
    return ipv6SendRefusal(
      ICMP_ECHO_HEADER_BYTES + (opts?.dataSize ?? ECHO_DATA_BYTES), this.pathMtuTo(target, port.getIPv6MTU()), opts?.neverFragment === true,
    );
  }

  private echoRequest6(
    source: IPv6Address, target: IPv6Address, seq: number, opts?: Echo6Options,
  ): { id: number; packet: IPv6Packet } {
    const id = opts?.ident ?? this.allocateEchoIdent();
    const dataSize = opts?.dataSize ?? ECHO_DATA_BYTES;
    const packet = createIPv6Packet(
      source, target, IP_PROTO_ICMPV6, opts?.hopLimit ?? this.hopLimitTowards(target),
      createICMPv6EchoRequest(id, seq, dataSize, this.echoPayload(dataSize, opts?.pattern)), ICMP_ECHO_HEADER_BYTES + dataSize,
      { trafficClass: opts?.trafficClass, flowLabel: opts?.flowLabel },
    );
    return { id, packet };
  }

  private async sendLocalPing6(target: IPv6Address, seq: number, timeoutMs: number, opts?: Echo6Options): Promise<PingResult> {
    const refusal = ipv6SendRefusal(
      ICMP_ECHO_HEADER_BYTES + (opts?.dataSize ?? ECHO_DATA_BYTES), this.loopbackMtu(), opts?.neverFragment === true,
    );
    if (refusal !== null) throw new LocalSendError(refusal);

    const request = this.echoRequest6(target, target, seq, opts);
    const packet = request.packet;
    const targetText = target.toString();
    const sentAt = PathClock.now();
    const outcome = this.armEchoWait({ id: request.id, seq, target: targetText, anySource: false }, timeoutMs);
    this.emitIcmpEchoSent({
      fromIp: targetText, toIp: targetText, id: request.id, seq, ttl: packet.hopLimit, size: packet.payloadLength,
    });

    const { delivery } = this.loopLocal(packet);
    if (delivery === 'send-dropped') throw new SendRefusedError('EPERM');
    if (delivery === 'delivered') this.handleICMPv6('lo', packet);

    return this.settleEcho(outcome, {
      id: request.id, seq, target: targetText, sentAt, timeoutMs, bytes: packet.payloadLength,
      sendError: delivery === 'send-rejected' ? 'EPERM' : undefined, minimumRttMs: LOOPBACK_ECHO_RTT_MS,
    });
  }

  // ─── High-level Ping6 (used by terminal commands) ───────────────

  private failedProbe(seq: number, err: unknown): PingResult {
    const report = err instanceof IcmpErrorReply ? err.report : undefined;
    const localError = err instanceof LocalSendError ? err.failure : undefined;
    const sendError = err instanceof SendRefusedError ? err.errno : err instanceof IcmpErrorReply ? err.sendError : undefined;
    return {
      success: false,
      rttMs: 0,
      ttl: 0,
      seq,
      bytes: 0,
      fromIP: err instanceof NeighbourUnreachableError ? err.source.toString() : report?.from ?? '',
      error: typeof err === 'string' ? err : (err instanceof Error ? err.message : String(err)),
      ...(report === undefined ? {} : { icmp6: report }),
      ...(localError === undefined ? {} : { localError }),
      ...(sendError === undefined ? {} : { sendError }),
    };
  }

  protected async executePing6Sequence(
    targetIP: IPv6Address,
    count: number = 4,
    timeoutMs: number = 2000,
    opts?: Echo6Options,
  ): Promise<PingResult[]> {
    const firstSeq = opts?.firstSeq ?? 1;
    if (this.isLocalAddress6(targetIP)) {
      return this.pingEach(count, firstSeq, opts?.pauseAfterErrorReplyMs, (seq) => this.sendLocalPing6(targetIP, seq, timeoutMs, opts));
    }

    const route = this.resolveIPv6Route(targetIP);
    if (!route) {
      return [];
    }

    const portName = route.port.getName();

    const refusal = this.echoRefusal6(route.port, targetIP, opts);
    if (refusal !== null) {
      return this.pingEach(count, firstSeq, opts?.pauseAfterErrorReplyMs, async () => { throw new LocalSendError(refusal); });
    }

    const neighbour = this.neighbourWhenNeeded(portName, route.nextHopIP, timeoutMs);
    return this.pingEach(
      count, firstSeq, opts?.pauseAfterErrorReplyMs, (seq) => this.sendPing6(portName, targetIP, neighbour, seq, timeoutMs, opts),
    );
  }

  // ─── Router Solicitation ────────────────────────────────────────

  /**
   * Send Router Solicitation to discover routers and obtain prefix info.
   * Public: used directly by `ipconfig /renew6` (Windows) and the
   * Linux equivalent — a SLAAC-only network has no DHCPv6 lease to
   * renew, so a real renew there re-solicits the on-link router(s).
   */
  private learnSolicitingNeighbour(portName: string, ipv6: IPv6Packet, icmpv6: ICMPv6Packet): void {
    const solicitation = icmpv6.ndp;
    if (solicitation?.ndpType !== 'router-solicitation' || ipv6.sourceIP.isUnspecified()) return;
    const link = solicitation.options.find((option) => option.optionType === 'source-link-layer');
    if (link?.optionType === 'source-link-layer') this.neighborCache.learnFromSource(ipv6.sourceIP.toString(), link.address, portName, false);
  }

  private readonly routerDiscoveryListeners = new Set<(event: RouterDiscoveryEvent) => void>();

  onRouterDiscovery(listener: (event: RouterDiscoveryEvent) => void): () => void {
    this.routerDiscoveryListeners.add(listener);
    return () => { this.routerDiscoveryListeners.delete(listener); };
  }

  private notifyRouterDiscovery(portName: string, packet: IPv6Packet, message: ICMPv6Packet): void {
    for (const listener of [...this.routerDiscoveryListeners]) listener({ portName, packet, message });
  }

  sendIcmpv6Message(
    portName: string, source: IPv6Address, destination: IPv6Address, message: ICMPv6Packet, payloadBytes: number,
  ): boolean {
    const port = this.ports.get(portName);
    if (!port || !port.isIPv6Enabled()) return false;
    const packet = createIPv6Packet(source, destination, IP_PROTO_ICMPV6, 255, message, payloadBytes);
    if (destination.isMulticast()) return this.sendNeighbourDiscovery(portName, packet, destination.toMulticastMAC());
    const neighbour = this.neighborCache.get(destination.toString());
    if (neighbour) return this.sendNeighbourDiscovery(portName, packet, neighbour.mac);
    this.sendIpv6FrameNdpAware(portName, packet, destination);
    return true;
  }

  scheduleCancellableTimer(callback: () => void, delayMs: number): () => void {
    const token = this.hostTimers.setTimeout(callback, delayMs);
    return () => this.hostTimers.clear(token);
  }

  simulatedNowMs(): number { return this.getScheduler().now(); }

  sendRouterSolicitation(portName: string): void {
    const port = this.ports.get(portName);
    if (!port || !port.isIPv6Enabled()) return;

    const srcIP = port.getLinkLocalIPv6();
    if (!srcIP) return;

    const rs = createRouterSolicitation(port.getMAC());
    const rsPkt = createIPv6Packet(
      srcIP,
      IPV6_ALL_ROUTERS_MULTICAST,
      IP_PROTO_ICMPV6,
      255,
      rs,
      16,
    );

    if (!this.sendNeighbourDiscovery(portName, rsPkt, IPV6_ALL_ROUTERS_MULTICAST.toMulticastMAC())) return;

    Logger.debug(this.id, 'ndp:rs-sent',
      `${this.name}: Router Solicitation sent on ${portName}`);
  }
}

registerDeviceFamily('EndHost', EndHost);
