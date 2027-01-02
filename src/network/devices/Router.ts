/**
 * Router - Layer 3 Forwarding Engine (RFC 791, RFC 1812, RFC 2453)
 *
 * Architecture: Control Plane / Data Plane / Management Plane
 *
 * Data Plane (Forwarding Engine — "Packet Walk"):
 *   Phase A: Ingress & L2 Validation
 *     - L2 Filter: Accept only frames for our MAC or broadcast
 *     - EtherType Check: Dispatch ARP (0x0806) or IPv4 (0x0800)
 *   Phase B: L3 Header Sanity Check (RFC 1812 §5.2.2)
 *     - Checksum verification (one's complement)
 *     - Version == 4
 *     - IHL >= 5
 *     - TotalLength consistency
 *   Phase C: Forwarding Decision (LPM)
 *     - If for us → Control Plane (ICMP echo-reply, UDP/RIP)
 *     - Else → FIB lookup (Longest Prefix Match)
 *   Phase D: Header Mutation & Exception Handling
 *     - TTL decrement → ICMP Time Exceeded if TTL=0
 *     - Checksum recalculation
 *   Phase E: Egress & L2 Rewrite
 *     - MTU check → ICMP Fragmentation Needed if DF=1
 *     - ARP resolution for next-hop MAC
 *     - Re-encapsulate: SrcMAC=egress interface, DstMAC=next-hop
 *
 * Control Plane:
 *   - RIB (Routing Information Base) with connected/static/default/rip routes
 *   - ARP cache with interface tracking
 *   - ICMP error generation (Time Exceeded, Dest Unreachable, Frag Needed)
 *   - RIPv2 engine (RFC 2453): periodic updates, split horizon, route aging
 *
 * Management Plane:
 *   - Vendor-abstracted CLI (Cisco IOS / Huawei VRP)
 *   - Running-config state
 *   - SNMP-ready performance counters
 */

import type { ReverseRoute } from '../ipsec/ReverseRoute';
import type { SecretVault } from '../core/secrets/SecretVault';
import { ADMINISTRATIVE_DISTANCE } from '../core/constants';
import { lowestMetric, type ExternalSummaryRules } from '../ospf/ExternalSummary';
import { CONTROL_PLANE, ServicePolicyPolicer } from '@/network/qos/ServicePolicyPolicer';
import { registerDeviceFamily } from './deviceFamilies';
import { espInUdp } from '../ipsec/EspInUdp';
import { ikePayloadLength, ikePortFor } from '../ipsec/exchange/IkeWire';
import { yieldWhenSliceIsSpent } from '@/events/CooperativeYield';
import type { IkeRsaProvider } from '../ipsec/IPSecTypes';
import type { ZoneFirewallPort } from './router/security/ZoneFirewall';
import type { CbacPort } from './router/security/CbacFirewall';
import type { TcpInterceptPort } from './router/security/TcpIntercept';
import { tcpFlagBits, type TcpSegment } from '../tcp/types';
import { primaryShellKindFor } from '@/shell/shellKind';
import { makeVlanTag } from '../layers/link/vlan/VlanTag';
import { AdditionalRsaHostKey } from '../protocols/ssh/server/SshdRsaHostKey';
import { DeviceHostKey, type DeviceHostKeySpec } from '../protocols/ssh/server/DeviceHostKey';
import { millisecondsSinceUtcMidnight, simulationNowMs } from '@/network/core/SystemClock';

import { PathClock } from '../core/time/PathClock';
import { SSH_SERVER_IDENTIFICATION } from '@/network/protocols/ssh/serverIdentification';
import { relayDhcpReply, relayDhcpRequest, type DhcpRelayHost } from '../dhcp/DhcpRelay';
import { Equipment } from '../equipment/Equipment';
import {
  echoDataBytesForDatagram, CISCO_ECHO_DATAGRAM_BYTES,
} from '../icmp/IcmpEcho';
import type { ParsedPing } from './shells/cisco/ciscoPing';
import type { TaggedEthernetFrame } from './Switch';
import type { CredentialAuthenticator } from '../equipment/HostCapabilities';
import { deviceClockSource, SEVERITY_NAMES } from './inspection/config/LoggingConfig';
import type { IEventBus } from '@/events/EventBus';
import { VtyLineConfigStore } from './router/vty/VtyLineConfigStore';
import type { VtyLineConfig } from './router/vty/VtyLineConfig';
import { lineIdleTimeoutMs, vtyLoginModeOf } from './router/vty/VtyLineConfig';
import { VtyIncomingPolicy, type VtyAdmissionVerdict, type VtyTransportKind } from './router/vty/VtyIncomingPolicy';
import { AaaAuthenticator } from './router/aaa/AaaAuthenticator';
import { isInteractionPlanner } from '@/shell/interaction/CommandInteraction';
import type { PlanPendingInput } from '@/shell/interaction/InteractionPlanRunner';
import { VtyInteraction } from '@/shell/interaction/VtyInteraction';
import {
  hasHeadlessAnswers, opensOutboundSession, runInteractionPlanHeadless, type HeadlessAnswers,
} from '@/shell/interaction/HeadlessInteraction';
import { RouterHostsTable } from './router/dns/RouterHostsTable';
import { RouterSshKnownHosts } from './router/ssh/RouterSshKnownHosts';
import { CommandAliasTable } from './router/cli/CommandAliasTable';
import { IpPrefixListStore } from './router/policy/IpPrefixList';
import { RoutePolicyStore } from './router/policy/RoutePolicy';
import { Nat64Translator, type Nat64Config } from '../nat/nat64/Nat64Translator';
import { NAT_ROUTE_MAP_PREFIX, natRouteMapPermits } from './router/nat/NatRouteMap';
import { TrafficPolicyStore } from './router/policy/TrafficPolicy';
import { NqaService } from '../nqa/NqaService';
import { ControlPlaneUdpEndpoint } from './udp/ControlPlaneUdpEndpoint';
import { addressAnswersOnLink } from '../arp/AddressProbe';
import { ArpCache, ARP_TIMEOUT_DEFAULT_SEC } from '../arp/ArpCache';
import { CiscoDnsConfig } from './router/dns/CiscoDnsConfig';
import { RouterDnsService, type DnsTransport } from './router/dns/RouterDnsService';
import { controlPlaneDnsTransport } from './router/dns/ControlPlaneDnsTransport';
import { Port, LOOPBACK_MTU, LOOPBACK_BW_KBPS, LOOPBACK_DELAY_US } from '../hardware/Port';
import { CliShellSession } from './shells/vty/CliShellSession';
import { vtySessionStreams } from './shells/vty/vtySessionStreams';
import { TimerSet } from '@/events/TimerSet';
import { TcpStack, type TcpSocket } from '../tcp/TcpStack';
import { deliverIcmpv4ErrorToTcp, deliverIcmpv6ErrorToTcp } from '../tcp/IcmpErrorDelivery';
import type { TcpStream, TcpDialFailure } from '../tcp/types';
import { isDialFailure } from '../tcp/types';
import { stampUdpChecksum } from '@/network/layers/transport/UdpChecksum';
import { acceptUdpDatagram } from '@/network/layers/transport/UdpInput';
import { dialTcp, parseDialAddress, type DialAddress } from '../tcp/dial';
import type { DeviceClockStore } from '../core/time/DeviceClock';
import { PortNumber } from '../core/ports/PortNumber';
import { SshServerHandler } from '../protocols/ssh/server/SshServerHandler';
import { RouterSshServerContext } from '../protocols/ssh/server/RouterSshServerContext';
import type { SshServerConfig } from '../protocols/ssh/server/ISshServerContext';
import type { RouterSftpSource } from '../protocols/ssh/sftp/RouterSftpFileSystem';
import { TelnetServerHandler } from '../protocols/telnet/TelnetServerHandler';
import { RouterTelnetServerContext } from '../protocols/telnet/RouterTelnetServerContext';
import type { SshHostKey } from '../protocols/ssh/SshHostKey';
import type { SshTransportPolicy } from '../protocols/ssh/server/ISshServerContext';
import { FtpServer } from '../ftp/FtpServer';
import { RouterSftpFileSystem } from '../protocols/ssh/sftp/RouterSftpFileSystem';
import type { SshExecTarget } from '../protocols/ssh/server/SshExecTarget';
import {
  getDefaultScheduler, __setDefaultScheduler, VirtualTimeScheduler,
  type IScheduler,
} from '@/events/Scheduler';
import { waitForEvent, WaitForEventTimeoutError } from '@/events/waitForEvent';
import type { CiscoPingRow } from './shells/cisco/ciscoPing';
import { CiscoFileSystem } from './shells/cisco/CiscoFileSystem';
import { IcmpUnreachableRateLimit } from './router/IcmpUnreachableRateLimit';
import { IcmpErrorTokenBucket, type TokenBucketSetting } from './router/IcmpErrorTokenBucket';
import { icmpUnreachablePayload, icmpv6UnreachablePayload } from './host/icmpUnreachablePayload';
import { awaitQuotedIcmpError, collectTraceHops, type TraceProbeOutcome } from './host/traceHops';
import { armEchoWait } from './host/echoWait';
import type { HostIcmpUnreachablePayload } from './host/events';
import { buildUdpOverIpv4 } from '../layers/transport/UdpEgress';
import { evaluateIpv6Acl, formatIpv6AclLogMessage } from './router/Ipv6AclEngine';

const ARP_REQUEST_INTERVAL_MS = 1000;
const EPHEMERAL_TRACE_PORT_BASE = 49152;
const EPHEMERAL_TRACE_PORT_SPAN = 16384;

/** One probe of one hop, as both traceroute implementations report it. */
export interface TracerouteProbe {
  responded: boolean; rttMs?: number; ip?: string; unreachable?: boolean;
  code?: HostIcmpUnreachablePayload['code'];
}

export type TraceProbeKind = { readonly kind: 'icmp' } | { readonly kind: 'udp'; readonly basePort: number };
export interface TracerouteHop {
  hop: number; ip?: string; rttMs?: number; timeout: boolean;
  unreachable?: boolean; probes: TracerouteProbe[];
}
import {
  EthernetFrame, IPv4Packet, type IPv4Option, ESPPacket, AHPacket, MACAddress, IPAddress, SubnetMask,
  ARPPacket, ICMPPacket, UDPPacket, RIPPacket,
  ETHERTYPE_ARP, ETHERTYPE_IPV4, ETHERTYPE_IPV6,
  IP_PROTO_ICMP, IP_PROTO_TCP, IP_PROTO_UDP, IP_PROTO_ESP, IP_PROTO_AH, IP_PROTO_OSPF,
  IP_PROTO_EIGRP,
  UDP_PORT_RIP, UDP_PORT_IKE, UDP_PORT_IKE_NAT_T,
  createIPv4Packet,
  DeviceType,
  IPv6Address, IPv6Packet, createIPv6Packet,
} from '../core/types';
import type { IIPv4Route } from '../core/interfaces';
import { ipv4MulticastToMac, tryIpToUint32 } from '../core/ip';
import { Logger } from '../core/Logger';
import { CarPolicer } from '../qos/CarPolicer';
import {
  buildICMPError, mayGenerateICMPError, ICMP_REDIRECT_HOST, ICMP_UNREACH_PORT,
  ICMP_FRAG_REASSEMBLY_TIME_EXCEEDED, type ICMPErrorType, type ICMPErrorOptions,
} from '../core/IcmpErrors';
import { FhrpRepository } from './inspection/config/FhrpRepository';
import { IpSlaEngine } from '../ipsla/IpSlaEngine';
import { TrackService } from '../ipsla/TrackService';
import type { IpSlaEgress } from '../ipsla/types';
import { dialHttp } from '../http/HttpClient';
import { md5Hex } from '@/crypto/hash/md5';
import type { KeyChainRepository } from './inspection/config/KeyChainRepository';
import { clampSynMss } from '../ipsec/TcpMssClamper';
import { fragmentIPv4, IPv4Reassembler, IPV4_FLAG_DF } from '../core/Ipv4Fragmentation';
import type { FhrpDataPlane } from '../fhrp/types';
import { findAddressOverlap, type AddressOverlap } from './router/InterfaceAddressing';
import { DHCPServer, type DhcpUtilizationCrossing } from '../dhcp/DHCPServer';
import {
  classifyIpv4Destination, connectedPrefixesOfPort, decrementForForwarding, invalidSourceFor,
  isDirectedBroadcast, ipv4HeaderProblem, martianSource,
} from '../layers/internet/InternetLayer';
import {
  DEFAULT_IPV4_TTL, ipv4HeaderOptionsOf, requiresNamedInterface, sendOnNamedInterface,
  type Ipv4SendRequest,
} from '../layers/internet/Ipv4Egress';
import {
  advanceSourceRoute, recordRoute, recordTimestamp, sourceRouteState,
} from '../layers/internet/Ipv4Options';
import { buildEchoReply } from '../icmp/IcmpEcho';
import { selectIpv6SourceAddress } from '../layers/internet/Ipv6Egress';
import type { ProtocolCounters } from '../layers/internet/ProtocolCounters';
import {
  DHCP_FREE_ADDRESS_HIGH, DHCP_FREE_ADDRESS_LOW, DHCP_SHARED_NET_ENTRY,
  snmpAdminStringIndex,
} from '../snmp/mibs/DhcpServerMib';
import { DHCPPacket, DHCP_WIRE_BYTES } from '../dhcp/DHCPPacket';
import { buildDhcpServerReply, dhcpReplyRoute } from '../dhcp/DhcpServerExchange';
import { dhcpLinkDestination, dhcpServerReplyFrame } from '../dhcp/DhcpServerReplyFrame';
import type { DHCPDiscoverParams, DHCPOfferResult, DHCPSnoopingConfig, DhcpUnicastTarget } from '../dhcp/types';
import { dhcpClientAddressing } from '../dhcp/DhcpClientFrame';
import { createDefaultSnoopingConfig } from '../dhcp/types';
import { DHCPv6Server } from '../dhcpv6/DHCPv6Server';
import { DHCPv6Packet } from '../dhcpv6/DHCPv6Packet';
import { IPSecEngine } from '../ipsec/IPSecEngine';
import type { NetFlowAgent, NetFlowRecordInput } from '../netflow/NetFlowAgent';
import { sourceProbePacket, type ACLEngine, type AclNumbering, type AclSequencing } from './router/ACLEngine';
import { createDeviceAclEngine } from './router/deviceAclEngine';
import { iosVtyBanners, type VtyBanners } from './router/vty/vtyBanners';
import { isTimeRangeActive, type CiscoSecurityConfig } from './router/security/CiscoSecurityConfig';
export type { ACLEntry, AccessList, InterfaceACLBinding } from './router/ACLEngine';
import { RouterRIPEngine } from './router/RouterRIPEngine';
export type { RIPConfig } from './router/RouterRIPEngine';
import { IPv6DataPlane } from './router/IPv6DataPlane';
export type { IPv6RouteEntry, NeighborState, NeighborCacheEntry, RAConfig } from './router/IPv6DataPlane';
import { RouterDhcpClient } from './router/RouterDhcpClient';
import {
  RESTART_HELPER_BY_DEFAULT, RouterOSPFIntegration, type OspfInterfaceSettings, type OspfRestartDefaults,
} from './router/RouterOSPFIntegration';
import { RouterDynamicRouting } from './router/RouterDynamicRouting';
import { NetworkOsCredentialStore } from './router/aaa/NetworkOsCredentialStore';
import { SecurityAuditLog } from './router/aaa/SecurityAuditLog';
import {
  NetworkOsAccount, applyCiscoUsernamePatch,
  type AccountServiceType, type CiscoUsernamePatch, type PasswordHashAlgorithm,
} from './router/aaa/NetworkOsAccount';
import { LoginBlocker } from './router/aaa/LoginBlocker';
import { SshSessionRegistry } from './router/aaa/SshSessionRegistry';
import { CrossVendorSshHost, type CrossVendorSshVendor } from '../protocols/ssh/server/CrossVendorSshHost';
export type { OSPFExtraConfig, OSPFRouterContext } from './router/RouterOSPFIntegration';
export { RouterOSPFIntegration } from './router/RouterOSPFIntegration';
import { VirtualReassembly } from './router/VirtualReassembly';
import { NATEngine } from './router/NATEngine';
import { RouterDebugService } from './router/diag/RouterDebugService';
import { NhrpService } from './router/nhrp/NhrpService';
import { DmvpnService } from './router/nhrp/DmvpnService';
import { NhrpEngine } from '../nhrp/NhrpEngine';
import { NhrpRegistrar } from './router/nhrp/NhrpRegistrar';
import { DEFAULT_NHRP_HOLDTIME_SECONDS, NHRP_PACKET_BYTES, type NhrpPacket } from '../nhrp/types';
import { RouterManagementService, TELNET_DEFAULT_PORT } from './router/management/RouterManagementService';
import { RemoteAccessListeners } from './router/management/RemoteAccessListeners';
import { CiscoHttpService } from './router/management/CiscoHttpService';
import { CiscoHttpUi } from './router/management/CiscoHttpUi';
import { ENROLLMENT_PATH, type IosCertificateServer } from './router/pki/IosCertificateServer';
import { Http1ServerSession } from '../http/http1/Http1ServerSession';
import { HttpsServerSession } from '../http/https/HttpsServerSession';
import type { HttpMessage } from '../http/semantics/types';
import { generateSelfSignedCertificate } from '../pki/SelfSignedCertificate';
import type { X509Certificate } from '../pki/X509Certificate';
import type { PkiPrivateKey } from '../pki/PkiKeyPair';
import { synthTcpPacket } from './router/vty/VtyIncomingPolicy';
import { SnmpService } from './router/management/SnmpService';
import { EemService } from './router/eem/EemService';
import { EemEngine, type EemHost } from './router/eem/EemEngine';
import type { SnmpAgent } from '../snmp/SnmpAgent';
import { NetflowService } from './router/netflow/NetflowService';
import { ArchiveService } from './router/archive/ArchiveService';
import { KeypairService } from './router/security/KeypairService';
import { HuaweiRoutingExtras } from './router/routing/HuaweiRoutingExtras';
import { HuaweiBfdService } from './router/bfd/HuaweiBfdService';
import { UDP_PORT_BFD_CONTROL } from '../bfd/types';
import { MplsEngine } from '../mpls/MplsEngine';
import { LdpEngine, type LdpRoute } from '../ldp/LdpEngine';
import type { VpnExportSource, VpnV4DeviceHost, VpnVrfConfig } from '../bgp/vpn/VpnV4Speaker';
import { RouterMplsOam } from './router/MplsOam';
import { MPLS_ECHO_UDP_PORT } from '../mpls/oam/EchoCodec';
import { isEchoLoopbackDestination, isEchoRequestPacket } from '../mpls/oam/EchoAgent';
import { lookupVrfRoute, vrfRoutes, type VrfRoute, type VrfRouteSources, type VrfStaticRouteConfig } from '../vrf/VrfForwarding';
import type { Ikev2LocalEnd } from '../ipsec/Ikev2LocalEnd';
import type { VrfStore } from './shells/cisco/ciscoVrfStore';
import { LDP_ALL_ROUTERS_GROUP, LDP_PORT } from '../ldp/LdpMessages';
import { mplsLabelStackObject } from '../icmp/IcmpExtensions';
import { ETHERTYPE_MPLS_UNICAST } from '../mpls/MplsLabel';
import type { GreAgent } from '../gre/GreAgent';
import { IP_PROTO_GRE } from '../gre/types';
import {
  IP_PROTO_IPIP, IP_PROTO_IPV6_IN_IPV4, TunnelInterfaces, isTunnelInterface,
  type TunnelEncapsulation, type TunnelState,
} from './router/tunnel/TunnelInterfaces';
import { tunnelSettingsFrom, type StoredTunnelConfig } from './router/tunnel/storedTunnelSettings';
import { carriesIp, isMplsPacket, type MplsPacket } from '../mpls/MplsPacket';
import { PseudowireEngine, type PseudowireHost } from '../pw/PseudowireEngine';
import { VplsEngine } from '../pw/VplsEngine';
import { MplsTpEngine } from '../mpls/tp/MplsTpEngine';
import { TpBfdEngine } from '../mpls/tp/TpBfd';
import { TpPerformanceEngine } from '../mpls/tp/TpPerformance';
import { HuaweiAaaService } from './router/aaa/HuaweiAaaService';
export type { NatStaticEntry, NatPool, NatDynamicRule, NatSession, NatTranslationEntry } from './router/NATEngine';

// ─── Routing Table (RIB) ───────────────────────────────────────────

/**
 * A router's IPv4 routing-table entry — the canonical IIPv4Route
 * (network/mask/nextHop/iface/type/ad/metric) plus router-only annotations.
 */
function routeDebugSource(type: string): string {
  switch (type) {
    case 'connected': return 'connected';
    case 'local': return 'connected';
    case 'rip': return 'rip';
    case 'ospf': return 'ospf';
    case 'eigrp': return 'eigrp';
    case 'bgp': return 'bgp';
    default: return 'static';
  }
}

export type RouteSourceWithPreference = 'static' | 'ospf' | 'ospf-external' | 'rip' | 'ebgp' | 'ibgp';

const IOS_DISTANCES: Readonly<Record<RouteSourceWithPreference, number>> = {
  static: 1, ospf: 110, 'ospf-external': 110, rip: ADMINISTRATIVE_DISTANCE.RIP, ebgp: 20, ibgp: 200,
};

export interface RouteEntry extends IIPv4Route {
  preference?: number;
  tag?: number;
  description?: string;
  track?: string;
  vpnInstance?: string;
  vpn?: { label: import('../mpls/MplsLabel').MplsLabel; bgpNextHop: IPAddress };
  permanent?: boolean;
  installedAt?: number;
  routeType?: string;
  /**
   * L'opérateur a-t-il NOMMÉ l'interface de sortie, ou a-t-elle été
   * déduite du prochain saut ?
   *
   * `iface` seul ne permet pas de répondre : `addStaticRoute` le
   * remplit dans les deux cas, par `findInterfaceForIP` pour la forme
   * `ip route <net> <mask> <prochain-saut>`. Sans cette distinction, le
   * rendu de configuration ne peut que deviner — et il devinait mal,
   * réécrivant `ip route … GigabitEthernet0/0` en
   * `ip route … 0.0.0.0`, une route différente, rechargée telle quelle
   * à l'import d'une topologie.
   */
  ifaceConfigured?: boolean;
  injectedByIpsec?: true;
}

const RECURSION_MAX = 4;

// ─── Performance Counters (SNMP-ready) ──────────────────────────────

export type RouterCounters = Pick<ProtocolCounters,
  'ifInOctets' | 'ifOutOctets' | 'ipInHdrErrors' | 'ipInAddrErrors'
  | 'ipForwDatagrams' | 'icmpOutMsgs' | 'icmpOutDestUnreachs'
  | 'icmpOutTimeExcds' | 'icmpOutEchoReps'>;

// ─── ARP State ─────────────────────────────────────────────────────

/** Packets waiting for ARP resolution */
interface QueuedPacket {
  frame: IPv4Packet;
  mpls?: MplsPacket;
  outIface: string;
  arrivedOn?: string;
  nextHopIP: IPAddress;
  timer: symbol;
}

// ─── CLI Shell (imported from shells/) ──────────────────────────────

import type { IRouterShell } from './shells/IRouterShell';
import { iosInterfaceUsable, interfaceHasNoSocket, interfacesBootShutdown, routerPortCountOverride } from './inspection/InterfaceStatusView';
import { ciscoPasswordMatches } from './shells/cisco/ciscoPasswordVerify';
import { DHCP_SERVER_PORT, DHCP_CLIENT_PORT } from '../core/WellKnownPorts';
import { buildUdpDatagram, type UdpSendRequest } from '../layers/transport/UdpEgress';
import { DhcpBulkLeasequeryService } from '../dhcp/DhcpBulkLeasequery';

// ─── Router (Abstract Base) ──────────────────────────────────────────

export interface IPv6ACLEntry {
  action: 'permit' | 'deny';
  protocol?: string;
  srcPrefix?: string;
  srcPrefixLength?: number;
  srcPortSpec?: import('./router/acl/AclSyntax').AclPortSpec;
  dstPrefix?: string;
  dstPrefixLength?: number;
  dstPortSpec?: import('./router/acl/AclSyntax').AclPortSpec;
  icmpType?: string;
  icmpCode?: number;
  tcpFlags?: string[];
  tcpEstablished?: boolean;
  dscp?: number;
  flowLabel?: number;
  fragments?: boolean;
  routing?: boolean;
  undeterminedTransport?: boolean;
  log?: boolean;
  logInput?: boolean;
  reflect?: string;
  timeRange?: string;
  sequence?: number;
  sequenceConfigured?: boolean;
  matchCount?: number;
  remark?: string;
  evaluate?: string;
  prefix?: string;
  prefixLength?: number;
}

export interface IPv6ACL {
  name: string;
  entries: IPv6ACLEntry[];
}

interface ControlPlaneUdpClaim {
  readonly owner: string;
  readonly receive: (inPort: string, ipPkt: IPv4Packet, udp: UDPPacket) => void;
}

export abstract class Router extends Equipment implements CredentialAuthenticator {
  // ── Control Plane ─────────────────────────────────────────────
  private routingTable: RouteEntry[] = [];
  /** Round-robin cursor across genuinely tied (same prefix/AD/metric) ECMP candidates in lookupRoute(). */
  private ecmpCursor = 0;

  /**
   * Combien de chemins de coût égal un protocole a le droit d'installer.
   *
   * `maximum-paths <n>` (IOS) et `maximum load-balancing <n>` (VRP) sont
   * la MÊME décision, et elle était rangée dans **sept** magasins
   * différents — un par protocole et par constructeur — que **personne
   * ne lisait** : `Router.lookupRoute` répartissait sur tous les chemins
   * à égalité sans plafond, donc `maximum-paths 1`, qui est la façon
   * normale de COUPER la répartition et le premier geste de tout
   * diagnostic de trafic asymétrique, n'avait aucun effet.
   *
   * Les défauts sont ceux du matériel, vérifiés et non supposés, et la
   * différence entre eux est la seule chose qu'il ne fallait pas rater :
   * **BGP vaut 1** — « by default, BGP installs only the best path »,
   * et Huawei l'écrit aussi (« la répartition de charge entre routes BGP
   * n'est pas activée par défaut ») — tandis que les IGP valent **4**.
   * Les aligner tous sur 4 apprendrait qu'un iBGP répartit tout seul, ce
   * qui est faux et coûteux.
   *
   * Ce qui n'a PAS de plafond, et c'est voulu : `connected` et `static`.
   * Aucune commande ne les borne — `maximum-paths` vit sous un processus
   * de routage — donc deux routes statiques à égalité se répartissent
   * toujours, comme sur une vraie machine.
   */
  private maxPathsByProto = new Map<string, number>();

  private static readonly MAX_PATHS_DEFAUT: Readonly<Record<string, number>> = {
    bgp: 1, ospf: 4, rip: 4, eigrp: 4, isis: 4,
  };

  setMaximumPaths(proto: string, n: number): void {
    this.maxPathsByProto.set(proto, n);
  }

  /** Le plafond effectif ; `Infinity` pour ce qu'aucune commande ne borne. */
  maximumPathsFor(proto: string): number {
    const pose = this.maxPathsByProto.get(proto);
    if (pose !== undefined) return pose;
    return Router.MAX_PATHS_DEFAUT[proto] ?? Infinity;
  }
  private readonly arpTable = new ArpCache({
    now: () => this.getMonotonicClockMs(),
    timeoutSecFor: (entry) => this.arpTimeoutSecFor(entry.iface),
  });
  protected ipv6AccessLists: IPv6ACL[] = [];

  getIpv6AccessLists(): IPv6ACL[] { return this.ipv6AccessLists; }

  _clearArpEntry(ip: string): number {
    return this.arpTable.delete(ip) ? 1 : 0;
  }
  _clearDynamicRoutes(): void {
    this.routingTable = this.routingTable.filter(r =>
      r.type === 'connected' || r.type === 'static' || r.type === 'default');
  }

  _clearDynamicRoute(network: string, mask?: string): number {
    const before = this.routingTable.length;
    this.routingTable = this.routingTable.filter(r =>
      r.type === 'connected' || r.type === 'static' || r.type === 'default'
      || r.network.toString() !== network || (mask !== undefined && r.mask.toString() !== mask));
    return before - this.routingTable.length;
  }
  private packetQueue: QueuedPacket[] = [];
  private readonly defaultTTL = 255; // Cisco/Huawei default
  private readonly interfaceMTU = 1500; // Standard Ethernet MTU

  // ── RIP Engine (RFC 2453) — delegated to RouterRIPEngine ──────
  private ripEngine!: RouterRIPEngine;

  // ── Performance Counters ──────────────────────────────────────
  private counters: RouterCounters = {
    ifInOctets: 0, ifOutOctets: 0,
    ipInHdrErrors: 0, ipInAddrErrors: 0, ipForwDatagrams: 0,
    icmpOutMsgs: 0, icmpOutDestUnreachs: 0, icmpOutTimeExcds: 0,
    icmpOutEchoReps: 0,
  };

  // ── IPv6 Data Plane — delegated to IPv6DataPlane ──────────────
  protected ipv6Engine!: IPv6DataPlane;

  // ── ACL (Access Control Lists) — delegated to ACLEngine ────
  private aclEngine = createDeviceAclEngine({
    id: this.id,
    nowMs: () => this.getSystemClockMs(),
    wallClockAt: (instant) => this.wallDateAt(instant),
    timeRanges: () => this.securityConfig()?.timeRanges,
  });

  protected acceptsSourceRouting(): boolean {
    return this.securityConfig()?.ipSourceRoute ?? true;
  }

  protected securityConfig(): CiscoSecurityConfig | undefined {
    return (this as unknown as Record<symbol, CiscoSecurityConfig | undefined>)[
      Symbol.for('CiscoSecurityConfig')
    ];
  }

  private interfaceUrpf(ifName: string): { mode: 'strict' | 'loose' | null; allowDefault?: boolean; allowSelfPing?: boolean; acl?: string } | undefined {
    const sec = this.securityConfig();
    return sec?.ifaceFlags(ifName).urpf;
  }

  protected urpfRejects(inPort: string, pkt: IPv4Packet): boolean {
    const urpf = this.interfaceUrpf(inPort);
    if (!urpf || !urpf.mode) return false;
    if (pkt.sourceIP.isUnspecified()
      && classifyIpv4Destination(pkt.destinationIP) === 'limited-broadcast') return false;
    if (!this.urpfSourceFails(inPort, pkt, urpf)) return false;
    const stats = this.securityConfig()!.ifaceFlags(inPort);
    stats.urpfStats ??= { drops: 0, suppressed: 0 };
    if (urpf.acl !== undefined && this.aclEngine.evaluateACLByName(urpf.acl, pkt) === 'permit') {
      stats.urpfStats.suppressed += 1;
      return false;
    }
    stats.urpfStats.drops += 1;
    return true;
  }

  private urpfSourceFails(
    inPort: string, pkt: IPv4Packet,
    urpf: { mode: 'strict' | 'loose' | null; allowDefault?: boolean; allowSelfPing?: boolean },
  ): boolean {
    if (urpf.allowSelfPing === true && this.ownsIPv4Address(pkt.sourceIP)) return false;
    const route = this.lookupRoute(pkt.sourceIP);
    if (!route) return true;
    if (route.mask.toCIDR() === 0 && !urpf.allowDefault) return true;
    return urpf.mode === 'strict' && route.iface !== inPort;
  }

  protected isIcmpRedirectsEnabled(ifName: string): boolean {
    const sec = this.securityConfig();
    if (!sec) return true;
    return !sec.ifaceFlags(ifName).noRedirects;
  }

  protected isIcmpUnreachablesEnabled(ifName: string): boolean {
    const sec = this.securityConfig();
    if (!sec) return true;
    return !sec.ifaceFlags(ifName).noUnreachables;
  }

  // ── Interface Descriptions ──────────────────────────────────
  private interfaceDescriptions: Map<string, string> = new Map();

  private pingIdCounter = 1;

  // ── DHCP Server (RFC 2131) ──────────────────────────────────
  private dhcpServer: DHCPServer = new DHCPServer();
  private readonly dhcpBulkLeasequery = new DhcpBulkLeasequeryService(
    { tcp: () => this.tcpv2, now: () => this.getSystemClockMs() }, this.dhcpServer);

  // ── DHCPv6 Server (RFC 8415) ─────────────────────────────────
  private dhcpv6Server: DHCPv6Server = new DHCPv6Server();
  _getDHCPv6ServerInternal(): DHCPv6Server { return this.dhcpv6Server; }
  sendDhcpv6Reconfigure(clientDuid: string, msgType: 'RENEW' | 'REBIND' | 'INFORMATION-REQUEST'): boolean {
    return this.ipv6Engine.sendDhcpv6Reconfigure(clientDuid, msgType);
  }
  /** Interface → pool name (`ipv6 dhcp server <pool>` / Huawei `dhcpv6 server <pool>`). */
  private dhcpv6InterfacePools: Map<string, string> = new Map();
  setDhcpv6ServerPool(iface: string, poolName: string): void { this.dhcpv6InterfacePools.set(iface, poolName); }
  getDhcpv6ServerPool(iface: string): string | undefined { return this.dhcpv6InterfacePools.get(iface); }
  /** Interface → relay destination addresses (`ipv6 dhcp relay destination`). */
  private dhcpv6RelayDestinations: Map<string, string[]> = new Map();
  addDhcpv6RelayDestination(iface: string, addr: string): void {
    const list = this.dhcpv6RelayDestinations.get(iface) ?? [];
    if (!list.includes(addr)) list.push(addr);
    this.dhcpv6RelayDestinations.set(iface, list);
  }
  getDhcpv6RelayDestinations(iface: string): string[] { return this.dhcpv6RelayDestinations.get(iface) ?? []; }

  // ── OSPF Integration (RFC 2328 / RFC 5340) — delegated to RouterOSPFIntegration ──
  // `protected` et non `private` : `CiscoRouter` comme `HuaweiRouter`
  // l'appellent depuis leur abonnement `bfd.session.changed`, ce que le
  // typage refusait des deux côtés.
  protected ospfIntegration!: RouterOSPFIntegration;
  private dynamicRouting!: RouterDynamicRouting;

  // ── IPSec Engine ─────────────────────────────────────────────
  private ipsecEngine: IPSecEngine | null = null;

  // ── NAT Engine ───────────────────────────────────────────────
  private natEngine = new NATEngine();
  readonly virtualReassembly = new VirtualReassembly();

  private ipPrefixListStore = new IpPrefixListStore();
  private routePolicyStore = new RoutePolicyStore();
  private trafficPolicyStore = new TrafficPolicyStore();


  getIpPrefixListStore(): IpPrefixListStore { return this.ipPrefixListStore; }
  getRoutePolicyStore(): RoutePolicyStore { return this.routePolicyStore; }
  getTrafficPolicyStore(): TrafficPolicyStore { return this.trafficPolicyStore; }


  // ── Reactive (Phase 5.8) — scheduler + TimerSet + event helpers ──
  private routerScheduler: IScheduler | null = null;
  private cbacSweep: symbol | null = null;
  protected readonly routerTimers = new TimerSet(() => this.getRouterScheduler());
  readonly icmpUnreachableRateLimit = new IcmpUnreachableRateLimit(
    this.unreachableRateLimitDefaultMs(), () => this.getRouterScheduler().now() + PathClock.horizon());
  readonly icmpv6ErrorRateLimit = new IcmpErrorTokenBucket(
    this.icmpv6ErrorIntervalDefault(), () => this.getRouterScheduler().now());
  /** In-flight ARP solicitations for forwarding — dedup signal that replaces
   *  pendingARPs use as a "request-already-sent" check (Phase 5.8). */
  private readonly inFlightFwdARPs = new Map<string, number>();
  /** Reassembles fragments of datagrams addressed to this router itself (RFC 791 §3.2). */
  private readonly ipv4Reassembler = new IPv4Reassembler(
    (firstFragment, ingressPort) => {
      if (!firstFragment || !ingressPort) return;
      this.sendICMPError(ingressPort, firstFragment, 'time-exceeded',
        ICMP_FRAG_REASSEMBLY_TIME_EXCEEDED);
    });

  // ── Management Plane (vendor CLI shell) ───────────────────────
  private shell: IRouterShell;

  constructor(type: DeviceType, name: string = 'Router', x: number = 0, y: number = 0) {
    super(type, name, x, y);
    this.ripEngine = new RouterRIPEngine({
      id: this.id,
      name: this.name,
      getPorts: () => this.ports,
      getRoutingTable: () => this.routingTable,
      setRoutingTable: (table) => { this.routingTable = table; this.routesMoved(); },
      pushRoute: (route) => {
        this.routingTable.push({ ...route, installedAt: route.installedAt ?? this.getMonotonicClockMs() });
        this.routesMoved();
      },
      getMonotonicClockMs: () => this.getMonotonicClockMs(),
      sendFrame: (iface, frame) => { this.sendFrame(iface, frame); },
      getRipVersion: () => this._ripVersion,
      isInterfaceUsable: (iface) => !(this.getPort(iface)?.isAdminDown() ?? false),
      sendIpv4ArpAware: (iface, packet, nextHop) =>
        this.sendIpv4FrameArpAware(iface, packet, nextHop),
      ripRoutePolicies: () => this.ripRoutePolicies(),
      getInterfaceRipAuth: (iface) => this.ripAuthOn(iface),
      getInterfaceRipAcceptAuth: (iface, keyId) => this.ripAcceptAuthOn(iface, keyId),
      getBus: () => this.getBus(),
      getScheduler: () => this.getRouterScheduler(),
      defaultPreference: () => this.defaultPreference('rip'),
      evaluateRoutePolicy: (name, network, mask) => {
        const rp = this.routePolicyStore.get(name);
        if (!rp) return null;
        return rp.evaluate(
          { network: network.toString(), prefixLength: mask.toCIDR() },
          this.ipPrefixListStore,
        ).action;
      },
    });
    this.ipv6Engine = new IPv6DataPlane({
      id: this.id,
      name: this.name,
      getPorts: () => this.ports,
      sendFrame: (iface, frame) => { this.sendFrame(iface, frame); },
      getCounters: () => this.counters,
      getBus: () => this.getBus(),
      getScheduler: () => this.getRouterScheduler(),
      admitIcmpv6Error: () => this.icmpv6ErrorRateLimit.admit(),
      onIcmpv6Error: (ipv6, icmpv6) => {
        this.getBus().publish({
          topic: 'host.icmp.unreachable',
          payload: icmpv6UnreachablePayload(this.routerRef(), ipv6, icmpv6),
        });
        deliverIcmpv6ErrorToTcp(this.tcpv2, ipv6, icmpv6);
      },
      getDhcpv6Server: () => this.dhcpv6Server,
      getDhcpv6ServerPool: (iface) => this.dhcpv6InterfacePools.get(iface),
      getDhcpv6RelayDestinations: (iface) => this.getDhcpv6RelayDestinations(iface).map((address) => ({ address })),
      deliverOspfv3: (inPort, packet) => this.ospfIntegration?.receivePacketV3(inPort, packet),
      deliverTcp6: (inPort, ipv6) => { this.tcpv2.handleIp6(inPort, ipv6.sourceIP, ipv6); },
      deliverUdp6: (inPort, ipv6, udp) => this.deliverUdp6(inPort, ipv6, udp),
      ipv6FilterPermits: (iface, direction, pkt) => this.ipv6FilterPermits(iface, direction, pkt),
      nat64Forward: (inPort, ipv6) => this.nat64Forward6(inPort, ipv6),
      onIcmpv6EchoReply: (p) => this.emitIcmpEchoReply({ ...p, ttl: p.hopLimit, rttMs: 0 }),
      onIcmpv6EchoFailed: (p) => this.emitIcmpEchoFailed({
        fromIp: p.fromIp, toIp: '', id: -1, seq: -1, reason: p.reason,
      }),
    });
    this.ospfIntegration = new RouterOSPFIntegration({
      id: this.id,
      name: this.name,
      getPorts: () => this.ports,
      getRoutingTable: () => this.routingTable,
      setRoutingTable: (table) => { this.routingTable = table; this.routesMoved(); },
      pushRoute: (route) => {
        this.routingTable.push({ ...route, installedAt: route.installedAt ?? this.getMonotonicClockMs() });
        this.routesMoved();
      },
      sendFrame: (iface, frame) => { this.sendFrame(iface, frame); },
      getArpEntry: (ip) => this.arpTable.get(ip),
      checksOspfMtu: () => this.checksOspfMtu(),
      ospfRestartDefaults: () => this.ospfRestartDefaults(),
      ospfLoopbacksAreFree: () => this.ospfLoopbacksAreFree(),
      getMonotonicClockMs: () => this.getMonotonicClockMs(),
      summaryMetricOf: this.ospfSummaryMetric(),
      defaultOspfPreference: (external) => this.defaultPreference(external ? 'ospf-external' : 'ospf'),
      evaluateRoutePolicy: (name, route) => this.routePolicyStore.get(name)?.evaluate(route, this.ipPrefixListStore) ?? null,
      tunnelEndpoints: () => this.tunnels.farEndpoints(),
      originateIpv4: (packet, destination) => this.sendSelfOriginatedIPv4(packet, destination),
      getACLEngine: () => this.aclEngine,
      getIPv6Engine: () => this.ipv6Engine,
      getIPv6AccessLists: () => this.ipv6AccessLists,
      getBfdAgent: () => this.getBfdAgent(),
      getIpPrefixListStore: () => this.ipPrefixListStore,
      getBus: () => this.getBus(),
    });
    this.dynamicRouting = new RouterDynamicRouting({
      id: this.id,
      getPorts: () => this.ports,
      getRoutingTable: () => this.routingTable,
      setRoutingTable: (table) => { this.routingTable = table; this.routesMoved(); },
      getMonotonicClockMs: () => this.getMonotonicClockMs(),
      bgpPreference: (source) => this.defaultPreference(source),
      sendFrame: (iface, frame) => { this.sendFrame(iface, frame); },
      getArpEntry: (ip) => this.arpTable.get(ip),
      getRipEngine: () => this.ripEngine,
      getOspfIntegration: () => this.ospfIntegration,
      getTcpStack: () => this.tcpv2,
      egressInterfaceTowards: (ip) => this.resolveRouteForHost(ip)?.iface ?? null,
      bgpNextHop: (nextHop) => this.bgpNextHop(nextHop),
      holdsRoute: (route) => this.isRouteTrackUp(route.track),
      getBus: () => this.getBus(),
    });
    this.dynamicRouting.bgp.setVpnHost(this.vpnHost());
    this.shell = this.createShell();
    this.dynamicRouting.eigrp.setKeyResolver((chain, keyId) => {
      const chains = this.ipSlaKeyChains();
      const key = keyId === undefined
        ? chains?.sendKey(chain, this.getSystemClockMs())
        : chains?.acceptKey(chain, keyId, this.getSystemClockMs());
      return key?.keyString === undefined ? null : { id: key.id, secret: key.keyString };
    });
    // Wire the logging buffer to this device's own bus up front — without
    // this, `show logging` stays empty for every domain event (OSPF, HSRP,
    // NAT debug, …) until something happens to call the internal
    // `getLoggingConfig()` accessor first, which no real CLI command does.
    this.attachLoggingBus(this.getBus());
    this.getBus().subscribeWhere('track.state.changed', ({ deviceId }) => deviceId === this.id, () => this.routesMoved());
    this.attachSnmpStatistics();
    this.natEngine.setDeviceId(this.id, this.name);
    this.natEngine.attachVirtualReassembly(this.virtualReassembly);
    // An engine left on the process-wide default bus meets every other
    // router's events there, and its actors then have to filter by device
    // id to ignore them. The bus boundary is the guarantee that filtering
    // only approximates (docs/PRD-Frame-Only-Refactor.md P2).
    this.natEngine.setEventBus(this.getBus());
    this.dhcpServer.setEventBus(this.getBus());
    this.dhcpServer.setDeviceId(this.id, this.name);
    this.dhcpServer.setClock(() => this.getSystemClockMs());
    this.dhcpServer.setUtilizationSink((crossing) => this.emitDhcpUtilizationTrap(crossing));
    this.natEngine.setACLMatchFn((aclId, srcIP, realPkt, outIface) => {
      const pkt = realPkt ?? sourceProbePacket(new IPAddress(srcIP));
      if (String(aclId).startsWith(NAT_ROUTE_MAP_PREFIX)) {
        const name = String(aclId).slice(NAT_ROUTE_MAP_PREFIX.length);
        const clauses = this.shell.getPolicyRepo?.()?.allRouteMaps().get(name);
        return natRouteMapPermits(clauses, {
          aclPermits: (acl) => this.aclEngine.evaluateACLByName(acl, pkt) === 'permit',
          egressInterface: outIface,
        });
      }
      if (String(aclId).startsWith('ezvpn:')) {
        return this.ipsecEngine?.ezvpnClient.natMatches(String(aclId), srcIP, realPkt?.destinationIP.toString(), realPkt) ?? false;
      }
      // Undefined ACL = no interesting traffic, so require an explicit permit.
      return this.aclEngine.evaluateACLByName(String(aclId), pkt) === 'permit';
    });
    this.natEngine.setInterfaceIPFn((iface) => {
      const port = this.ports.get(iface);
      return port?.getIPAddress()?.toString() ?? null;
    });
    this.createPorts();
    this.dhcpClientAgent = new RouterDhcpClient({
      macOf: (iface) => this.ports.get(iface)?.getMAC().toString() ?? '00:00:00:00:00:00',
      linkUsable: (iface) => {
        const port = this.ports.get(iface);
        return !!port && port.getIsUp() && port.isConnected();
      },
      applyLease: (iface, ip, mask, gateway) => {
        this.ports.get(iface)?.configureIP(new IPAddress(ip), new SubnetMask(mask), 'dhcp');
        this.configureInterface(iface, new IPAddress(ip), new SubnetMask(mask));
        if (gateway) this.setDefaultRoute(new IPAddress(gateway), 0, { iface });
      },
      clearLease: (iface) => {
        this.ports.get(iface)?.clearIP();
        this.routingTable = this.routingTable.filter(r =>
          !((r.type === 'connected' || r.type === 'default') && r.iface === iface));
      },
      sendDhcpFrame: (iface, pkt, target) => this.sendDhcpClientFrame(iface, pkt, target),
      markClient: (iface, on) => this.ports.get(iface)?.setDhcpClient(on),
      bus: () => this.getBus(),
      identity: () => ({ deviceId: this.id, hostname: this.getHostname() }),
    });
    this._setupPortMonitoring();
    const tcpHost = {
      id: this.id, name: this.name,
      getHostname: () => this.getHostname(),
      getPort: (n: string) => this.getPort(n),
      getPorts: () => this.getPorts(),
      sendFrame: (p: string, f: EthernetFrame) => { this.sendFrame(p, f); },
      sendIpv4FrameArpAware: (p: string, ipPkt: IPv4Packet, nextHopIP: IPAddress) => {
        for (const packet of this.throughCryptoMap(ipPkt, p)) this.sendIpv4FrameArpAware(p, packet, nextHopIP);
      },
      resolveRoute: (targetIp: string) => this.resolveRouteForHost(targetIp),
      pathMtu: (remoteIp: string, linkMtu: number) => Math.min(linkMtu, this.ipsecEngine?.tunnelMtuTowards(remoteIp) ?? linkMtu),
      ...this.ipv6Engine.tcpRoutes(),
      defaultTtl: (family: string) => family === 'ipv6' ? undefined : this.defaultTTL,
    };
    this.tcpv2 = new TcpStack(tcpHost, () => this.getBus(),
      () => this.getRouterScheduler());
    this.tcpv2.start();
    this.getEemEngine();
    this.getCredentialStore();
    this.mountSshDaemon();
    this.ipSlaEngine.start();
    this.trackService.start();
    this.subscribeNqaResults();
  }

  /**
   * IP SLA et suivi d'objets vivent sur l'ÉQUIPEMENT, pas sur le shell.
   *
   * Ils y vivaient : `CiscoIOSShell` construisait son propre
   * `TrackRepository`/`IpSlaRepository`. Or `createVtyShell()` fabrique un
   * shell NEUF par session — un `track` posé en SSH était donc invisible
   * depuis la console de la même machine, et réciproquement. La
   * running-config, qui est rendue par le shell mais décrit l'équipement,
   * ne pouvait pas non plus les voir.
   */
  private readonly ipSlaEngine: IpSlaEngine = new IpSlaEngine(
    {
      id: this.id,
      getHostname: () => this.getHostname(),
      getPort: (name) => this.ports.get(name),
      resolveEgress: (destination, sourceInterface, sourceIp) =>
        this.resolveIpSlaEgress(destination, sourceInterface, sourceIp),
      sendIcmpv6Echo: (r) => this.sendIpSlaIcmpv6Echo(r),
      sendPacket: (iface, packet, nextHop) => this.sendIpv4FrameArpAware(iface, packet, nextHop),
      sendUdp: (destination, sourcePort, destinationPort, payload) =>
        this.sendIpSlaUdp(destination, sourcePort, destinationPort, payload),
      connectTcp: (ip, port, timeoutMs) => this.probeTcpConnect(ip, port, timeoutMs),
      tracePath: async (destination, maxHops, timeoutMs) => {
        const hops = await this.executeTraceroute(destination, maxHops, timeoutMs, 1);
        return hops.map((hop) => ({
          address: hop.ip ?? null,
          rttMs: hop.rttMs ?? null,
        }));
      },
      computeKeyDigest: (chain, keyId, material) => this.ipSlaKeyDigest(chain, keyId, material),
      activeKeyId: (chain) => this.ipSlaActiveKeyId(chain),
      fetchHttp: (ip, port, path, method) => this.probeHttp(ip, port, path, method),
      resolveHostname: (name) => this.hostsTable.resolve(name),
      isClockSynchronized: () => this.isNtpSynchronized(),
      epochMs: () => this.getSystemClockMs(),
      log: (severity, mnemonic, text) => {
        this.getLoggingConfig()?.append(severity, 'ipsla', text, true, mnemonic);
      },
      sendTrap: (oid, varBindings) => { this.sendIpSlaTrap(oid, varBindings); },
    },
    () => this.getBus(),
    () => this.getRouterScheduler(),
  );

  private readonly trackService: TrackService = new TrackService(
    {
      id: this.id,
      getHostname: () => this.getHostname(),
      isInterfaceLineUp: (name) => {
        return this.interfaceUsable(name);
      },
      isInterfaceRoutingUp: (name) => {
        return this.interfaceUsable(name) && !!this.ports.get(name)?.getIPAddress();
      },
      hasRoute: (prefix, mask) => this.trackedRouteEntry(prefix, mask) !== null,
      routeMetric: (prefix, mask) => this.trackedRouteEntry(prefix, mask)?.metric ?? null,
      epochMs: () => this.getSystemClockMs(),
      log: (severity, mnemonic, text) => {
        this.getLoggingConfig()?.append(severity, 'tracking', text, true, mnemonic);
      },
    },
    () => this.ipSlaEngine,
    () => this.getBus(),
    () => this.getRouterScheduler(),
  );

  private readonly nqaService: NqaService = new NqaService(this.ipSlaEngine);

  /**
   * HSRP, VRRP et GLBP vivent sur l'EQUIPEMENT, pour la raison ecrite
   * plus haut a propos d'IP SLA : `createVtyShell()` fabrique un shell
   * NEUF par session, donc un `standby` pose en SSH etait invisible
   * depuis la console, et la configuration rendue — qui decrit
   * l'equipement — ne pouvait pas le voir du tout, de sorte que toute la
   * redondance de premier saut disparaissait a l'import d'une topologie.
   */
  private readonly fhrpRepository = new FhrpRepository();

  getFhrpRepository(): FhrpRepository { return this.fhrpRepository; }

  getIpSlaEngine(): IpSlaEngine { return this.ipSlaEngine; }
  getTrackService(): TrackService { return this.trackService; }
  getNqaService(): NqaService { return this.nqaService; }

  /**
   * Un lot NQA terminé doit remonter au test qui l'a demandé. Le moteur
   * ne connaît que des numéros d'opération ; c'est ici que le numéro
   * redevient un couple (administrateur, test).
   */
  private subscribeNqaResults(): () => void {
    return this.getBus().subscribeWhere(
      'ipsla.probe.completed',
      (payload) => payload.deviceId === this.id,
      (event) => {
        for (const test of this.nqaService.list()) {
          if (test.operationId !== event.payload.operationId) continue;
          const runtime = this.nqaService.runtimeOf(test);
          if (runtime) this.nqaService.recordBatch(test, runtime, this.getSystemClockMs());
        }
      },
    );
  }

  private trackedRouteEntry(prefix: string, mask: string | null): RouteEntry | null {
    for (const route of this.routingTable) {
      if (String(route.network) !== prefix) continue;
      if (mask && String(route.mask) !== mask) continue;
      if (!this.isRouteUsable(route)) continue;
      return route;
    }
    return null;
  }

  private resolveIpSlaEgress(
    destination: IPAddress,
    sourceInterface: string | null,
    sourceIp: string | null,
  ): IpSlaEgress | null {
    if (sourceInterface) {
      const pinned = this.ports.get(sourceInterface);
      if (!pinned || !this.interfaceUsable(sourceInterface) || !pinned.getIPAddress()) return null;
    }
    const route = this.lookupRoute(destination);
    if (!route) return null;
    const egressPort = this.ports.get(route.iface);
    if (!egressPort || !this.interfaceUsable(route.iface)) return null;

    let source = egressPort.getIPAddress();
    if (sourceInterface) {
      source = this.ports.get(sourceInterface)?.getIPAddress() ?? source;
    } else if (sourceIp) {
      source = IPAddress.tryParse(sourceIp) ?? source;
    }
    if (!source) return null;

    return { iface: route.iface, sourceIp: source, nextHop: route.nextHop ?? destination };
  }

  private async probeTcpConnect(
    ip: string, port: number, timeoutMs: number,
  ): Promise<{ connected: boolean; refused: boolean }> {
    const socket = this.tcpv2.connect(ip, port);
    if (!socket) return { connected: false, refused: false };
    if (socket.state === 'established') {
      socket.close();
      return { connected: true, refused: false };
    }
    return new Promise((resolve) => {
      let settled = false;
      let offOpen: () => void = () => {};
      let offClose: () => void = () => {};
      const finish = (result: { connected: boolean; refused: boolean }) => {
        if (settled) return;
        settled = true;
        offOpen();
        offClose();
        this.getRouterScheduler().clear(timer);
        resolve(result);
      };
      const timer = this.getRouterScheduler().setTimeout(
        () => { socket.close(); finish({ connected: false, refused: false }); },
        timeoutMs,
      );
      offOpen = socket.onOpen(() => { socket.close(); finish({ connected: true, refused: false }); });
      offClose = socket.onClose(() => finish({ connected: false, refused: true }));
    });
  }

  private probeHttp(
    ip: string, port: number, path: string, method: string,
  ): { ok: boolean; status: number; error?: string } {
    const result = dialHttp({ tcpStack: this.tcpv2, targetIp: ip, port, method, path });
    if (!result.ok || !result.response) {
      return { ok: false, status: 0, error: result.error ?? 'no response' };
    }
    return { ok: true, status: result.response.statusCode };
  }

  /**
   * Un datagramme UDP émis par le plan de contrôle IP SLA, à travers la
   * FIB, comme `_sendIkeUdp` le fait déjà pour IKE — la charge utile est
   * l'objet typé du protocole, pas des octets, comme partout ailleurs
   * dans ce simulateur.
   */
  private sendIpSlaUdp(
    destination: IPAddress,
    sourcePort: number,
    destinationPort: number,
    payload: unknown,
  ): boolean {
    const route = this.lookupRoute(destination);
    if (!route) return false;
    const egress = this.ports.get(route.iface);
    const sourceIp = egress?.getIPAddress();
    if (!egress || !sourceIp || !this.interfaceUsable(route.iface)) return false;
    const udp: UDPPacket = {
      type: 'udp', sourcePort, destinationPort,
      length: 8 + 64, checksum: 0, payload,
    };
    const packet = createIPv4Packet(sourceIp, destination, IP_PROTO_UDP, 64, udp, 8 + 64);
    this.sendIpv4FrameArpAware(route.iface, packet, route.nextHop ?? destination);
    return true;
  }

  private ipSlaKeyChains(): KeyChainRepository | undefined {
    return (this.shell as unknown as { getKeyChains?: () => KeyChainRepository })
      .getKeyChains?.();
  }

  private ipSlaActiveKeyId(chain: string): number | null {
    return this.ipSlaKeyChains()?.sendKey(chain, this.getSystemClockMs())?.id ?? null;
  }

  private ipSlaKeyDigest(chain: string, keyId: number, material: string): string | null {
    const key = this.ipSlaKeyChains()?.acceptKey(chain, keyId, this.getSystemClockMs());
    if (!key || key.keyString === undefined) return null;
    return md5Hex(`${key.keyString}|${material}`);
  }

  protected isNtpSynchronized(): boolean { return false; }

  /** Last link state a notification was sent for. */
  private readonly lastNotifiedLinkState = new Map<string, boolean>();

  /**
   * linkDown / linkUp (IF-MIB, RFC 2863 — OIDs 1.3.6.1.6.3.1.1.5.3/.4).
   *
   * The varbinds are the RFC's: interface index, admin status, oper
   * status. A trap that did not say WHICH interface it is about would
   * teach the collector nothing.
   */
  private emitLinkTrap(ifName: string, port: Port, monte: boolean): void {
    // An unchanged state is not notified: on an uncabled interface,
    // `shutdown` then `no shutdown` both leave the link down, and a
    // second linkDown went out for an interface already down.
    if (this.lastNotifiedLinkState.get(ifName) === monte) return;
    this.lastNotifiedLinkState.set(ifName, monte);

    const snmp = this.getSnmpService();
    if (!snmp.isEnabled()) return;
    if (!snmp.isTrapEnabled('snmp', monte ? 'linkup' : 'linkdown')) return;

    const index = [...this.ports.keys()].indexOf(ifName) + 1;
    const adminUp = port.getIsUp();
    this.sendIpSlaTrap(
      monte ? '1.3.6.1.6.3.1.1.5.4' : '1.3.6.1.6.3.1.1.5.3',
      [
        { oid: `1.3.6.1.2.1.2.2.1.1.${index}`, kind: 'integer', value: index },
        { oid: `1.3.6.1.2.1.2.2.1.7.${index}`, kind: 'integer', value: adminUp ? 1 : 2 },
        { oid: `1.3.6.1.2.1.2.2.1.8.${index}`, kind: 'integer', value: monte ? 1 : 2 },
      ],
    );
  }

  private emitDhcpUtilizationTrap(crossing: DhcpUtilizationCrossing): void {
    const snmp = this.getSnmpService();
    if (!snmp.isEnabled()) return;
    if (!snmp.isTrapEnabled('dhcp', 'pool')) return;

    const index = snmpAdminStringIndex(crossing.pool);
    const thresholdOid = crossing.crossing === 'high'
      ? `${DHCP_SHARED_NET_ENTRY}.2.${index}`
      : `${DHCP_SHARED_NET_ENTRY}.3.${index}`;
    const usedAtThreshold = crossing.crossing === 'high'
      ? Math.ceil((crossing.threshold * crossing.total) / 100)
      : Math.floor((crossing.threshold * crossing.total) / 100);
    const freeThreshold = Math.max(0, crossing.total - usedAtThreshold);
    this.sendIpSlaTrap(
      crossing.crossing === 'high' ? DHCP_FREE_ADDRESS_LOW : DHCP_FREE_ADDRESS_HIGH,
      [
        { oid: thresholdOid, kind: 'gauge32', value: freeThreshold },
        { oid: `${DHCP_SHARED_NET_ENTRY}.4.${index}`, kind: 'gauge32', value: crossing.free },
      ],
    );
  }

  protected sendIpSlaTrap(
    oid: string,
    varBindings: Array<{ oid: string; kind: string; value: number | string }>,
  ): void {
    void oid;
    void varBindings;
  }

  defaultArpTimeoutSec(): number {
    return ARP_TIMEOUT_DEFAULT_SEC;
  }

  arpTimeoutSecFor(iface: string): number {
    return this.getPort(iface)?.getArpTimeoutSec() ?? this.defaultArpTimeoutSec();
  }

  setArpTimeoutSec(iface: string, seconds: number | null): void {
    this.getPort(iface)?.setArpTimeoutSec(seconds);
  }

  private detachSnmpStatistics: (() => void) | null = null;

  private attachSnmpStatistics(): void {
    this.detachSnmpStatistics?.();
    this.detachSnmpStatistics = this.getSnmpService().attachToBus(this.getBus(), this.id);
  }

  override setEventBus(bus: IEventBus | null): void {
    super.setEventBus(bus);
    if (bus) this.attachLoggingBus(bus);
    this.attachSnmpStatistics();
    this._debugService?.attachToBus(this.getBus(), this.id, this);
    this.ipsecEngine?.setEventBus(this.getBus());
    this.natEngine?.setEventBus(this.getBus());
    if (this._eemEngine) { this._eemEngine.stop(); this._eemEngine.start(); }
  }

  // ── SSH daemon over real TCP ───────────────────────────────────────

  private _sshHandlerMounted = false;

  private mountSshDaemon(): void {
    if (this._sshHandlerMounted) return;
    this._sshHandlerMounted = true;
    // Same gate as `syncSshListener`: a box with no host keys has no SSH
    // server to mount, at boot as much as after a `zeroize`. Binding here
    // unconditionally and gating everywhere else would leave a fresh
    // router listening while `show crypto key mypubkey rsa` says there is
    // no key — the two must not be able to disagree.
    this.remoteAccessListeners().sync();
  }

  /**
   * Le port d'ecoute du serveur SSH. VRP le deplace par `ssh server
   * port`, et la valeur vit dans le gestionnaire — la meme que
   * `display current-configuration` rend et que `display tcp status`
   * annonce. L'ecoute la LIT plutot que d'ecrire 22 en dur, sans quoi la
   * commande serait acceptee, rendue, et sans effet.
   */
  sshListenPort(): number {
    return this.getManagementService().getSsh().port || 22;
  }

  telnetListenPort(): number {
    return this.getManagementService().getTelnet().port || TELNET_DEFAULT_PORT;
  }

  private _remoteAccessListeners: RemoteAccessListeners | null = null;

  private remoteAccessListeners(): RemoteAccessListeners {
    this._remoteAccessListeners ??= new RemoteAccessListeners({
      stack: () => this.tcpv2,
      ssh: {
        wanted: () => this.isSshActive(),
        port: () => this.sshListenPort(),
        onAccept: (socket) => {
          this.buildRouterSshServerHandler().register(socket as unknown as TcpStream, socket.remoteIp);
        },
      },
      telnet: {
        wanted: () => this.telnetAllowedByTransport(),
        port: () => this.telnetListenPort(),
        onAccept: (socket) => {
          this.buildRouterTelnetServerHandler().register(socket as unknown as TcpStream, socket.remoteIp);
        },
      },
    });
    return this._remoteAccessListeners;
  }

  /**
   * The VTY line's authentication mode, vendor-neutral. Cisco writes it
   * as `login` / `login local` / `login authentication`, Huawei as
   * `authentication-mode password|aaa|none`; the store keeps both, and
   * the telnet dialog needs one answer.
   */
  /**
   * Le bloc `line vty` qui gouverne la session en cours d'ouverture.
   * Toutes ces directives — `login`, `password`, `exec-timeout`,
   * `privilege level` — sont des directives de LIGNE, et six lecteurs
   * prenaient le PREMIER bloc declare : sur une machine ou `line vty 0 4`
   * et `line vty 5 15` different, ils repondaient tous pour la premiere
   * plage quelle que soit la ligne prise. Le repli sur le premier bloc
   * subsiste pour une ligne qu'aucun bloc ne couvre.
   */
  private blocVtyCourant(): VtyLineConfig | undefined {
    const idx = this.getSshSessionRegistry().prochaineLigne();
    const parLigne = idx == null ? undefined : this.vtyLineConfig.blocPourLigne(idx);
    return parLigne ?? this.vtyLineConfig.all()[0];
  }

  private resolveVtyLoginMode(): 'none' | 'local' | 'aaa' | 'password' {
    const configured = vtyLoginModeOf(this.blocVtyCourant());
    if (configured !== 'none') return configured;
    const security = this.securityConfig();
    const hasDefaultLoginList = security?.aaaNewModel === true
      && security.aaaMethods.some((entry) => entry.phase === 'authentication' && entry.service === 'login' && entry.listName === 'default');
    return hasDefaultLoginList ? 'aaa' : configured;
  }

  /** Header printed above the telnet credential prompts — IOS wording by default. */
  protected getVtyAuthHeader(): string {
    return this.securityConfig()?.loginMessages().banner ?? 'User Access Verification';
  }

  protected vtyBanners(): VtyBanners { return iosVtyBanners((kind) => this.getBanner(kind)); }

  private buildRouterTelnetServerHandler(): TelnetServerHandler {
    const ctx = new RouterTelnetServerContext({
      hostname: () => this.hostname,
      loginMode: () => this.resolveVtyLoginMode(),
      linePassword: () => {
        const l = this.blocVtyCourant();
        return l?.linePassword ? { value: l.linePassword, algo: l.linePasswordAlgo } : null;
      },
      authHeader: () => this.getVtyAuthHeader(),
      credentialPrompts: () => {
        const messages = this.securityConfig()?.loginMessages();
        return { username: messages?.usernamePrompt ?? 'Username: ', password: messages?.passwordPrompt ?? 'Password: ' };
      },
      authFailureMessage: () => this.securityConfig()?.loginMessages().failMessage ?? '% Login invalid',
      maxAuthAttempts: () => this.securityConfig()?.effectiveLoginAttempts() ?? 3,
      authenticateWithoutPassword: (user) => (this.securityConfig()?.radiusDefaults.optionalPasswords === true
        && this.resolveVtyLoginMode() === 'aaa' && this.accountAdmits(user, 'telnet')
        ? this.authenticateViaAaa(user, '')
        : Promise.resolve(false)),
      loginBanner: () => this.vtyBanners().beforeLogin,
      motd: () => this.vtyBanners().afterLogin,
      admit: (ip, localIp) => this.vtyAdmissionVerdict('telnet', ip, localIp),
      authenticateLocal: (user, password) =>
        this.accountAdmits(user, 'telnet') && this.getCredentialStore().authenticate(user, password),
      authenticateAaa: (user, password) => (this.accountAdmits(user, 'telnet')
        ? this.admitToVtyShell(user, password)
        : Promise.resolve(false)),
      createVtyShell: (user) => this.createVtyShell(user),
      openSession: (user, fromIp, peerPort) => {
        const record = this.getSshSessionRegistry().open({
          user, privilege: this.resolveVtyExecLevel(user || undefined),
          fromIp, authMethod: 'password', localPort: 23, peerPort,
        });
        return record ? { id: record.id, line: record.line } : null;
      },
      noteTerminalType: (id, terminalType) => {
        this.getSshSessionRegistry().setTerminalType(id, terminalType);
      },
      closeSession: (id, reason) => { this.getSshSessionRegistry().close(id, reason); },
      touchSession: (id, bytesIn, bytesOut) => {
        this.getSshSessionRegistry().touch(id, simulationNowMs(), bytesIn, bytesOut);
      },
      idleTimeoutMs: () => this.resolveVtyIdleTimeoutMs(),
      recordAuthFailure: (user, ip) => this.recordSshLogin(user, ip, '', false),
      recordLogin: (user, ip) => this.recordSshLogin(user, ip, '', true, undefined, 23),
    });
    return new TelnetServerHandler(ctx);
  }

  /**
   * `transport input` est une directive de LIGNE, donc l'ecoute suit la
   * reunion des lignes : le serveur reste ouvert tant qu'une vty admet
   * le protocole. Le reglage d'equipement ne sert que de defaut pour les
   * lignes qui n'en declarent pas — sans quoi `line vty 5 15 / transport
   * input none`, la configuration de durcissement la plus courante,
   * fermait le protocole aux vty 0 a 4 qui l'autorisent.
   */
  transportAdmisSurUneVty(kind: 'ssh' | 'telnet'): boolean {
    return this.vtyLineConfig.admetQuelquePart(kind, this.vtyTransportInput);
  }

  private telnetAllowedByTransport(): boolean {
    return this.transportAdmisSurUneVty('telnet');
  }

  private syncSshListener(): void {
    this.remoteAccessListeners().sync();
  }

  /**
   * The synthetic file surface this router serves over a real SFTP
   * channel. A vendor that exposes none (or whose SCP server is off)
   * returns null, and the SSH server context refuses the transfer —
   * the same source `resolveRemoteSftpFsFromDevice` reads, so the two
   * cannot disagree about what a client can pull.
   */
  protected sshSftpFileSource(): RouterSftpSource | null {
    const src = (this as unknown as {
      getSftpFileSource?: () => RouterSftpSource | null;
    }).getSftpFileSource?.();
    return src ?? null;
  }

  private readonly deviceHostKey = new DeviceHostKey();

  protected sshHostKeySpec(): DeviceHostKeySpec {
    return { algorithm: 'ssh-ed25519' };
  }

  protected sshTransportPolicy(): SshTransportPolicy { return {}; }

  protected sshConfiguredTransport(): { chiffrement: string; hmac: string } | null { return null; }

  private readonly sshRsaHostKey = new AdditionalRsaHostKey();

  private sshAdditionalHostKeys(): SshHostKey[] {
    return this.sshRsaHostKey.keysFor(
      this.hostname, this.sshHostKeySpec().algorithm, this.sshTransportPolicy().algorithms?.hostKey);
  }

  private sshHostKey(): SshHostKey {
    return this.deviceHostKey.keyFor(this.hostname, this.sshHostKeySpec());
  }

  private buildRouterSshServerHandler(): SshServerHandler {
    const credentials = this.getCredentialStore();
    const ctx = new RouterSshServerContext({
      limitScope: this,
      hostname: () => this.hostname,
      hostKey: () => this.sshHostKey(),
      additionalHostKeys: () => this.sshAdditionalHostKeys(),
      credentials: () => ({
        authenticate: (n, p) => this.sshPasswordLoginAdmitted(n) && credentials.authenticate(n, p),
        has: (n) => credentials.get(n) !== undefined,
        get: (n) => {
          const a = credentials.get(n);
          return a ? { name: a.name, privilege: a.privilege, secret: a.secret } : undefined;
        },
      }),
      shellKind: () => primaryShellKindFor(this),
      execTarget: () => this as unknown as SshExecTarget,
      sftpSource: () => this.sshSftpFileSource(),
      forcedCommand: (user) => this.sshForcedCommand(user),
      sftpAdmitted: (user) => this.sshSftpAdmitted(user),
      execIdleTimeoutMs: () => this.resolveVtyIdleTimeoutMs(),
      banner: () => this.sshBannerText || null,
      identification: () => this.sshServerIdentification(),
      transportPolicy: () => this.sshTransportPolicy(),
      transportEstablished: (ip, algorithms) => this.getSshSessionRegistry().noteTransport(ip, {
        chiffrement: algorithms.encryptionClientToServer, hmac: algorithms.macClientToServer ?? 'none',
      }),
      motd: () => [this.getBanner('motd'), this.getBanner('exec')].filter((text) => text !== '').join('\n') || null,
      aaaAuthenticate: (n, p) => (this.sshPasswordLoginAdmitted(n)
        ? this.admitToVtyShell(n, p)
        : Promise.resolve(false)),
      accountsLiveElsewhere: () => this.getAaaAuthenticator().loginAsksRemoteServers(),
      // Reuse the exact admission/failure-tracking the cross-vendor bypass
      // used to gate on its own (login block-for / quiet-mode ACL /
      // LoginBlocker) so real-wire SSH enforces the same security policy a
      // Cisco/Huawei device configures via CLI, instead of losing it when
      // the client stops calling checkPassword() directly.
      isClientBlocked: (ip, user) => !this.vtyAdmissionVerdict('ssh', ip).accept
        || (user !== undefined && this.perUserAdmissionRefusal(user, ip) !== null),
      recordAuthFailure: (user, ip) => this.recordSshLogin(user, ip, '', false),
      recordLogin: (user, ip) => {
        if (this.getCredentialStore().get(user) !== undefined) {
          this.getCredentialStore().recordLoginSuccess(user, ip, 'password');
          return;
        }
        this.getSshSessionRegistry().open({
          user, privilege: this.resolveVtyExecLevel(user), fromIp: ip, authMethod: 'password', localPort: 22, peerPort: 0,
        });
      },
      recordLogout: (user, ip) => this.closeWireVtySession(user, ip),
      ...(this.sshPublicKeyAdmitted ? {
        publicKeyAdmitted: (user: string, key: string) =>
          this.accountAdmits(user, 'ssh') && this.sshPublicKeyAdmitted!(user, key),
      } : {}),
    }, () => this.sshServerLimits());
    return new SshServerHandler(ctx);
  }

  private closeWireVtySession(user: string, fromIp: string): void {
    const registry = this.getSshSessionRegistry();
    const live = registry.list()
      .filter((s) => s.user === user && s.fromIp === fromIp && s.state !== 'closed');
    const last = live[live.length - 1];
    if (last) registry.close(last.id, 'logout');
  }

  protected readonly tcpv2: TcpStack;
  public getTcpStack(): TcpStack { return this.tcpv2; }

  /**
   * Open an outbound TCP connection, resolving once the handshake really
   * settles — same contract as `EndHost.tcpConnect`, which a router
   * lacked, so an outbound client running on the CLI (telnet toward
   * another device's VTY) had no way to reach the wire.
   */
  public async tcpConnect(dstIp: string, dstPort: number): Promise<TcpSocket | null> {
    const destination = parseDialAddress(dstIp);
    const port = PortNumber.isValid(dstPort) ? PortNumber.of(dstPort) : null;
    if (!destination || !port) return null;
    const outcome = await this.tcpDial(destination, port);
    return isDialFailure(outcome) ? null : outcome;
  }

  public tcpDial(
    destination: DialAddress, port: PortNumber,
  ): Promise<TcpSocket | TcpDialFailure> {
    return dialTcp(this.tcpv2, destination, port);
  }

  private createPorts(): void {
    const portCount = routerPortCountOverride() ?? this.physicalPortCount();
    const adminDown = this.bootsInterfacesShutdown() && interfacesBootShutdown();
    for (let i = 0; i < portCount; i++) {
      const portName = this.getVendorPortName(i);
      const port = new Port(portName, 'ethernet', undefined, { adminDown });
      port.setAddressListener((iface) => this.reconcileConnectedRoutes(iface));
      this.addPort(port);
    }
  }

  protected bootsInterfacesShutdown(): boolean {
    return false;
  }

  protected physicalPortCount(): number {
    return 4;
  }

  /** Register link-change handlers on all ports to trigger OSPF convergence and DPD */
  /**
   * True when a routing-table entry's egress interface can actually carry
   * traffic. Virtual interfaces (Tunnel, Loopback) need no cable; a
   * physical one needs full operational state (line, admin, and carrier
   * all up — `Port.isOperationallyUp()`), so a route over a severed link
   * OR an administratively shut interface is neither used for forwarding
   * nor shown by `show ip route`, exactly as IOS drops it when the line
   * protocol goes down (docs/PRD-Link-State.md §2.1 P7, §3.1).
   */
  isRouteInterfaceUsable(iface: string): boolean {
    if (iface === '') return false;
    const port = this.ports.get(iface)
      ?? this.ports.get(iface.includes('.') ? iface.slice(0, iface.indexOf('.')) : iface);
    if (!port) return true;
    return iosInterfaceUsable(port, iface, this.ports);
  }

  /**
   * `ip route ... track <N>` resolver — injected by the CLI shell layer,
   * which owns the real `TrackRepository`/`IpSlaRepository` state (same
   * pattern as `ACLEngine.setTimeRangeResolver` above: Router doesn't own
   * this config, just consults it). Wired fresh on every command
   * (`CiscoIOSShell.execute`), since the shell instance — not a fixed
   * router reference — is what's stable across a device's lifetime.
   */
  private routeTrackResolver: ((trackId: string) => boolean) | null = null;
  setRouteTrackResolver(fn: ((trackId: string) => boolean) | null): void { this.routeTrackResolver = fn; }
  /** Whether a `track <id>`-conditioned route is currently usable — true when the route has no track condition, or no resolver is wired yet (no track/IP-SLA config exists). */
  isRouteTrackUp(trackId: string | undefined): boolean {
    if (!trackId) return true;
    if (!this.routeTrackResolver) return true;
    return this.routeTrackResolver(trackId);
  }

  /**
   * Une route est-elle installable dans la table ?
   *
   * C'est LA question que posent le plan de données (`lookupRoute`) et
   * chaque vue de table des deux constructeurs. Elle vivait en trois
   * morceaux recopiés (`isRouteInterfaceUsable(r.iface) &&
   * isRouteTrackUp(r.track)`), et les vues VRP n'en appelaient aucun —
   * si bien qu'une route statique survivait à un `shutdown` sur Huawei
   * alors qu'elle disparaissait sur Cisco, pour la même topologie.
   *
   * `permanent` (IOS `ip route ... permanent`, VRP `ip route-static ...
   * permanent`) est exactement l'exception que ce mot-clé existe pour
   * créer : la route RESTE quand son interface de sortie tombe. Elle
   * était mémorisée sur `RouteEntry` et lue par personne.
   *
   * Ce que `permanent` ne fait PAS, et c'est volontaire : il ne rend pas
   * le trafic acheminable. La route reste dans la table, les paquets
   * partent vers une interface éteinte et se perdent — c'est le trou
   * noir que ce mot-clé provoque sur un vrai routeur, et la raison pour
   * laquelle on s'en méfie. Il ne court-circuite pas non plus `track` :
   * un objet suivi qui tombe est une condition explicite posée par
   * l'opérateur, pas une panne d'interface.
   */
  isRouteUsable(route: {
    iface: string; type?: string; track?: string; permanent?: boolean; nextHop?: IPAddress | null;
  }): boolean {
    if (!this.isRouteTrackUp(route.track)) return false;
    if (route.permanent) return true;
    if (route.iface !== '') return this.isRouteInterfaceUsable(route.iface);
    return this.resolvedHopOf(route) !== null;
  }

  resolveRecursiveNextHop(
    nextHop: IPAddress | null, depth = 0, mayResolve?: (route: RouteEntry) => boolean,
  ): { iface: string; nextHop: IPAddress } | null {
    if (!nextHop || depth > RECURSION_MAX) return null;

    const direct = this.findInterfaceForIP(nextHop);
    if (direct) {
      const name = direct.getName();
      return this.isRouteInterfaceUsable(name) ? { iface: name, nextHop } : null;
    }

    const covering = this.routeCovering(nextHop, mayResolve);
    if (!covering) return null;
    if (covering.iface !== '' && covering.nextHop) {
      return this.isRouteInterfaceUsable(covering.iface)
        ? { iface: covering.iface, nextHop: covering.nextHop }
        : null;
    }
    return this.resolveRecursiveNextHop(covering.nextHop ?? null, depth + 1, mayResolve);
  }

  private resolvedHopOf({ nextHop, type }: { readonly nextHop?: IPAddress | null; readonly type?: string }): { iface: string; nextHop: IPAddress } | null {
    return type === 'bgp' && nextHop ? this.bgpNextHop(nextHop) : this.resolveRecursiveNextHop(nextHop ?? null);
  }

  egressInterfaceOf(route: { type?: string;  iface: string; nextHop?: IPAddress | null }): string {
    return route.iface !== '' ? route.iface : this.resolvedHopOf(route)?.iface ?? '';
  }

  private nextHopTarget(
    nextHop: IPAddress | null | undefined, destination: IPAddress,
  ): IPAddress {
    return nextHop && !nextHop.isUnspecified() ? nextHop : destination;
  }

  private routeCovering(address: IPAddress, mayResolve?: (route: RouteEntry) => boolean): RouteEntry | null {
    let best: RouteEntry | null = null;
    for (const route of this.routingTable) {
      if (!route.nextHop && route.iface === '') continue;
      if (mayResolve === undefined ? route.mask.toCIDR() === 0 : !mayResolve(route)) continue;
      if (!route.network.isInSameSubnet(address, route.mask)) continue;
      if (!best || route.mask.toCIDR() > best.mask.toCIDR()) best = route;
    }
    return best;
  }

  installedRoutes(): RouteEntry[] {
    const best = new Map<string, RouteEntry[]>();
    for (const route of this.routingTable) {
      if (!this.isRouteUsable(route)) continue;
      const key = `${route.network}/${route.mask.toCIDR()}`;
      const tied = best.get(key);
      if (!tied) { best.set(key, [route]); continue; }
      const ad = route.ad ?? 1;
      const bestAd = tied[0].ad ?? 1;
      if (ad < bestAd) best.set(key, [route]);
      else if (ad === bestAd) tied.push(route);
    }
    return [...best.values()].flat();
  }

  private readonly dhcpClientAgent: RouterDhcpClient;

  getDhcpClientAgent(): RouterDhcpClient { return this.dhcpClientAgent; }

  private sendDhcpClientFrame(iface: string, pkt: DHCPPacket, target?: DhcpUnicastTarget): void {
    const addressing = dhcpClientAddressing(pkt, target);
    const datagram = buildUdpDatagram({
      destination: addressing.destination,
      destinationPort: DHCP_SERVER_PORT, sourcePort: DHCP_CLIENT_PORT,
      payload: pkt, payloadBytes: DHCP_WIRE_BYTES,
    });
    this.sendIpv4Packet({
      destination: addressing.destination,
      iface,
      source: addressing.source,
      protocol: IP_PROTO_UDP,
      payload: datagram,
      payloadBytes: datagram.length,
    });
  }

  private _setupPortMonitoring(): void {
    for (const [name, port] of this.ports) this.monitorPort(name, port);
  }

  private monitorPort(name: string, port: Port): void {
    port.onLinkChange((state) => {
      this.pseudowires?.attachmentStateChanged(name);
      this.vpls?.attachmentStateChanged(name);
      this.syncRouteDebug();
      this.emitLinkTrap(name, port, state === 'up');
      if (state === 'up') this.dhcpClientAgent.onLinkUp(name);
      else this.dhcpClientAgent.onLinkDown(name);
      if (state === 'up') {
        this.ospfIntegration.onPortUp(name);
        this._ospfAutoConverge();
        // The cable often arrives AFTER the address is configured, so
        // the advertisement from `configureInterface` went nowhere.
        this.ipv6Engine.advertiseOnInterface(name);
      } else {
        this.ipsecEngine?.onPortDown(name);
        this.ospfIntegration.onPortDown(name);
        this._ospfAutoConverge();
        // EIGRP declares the neighbours on a dead interface down at
        // once, without waiting out their hold time — IOS logs it as
        // '%DUAL-5-NBRCHANGE … is down: interface down'.
        this.dynamicRouting?.onInterfaceDown(name);
        this.ripOnInterfaceDown(name);
      }
      if (this.dynamicRouting?.hasActive()) this.convergeDynamicRouting();
      this.tunnels.refresh();
    });
  }

  // ─── Reactive (Phase 5.8) ─────────────────────────────────────

  /** Inject (or replace) the scheduler used by routerTimers and waitForEvent. */
  setScheduler(scheduler: IScheduler | null): void {
    this.routerScheduler = scheduler;
  }

  /** Return the active scheduler — injected one, or the singleton default. */
  protected unreachableRateLimitDefaultMs(): number | null {
    return null;
  }

  protected icmpv6ErrorIntervalDefault(): TokenBucketSetting | null {
    return null;
  }

  protected getRouterScheduler(): IScheduler {
    return this.routerScheduler ?? this.getScheduler();
  }

  protected override clockScheduler(): IScheduler {
    return this.getRouterScheduler();
  }

  protected restartNtp(): void {}

  override powerOn(): void {
    const booting = !this.getIsPoweredOn();
    if (booting) {
      this.shell.beginBoot?.(this);
      this.restartNtp();
    }
    super.powerOn();
    if (booting) {
      this.shell.bootFromNvram?.(this);
      this.ospfIntegration.machineStarted();
    }
  }

  override dispose(): void {
    this.shell.getLoggingConfig?.().detachFromBus();
    this.shell.releaseCommandTable?.();
    this.ospfIntegration?.dispose();
    this.routerTimers.clearAll();
    this.cbacSweep = null;
    super.dispose();
  }

  /** Identity payload for host.* events emitted by this router. */
  protected routerRef(): { deviceId: string; hostname?: string } {
    return { deviceId: this.id, hostname: this.name };
  }

  protected emitArpLearned(payload: {
    ip: string; mac: string; iface: string; source: 'reply' | 'gratuitous' | 'request' | 'static';
  }): void {
    this.getBus().publish({
      topic: 'host.arp.entry-learned',
      payload: { ...this.routerRef(), ...payload },
    });
  }

  protected emitArpRequestSent(iface: string, targetIp: string): void {
    this.getBus().publish({
      topic: 'host.arp.request-sent',
      payload: { ...this.routerRef(), iface, targetIp },
    });
  }

  protected emitIcmpEchoSent(payload: {
    fromIp: string; toIp: string; id: number; seq: number; ttl: number; size: number;
  }): void {
    this.getBus().publish({
      topic: 'host.icmp.echo-sent',
      payload: { ...this.routerRef(), ...payload },
    });
  }

  protected emitIcmpEchoReply(payload: {
    fromIp: string; toIp: string; id: number; seq: number; ttl: number; rttMs: number;
  }): void {
    this.getBus().publish({
      topic: 'host.icmp.echo-reply',
      payload: { ...this.routerRef(), ...payload },
    });
  }

  protected emitIcmpEchoTimeout(payload: { toIp: string; id: number; seq: number }): void {
    this.getBus().publish({
      topic: 'host.icmp.echo-timeout',
      payload: { ...this.routerRef(), ...payload },
    });
  }

  protected emitIcmpEchoFailed(payload: {
    fromIp: string; toIp: string; id: number; seq: number; reason: string;
  }): void {
    this.getBus().publish({
      topic: 'host.icmp.echo-failed',
      payload: { ...this.routerRef(), ...payload },
    });
  }

  /**
   * Create a virtual port (loopback, tunnel, subinterface, etc.).
   * Returns true if created successfully.
   * @internal Used by CLI shells
   */
  private findSubinterfaceForVlan(parentName: string, vid: number): string | null {
    const prefix = `${parentName}.`;
    for (const [name, port] of this.ports) {
      if (!name.startsWith(prefix)) continue;
      const vlan = (port as unknown as { encapsulation?: { vlan?: number } }).encapsulation?.vlan;
      if (vlan === vid) return name;
    }
    return null;
  }

  private interfaceUsable(name: string): boolean {
    const port = this.ports.get(name);
    return port !== undefined && iosInterfaceUsable(port, name, this.ports);
  }

  override sendFrame(portName: string, frame: EthernetFrame): boolean {
    const dotIdx = portName.indexOf('.');
    if (dotIdx > 0) {
      const parent = portName.slice(0, dotIdx);
      const subif = this.ports.get(portName);
      const vlan = (subif as unknown as { encapsulation?: { vlan?: number } } | undefined)?.encapsulation?.vlan;
      if (vlan !== undefined && this.ports.has(parent)) {
        const tagged: TaggedEthernetFrame = { ...frame, dot1q: makeVlanTag({ vid: vlan }) };
        return super.sendFrame(parent, tagged);
      }
    }
    return super.sendFrame(portName, frame);
  }

  _createVirtualInterface(name: string): boolean {
    if (this.ports.has(name)) return true; // already exists
    const port = new Port(name, 'ethernet', undefined,
      { socketless: interfaceHasNoSocket(name), carrierless: /^Loopback/i.test(name) });
    port.setUp(true); // virtual interfaces are always up
    // Une loopback n'a pas de lien dont déduire sa bande passante : IOS
    // lui donne les siennes, et ce sont celles-là que `show interfaces`
    // affiche. Les poser sur le port plutôt que dans le rendu laisse
    // `bandwidth`/`delay`/`mtu` continuer de les surcharger par la voie
    // normale — un défaut n'est pas une constante d'affichage.
    if (/^Loopback/i.test(name)) {
      port.inheritLinkCharacteristics({
        mtu: LOOPBACK_MTU, bandwidthKbps: LOOPBACK_BW_KBPS, delayUs: LOOPBACK_DELAY_US,
      });
    }
    const dot = name.indexOf('.');
    if (dot > 0) {
      const parent = this.ports.get(name.slice(0, dot));
      if (parent) port.setMAC(parent.getMAC());
    }
    port.setAddressListener((iface) => this.reconcileConnectedRoutes(iface));
    if (isTunnelInterface(name)) this.tunnels.adopt(port);
    this.addPort(port);
    if (isTunnelInterface(name)) {
      this.initializeTunnelPort(port);
      this.monitorPort(name, port);
      return true;
    }
    // Register OSPF monitor
    port.onLinkChange((state) => {
      if (state === 'up') this._ospfAutoConverge();
    });
    return true;
  }

  protected abstract getGreAgent(): GreAgent;

  protected unconfiguredTunnelEncapsulation(): TunnelEncapsulation { return 'none'; }

  protected initializeTunnelPort(_port: Port): void {}

  readonly tunnels: TunnelInterfaces = new TunnelInterfaces({
    settingsOf: (iface) => tunnelSettingsFrom(
      this._getOSPFExtraConfig().pendingIfConfig.get(iface) as StoredTunnelConfig | undefined,
      this.unconfiguredTunnelEncapsulation()),
    ports: () => this.ports,
    isInterfaceUsable: (iface) => this.interfaceUsable(iface),
    isAdministrativelyUp: (iface) => this.ports.get(iface)?.isAdminDown() === false,
    underlayInterfaceTowards: (destination, vrf) => this.runInVrf(vrf, () => {
      const iface = this.lookupRoute(destination)?.iface;
      return iface !== undefined && this.isRouteInterfaceUsable(iface) ? iface : null;
    }),
    gre: () => this.getGreAgent(),
    isProtected: (iface) => this.ipsecEngine?.protectsTunnel(iface) === true,
    seal: (iface, packet) => this.sealTunnelled(iface, packet),
    isSealed: (packet) => packet.protocol === IP_PROTO_ESP || packet.protocol === IP_PROTO_AH,
    sendUnderlay: (packet, vrf) => this.runInVrf(vrf, () => this.sendTunnelledPacket(packet)),
    nbmaAddressFor: (iface, nextHop) => this.nbmaAddressFor(iface, nextHop),
    multicastNbmaAddresses: (iface) => this.getNhrpService().multicastNbmaAddresses(iface)
      .flatMap((address) => IPAddress.tryParse(address) ?? []),
    stateChanged: (iface, state) => this.tunnelStateChanged(iface, state),
    receiveNhrp: (iface, sender, payload) => {
      const { sourceInterface } = this.tunnels.state(iface);
      if (sourceInterface !== null) this.receiveNhrpPacket(sourceInterface, sender.toString(), payload as NhrpPacket);
    },
    every: (milliseconds, work) => this.routerTimers.setInterval(work, milliseconds),
    cancel: (timer) => { this.routerTimers.clear(timer); },
  });

  tunnelSettingsChanged(iface: string): void {
    const port = this.ports.get(iface);
    if (port) this.tunnelEncapsulationChanged(iface, port);
    this.tunnels.refresh();
  }

  changeTunnelConfig(iface: string, change: (stored: StoredTunnelConfig) => void): void {
    const pending = this._getOSPFExtraConfig().pendingIfConfig;
    const stored = (pending.get(iface) ?? {}) as StoredTunnelConfig;
    change(stored);
    pending.set(iface, stored as OspfInterfaceSettings);
    this.tunnelSettingsChanged(iface);
  }

  protected tunnelEncapsulationChanged(_iface: string, _port: Port): void {}

  private tunnelRefreshPending = false;

  private nextHopCheckPending = false;

  private routesMoved(): void {
    this.scheduleTunnelRefresh();
    if (this.nextHopCheckPending || this.dynamicRouting?.bgp.isEnabled() !== true) return;
    this.nextHopCheckPending = true;
    queueMicrotask(() => {
      this.nextHopCheckPending = false;
      this.dynamicRouting.nextHopsMoved();
    });
  }

  private bgpNextHop(nextHop: IPAddress): { iface: string; nextHop: IPAddress } | null {
    return this.resolveRecursiveNextHop(nextHop, 0, (route) => route.type !== 'bgp');
  }

  scheduleTunnelRefresh(): void {
    if (this.tunnelRefreshPending || this.tunnels.names().length === 0) return;
    this.tunnelRefreshPending = true;
    queueMicrotask(() => {
      this.tunnelRefreshPending = false;
      this.tunnels.refresh();
    });
  }

  private tunnelStateChanged(iface: string, state: TunnelState): void {
    if (state.reason === 'recursive-routing') {
      this.getLoggingConfig()?.append('notifications', 'tun',
        `${iface} temporarily disabled due to recursive routing`, true, 'RECURDOWN');
    }
    this.ports.get(iface)?._notifyLineProtocolChange(state.up ? 'up' : 'down');
    if (state.up) this.nhrpRegistrar.start(iface);
    else this.nhrpRegistrar.stop(iface);
  }

  private readonly nhrpRegistrar = new NhrpRegistrar({
    serversOf: (iface) => this.getNhrpService().listNhsServers(iface),
    isTunnelUp: (iface) => this.tunnels.state(iface).up,
    holdtimeSeconds: (iface) => this.getNhrpService().getInterface(iface)?.holdtimeSec ?? DEFAULT_NHRP_HOLDTIME_SECONDS,
    register: (iface, server) => {
      const { sourceInterface } = this.tunnels.state(iface);
      const own = this.ports.get(iface)?.getIPAddress();
      if (sourceInterface === null || !own) return;
      this.getNhrpService().markNhsRegistered(iface, server, false);
      this.getNhrpEngine().sendRegistrationRequest(sourceInterface, iface, own.toString(), server);
    },
    after: (milliseconds, work) => this.routerTimers.setTimeout(work, milliseconds),
    cancel: (timer) => { this.routerTimers.clear(timer); },
  });

  registerWithNextHopServers(iface: string): void { this.nhrpRegistrar.start(iface); }

  private sealTunnelled(iface: string, packet: IPv4Packet): readonly IPv4Packet[] {
    const engine = this.ipsecEngine;
    const entry = engine?.tunnelProtectionEntry(iface, packet);
    if (!engine || !entry) return [];
    const sealed = engine.processOutbound(packet, iface, entry);
    if (sealed) return sealed;
    if (engine.consumeClearTextFallback()) return [packet];
    if (engine.lastEncapICMP) {
      const { mtu, originalPkt } = engine.lastEncapICMP;
      engine.lastEncapICMP = null;
      const ingress = this.lookupRoute(originalPkt.sourceIP)?.iface;
      if (ingress !== undefined) this.sendICMPError(ingress, originalPkt, 'destination-unreachable', 4, mtu);
    }
    return [];
  }

  private sendTunnelledPacket(packet: IPv4Packet): boolean {
    const route = this.lookupRoute(packet.destinationIP);
    const egress = route === null ? undefined : this.ports.get(route.iface);
    if (!route || !egress) return false;
    for (const carried of this.throughCryptoMap(packet, route.iface)) {
      if ((carried.flags & IPV4_FLAG_DF) !== 0 && carried.totalLength > egress.getMTU()) return false;
      this.counters.ifOutOctets += carried.totalLength;
      this.sendIpv4FrameArpAware(route.iface, carried, this.nextHopTarget(route.nextHop, packet.destinationIP));
    }
    return true;
  }

  private nbmaAddressFor(iface: string, nextHop: IPAddress): IPAddress | null {
    const nhrp = this.getNhrpService();
    const known = (): string | undefined => nhrp.lookupBinding(iface, nextHop.toString())?.nbmaAddress;
    if (known() === undefined) this.askNhsFor(iface, nextHop);
    const hub = nhrp.listNhsServers(iface)[0]?.address;
    const address = known() ?? (hub === undefined ? undefined : nhrp.lookupBinding(iface, hub)?.nbmaAddress);
    return address === undefined ? null : IPAddress.tryParse(address);
  }

  private askNhsFor(iface: string, nextHop: IPAddress): void {
    const { sourceInterface } = this.tunnels.state(iface);
    const own = this.ports.get(iface)?.getIPAddress();
    if (sourceInterface === null || !own) return;
    this.getNhrpEngine().sendResolutionRequest(sourceInterface, iface, own.toString(), nextHop.toString());
  }

  private linkAddressOf(iface: string, nextHop: IPAddress): MACAddress | null {
    return this.tunnels.isManaged(iface)
      ? this.tunnels.linkAddressFor(iface, nextHop)
      : this.arpTable.get(nextHop.toString())?.mac ?? null;
  }

  private readonly openedFromEsp = new WeakSet<IPv4Packet>();

  private deliverDecrypted(inPort: string, outer: IPv4Packet, inner: IPv4Packet): void {
    if (this.tunnels.receiveOpened(outer, inner)) return;
    this.openedFromEsp.add(inner);
    this.processIPv4(inPort, inner, true);
  }

  private static readonly TUNNELLING_PROTOCOLS: ReadonlySet<number> =
    new Set([IP_PROTO_GRE, IP_PROTO_IPIP, IP_PROTO_IPV6_IN_IPV4]);

  /**
   * `no interface Tunnel0`. Only virtual interfaces can be removed — a
   * physical port is soldered on, and IOS refuses just as flatly.
   *
   * Removing the port is not enough: anything still pointing at it would
   * be left holding a name that resolves to nothing. Static routes via
   * the interface go, and so does a `debug` scoped to it — an operator
   * who deletes the interface they were watching should not be left with
   * a flag aimed at a ghost.
   */
  _removeVirtualInterface(name: string): boolean {
    const port = this.ports.get(name);
    if (!port) return false;
    if (!/^(Loopback|Tunnel|Vlan|Port-channel|Nve|Virtual-Template|Serial)/i.test(name)) return false;

    const cable = port.getCable?.();
    if (cable) cable.disconnect();
    this.ports.delete(name);
    this.routingTable = this.routingTable.filter((r) => r.iface !== name);
    if (this.tunnels.isManaged(name)) {
      this.nhrpRegistrar.stop(name);
      this.tunnels.forget(name);
      this._getOSPFExtraConfig().pendingIfConfig.delete(name);
    }

    const debug = this._debugService;
    if (debug) {
      for (const flag of debug.list()) {
        if (flag.scope && flag.scope.toLowerCase() === name.toLowerCase()) debug.disable(flag.category);
      }
    }
    return true;
  }

  /** Vendor-specific interface naming convention */
  protected abstract getVendorPortName(index: number): string;

  protected checksOspfMtu(): boolean { return false; }

  protected ospfRestartDefaults(): OspfRestartDefaults { return RESTART_HELPER_BY_DEFAULT; }

  protected ospfLoopbacksAreFree(): boolean { return false; }

  protected ospfSummaryMetric(): ExternalSummaryRules['metricOf'] { return lowestMetric; }

  protected defaultPreference(source: RouteSourceWithPreference): number { return IOS_DISTANCES[source]; }

  /** Create the vendor-specific CLI shell */
  protected abstract createShell(): IRouterShell;

  getShell(): IRouterShell { return this.shell; }
  getOspfIntegration(): RouterOSPFIntegration { return this.ospfIntegration; }

  /**
   * `exec-timeout` (IOS) or `idle-timeout` (VRP) of the VTY line, in
   * milliseconds. Real IOS hangs an
   * idle EXEC session up on the line's own timer; `exec-timeout 0 0`
   * (both fields zero) disables it, as does an unconfigured line here.
   */
  private resolveVtyIdleTimeoutMs(): number | null {
    return lineIdleTimeoutMs(this.blocVtyCourant());
  }

  /**
   * The EXEC level an incoming VTY session opens at. Real IOS: a
   * `privilege level N` on the line OVERRIDES the authenticated account's
   * own level; with none configured the account's level applies. Without
   * a login name there is nothing to look up, so the line starts at 1.
   */
  /**
   * Le niveau auquel une session s'ouvre sur la CONSOLE.
   *
   * Meme regle que `resolveVtyExecLevel`, et c'est le point : le niveau
   * de la LIGNE remplace celui du compte — vers le haut comme vers le
   * bas — et `loginAs` ne lisait que le compte. La regle vivait donc
   * dans le terminal graphique et nulle part ailleurs, si bien qu'une
   * session SSH, telnet ou scriptee ouvrait au mauvais niveau.
   */
  resolveConsoleExecLevel(user?: string): number {
    const lineLevel = this.getConsoleLinePrivilege();
    if (lineLevel != null) return lineLevel;
    if (user === undefined) return 1;
    return this.getCredentialStore().lookup(user)?.privilege ?? 1;
  }

  private readonly authorizedExecLevels = new Map<string, number>();

  private async admitToVtyShell(user: string, password: string): Promise<boolean> {
    this.authorizedExecLevels.delete(user);
    if (!await this.authenticateViaAaa(user, password)) return false;
    const exec = await this.getAaaAuthenticator().authorizeExec(user);
    if (!exec.allowed) return false;
    if (exec.privilegeLevel !== null) this.authorizedExecLevels.set(user, exec.privilegeLevel);
    return true;
  }

  resolveVtyExecLevel(user?: string): number {
    const authorized = user === undefined ? undefined : this.authorizedExecLevels.get(user);
    if (authorized !== undefined) return authorized;
    const lineLevel = this.blocVtyCourant()?.privilege;
    if (lineLevel != null) return lineLevel;
    if (user === undefined) return 1;
    return this.getCredentialStore().lookup(user)?.privilege ?? 1;
  }

  /**
   * A CLI shell dedicated to one remote session. Real VTY semantics: its
   * own mode context, so `configure terminal` over SSH never drags the
   * console into config mode, while the configuration it edits lives on
   * the device and is therefore shared (docs/PRD-SSH-Unification.md §3.2).
   */
  createVtyShell(user?: string): {
    execute(rawInput: string): string | Promise<string>;
    getPrompt(): string;
    getCompletions(line: string): string[];
    lastEndedSession(): boolean;
    lastPendingInput(): PlanPendingInput | null;
    handleInput(value: string): Promise<string>;
    subscribeAsyncOutput(sink: (line: string) => void): () => void;
    dispose(): void;
  } {
    const shell = this.createShell();
    shell.adoptDeviceStores?.(this.shell);
    const view = user === undefined ? null : this.getCredentialStore().lookup(user)?.view ?? null;
    shell.beginExecSession?.(this.resolveVtyExecLevel(user), user, view);
    let ended = false;
    const interaction = new VtyInteraction({
      shell,
      device: this,
      run: (line) => shell.execute(this, line),
      settle: (out) => {
        ended = shell.execSessionClosed?.() === true;
        return out;
      },
    });
    return {
      execute: (rawInput: string) => interaction.execute(rawInput),
      lastPendingInput: () => interaction.lastPendingInput(),
      handleInput: (value: string) => interaction.handleInput(value),
      getPrompt: () => shell.getPrompt(this),
      // The shell's own candidates, so they follow its CLI mode.
      getCompletions: (line: string) => shell.tabCandidates(line, this),
      lastEndedSession: () => ended,
      ...vtySessionStreams(shell, {
        debug: () => this.getVtyDebugSource(),
        syslog: () => this.getLoggingConfig() ?? null,
      }),
    };
  }

  /**
   * The debug registry a VTY session reads from. Cisco's is the one
   * `Router` owns; Huawei keeps a VRP-flavoured registry of its own and
   * overrides this.
   */
  protected getVtyDebugSource(): { subscribe(listener: (line: string) => void): () => void } | null {
    return this.getDebugService();
  }

  /** Get the vendor-specific boot sequence */
  abstract getBootSequence(): string;

  // ─── Interface IP Configuration ──────────────────────────────

  /**
   * Configure an IP on an interface. Automatically adds a connected route.
   */
  reconcileConnectedRoutes(ifName: string): void {
    const port = this.ports.get(ifName);
    this.routingTable = this.routingTable.filter(
      (r) => !(r.type === 'connected' && r.iface === ifName));
    this.routesMoved();
    if (!port) return;

    const addresses = [
      ...(port.getIPAddress() && port.getSubnetMask()
        ? [{ ip: port.getIPAddress() as IPAddress, mask: port.getSubnetMask() as SubnetMask }]
        : []),
      ...port.getSecondaryIPs(),
    ];
    for (const { ip, mask } of addresses) {
      this.routingTable.push({
        network: ip.networkAddress(mask),
        mask,
        nextHop: null,
        iface: ifName,
        type: 'connected',
        ad: 0,
        metric: 0,
        installedAt: this.getMonotonicClockMs(),
      });
    }
  }

  addressOverlapOf(ifName: string, address: IPAddress, mask: SubnetMask): AddressOverlap | null {
    const vrf = this.vrfOfInterface(ifName);
    const others = [...this.ports].flatMap(([name, port]) => (name === ifName || port.isAdminDown() || this.vrfOfInterface(name) !== vrf
      ? [] : connectedPrefixesOfPort(port).map((prefix) => ({ name, ...prefix }))));
    return findAddressOverlap(address, mask, others);
  }

  storedAddressOverlapOf(ifName: string): AddressOverlap | null {
    const port = this.ports.get(ifName);
    if (!port) return null;
    for (const { address, mask } of connectedPrefixesOfPort(port)) {
      const overlap = this.addressOverlapOf(ifName, address, mask);
      if (overlap) return overlap;
    }
    return null;
  }

  configureInterface(ifName: string, ip: IPAddress, mask: SubnetMask, secondary = false): boolean {
    const port = this.ports.get(ifName);
    if (!port) return false;

    if (secondary) {
      port.addSecondaryIP(ip, mask);
    } else {
      port.configureIP(ip, mask);
    }
    this.reconcileConnectedRoutes(ifName);

    Logger.info(this.id, 'router:interface-config',
      `${this.name}: ${ifName} configured ${ip}/${mask.toCIDR()}`);

    // Gratuitous ARP (RFC 5227): announce the address so neighbours
    // refresh stale cache entries — real IOS does this on `ip address`.
    // A dot1q subinterface is never cabled itself: its reachability is the
    // parent's (the frame is tagged and sent through the parent by sendFrame).
    const dotIdx = ifName.indexOf('.');
    const wirePort = dotIdx > 0 ? this.ports.get(ifName.slice(0, dotIdx)) ?? port : port;
    if (wirePort.getCable() !== null && wirePort.getIsUp() && this.subinterfaceAllowsArpBroadcast(ifName)) {
      this.sendFrame(ifName, {
        srcMAC: port.getMAC(),
        dstMAC: MACAddress.broadcast(),
        etherType: ETHERTYPE_ARP,
        payload: {
          type: 'arp', operation: 'request',
          senderMAC: port.getMAC(), senderIP: ip,
          targetMAC: MACAddress.broadcast(), targetIP: ip,
        },
      });
    }

    // Trigger OSPF convergence if OSPF is enabled (needed for Loopback, etc.)
    if (this.ospfIntegration.isOSPFEnabled()) {
      this._ospfAutoConverge();
    }
    return true;
  }

  unconfigureInterface(ifName: string): boolean {
    const port = this.ports.get(ifName);
    if (!port) return false;

    port.clearIP();
    this.reconcileConnectedRoutes(ifName);

    Logger.info(this.id, 'router:interface-config',
      `${this.name}: ${ifName} IP address removed`);

    if (this.ospfIntegration.isOSPFEnabled()) {
      this._ospfAutoConverge();
    }
    return true;
  }

  removeSecondaryAddress(ifName: string, ip: IPAddress, mask: SubnetMask): boolean {
    const port = this.ports.get(ifName);
    if (!port) return false;
    port.removeSecondaryIP(ip);
    const net = ip.getOctets().map((o, i) => o & mask.getOctets()[i]).join('.');
    this.routingTable = this.routingTable.filter(
      r => !(r.type === 'connected' && r.iface === ifName && String(r.network) === net)
    );
    if (this.ospfIntegration.isOSPFEnabled()) this._ospfAutoConverge();
    return true;
  }

  // ─── IPv6 Interface Configuration — delegated to IPv6DataPlane ──

  enableIPv6Routing(): void {
    this.ipv6Engine.enableRouting();
    Logger.info(this.id, 'router:ipv6-enabled', `${this.name}: IPv6 unicast routing enabled`);
  }

  disableIPv6Routing(): void {
    this.ipv6Engine.disableRouting();
    Logger.info(this.id, 'router:ipv6-disabled', `${this.name}: IPv6 unicast routing disabled`);
  }

  isIPv6RoutingEnabled(): boolean { return this.ipv6Engine.isRoutingEnabled(); }

  configureIPv6Interface(ifName: string, address: IPv6Address, prefixLength: number): boolean {
    const configured = this.ipv6Engine.configureInterface(ifName, address, prefixLength);
    if (configured && this.ospfIntegration.isOSPFv3Enabled()) this._ospfAutoConverge();
    return configured;
  }

  // ─── Routing Table Management (Control Plane — RIB) ──────────

  getRoutingTable(): RouteEntry[] {
    return [...this.routingTable];
  }

  addStaticRoute(
    network: IPAddress, mask: SubnetMask, nextHop: IPAddress, metric: number = 0,
    opts?: Partial<Pick<RouteEntry, 'preference' | 'tag' | 'description' | 'track' | 'vpnInstance' | 'permanent' | 'iface'>>,
  ): boolean {
    if (this._routingTableLimit && this.routingTable.length >= this._routingTableLimit.max) {
      Logger.warn(this.id, 'router:routing-table-limit',
        `${this.name}: routing-table limit ${this._routingTableLimit.max} reached, refusing static route to ${network}`);
      return false;
    }
    const iface = this.findInterfaceForIP(nextHop);
    const ifaceName = opts?.iface ?? (iface ? iface.getName() : '');

    const entry: RouteEntry = {
      network, mask, nextHop,
      iface: ifaceName,
      type: 'static',
      ad: opts?.preference ?? this.defaultPreference('static'),
      metric,
      installedAt: this.getMonotonicClockMs(),
      preference: opts?.preference,
      tag: opts?.tag,
      description: opts?.description,
      track: opts?.track,
      vpnInstance: opts?.vpnInstance,
      permanent: opts?.permanent,
      ifaceConfigured: opts?.iface !== undefined ? true : undefined,
    };

    const same = this.routingTable.findIndex((r) => r.type === 'static'
      && r.network.toString() === network.toString()
      && r.mask.toString() === mask.toString()
      && r.nextHop?.toString() === nextHop.toString()
      && (r.ifaceConfigured ? r.iface : undefined) === opts?.iface);
    if (same >= 0) this.routingTable[same] = entry;
    else this.routingTable.push(entry);

    Logger.info(this.id, 'router:route-add',
      `${this.name}: static route ${network}/${mask.toCIDR()} via ${nextHop} metric ${metric}`);
    this.staticRoutesChanged();
    return true;
  }

  _installReverseRoutes(routes: readonly ReverseRoute[]): void {
    const configured = this.routingTable.filter((route) => !route.injectedByIpsec);
    const duplicate = (route: ReverseRoute): boolean => configured.some((known) => known.type === 'static'
      && known.network.equals(route.network) && known.mask.toString() === route.mask.toString() && known.nextHop?.equals(route.nextHop) === true);
    const injected = routes.filter((route) => !duplicate(route)).map((route): RouteEntry => ({
      network: route.network, mask: route.mask, nextHop: route.nextHop, iface: this.findInterfaceForIP(route.nextHop)?.getName() ?? '',
      type: 'static', ad: route.distance, metric: 0, tag: route.tag, installedAt: this.getMonotonicClockMs(), injectedByIpsec: true,
    }));
    this.routingTable = [...configured, ...injected];
    this.staticRoutesChanged();
  }

  addSummaryDiscardRoute(network: IPAddress, mask: SubnetMask): boolean {
    const deja = this.routingTable.some((r) => r.iface === 'Null0'
      && r.network.toString() === network.toString()
      && r.mask.toString() === mask.toString());
    if (deja) return false;
    this.routingTable.push({
      network, mask, nextHop: null, iface: 'Null0',
      type: 'static', ad: 5, metric: 0, installedAt: this.getMonotonicClockMs(),
    });
    return true;
  }

  removeSummaryDiscardRoute(network: IPAddress, mask: SubnetMask): boolean {
    const avant = this.routingTable.length;
    this.routingTable = this.routingTable.filter((r) => !(r.iface === 'Null0'
      && r.ad === 5
      && r.network.toString() === network.toString()
      && r.mask.toString() === mask.toString()));
    return this.routingTable.length < avant;
  }

  removeStaticRoute(network: IPAddress, mask: SubnetMask, nextHop?: IPAddress): boolean {
    const networkStr = network.toString();
    const maskStr = mask.toString();
    const nextHopStr = nextHop?.toString();
    const before = this.routingTable.length;
    this.routingTable = this.routingTable.filter(r => {
      if (r.type !== 'static') return true;
      if (r.network.toString() !== networkStr) return true;
      if (r.mask.toString() !== maskStr) return true;
      if (nextHopStr && r.nextHop?.toString() !== nextHopStr) return true;
      return false;
    });
    const removed = this.routingTable.length < before;
    if (removed) this.staticRoutesChanged();
    return removed;
  }

  private staticRoutesChanged(): void {
    this.ospfIntegration.staticRoutesChanged();
    this.routesMoved();
  }

  removeDefaultRoute(nextHop?: IPAddress): boolean {
    const before = this.routingTable.length;
    this.routingTable = this.routingTable.filter(r =>
      r.type !== 'default' || (nextHop !== undefined && String(r.nextHop) !== String(nextHop)));
    const removed = this.routingTable.length < before;
    if (removed) this.staticRoutesChanged();
    return removed;
  }

  /**
   * `ip route 0.0.0.0 0.0.0.0 <next-hop> [track <n>] [permanent]`.
   *
   * `track` et `permanent` étaient acceptés par l'analyseur et perdus ici :
   * la route par défaut passe par ce chemin plutôt que par
   * `addStaticRoute`, et cette signature ne les portait pas. La route
   * flottante par défaut — la forme la plus courante de tout le suivi
   * d'objets — était donc inconditionnelle, quel que soit l'objet suivi.
   */
  setDefaultRoute(
    nextHop: IPAddress, metric: number = 0,
    opts?: Partial<Pick<RouteEntry, 'preference' | 'tag' | 'description' | 'iface' | 'track' | 'permanent'>>,
  ): boolean {
    this.routingTable = this.routingTable.filter(r =>
      r.type !== 'default' || String(r.nextHop) !== String(nextHop));
    const iface = this.findInterfaceForIP(nextHop);
    const ifaceName = opts?.iface ?? (iface ? iface.getName() : '');

    this.routingTable.push({
      network: new IPAddress('0.0.0.0'),
      mask: new SubnetMask('0.0.0.0'),
      nextHop,
      iface: ifaceName,
      type: 'default',
      ad: opts?.preference ?? this.defaultPreference('static'),
      metric,
      installedAt: this.getMonotonicClockMs(),
      preference: opts?.preference,
      tag: opts?.tag,
      description: opts?.description,
      track: opts?.track,
      permanent: opts?.permanent,
    });
    this.staticRoutesChanged();
    return true;
  }

  /**
   * Longest Prefix Match (LPM) — tiebreaking: prefix → AD → metric.
   *
   * Pure data plane: it reads the RIB and nothing else. Forwarding a
   * packet never runs protocol code, exactly as on real hardware, where
   * the linecard consults a FIB that the control plane downloaded to it.
   * This used to re-converge the dynamic routing engines first, which
   * made every forwarding decision a convergence — and a convergence
   * emits packets, so a packet could beget a convergence that begat more
   * packets. Keeping the RIB current is the control plane's job, and it
   * does it on the events that actually change routing: configuration,
   * interface up/down, and protocol packets arriving from the wire.
   */
  egressInterfaceFor(address: string): string | null {
    if (address.includes(':')) return this.ipv6Engine.resolvePath(new IPv6Address(address))?.iface ?? null;
    return this.lookupRoute(new IPAddress(address))?.iface ?? null;
  }

  _vrfs?: VrfStore;
  _ciscoVrfRoutes?: Map<string, VrfStaticRouteConfig[]>;
  private activeVrf: string | null = null;
  private readonly importedVrfRoutes = new Map<string, VrfRoute[]>();

  vrfOfInterface(iface: string): string | null {
    for (const [name, vrf] of this._vrfs ?? []) if (vrf.interfaces.has(iface)) return name;
    return null;
  }

  runInVrf<T>(vrf: string | null, work: () => T): T {
    const previous = this.activeVrf;
    this.activeVrf = vrf;
    try { return work(); } finally { this.activeVrf = previous; }
  }

  setImportedVrfRoutes(vrf: string, routes: VrfRoute[]): void {
    this.importedVrfRoutes.set(vrf, routes);
  }

  private readonly vrfBgpRedistribution = new Map<string, Set<VpnExportSource>>();

  setVrfBgpRedistribution(vrf: string, sources: Iterable<VpnExportSource>): void {
    this.vrfBgpRedistribution.set(vrf, new Set(sources));
    this.dynamicRouting.bgp.vpnSpeaker()?.sync();
  }

  vrfBgpRedistributionOf(vrf: string): ReadonlySet<VpnExportSource> {
    return this.vrfBgpRedistribution.get(vrf) ?? new Set();
  }

  private vpnHost(): VpnV4DeviceHost {
    return {
      localRouterId: () => this.dynamicRouting.bgp.getRouterId(),
      vrfs: () => this.vpnVrfConfigs(),
      installImported: (vrf, routes) => this.setImportedVrfRoutes(vrf, routes),
      allocateLabel: (vrf) => {
        const lfib = this.getMplsEngine().lfib;
        const label = lfib.allocateLabel();
        lfib.setIlm(label, { kind: 'vrf', vrf });
        return label;
      },
      releaseLabel: (label) => this.getMplsEngine().lfib.releaseLabel(label),
    };
  }

  private vpnVrfConfigs(): VpnVrfConfig[] {
    return [...(this._vrfs ?? [])].map(([name, instance]) => ({
      name, rd: instance.rd ?? null, importRts: instance.rts.import, exportRts: instance.rts.export,
      redistribute: this.vrfBgpRedistributionOf(name),
      localRoutes: this.vrfRouteTable(name).flatMap(route => route.type === 'bgp' ? [] : [{
        network: route.network, prefixLength: route.mask.toCIDR(), source: route.type,
      }]),
    }));
  }

  vrfRouteTable(vrf: string): VrfRoute[] {
    return vrfRoutes(vrf, this.vrfRouteSources());
  }

  vrfMemberAddresses(vrf: string): Array<[string, IPAddress]> {
    return this.vrfRouteSources().memberAddresses(vrf).flatMap(member => [[member.iface, member.address] as [string, IPAddress]]);
  }

  lookupVrfDestination(vrf: string, destination: IPAddress): VrfRoute | null {
    return lookupVrfRoute(vrf, destination, this.vrfRouteSources());
  }

  private vrfRouteSources(): VrfRouteSources {
    return {
      memberAddresses: (vrf) => [...(this._vrfs?.get(vrf)?.interfaces ?? [])].flatMap(iface => {
        const port = this.ports.get(iface);
        const address = port?.getIPAddress();
        const mask = port?.getSubnetMask();
        return address && mask ? [{ iface, address, mask }] : [];
      }),
      staticRoutes: (vrf) => this._ciscoVrfRoutes?.get(vrf) ?? [],
      importedRoutes: (vrf) => this.importedVrfRoutes.get(vrf) ?? [],
      interfaceUsable: (iface) => this.isRouteInterfaceUsable(iface),
    };
  }

  private lookupRoute(destIP: IPAddress): RouteEntry | null {
    if (this.activeVrf !== null) {
      const route = this.lookupVrfDestination(this.activeVrf, destIP);
      return route === null ? null : { ...route, ...(route.vpn ? { vpn: route.vpn } : {}) } as RouteEntry;
    }
    // ECMP: collect every route genuinely tied for best (same prefix
    // length, AD, and metric) instead of freezing on whichever happened
    // to be inserted first, so equal-cost paths actually get used.
    let candidates: RouteEntry[] = [];
    let bestPrefix = -1;
    let bestAd = Infinity;
    let bestMetric = Infinity;
    const destInt = destIP.toUint32();

    for (const route of this.routingTable) {
      if (route.type === 'connected' && this.vrfOfInterface(route.iface) !== null) continue;
      if (!this.isRouteInterfaceUsable(route.iface)) {
        // Interface went down — clear any IPSec SAs using this interface
        // (mirrors IOS: "line protocol down" triggers SA teardown)
        // Le démontage porte sur l'INTERFACE, pas sur la route : il a
        // donc lieu même pour une route `permanent`, qui elle survit.
        if (this.ipsecEngine) {
          this.ipsecEngine.clearSAsForInterface(route.iface);
        }
      }
      if (!this.isRouteUsable(route)) continue;

      const netInt = route.network.toUint32();
      const maskInt = route.mask.toUint32();
      const prefix = route.mask.toCIDR();

      if ((destInt & maskInt) !== (netInt & maskInt)) continue;

      if (prefix > bestPrefix
        || (prefix === bestPrefix && route.ad < bestAd)
        || (prefix === bestPrefix && route.ad === bestAd && route.metric < bestMetric)) {
        bestPrefix = prefix;
        bestAd = route.ad;
        bestMetric = route.metric;
        candidates = [route];
      } else if (prefix === bestPrefix && route.ad === bestAd && route.metric === bestMetric) {
        candidates.push(route);
      }
    }

    if (candidates.length === 0) return null;
    if (candidates.length === 1) return this.forwardable(candidates[0]);
    // Le plafond du protocole s'applique ICI, sur le groupe de chemins à
    // égalité, et non route par route : `maximum-paths` borne un NOMBRE
    // DE CHEMINS vers une destination, pas la validité d'une route.
    const plafond = this.maximumPathsFor(candidates[0].type);
    const retenus = candidates.length > plafond ? candidates.slice(0, plafond) : candidates;
    if (retenus.length === 1) return this.forwardable(retenus[0]);
    return this.forwardable(retenus[this.ecmpCursor++ % retenus.length]);
  }

  private forwardable(route: RouteEntry): RouteEntry {
    if (route.iface !== '') return route;
    const resolved = this.resolvedHopOf(route);
    if (!resolved) return route;
    return { ...route, iface: resolved.iface, nextHop: resolved.nextHop };
  }

  private findInterfaceForIP(targetIP: IPAddress): Port | null {
    for (const [, port] of this.ports) {
      const ip = port.getIPAddress();
      const mask = port.getSubnetMask();
      if (ip && mask && ip.isInSameSubnet(targetIP, mask)) return port;
      for (const e of port.getSecondaryIPs()) {
        if (e.ip.isInSameSubnet(targetIP, e.mask)) return port;
      }
    }
    return null;
  }

  private peerOnSameSubnet(portName: string, peerIP: IPAddress): boolean {
    const port = this.ports.get(portName);
    if (!port) return false;
    const ip = port.getIPAddress();
    const mask = port.getSubnetMask();
    if (ip && mask && ip.isInSameSubnet(peerIP, mask)) return true;
    return port.getSecondaryIPs().some((e) => e.ip.isInSameSubnet(peerIP, e.mask));
  }

  // ─── IPv6 Routing Table Management — delegated to IPv6DataPlane ─

  getIPv6RoutingTable() { return this.ipv6Engine.getRoutingTable(); }

  addIPv6StaticRoute(
    prefix: IPv6Address, prefixLength: number, nextHop: IPv6Address | null, metric: number = 0,
    opts?: { iface?: string; preference?: number },
  ): boolean {
    const ifaceName = opts?.iface
      ?? (nextHop ? this._findInterfaceForIPv6(nextHop)?.getName() : undefined) ?? '';
    const entry = this.ipv6Engine.addStaticRoute(
      prefix.getNetworkPrefix(prefixLength), prefixLength, nextHop, ifaceName, metric, opts?.iface !== undefined);
    if (opts?.preference !== undefined) { entry.preference = opts.preference; entry.ad = opts.preference; }
    this.ospfIntegration.staticRoutesChanged();
    Logger.info(this.id, 'router:ipv6-route-add',
      `${this.name}: static route ${prefix}/${prefixLength} via ${nextHop} metric ${metric}`);
    return true;
  }

  removeIPv6StaticRoute(prefix: IPv6Address, prefixLength: number, exit?: { nextHop?: IPv6Address; iface?: string }): boolean {
    const removed = this.ipv6Engine.removeStaticRoutes(prefix.getNetworkPrefix(prefixLength), prefixLength, exit);
    if (removed) this.ospfIntegration.staticRoutesChanged();
    return removed;
  }

  setIPv6DefaultRoute(
    nextHop: IPv6Address, metric: number = 0,
    opts?: { iface?: string; preference?: number },
  ): boolean {
    const ifaceName = opts?.iface ?? this._findInterfaceForIPv6(nextHop)?.getName() ?? '';
    this.ipv6Engine.setDefaultRoute(nextHop, ifaceName, metric);
    const table = this.ipv6Engine.getRoutingTableInternal();
    const entry = table[table.length - 1];
    if (entry && opts?.preference !== undefined) { entry.preference = opts.preference; entry.ad = opts.preference; }
    this.ospfIntegration.staticRoutesChanged();
    return true;
  }

  private _findInterfaceForIPv6(targetIP: IPv6Address): Port | null {
    for (const [, port] of this.ports) {
      if (!port.isIPv6Enabled()) continue;
      for (const entry of port.getIPv6Addresses()) {
        if (entry.address.isInSameSubnet(targetIP, entry.prefixLength)) {
          return port;
        }
      }
    }
    return null;
  }

  getNeighborCache() { return this.ipv6Engine.getNeighborCache(); }

  /**
   * `ipv6 traffic-filter` on an interface. The base router has no IPv6
   * access lists at all, so it filters nothing; a platform that has them
   * says where the binding lives by overriding `getIpv6TrafficFilter`,
   * which keeps ONE store — the one the running-config renders.
   */
  protected getIpv6TrafficFilter(_iface: string): { name: string; direction: 'in' | 'out' } | null {
    return null;
  }

  private ipv6AclContext(): import('./router/Ipv6AclEngine').Ipv6AclContext {
    return {
      log: (ev) => { Logger.info(this.id, 'router:ipv6-acl-log', formatIpv6AclLogMessage(ev)); },
      now: () => this.getSystemClockMs(),
      timeRangeActive: (name, now) => {
        const sec = this.securityConfig();
        const tr = sec?.timeRanges.get(name);
        if (!tr) return false;
        return isTimeRangeActive(tr, this.wallDateAt(now));
      },
    };
  }

  private ipv6FilterPermits(iface: string, direction: 'in' | 'out', pkt: IPv6Packet): boolean {
    const binding = this.getIpv6TrafficFilter(iface);
    if (!binding || binding.direction !== direction) return true;
    const acl = this.ipv6AccessLists.find((a) => a.name === binding.name);
    return evaluateIpv6Acl(acl, pkt, this.ipv6AclContext()) === 'permit';
  }

  /** What the IPv6 data plane has actually counted. */
  getIpv6Counters() { return this.ipv6Engine.getIpv6Counters(); }
  _clearIpv6Counters(): void { this.ipv6Engine.clearIpv6Counters(); }

  /**
   * One ICMPv6 Echo Request for IP SLA / NQA. It goes through the very
   * `resolveEgress`/`sendEchoRequest` pair `ping ipv6` uses, so a probe
   * and a ping cannot disagree about whether a target is reachable.
   */
  private sendIpSlaIcmpv6Echo(r: {
    destination: string; identifier: number; sequence: number;
    dataSize: number; sourceInterface: string | null; sourceIp: string | null;
  }): { sourceIp: string } | null {
    let source = r.sourceIp ?? undefined;
    if (!source && r.sourceInterface) {
      const port = this.ports.get(r.sourceInterface);
      const addr = port?.getGlobalIPv6() ?? port?.getLinkLocalIPv6();
      if (!addr) return null;
      source = addr.toString();
    }
    const target = new IPv6Address(r.destination);
    const egress = this.ipv6Engine.resolveEgress(target, source);
    if (!egress) return null;
    this.ipv6Engine.sendEchoRequest(
      egress, target, r.identifier, r.sequence, Math.max(0, r.dataSize));
    return { sourceIp: egress.sourceIP.toString() };
  }

  /** The clock an entry's `timestamp` is expressed in. */
  getNeighborCacheNow(): number { return this.ipv6Engine.neighborCacheNow(); }

  /** `clear ipv6 neighbors` / `reset ipv6 neighbors` — a command that
   *  promises to reset something has to reset it. */
  _clearNeighborCache(): void { this.ipv6Engine.clearNeighborCache(); }

  // ─── Performance Counters ─────────────────────────────────────

  getCounters(): RouterCounters {
    return { ...this.counters };
  }

  resetCounters(): void {
    for (const key of Object.keys(this.counters) as (keyof RouterCounters)[]) {
      this.counters[key] = 0;
    }
  }

  // ═══════════════════════════════════════════════════════════════
  // RIPv2 Engine — delegated to RouterRIPEngine
  // ═══════════════════════════════════════════════════════════════

  protected ripRoutePolicies(): import('./router/policy/iosInterfacePolicies').IosRoutePoliciesOnInterfaces | null { return null; }

  enableRIP(config?: Partial<import('./router/RouterRIPEngine').RIPConfig>) { this.ripEngine.enable(config); }
  disableRIP() { this.ripEngine.disable(); }
  isRIPEnabled() { return this.ripEngine.isEnabled(); }
  getRIPConfig() { return this.ripEngine.getConfig(); }
  getRIPRoutes() { return this.ripEngine.getRoutes(); }
  getRIPUpdateSources() { return this.ripEngine.getUpdateSources(); }
  ripOnInterfaceDown(iface: string) { this.ripEngine.onInterfaceDown(iface, this.getPort(iface)); }
  ripAdvertiseNetwork(network: IPAddress, mask: SubnetMask) { this.ripEngine.advertiseNetwork(network, mask); }
  ripWithdrawNetwork(network: IPAddress) { this.ripEngine.withdrawNetwork(network); }
  ripConfigure(config: Partial<import('./router/RouterRIPEngine').RIPConfig>) { this.ripEngine.configure(config); }
  ripSetPassiveInterface(iface: string) { this.ripEngine.setPassiveInterface(iface); }
  ripRemovePassiveInterface(iface: string) { this.ripEngine.removePassiveInterface(iface); }
  ripSetInterfaceSplitHorizon(iface: string, on: boolean | null) { this.ripEngine.setInterfaceSplitHorizon(iface, on); }
  ripSplitHorizonOn(iface: string) { return this.ripEngine.splitHorizonOn(iface); }
  ripSendVersionOn(iface: string): string | null {
    return this.getPort(iface)?.getRipSendVersion() ?? null;
  }
  ripReceiveVersionOn(iface: string): string | null {
    return this.getPort(iface)?.getRipReceiveVersion() ?? null;
  }
  ripAuthKeyChainOn(iface: string): string | null {
    return this.getPort(iface)?.getRipAuthKeyChain() ?? null;
  }

  ripAuthOn(iface: string): { mode: 'md5' | 'text'; keyId: number; key: string } | null {
    const port = this.getPort(iface);
    const chainName = port?.getRipAuthKeyChain();
    if (!chainName) return null;
    const mode = port?.getRipAuthMode() === 'text' ? 'text' : 'md5';
    const key = this.ipSlaKeyChains()?.sendKey(chainName, this.getSystemClockMs());
    return key?.keyString ? { mode, keyId: key.id, key: key.keyString } : { mode, keyId: 0, key: '' };
  }

  ripAcceptAuthOn(iface: string, keyId: number): { mode: 'md5' | 'text'; keyId: number; key: string } | null {
    const port = this.getPort(iface);
    const chainName = port?.getRipAuthKeyChain();
    if (!chainName) return null;
    const key = this.ipSlaKeyChains()?.acceptKey(chainName, keyId, this.getSystemClockMs());
    return key?.keyString ? { mode: port?.getRipAuthMode() === 'text' ? 'text' : 'md5', keyId: key.id, key: key.keyString } : null;
  }
  ripSetPreference(preference: number | undefined): void { this.ripEngine.setPreference(preference); }
  ripSetRedistribution(source: import('./router/RouterRIPEngine').RIPRedistSourceArg, metric?: number, routePolicy?: string) { this.ripEngine.setRedistribution(source, metric, routePolicy); }
  ripRemoveRedistribution(source: import('./router/RouterRIPEngine').RIPRedistSourceArg) { this.ripEngine.removeRedistribution(source); }
  ripSetDefaultMetric(metric: number | null) { this.ripEngine.setDefaultMetric(metric); }
  ripSetDefaultInformationOriginate(on: boolean) { this.ripEngine.setDefaultInformationOriginate(on); }

  /**
   * Avance l'horloge de la simulation de `seconds`, pour observer une
   * mise à jour périodique, l'expiration d'une route ou un ramassage
   * sans attendre le temps réel. L'horloge est PARTAGÉE — le temps passe
   * pour tout le monde — mais aucun équipement ne touche l'état d'un
   * autre : ce que les voisins en apprennent leur vient des paquets que
   * ce routeur met sur le fil.
   */
  async processTimers(seconds: number): Promise<void> {
    const ms = Math.max(0, seconds) * 1000;
    const clock = Router.simulationClock();
    this.ripEngine.followScheduler();
    this.convergeDynamicRouting();
    clock.advance(ms);
    this.convergeDynamicRouting();
  }

  private static simulationClock(): VirtualTimeScheduler {
    const current = getDefaultScheduler();
    if (current instanceof VirtualTimeScheduler) return current;
    const fresh = new VirtualTimeScheduler();
    __setDefaultScheduler(fresh);
    return fresh;
  }

  /** Real dynamic-routing engines (EIGRP/BGP) + topology adapter. */
  getDynamicRouting() { return this.dynamicRouting; }
  getEIGRPEngine() { return this.dynamicRouting.eigrp; }
  getBGPEngine() { return this.dynamicRouting.bgp; }
  /** Recompute EIGRP/BGP adjacencies+routes from real topology. */
  convergeDynamicRouting() { this.dynamicRouting.converge(); }

  /**
   * A powered-off router stops talking. EIGRP's Hello timer would
   * otherwise keep multicasting from a chassis with no power — and, in a
   * long-lived process, keep doing so forever, since nothing else ever
   * releases it.
   */
  override powerOff(): void {
    this.dynamicRouting?.shutdownTimers();
    this._sshSessionRegistry?.closeWhere(() => true, 'power-off');
    super.powerOff();
    this.ipsecEngine?.clearAllSAs();
  }

  // ─── FHRP data plane (HSRP/VRRP/GLBP) ─────────────────────────
  //
  // Vendor subclasses override to expose their agents; the base router
  // then accepts frames sent to owned virtual MACs, answers ARP for
  // VIPs, and treats owned VIPs as local addresses.

  protected fhrpDataPlanes(): FhrpDataPlane[] { return []; }

  private fhrpVipArpOwner(iface: string, targetIp: string, requesterIp: string): string | null {
    for (const agent of this.fhrpDataPlanes()) {
      const mac = agent.vipArpOwner(iface, targetIp, requesterIp);
      if (mac) return mac;
    }
    return null;
  }

  private fhrpOwnsVirtualMac(iface: string, dstMac: string): boolean {
    return this.fhrpDataPlanes().some(a => a.ownsVirtualMac(iface, dstMac));
  }

  private fhrpOwnsVip(iface: string, ip: string): boolean {
    return this.fhrpDataPlanes().some(a => a.ownsVip(iface, ip));
  }

  /**
   * Answer an ARP request for an owned VIP with the virtual MAC
   * (RFC 2281 §5.3, RFC 5798 §8.1.2). The reply is sourced from the
   * virtual MAC so switches learn the virtual path. Single lookup —
   * GLBP's load-balancing cursor advances once per request.
   */
  private answerFhrpVipArp(portName: string, arp: ARPPacket): boolean {
    const mac = this.fhrpVipArpOwner(
      portName, arp.targetIP.toString(), arp.senderIP.toString());
    if (!mac) return false;
    const vmac = new MACAddress(mac);
    const reply: ARPPacket = {
      type: 'arp', operation: 'reply',
      senderMAC: vmac, senderIP: arp.targetIP,
      targetMAC: arp.senderMAC, targetIP: arp.senderIP,
    };
    this.sendFrame(portName, {
      srcMAC: vmac, dstMAC: arp.senderMAC,
      etherType: ETHERTYPE_ARP, payload: reply,
    });
    return true;
  }

  /**
   * True unless `subif` is a Huawei `dot1q termination vid` sub-interface
   * with ARP broadcast left disabled (VRP's default). Cisco sub-interfaces
   * (`encapsulation dot1Q`) never set `dot1qVlan`, so they always pass.
   */
  private subinterfaceAllowsArpBroadcast(subif: string): boolean {
    const subPort = this.ports.get(subif) as unknown as
      { dot1qVlan?: number; arpBroadcastEnabled?: boolean } | undefined;
    if (subPort?.dot1qVlan === undefined) return true;
    return !!subPort.arpBroadcastEnabled;
  }

  // ─── Data Plane: Phase A — Frame Handling (L2 → dispatch) ─────

  protected handleFrame(portName: string, frame: EthernetFrame): void {
    if (this.pseudowires?.attaches(portName)) {
      this.pseudowires.ingress(portName, frame);
      return;
    }
    if (this.vpls?.attaches(portName)) {
      this.vpls.ingress(portName, frame);
      return;
    }
    const tag = (frame as TaggedEthernetFrame).dot1q;
    if (tag) {
      const subif = this.findSubinterfaceForVlan(portName, tag.vid);
      if (subif) {
        // Huawei VRP: a `dot1q termination vid` sub-interface drops ARP
        // broadcasts unless `arp broadcast enable` was configured on it —
        // real hardware behaviour distinct from Cisco's `encapsulation
        // dot1Q`, which floods ARP on a sub-interface unconditionally.
        // `dot1qVlan` is only ever set by the Huawei command handler, so it
        // doubles as the marker distinguishing the two.
        if (frame.etherType === ETHERTYPE_ARP && frame.dstMAC.isBroadcast()
          && !this.subinterfaceAllowsArpBroadcast(subif)) {
          return;
        }
        portName = subif;
        frame = {
          srcMAC: frame.srcMAC, dstMAC: frame.dstMAC,
          etherType: frame.etherType, payload: frame.payload,
        };
      }
    }

    const port = this.ports.get(portName);
    if (!port) return;

    const delivery = this.getLinkLayer().deliver(portName, frame);
    if (!delivery) return;

    this.runInVrf(this.vrfOfInterface(portName), () => {
      if (frame.etherType === ETHERTYPE_ARP) {
        this.handleARP(portName, frame.payload as ARPPacket);
      } else if (frame.etherType === ETHERTYPE_IPV4) {
        this.counters.ifInOctets += (frame.payload as IPv4Packet)?.totalLength || 0;
        if (frame.dstMAC.isBroadcast() && this.wouldForwardLinkBroadcast(frame.payload as IPv4Packet)) return;
        this.processIPv4(portName, frame.payload as IPv4Packet);
      } else if (frame.etherType === ETHERTYPE_MPLS_UNICAST) {
        if (isMplsPacket(frame.payload)) this.mplsEngine?.receive(portName, frame.payload);
      } else if (frame.etherType === ETHERTYPE_IPV6) {
        const ipv6 = frame.payload as IPv6Packet;
        if (this.ipv6Engine.isRoutingEnabled() || ipv6?.destinationIP?.isMulticast?.()) {
          this.ipv6Engine.processPacket(portName, ipv6, frame.srcMAC);
        }
      }
    });
  }

  protected override ownsLocalUnicast(iface: string, destination: MACAddress): boolean {
    return this.fhrpOwnsVirtualMac(iface, destination.toString());
  }

  // ─── Control Plane: ARP Handling ──────────────────────────────

  private ownsNatGlobalAddress(portName: string, target: IPAddress): boolean {
    if (this.nat64?.ownsPoolAddress(target)) return true;
    const engine = this._getNATEngine?.();
    if (!engine) return false;
    if (!engine.getOutsideInterfaces().has(portName)) return false;
    const wanted = target.toString();
    for (const entry of engine.getStaticEntries()) {
      if (entry.globalIP === wanted) return true;
    }
    const n = tryIpToUint32(wanted);
    if (n === null) return false;
    for (const pool of engine.getPools().values()) {
      const start = tryIpToUint32(pool.startIP);
      const end = tryIpToUint32(pool.endIP);
      if (start !== null && end !== null && n >= start && n <= end) return true;
    }
    return false;
  }

  private nat64: Nat64Translator | null = null;

  enableNat64(config: Omit<Nat64Config, 'clock'>): Nat64Translator {
    this.nat64 = new Nat64Translator({
      nexthopMtu: {
        ipv4: (destination) => {
          const iface = this.lookupRoute(destination)?.iface;
          return iface === undefined ? undefined : this.ports.get(iface)?.getMTU();
        },
        ipv6: (destination) => {
          const iface = this.ipv6Engine.lookupRoute(destination)?.iface;
          return iface === undefined ? undefined : this.ports.get(iface)?.getIPv6MTU();
        },
      },
      ...config,
      clock: () => simulationNowMs(),
    });
    return this.nat64;
  }

  disableNat64(): void { this.nat64 = null; }

  getNat64(): Nat64Translator | null { return this.nat64; }

  private nat64Forward6(inPort: string, ipv6: IPv6Packet): boolean {
    if (this.nat64 === null || ipv6.hopLimit <= 1) return false;
    const result = this.nat64.translate6to4(ipv6);
    if (result.ok === false) {
      const ordinary = result.reason === 'not-in-prefix';
      if (!ordinary) {
        Logger.info(this.id, 'nat64:drop',
          `${this.name}: NAT64 dropped ${ipv6.sourceIP} -> ${ipv6.destinationIP} (${result.reason})`);
      }
      return !ordinary;
    }
    this.forwardPacket(inPort, result.packet);
    return true;
  }

  private nat64Forward4(ipPkt: IPv4Packet): void {
    if (this.nat64 === null) return;
    const hop = decrementForForwarding(ipPkt);
    if (hop.kind !== 'forward') return;
    const result = this.nat64.translate4to6Fitted(hop.packet);
    if (result.ok === false) {
      Logger.info(this.id, 'nat64:drop',
        `${this.name}: NAT64 dropped ${ipPkt.sourceIP} -> ${ipPkt.destinationIP} (${result.reason})`);
      return;
    }
    for (const packet of result.packet) this.ipv6Engine.forwardTranslated(packet);
  }

  private handleARP(portName: string, arp: ARPPacket): void {
    if (!arp || arp.type !== 'arp') return;
    const port = this.ports.get(portName);
    if (!port) return;
    const myIP = port.getIPAddress();
    if (!myIP) return;

    if (arp.senderIP.equals(myIP) && !arp.senderMAC.equals(port.getMAC())) {
      this.getLoggingConfig()?.append('warnings', 'ip',
        `Duplicate address ${myIP} on ${portName}, sourced by ${arp.senderMAC.toCiscoString()}`,
        true, 'DUPADDR');
      return;
    }

    // Learn sender (don't overwrite static entries)
    if (this.arpTable.learn(arp.senderIP.toString(), arp.senderMAC, portName)) {
      this.emitArpLearned({
        ip: arp.senderIP.toString(),
        mac: arp.senderMAC.toString(),
        iface: portName,
        source: arp.operation === 'request' ? 'request' : 'reply',
      });
    }

    if (arp.operation === 'request' && port.ownsIPv4(arp.targetIP)) {
      const reply: ARPPacket = {
        type: 'arp', operation: 'reply',
        senderMAC: port.getMAC(), senderIP: arp.targetIP,
        targetMAC: arp.senderMAC, targetIP: arp.senderIP,
      };
      this.sendFrame(portName, {
        srcMAC: port.getMAC(), dstMAC: arp.senderMAC,
        etherType: ETHERTYPE_ARP, payload: reply,
      });
    } else if (arp.operation === 'request'
      && !arp.senderIP.equals(arp.targetIP)
      && this.ownsNatGlobalAddress(portName, arp.targetIP)) {
      const reply: ARPPacket = {
        type: 'arp', operation: 'reply',
        senderMAC: port.getMAC(), senderIP: arp.targetIP,
        targetMAC: arp.senderMAC, targetIP: arp.senderIP,
      };
      this.sendFrame(portName, {
        srcMAC: port.getMAC(), dstMAC: arp.senderMAC,
        etherType: ETHERTYPE_ARP, payload: reply,
      });
    } else if (arp.operation === 'request'
      && !arp.senderIP.equals(arp.targetIP) // never answer a gratuitous ARP
      && this.answerFhrpVipArp(portName, arp)) {
      // handled — HSRP active / VRRP master / GLBP AVG answered for the VIP
    } else if (arp.operation === 'request' && port.isProxyArpEnabled()) {
      const targetMask = port.getSubnetMask();
      if (targetMask && !myIP.isInSameSubnet(arp.targetIP, targetMask)) {
        const route = this.lookupRoute(arp.targetIP);
        if (route && route.iface !== portName) {
          const reply: ARPPacket = {
            type: 'arp', operation: 'reply',
            senderMAC: port.getMAC(), senderIP: arp.targetIP,
            targetMAC: arp.senderMAC, targetIP: arp.senderIP,
          };
          this.sendFrame(portName, {
            srcMAC: port.getMAC(), dstMAC: arp.senderMAC,
            etherType: ETHERTYPE_ARP, payload: reply,
          });
          this.getBus().publish({
            topic: 'arp.proxy.responded',
            payload: {
              deviceId: this.id, hostname: this.getHostname(),
              port: portName, targetIp: arp.targetIP.toString(),
              senderIp: arp.senderIP.toString(), viaIface: route.iface,
            },
          });
        }
      }
    } else if (arp.operation === 'reply') {
      // Phase 5.8: callers awaiting resolution use waitForEvent('host.arp.entry-learned').
      // The receive handler just flushes the packet queue waiting on this IP.
      this.flushPacketQueue(arp.senderIP, arp.senderMAC);
    }
  }

  // ─── Data Plane: Phase B+C — IPv4 Processing ──────────────────

  private wouldForwardLinkBroadcast(packet: IPv4Packet | undefined): boolean {
    if (packet?.type !== 'ipv4' || classifyIpv4Destination(packet.destinationIP) !== 'unicast' || this.addressedToUs(packet)) return false;
    return !isDirectedBroadcast(packet.destinationIP, [...this.ports.values()].flatMap((port) => connectedPrefixesOfPort(port)));
  }

  protected processIPv4(inPort: string, ipPkt: IPv4Packet, reinjected = false, ttlAccounted = false): void {
    if (!ipPkt || ipPkt.type !== 'ipv4') return;

    // Phase B: L3 Header Sanity Check (RFC 1812 §5.2.2)
    const headerProblem = ipv4HeaderProblem(ipPkt);
    if (headerProblem) {
      this.counters.ipInHdrErrors++;
      Logger.warn(this.id, `router:${headerProblem}-fail`,
        `${this.name}: IPv4 header ${headerProblem}, dropping`);
      return;
    }

    // C.1a: Inbound ACL
    const originalPkt = ipPkt;
    if (!reinjected && this.deniedByInboundACL(inPort, originalPkt)) return;

    if (!reinjected && this.urpfRejects(inPort, ipPkt)) {
      this.counters.ipInAddrErrors++;
      Logger.warn(this.id, 'router:urpf-drop',
        `${this.name}: uRPF failed for ${ipPkt.sourceIP} on ${inPort}, dropping`);
      return;
    }

    const routedBySource = sourceRouteState(ipPkt, a => this.ownsIPv4Address(a));
    if (routedBySource.kind !== 'absent' && !this.acceptsSourceRouting()) {
      this.counters.ipInHdrErrors++;
      Logger.info(this.id, 'router:source-route-denied',
        `${this.name}: source-routed packet from ${ipPkt.sourceIP} dropped (no ip source-route)`);
      return;
    }
    if (routedBySource.kind === 'malformed') {
      this.counters.ipInHdrErrors++;
      Logger.warn(this.id, 'router:source-route-malformed',
        `${this.name}: malformed source route from ${ipPkt.sourceIP}, dropping`);
      return;
    }

    if (!reinjected && this.hasMplsEngines() && isEchoRequestPacket(ipPkt) && isEchoLoopbackDestination(ipPkt.destinationIP)) {
      this.getMplsOam().receiveRequest(inPort, ipPkt, [], null);
      return;
    }

    if (routedBySource.kind !== 'pending' && this.addressedToUs(ipPkt)) {
      if (Router.TUNNELLING_PROTOCOLS.has(ipPkt.protocol)) {
        const whole = this.ipv4Reassembler.add(ipPkt, undefined, inPort);
        if (!whole || this.tunnels.receive(whole, this.openedFromEsp.has(ipPkt))) return;
        ipPkt = whole;
      }
      if (this.receiveControlPlaneIpv4(inPort, ipPkt)) return;
    }

    if (this.nat64?.ownsPoolAddress(ipPkt.destinationIP)) {
      this.nat64Forward4(ipPkt);
      return;
    }

    const reassembly = this.virtualReassembly.observe(inPort, ipPkt);
    if (reassembly.pass === false) {
      if (reassembly.alert !== undefined) {
        Logger.warn(this.id, 'vfr:alert', `${this.name}: %${reassembly.alert}: fragment from ${ipPkt.sourceIP} to ${ipPkt.destinationIP} dropped on ${inPort}`);
      }
      return;
    }

    const natInbound = this.natEngine.translateInbound(ipPkt, inPort);
    if (natInbound) ipPkt = natInbound;

    // Phase C: Forwarding Decision

    // C.1: Is this packet for us? (any interface IP, broadcast, or
    // link-local multicast — 224.0.0.0/24 is consumed by the control
    // plane and MUST never be forwarded, RFC 1112/4541)
    const destIP = ipPkt.destinationIP;
    const destClass = classifyIpv4Destination(destIP);
    const isMulticast = destClass === 'multicast';

    if (destClass === 'limited-broadcast' || destClass === 'link-local-multicast') {
      // Broadcast/link-local-multicast packet — deliver locally, never forward
      this.handleLocalDelivery(inPort, ipPkt);
      return;
    }
    if (isMulticast) {
      // Globally/admin-scoped multicast (224.0.1.0-239.255.255.255) —
      // real PIM-routed application traffic, RFC 1112 §6.4.
      if (this.joinedLocalMulticast.get(inPort)?.has(destIP.toString())) this.handleLocalDelivery(inPort, ipPkt);
      this.forwardMulticast(inPort, ipPkt);
      return;
    }
    if (this.ownsIPv4Address(destIP)) {
      if (routedBySource.kind !== 'pending') {
        this.handleLocalDelivery(inPort, ipPkt);
        return;
      }
      if (!this.policeCar(inPort, 'input', ipPkt)) return;
      this.forwardPacket(inPort, ipPkt, originalPkt, ttlAccounted);
      return;
    }

    // C.1-ter: RFC 2644 — a subnet-directed broadcast reaching the router
    // that is directly connected to the target subnet is exploded onto it
    // only when the operator asked; blocking is the default.
    const directedEgress = this.directedBroadcastEgress(destIP);
    if (directedEgress) {
      this.explodeDirectedBroadcast(inPort, directedEgress, ipPkt);
      return;
    }

    // C.1-bis: FHRP — the active/master answers for the VIP (ICMP echo
    // to the default gateway must succeed against the virtual address)
    if (this.fhrpOwnsVip(inPort, destIP.toString())) {
      this.handleLocalDelivery(inPort, ipPkt);
      return;
    }

    if (!reinjected && this.ipsecEngine?.rejectsClearText(inPort, ipPkt)) {
      Logger.info(this.id, 'ipsec:clear-text-dropped',
        `${this.name}: clear text ${ipPkt.sourceIP} → ${ipPkt.destinationIP} dropped on ${inPort}`);
      (this as unknown as { getLoggingConfig?: () => { append: (s: string, t: string, m: string, r?: boolean, mn?: string) => void } | null })
        .getLoggingConfig?.()?.append('warnings', 'crypto',
          `Rec'd packet not an IPSEC packet. (ip) vrf/dest_addr= /${ipPkt.destinationIP}, src_addr= ${ipPkt.sourceIP}, prot= ${ipPkt.protocol}`,
          true, 'RECVD_PKT_NOT_IPSEC');
      return;
    }

    // C.1b: SPD inbound check (RFC 4301 §4.4.1) — DISCARD/BYPASS before ACL
    if (this.ipsecEngine) {
      const spdResult = this.ipsecEngine.evaluateSPD(ipPkt, 'in');
      if (spdResult) {
        if (spdResult.action === 'DISCARD') {
          Logger.info(this.id, 'ipsec:spd-discard',
            `${this.name}: SPD DISCARD inbound: ${ipPkt.sourceIP} → ${ipPkt.destinationIP}`);
          return;
        }
        // BYPASS → skip IPsec processing, continue to ACL/forward
        // PROTECT → already handled by ESP/AH decapsulation above
      }
    }

    // C.2: Not for us → forward via FIB
    // `rate-limit input` police AVANT le routage : sur un vrai IOS, CAR
    // s'applique à l'entrée de l'interface, donc un paquet en excès est
    // jeté sans jamais consommer de décision de routage.
    if (!this.policeCar(inPort, 'input', ipPkt)) return;
    this.forwardPacket(inPort, ipPkt, originalPkt, ttlAccounted);
  }

  // ─── CAR (`rate-limit`) ────────────────────────────────────────
  private readonly carPolicers = new Map<string, CarPolicer>();

  /** Le policier d'une interface, créé au premier `rate-limit`. */
  getCarPolicer(ifName: string, creer = false): CarPolicer | undefined {
    let p = this.carPolicers.get(ifName);
    if (!p && creer) { p = new CarPolicer(); this.carPolicers.set(ifName, p); }
    return p;
  }

  /**
   * Applique CAR et rend `false` quand le paquet doit être jeté.
   *
   * La taille prise en compte est `totalLength`, c'est-à-dire l'en-tête
   * IP compris — c'est ce que CAR compte sur un vrai routeur, la police
   * portant sur le débit du lien et non sur la charge utile.
   */
  private policeCar(ifName: string, direction: 'input' | 'output', pkt: IPv4Packet): boolean {
    const p = this.carPolicers.get(ifName);
    if (!p || p.isEmpty()) return true;
    if (p.police(direction, pkt.totalLength)) return true;
    Logger.info(this.id, 'router:car-drop',
      `${this.name}: rate-limit ${direction} dropped ${pkt.sourceIP} → ${pkt.destinationIP} on ${ifName}`);
    return false;
  }

  /**
   * `ip access-group <acl> in`. A denied packet is dropped and, unless the
   * interface carries `no ip unreachables`, answered with an ICMP
   * administratively-prohibited (code 13).
   */
  private deniedByInboundACL(inPort: string, ipPkt: IPv4Packet): boolean {
    const inboundACL = this.aclEngine.getInterfaceACL(inPort, 'in');
    if (inboundACL === null) return false;
    if (this.aclEngine.evaluateForDataPlane(inboundACL, ipPkt) !== 'deny') return false;
    if (this.cbac()?.admitsReturn(ipPkt)) return false;

    Logger.info(this.id, 'router:acl-deny-in',
      `${this.name}: ACL denied inbound on ${inPort}: ${ipPkt.sourceIP} → ${ipPkt.destinationIP}`);
    this._debugService?.emitLine('ip.packet',
      `IP: s=${ipPkt.sourceIP} (${inPort}), d=${ipPkt.destinationIP}, len ${ipPkt.totalLength}, access denied`);
    this.sendICMPError(inPort, ipPkt, 'destination-unreachable', 13);
    return true;
  }

  /**
   * Control Plane: Handle packets addressed to our interface IPs.
   * Supports: ICMP echo-request → echo-reply, UDP/RIP.
   */
  private directedBroadcastEgress(destination: IPAddress): Port | null {
    for (const [, port] of this.ports) {
      if (isDirectedBroadcast(destination, connectedPrefixesOfPort(port))) return port;
    }
    return null;
  }

  private explodeDirectedBroadcast(
    inPort: string, egress: Port, ipPkt: IPv4Packet,
  ): void {
    if (!egress.isDirectedBroadcastEnabled()) {
      Logger.info(this.id, 'ipv4:directed-broadcast-dropped',
        `${this.name}: directed broadcast to ${ipPkt.destinationIP} dropped `
        + `(no ip directed-broadcast on ${egress.getName()})`);
      return;
    }
    const decision = decrementForForwarding(ipPkt);
    if (decision.kind === 'expired') {
      this.sendICMPError(inPort, ipPkt, 'time-exceeded', 0);
      return;
    }
    this.sendFrame(egress.getName(), {
      srcMAC: egress.getMAC(),
      dstMAC: MACAddress.broadcast(),
      etherType: ETHERTYPE_IPV4,
      payload: decision.packet,
    });
  }

  private cbac(): CbacPort | undefined {
    return (this as unknown as { [s: symbol]: { cbac?: CbacPort } | undefined })[Symbol.for('CiscoSecurityConfig')]?.cbac;
  }

  private flushCbacLogs(): void {
    const cbac = this.cbac();
    if (!cbac) return;
    const logging = (this as unknown as { getLoggingConfig?: () => { append: (s: string, t: string, m: string, r: boolean, mn: string) => void } | null })
      .getLoggingConfig?.();
    for (const line of cbac.drainLogs()) logging?.append(line.severity, 'FW', line.text, true, line.mnemonic);
  }

  private cbacPermits(inIface: string, outIface: string, packet: IPv4Packet): boolean {
    const cbac = this.cbac();
    if (!cbac) return true;
    const verdict = cbac.inspect(inIface, outIface, packet);
    this.flushCbacLogs();
    this.armSecuritySweep();
    return verdict.permit;
  }

  private tcpIntercept(): TcpInterceptPort | undefined {
    return (this as unknown as { [s: symbol]: { tcpIntercept?: TcpInterceptPort } | undefined })[Symbol.for('CiscoSecurityConfig')]?.tcpIntercept;
  }

  private interceptSender() {
    return (source: string, destination: string, segment: TcpSegment): void => {
      this.sendIpv4Packet({
        destination: new IPAddress(destination), source: new IPAddress(source), protocol: 6,
        payload: segment, payloadBytes: segment.dataOffset * 4,
      });
    };
  }

  private tcpInterceptProcess(packet: IPv4Packet): IPv4Packet | null {
    const intercept = this.tcpIntercept();
    if (!intercept) return packet;
    const result = intercept.process(packet,
      (list, candidate) => this.aclEngine.evaluateACLByName(String(list), candidate) === 'permit',
      this.interceptSender());
    this.armSecuritySweep();
    return result;
  }

  private armSecuritySweep(): void {
    const cbac = this.cbac();
    const intercept = this.tcpIntercept();
    const busy = (): boolean => (cbac?.hasWork() ?? false) || (intercept?.hasWork() ?? false);
    if (!busy() || this.cbacSweep !== null) return;
    this.cbacSweep = this.routerTimers.setInterval(() => {
      cbac?.sweep();
      this.flushCbacLogs();
      intercept?.sweep(this.interceptSender());
      if (!busy() && this.cbacSweep !== null) {
        this.routerTimers.clear(this.cbacSweep);
        this.cbacSweep = null;
      }
    }, 500);
  }

  private zoneFirewallPermits(inIface: string | null, outIface: string | null, packet: IPv4Packet): boolean {
    const security = (this as unknown as { [s: symbol]: { zoneFirewall?: ZoneFirewallPort } | undefined })[Symbol.for('CiscoSecurityConfig')];
    if (!security?.zoneFirewall) return true;
    const verdict = security.zoneFirewall.permits(inIface, outIface, packet,
      (name, candidate) => this.aclEngine.evaluateACLByName(name, candidate) === 'permit');
    if (verdict.logLine) {
      (this as unknown as { getLoggingConfig?: () => { append: (s: string, t: string, m: string, r?: boolean, mn?: string) => void } | null })
        .getLoggingConfig?.()?.append('informational', 'FW', verdict.logLine, true, 'DROP_PKT');
    }
    return verdict.permit;
  }

  private readonly controlPlanePolicer = new ServicePolicyPolicer({
    policyMap: (name) => this.securityConfig()?.policyMaps.get(name),
    classMap: (name) => this.securityConfig()?.classMaps.get(name),
    accessListPermits: (reference, packet) => this.aclEngine.evaluateACLByName(reference, packet as IPv4Packet) === 'permit',
  });

  getControlPlanePolicer(): ServicePolicyPolicer { return this.controlPlanePolicer; }

  private controlPlaneAdmits(ipPkt: IPv4Packet): boolean {
    const policy = this.securityConfig()?.controlPlane.servicePolicyInput;
    return policy === undefined || this.controlPlanePolicer.police(CONTROL_PLANE, policy, ipPkt, ipPkt.totalLength);
  }

  private handleLocalDelivery(inPort: string, ipPkt: IPv4Packet): void {
    if (!this.controlPlaneAdmits(ipPkt)) return;
    if (!this.zoneFirewallPermits(inPort, null, ipPkt)) {
      Logger.info(this.id, 'router:zone-firewall-drop',
        `${this.name}: zone firewall dropped ${ipPkt.sourceIP} → ${ipPkt.destinationIP} to the router (${inPort} → self)`);
      return;
    }
    // RFC 791 §3.2: hold non-first/more-fragments datagrams until the full
    // set arrives — buffered fragments return null here and are simply
    // dropped from this call; the reassembled datagram continues through
    // the same dispatch a non-fragmented one would.
    const reassembled = this.ipv4Reassembler.add(ipPkt, undefined, inPort);
    if (!reassembled) return;
    ipPkt = reassembled;

    // OSPF runs directly over IP (proto 89, RFC 2328 §4.3).
    if (ipPkt.protocol === IP_PROTO_OSPF) {
      const ospfPkt = ipPkt.payload as { type?: string };
      if (ospfPkt?.type === 'ospf' && this.ospfIntegration.isOSPFEnabled()) {
        this.ospfIntegration.receivePacket(
          inPort, ipPkt.sourceIP.toString(),
          ipPkt.payload as import('../ospf/types').OSPFPacket,
        );
      }
      return;
    }

    // EIGRP runs directly over IP (proto 88, RFC 7868 §4.2).
    if (ipPkt.protocol === IP_PROTO_EIGRP) {
      this.dynamicRouting.receiveEigrpPacket(inPort, ipPkt);
      return;
    }

    // IPSec inbound decapsulation. A multicast-destined ESP/AH packet (e.g.
    // GDOI/GET-VPN group traffic) is keyed by (SPI, group address) in a
    // separate SA table from unicast SAs, so it must be routed to the
    // multicast decap path rather than the unicast SPI lookup.
    if (ipPkt.protocol === IP_PROTO_ESP && this.ipsecEngine) {
      const isMcast = this.ipsecEngine.isMulticast(ipPkt.destinationIP.toString());
      const inner = isMcast
        ? this.ipsecEngine.processMulticastInboundESP(ipPkt)
        : this.ipsecEngine.processInboundESP(ipPkt);
      if (inner) this.deliverDecrypted(inPort, ipPkt, inner);
      return;
    }
    if (ipPkt.protocol === IP_PROTO_AH && this.ipsecEngine) {
      const isMcast = this.ipsecEngine.isMulticast(ipPkt.destinationIP.toString());
      const inner = isMcast
        ? this.ipsecEngine.processMulticastInboundAH(ipPkt)
        : this.ipsecEngine.processInboundAH(ipPkt);
      if (inner) this.deliverDecrypted(inPort, ipPkt, inner);
      return;
    }
    // NAT-T: ESP-in-UDP on port 4500 (RFC 3948)
    const natTraversal = this.ipsecEngine ? espInUdp(ipPkt) : null;
    if (natTraversal !== null) {
      const inner = this.ipsecEngine!.processInboundESP(natTraversal);
      if (inner) this.deliverDecrypted(inPort, natTraversal, inner);
      return;
    }

    if (ipPkt.protocol === IP_PROTO_TCP) {
      this.tcpv2.handleIp(inPort, ipPkt.sourceIP, ipPkt);
      return;
    }

    if (ipPkt.protocol === IP_PROTO_ICMP) {
      const icmp = ipPkt.payload as ICMPPacket;
      if (!icmp || icmp.type !== 'icmp') return;

      if (icmp.icmpType === 'time-exceeded' || icmp.icmpType === 'destination-unreachable') {
        this.getBus().publish({
          topic: 'host.icmp.unreachable',
          payload: icmpUnreachablePayload(this.routerRef(), ipPkt, icmp),
        });
        deliverIcmpv4ErrorToTcp(this.tcpv2, ipPkt, icmp);
      }

      if (icmp.icmpType === 'echo-request') {
        const port = this.ports.get(inPort);
        if (!port) return;

        // Use the destination IP of the request as the source of the reply
        // (correct for loopback/virtual interfaces and transport mode IPSec)
        const replySourceIP = ipPkt.destinationIP;

        const replyIP = buildEchoReply(ipPkt, icmp, replySourceIP, this.defaultTTL, ipPkt.flags, 0, millisecondsSinceUtcMidnight(this.getSystemClockMs()));

        this.counters.icmpOutEchoReps++;
        this.counters.icmpOutMsgs++;

        const replyTarget = replyIP.destinationIP;
        const sameSubnetMac = this.peerOnSameSubnet(inPort, replyTarget)
          ? this.linkAddressOf(inPort, replyTarget)
          : null;
        if (sameSubnetMac && !this.ipsecEngine) {
          this.counters.ifOutOctets += replyIP.totalLength;
          this.sendIpv4FrameArpAware(inPort, replyIP, replyTarget);
        } else if (!this.sendSelfOriginatedIPv4(replyIP, replyTarget)) {
          this.forwardPacket(inPort, replyIP);
        }
      } else if (icmp.icmpType === 'destination-unreachable' && icmp.code === 4) {
        // ── RFC 4301 §6 / RFC 1191: ICMP Fragmentation Needed (Type 3, Code 4) ──
        // When we receive this ICMP error referencing one of our IPsec-tunneled
        // packets, update the SA's Path MTU so future packets are sized correctly.
        if (icmp.originalPacket && icmp.mtu) this.tunnels.learnPathMtu(icmp.originalPacket, icmp.mtu);
        if (this.ipsecEngine && icmp.originalPacket) {
          const origPkt = icmp.originalPacket;
          // Check if the original packet was an ESP or AH packet (IPsec tunneled)
          if (origPkt.protocol === IP_PROTO_ESP) {
            const esp = origPkt.payload as ESPPacket;
            if (esp && esp.type === 'esp' && icmp.mtu) {
              this.ipsecEngine.updatePathMTU(esp.spi, icmp.mtu);
            }
          } else if (origPkt.protocol === IP_PROTO_AH) {
            const ah = origPkt.payload as AHPacket;
            if (ah && ah.type === 'ah' && icmp.mtu) {
              this.ipsecEngine.updatePathMTU(ah.spi, icmp.mtu);
            }
          }
        }
        // A Fragmentation Needed answering one of our own echo requests is
        // the DF probe coming back: settle it so the CLI can mark it `M`
        // instead of waiting out the timeout as if nothing had replied.
        if (icmp.originalPacket) {
          const origICMP = icmp.originalPacket.payload as ICMPPacket;
          if (origICMP && origICMP.type === 'icmp' && origICMP.icmpType === 'echo-request') {
            this.emitIcmpEchoFailed({
              fromIp: ipPkt.sourceIP.toString(),
              toIp: icmp.originalPacket.destinationIP.toString(),
              id: origICMP.id, seq: origICMP.sequence,
              reason: `Destination unreachable (from ${ipPkt.sourceIP}) code 4`,
            });
          }
        }
      } else if (icmp.icmpType === 'echo-reply') {
        // Phase 5.8/5.9: settle awaiting _sendPing / traceroute via the bus.
        this.emitIcmpEchoReply({
          fromIp: ipPkt.sourceIP.toString(),
          toIp: ipPkt.destinationIP.toString(),
          id: icmp.id, seq: icmp.sequence, ttl: ipPkt.ttl, rttMs: 0,
        });
      } else if (icmp.icmpType === 'time-exceeded') {
        // Phase 5.9: emit echo-failed correlated by id/seq of the original packet.
        if (icmp.originalPacket) {
          const origICMP = icmp.originalPacket.payload as ICMPPacket;
          if (origICMP && origICMP.type === 'icmp' && origICMP.icmpType === 'echo-request') {
            this.emitIcmpEchoFailed({
              fromIp: ipPkt.sourceIP.toString(),
              toIp: icmp.originalPacket.destinationIP.toString(),
              id: origICMP.id, seq: origICMP.sequence,
              reason: `Time to live exceeded (from ${ipPkt.sourceIP})`,
            });
          }
        }
      } else if (icmp.icmpType === 'destination-unreachable' && icmp.code !== 4) {
        // Non-PMTU destination-unreachable: could be a traceroute reaching a dead end.
        if (icmp.originalPacket) {
          const origICMP = icmp.originalPacket.payload as ICMPPacket;
          if (origICMP && origICMP.type === 'icmp' && origICMP.icmpType === 'echo-request') {
            this.emitIcmpEchoFailed({
              fromIp: ipPkt.sourceIP.toString(),
              toIp: icmp.originalPacket.destinationIP.toString(),
              id: origICMP.id, seq: origICMP.sequence,
              reason: `Destination unreachable (from ${ipPkt.sourceIP}) code ${icmp.code}`,
            });
          }
        }
      }
    } else if (ipPkt.protocol === IP_PROTO_UDP) {
      const received = ipPkt.payload as UDPPacket;
      if (!received || received.type !== 'udp') return;
      if (this.hasInvalidSource(ipPkt)) {
        this.counters.ipInHdrErrors++;
        Logger.warn(this.id, 'udp:invalid-source',
          `${this.name}: invalid source ${ipPkt.sourceIP} for UDP to ${ipPkt.destinationIP}, dropping`);
        return;
      }
      const verdict = acceptUdpDatagram(received, {
        source: ipPkt.sourceIP.toString(), destination: ipPkt.destinationIP.toString(),
        availableBytes: ipPkt.totalLength - ipPkt.ihl * 4,
      });
      if (verdict.accepted === false) {
        Logger.warn(this.id, `udp:${verdict.refusal}`,
          `${this.name}: ${verdict.refusal} from ${ipPkt.sourceIP}:${received.sourcePort}, dropping`);
        return;
      }
      const udp = verdict.datagram;

      if (this.receiveControlPlaneUdp(inPort, ipPkt, udp)) return;

      const claim = this.controlPlaneUdpClaims().get(udp.destinationPort);
      if (claim) { claim.receive(inPort, ipPkt, udp); return; }

      if (this.ipSlaEngine.handleUdp(ipPkt.sourceIP, udp)) return;
      if (this.udpEndpoint?.deliver(
        ipPkt.sourceIP, udp.destinationPort, udp.sourcePort, udp.payload,
      )) return;

      this.sendICMPError(inPort, ipPkt, 'destination-unreachable', ICMP_UNREACH_PORT);
    }
  }

  private hasInvalidSource(ipPkt: IPv4Packet): boolean {
    const prefixes = this.getPorts().flatMap((port) => connectedPrefixesOfPort(port));
    return invalidSourceFor(ipPkt.sourceIP, ipPkt.destinationIP, prefixes) !== null
      || this.ownsIPv4Address(ipPkt.sourceIP);
  }

  private deliverUdp6(inPort: string, ipv6: IPv6Packet, received: UDPPacket): boolean {
    const verdict = acceptUdpDatagram(received, {
      source: ipv6.sourceIP.toString(), destination: ipv6.destinationIP.toString(),
      availableBytes: ipv6.payloadLength,
    });
    if (verdict.accepted === false) return true;
    const udp = verdict.datagram;
    if (udp.destinationPort === UDP_PORT_BFD_CONTROL) {
      this.getBfdAgent()?.handleUdp(inPort, ipv6.sourceIP.withScopeId(null), udp, ipv6.hopLimit);
      return true;
    }
    if (this.handleLocalUdp6(ipv6, udp)) return true;
    return this.udpEndpoint?.deliver6(
      ipv6.sourceIP, udp.destinationPort, udp.sourcePort, udp.payload,
    ) ?? false;
  }

  protected handleLocalUdp6(_ipv6: IPv6Packet, _udp: UDPPacket): boolean { return false; }

  sourceAddress6For(destination: IPv6Address): IPv6Address | null {
    const path = this.ipv6Engine.resolvePath(destination);
    return path === null || path === undefined ? null : selectIpv6SourceAddress(path.port, destination);
  }

  sendUdpDatagram6(
    destination: IPv6Address, destinationPort: number, sourcePort: number,
    payload: unknown, payloadBytes = 0, sourceIp?: IPv6Address,
  ): boolean {
    const path = this.ipv6Engine.resolvePath(destination);
    if (!path) return false;
    const source = sourceIp ?? selectIpv6SourceAddress(path.port, destination);
    if (!source) return false;
    const udp: UDPPacket = {
      type: 'udp', sourcePort, destinationPort,
      length: 8 + payloadBytes, checksum: 0, payload,
    };
    const packet = createIPv6Packet(
      source.withScopeId(null), destination, IP_PROTO_UDP, 64,
      stampUdpChecksum(udp, source.withScopeId(null).toString(), destination.toString()),
      udp.length,
    );
    this.ipv6Engine.sendFrameNdpAware(path.iface, packet, path.nextHopIP);
    return true;
  }

  /** @internal ISAKMP payload as a UDP 500→500 datagram through the FIB (DPD). */
  _sendIkeUdp(destIp: string, payload: unknown, destinationPort = ikePortFor(payload), sourceIp?: string): boolean {
    const dst = new IPAddress(destIp);
    const route = this.lookupRoute(dst);
    if (!route) return false;
    const egress = this.ports.get(route.iface);
    const srcIp = sourceIp === undefined ? egress?.getIPAddress() : new IPAddress(sourceIp);
    if (!egress || !srcIp) return false;
    const udp: UDPPacket = {
      type: 'udp', sourcePort: ikePortFor(payload), destinationPort,
      length: 8 + ikePayloadLength(payload), checksum: 0, payload,
    };
    const ipPkt = createIPv4Packet(srcIp, dst, IP_PROTO_UDP, 64, udp, udp.length);
    this.sendIpv4FrameArpAware(route.iface, ipPkt, route.nextHop ?? dst);
    return true;
  }

  /** @internal RFC 3948 §4 single-byte 0xFF NAT-T keepalive on UDP 4500. */
  _sendNatTKeepalive(destIp: string, sourceIp?: string): boolean {
    const dst = new IPAddress(destIp);
    const route = this.lookupRoute(dst);
    if (!route) return false;
    const egress = this.ports.get(route.iface);
    const srcIp = sourceIp === undefined ? egress?.getIPAddress() : new IPAddress(sourceIp);
    if (!egress || !srcIp) return false;
    const udp: UDPPacket = {
      type: 'udp', sourcePort: 4500, destinationPort: 4500,
      length: 8 + 1, checksum: 0,
      payload: { type: 'nat-t-keepalive', bytes: new Uint8Array([0xff]) },
    };
    const ipPkt = createIPv4Packet(srcIp, dst, IP_PROTO_UDP, 64, udp, udp.length);
    this.sendIpv4FrameArpAware(route.iface, ipPkt, route.nextHop ?? dst);
    return true;
  }

  // ─── Data Plane: Phase D+E — Forwarding Engine ────────────────

  protected recordNetflowSample(_input: NetFlowRecordInput): void {}

  getNetFlowAgent(): NetFlowAgent | null { return null; }

  private withInterfaceMssCeiling(packet: IPv4Packet, interfaces: readonly string[]): IPv4Packet {
    const ceilings = interfaces.map((name) => this.ports.get(name)?.getTcpAdjustMss() ?? null).filter((bytes): bytes is number => bytes !== null);
    return ceilings.length === 0 ? packet : clampSynMss(packet, Math.min(...ceilings));
  }

  private sampleNetflowForward(pkt: IPv4Packet, nextHopIP: IPAddress): void {
    let sourcePort: number | undefined;
    let destinationPort: number | undefined;
    let tcpFlags: number | undefined;
    if (pkt.protocol === IP_PROTO_TCP) {
      const tcp = pkt.payload as TcpSegment;
      sourcePort = tcp.sourcePort;
      destinationPort = tcp.destinationPort;
      tcpFlags = tcpFlagBits(tcp.flags);
    } else if (pkt.protocol === IP_PROTO_UDP) {
      const udp = pkt.payload as UDPPacket;
      sourcePort = udp.sourcePort;
      destinationPort = udp.destinationPort;
    }
    this.recordNetflowSample({
      sourceIp: pkt.sourceIP.toString(),
      destinationIp: pkt.destinationIP.toString(),
      sourcePort, destinationPort, tcpFlags,
      protocol: pkt.protocol,
      bytes: pkt.totalLength,
      packets: 1,
      tos: pkt.tos,
      nextHopIp: nextHopIP.toString(),
    });
  }

  /**
   * Forward an IPv4 packet to the next hop.
   * Implements the full RFC 1812 forwarding pipeline.
   */
  private forwardPacket(inPort: string, ipPkt: IPv4Packet, originalPkt: IPv4Packet = ipPkt, ttlAccounted = false): void {
    const martien = martianSource(ipPkt.sourceIP);
    if (martien) {
      Logger.warn(this.id, 'router:martian-source',
        `${this.name}: martian source ${ipPkt.sourceIP} (${martien}) to `
        + `${ipPkt.destinationIP} on ${inPort}, dropping`);
      this.counters.ipInHdrErrors++;
      return;
    }
    if (!this._ipRoutingEnabled) {
      Logger.info(this.id, 'router:ip-routing-disabled',
        `${this.name}: IP routing is disabled, dropping packet from ${ipPkt.sourceIP} to ${ipPkt.destinationIP}`);
      this.counters.ipForwDatagrams++;
      return;
    }
    const sourceRoute = sourceRouteState(ipPkt, a => this.ownsIPv4Address(a));
    if (sourceRoute.kind !== 'absent' && !this.acceptsSourceRouting()) {
      this.counters.ipInHdrErrors++;
      Logger.info(this.id, 'router:source-route-denied',
        `${this.name}: source-routed packet from ${ipPkt.sourceIP} dropped (no ip source-route)`);
      return;
    }
    if (sourceRoute.kind === 'malformed') {
      this.counters.ipInHdrErrors++;
      Logger.warn(this.id, 'router:source-route-malformed',
        `${this.name}: malformed source route from ${ipPkt.sourceIP}, dropping`);
      return;
    }

    const decision = ttlAccounted ? { kind: 'forward' as const, packet: ipPkt } : decrementForForwarding(ipPkt);
    if (decision.kind === 'expired') {
      Logger.info(this.id, 'router:ttl-expired',
        `${this.name}: TTL expired for packet from ${ipPkt.sourceIP} to ${ipPkt.destinationIP}`);
      this.sendICMPError(inPort, ipPkt, 'time-exceeded', 0);
      return;
    }

    // Phase C.2: FIB lookup (LPM)
    const lookupTarget = sourceRoute.kind === 'pending'
      ? sourceRoute.nextHop : ipPkt.destinationIP;
    const route = this.lookupRoute(lookupTarget);
    if (!route) {
      this.counters.ipInAddrErrors++;
      Logger.info(this.id, 'router:no-route',
        `${this.name}: no route for ${lookupTarget}`);
      this._debugService?.emitLine('ip.packet',
        `IP: s=${ipPkt.sourceIP} (${inPort}), d=${lookupTarget}, len ${ipPkt.totalLength}, unroutable`);
      this.sendICMPError(inPort, ipPkt, 'destination-unreachable', 0);
      return;
    }

    let fwdPkt: IPv4Packet = decision.packet;

    if (route.vpn) {
      this.forwardOverVpn(inPort, fwdPkt, route.vpn);
      return;
    }
    const outPort = this.ports.get(route.iface);
    if (!outPort) return;
    if (!this.zoneFirewallPermits(inPort, route.iface, fwdPkt)) {
      Logger.info(this.id, 'router:zone-firewall-drop',
        `${this.name}: zone firewall dropped ${fwdPkt.sourceIP} → ${fwdPkt.destinationIP} (${inPort} → ${route.iface})`);
      return;
    }
    const intercepted = this.tcpInterceptProcess(fwdPkt);
    if (intercepted === null) return;
    fwdPkt = intercepted;
    if (!this.cbacPermits(inPort, route.iface, fwdPkt)) {
      Logger.info(this.id, 'router:cbac-drop',
        `${this.name}: inspection dropped ${fwdPkt.sourceIP} → ${fwdPkt.destinationIP} (${inPort} → ${route.iface})`);
      return;
    }
    const effectiveMtu = this.egressMtu(route.iface, outPort, fwdPkt);

    if (fwdPkt.totalLength > effectiveMtu) {
      const dfSet = (fwdPkt.flags & 0b010) !== 0;
      if (dfSet) {
        Logger.info(this.id, 'router:mtu-exceeded',
          `${this.name}: packet ${fwdPkt.totalLength} > MTU ${effectiveMtu}, DF=1`);
        this.sendICMPError(inPort, ipPkt, 'destination-unreachable', 4, effectiveMtu);
        return;
      }
    }

    const nextHopIP = this.nextHopTarget(route.nextHop, lookupTarget);

    const egressAddress = outPort.getIPAddress();
    if (sourceRoute.kind === 'pending') {
      if (sourceRoute.strict && !nextHopIP.equals(sourceRoute.nextHop)) {
        Logger.info(this.id, 'router:strict-source-route-failed',
          `${this.name}: ${sourceRoute.nextHop} is not directly connected, source route failed`);
        this.sendICMPError(inPort, ipPkt, 'destination-unreachable', 5);
        return;
      }
      if (egressAddress) fwdPkt = advanceSourceRoute(fwdPkt, sourceRoute, egressAddress);
    }
    if (egressAddress) {
      const recorded = recordRoute(fwdPkt, egressAddress);
      if (recorded.kind === 'error') {
        this.counters.ipInHdrErrors++;
        Logger.warn(this.id, 'router:record-route-malformed',
          `${this.name}: record route from ${ipPkt.sourceIP} has no room for an address, dropping`);
        return;
      }
      fwdPkt = recorded.packet;
      const stamped = recordTimestamp(fwdPkt, {
        address: egressAddress,
        msOfDay: millisecondsSinceUtcMidnight(this.getSystemClockMs()),
        owns: named => this.ownsIPv4Address(named),
      });
      if (stamped.kind === 'error') {
        this.counters.ipInHdrErrors++;
        Logger.warn(this.id, 'router:timestamp-malformed',
          `${this.name}: timestamp option from ${ipPkt.sourceIP} is malformed, dropping`);
        return;
      }
      fwdPkt = stamped.packet;
    }

    this._debugService?.emitLine('ip.packet',
      `IP: s=${ipPkt.sourceIP} (${inPort}), d=${ipPkt.destinationIP} (${route.iface}), g=${nextHopIP}, len ${fwdPkt.totalLength}, forward`);

    // Phase E.2a: ICMP Redirect (RFC 1812 §5.2.7.2)
    // Send redirect when egress == ingress and source is on-link — host can reach next-hop directly.
    if (route.iface === inPort && route.nextHop && sourceRoute.kind === 'absent') {
      const inPortObj = this.ports.get(inPort);
      const inPortIP = inPortObj?.getIPAddress();
      const inPortMask = inPortObj?.getSubnetMask();
      if (inPortIP && inPortMask && ipPkt.sourceIP.isInSameSubnet(inPortIP, inPortMask)) {
        this.sendICMPRedirect(inPort, ipPkt, route.nextHop);
      }
    }

    if (this.ipsecEngine?.ezvpnClient.ingressGate(inPort, route.iface, fwdPkt) === 'drop') {
      Logger.info(this.id, 'ezvpn:flow-restrict',
        `${this.name}: Easy VPN flow restrict dropped ${fwdPkt.sourceIP} -> ${fwdPkt.destinationIP} while the tunnel is down`);
      return;
    }

    fwdPkt = this.withInterfaceMssCeiling(fwdPkt, [inPort, route.iface]);

    const isHairpin = !this.natEngine.isOutsideInterface(route.iface)
      && originalPkt.destinationIP.toString() !== fwdPkt.destinationIP.toString();
    const natOutbound = this.natEngine.translateOutbound(fwdPkt, route.iface, inPort,
      isHairpin ? { isHairpin: true, aclMatchPkt: originalPkt } : undefined);
    if (natOutbound) fwdPkt = natOutbound;
    else if (this.natEngine.consumeOutboundRefusal()) {
      this.sendICMPError(inPort, fwdPkt, 'destination-unreachable', 1);
      return;
    }

    // `rate-limit output` police à la SORTIE, donc sur l'interface
    // choisie par le routage et non sur celle d'arrivée, et avant l'ACL
    // sortante : un paquet jeté par CAR n'a pas à être filtré ensuite.
    if (!this.policeCar(route.iface, 'output', fwdPkt)) return;

    // Phase E.2b: Outbound ACL check
    const outboundACL = this.aclEngine.getInterfaceACL(route.iface, 'out');
    if (outboundACL !== null) {
      const verdict = this.aclEngine.evaluateForDataPlane(outboundACL, fwdPkt);
      if (verdict === 'deny') {
        Logger.info(this.id, 'router:acl-deny-out',
          `${this.name}: ACL denied outbound on ${route.iface}: ${fwdPkt.sourceIP} → ${fwdPkt.destinationIP}`);
        this._debugService?.emitLine('ip.packet',
          `IP: s=${fwdPkt.sourceIP} (${inPort}), d=${fwdPkt.destinationIP}, len ${fwdPkt.totalLength}, access denied`);
        this.sendICMPError(inPort, fwdPkt, 'destination-unreachable', 13);
        return;
      }
    }

    this.sampleNetflowForward(fwdPkt, nextHopIP);

    // Phase E.2c: SPD outbound check (RFC 4301 §4.4.1) + IPSec encryption
    if (this.ipsecEngine) {
      // Evaluate SPD first — explicit BYPASS/DISCARD overrides crypto maps
      const spdResult = this.ipsecEngine.evaluateSPD(fwdPkt, 'out');
      if (spdResult) {
        if (spdResult.action === 'DISCARD') {
          Logger.info(this.id, 'ipsec:spd-discard',
            `${this.name}: SPD DISCARD outbound: ${fwdPkt.sourceIP} → ${fwdPkt.destinationIP}`);
          return;
        }
        if (spdResult.action === 'BYPASS') {
          // Skip IPsec — fall through to normal forwarding
        } else {
          // PROTECT — use crypto map / tunnel protection as before
          const entry = this.ipsecEngine.findMatchingCryptoEntry(fwdPkt, route.iface);
          if (entry) {
            const encPkts = this.ipsecEngine.processOutbound(fwdPkt, route.iface, entry);
            if (!encPkts) {
              if (!this.ipsecEngine.consumeClearTextFallback()) {
                // Check if ICMP Fragmentation Needed should be sent back to source
                if (this.ipsecEngine.lastEncapICMP) {
                  const { mtu, originalPkt } = this.ipsecEngine.lastEncapICMP;
                  this.ipsecEngine.lastEncapICMP = null;
                  this.sendICMPError(inPort, originalPkt, 'destination-unreachable', 4, mtu);
                }
                return;
              }
            } else {
              for (const p of encPkts) this.processIPv4(route.iface, p, true);
              return;
            }
          }
        }
      } else {
        // No explicit SPD policy — fall back to crypto map matching (legacy behavior)
        const entry = this.ipsecEngine.findMatchingCryptoEntry(fwdPkt, route.iface);
        if (entry) {
          const encPkts = this.ipsecEngine.processOutbound(fwdPkt, route.iface, entry);
          if (!encPkts) {
            if (!this.ipsecEngine.consumeClearTextFallback()) {
              if (this.ipsecEngine.lastEncapICMP) {
                const { mtu, originalPkt } = this.ipsecEngine.lastEncapICMP;
                this.ipsecEngine.lastEncapICMP = null;
                this.sendICMPError(inPort, originalPkt, 'destination-unreachable', 4, mtu);
              }
              return;
            }
          } else {
            for (const p of encPkts) this.processIPv4(route.iface, p, true);
            return;
          }
        }
      }
    }

    // Phase E.3: ARP resolve next-hop → L2 rewrite → send
    // RFC 791 §3.2: fragment now, as the very last step — NAT/ACL/IPSec
    // above have already acted on the whole logical datagram, since only
    // fragment 0 will carry the L4 header they need to inspect. The
    // DF=1-and-oversized case already returned earlier (ICMP frag-needed),
    // so any oversized packet reaching here is safe to split.
    const lspMtu = this.mplsEngine?.lspMtuFor(fwdPkt.destinationIP, route.iface);
    if (lspMtu !== undefined && fwdPkt.totalLength > lspMtu) {
      if ((fwdPkt.flags & 0b010) !== 0) {
        this.sendICMPError(inPort, ipPkt, 'destination-unreachable', 4, lspMtu);
        return;
      }
      for (const fragment of fragmentIPv4(fwdPkt, lspMtu)) {
        const labelledFragment = this.mplsEngine?.impose(fragment, route.iface, nextHopIP) ?? null;
        if (labelledFragment === null) continue;
        this.counters.ipForwDatagrams++;
        this.counters.ifOutOctets += fragment.totalLength;
        this.sendMplsFrameArpAware(route.iface, labelledFragment, nextHopIP, outPort);
      }
      return;
    }
    const labelled = this.mplsEngine?.impose(fwdPkt, route.iface, nextHopIP) ?? null;
    if (labelled !== null) {
      this.counters.ipForwDatagrams++;
      this.counters.ifOutOctets += fwdPkt.totalLength;
      this.sendMplsFrameArpAware(route.iface, labelled, nextHopIP, outPort);
      return;
    }
    const outgoingFragments = fragmentIPv4(fwdPkt, effectiveMtu);
    const cached = this.linkAddressOf(route.iface, nextHopIP);
    if (cached) {
      this.counters.ipForwDatagrams++;
      Logger.info(
        this.id, 'router:forward',
        `${this.name}: ${fwdPkt.sourceIP} → ${fwdPkt.destinationIP} via ${nextHopIP} (${route.iface}, ttl=${fwdPkt.ttl})` +
          (outgoingFragments.length > 1 ? ` [fragmented x${outgoingFragments.length}]` : ''),
        {
          src: fwdPkt.sourceIP.toString(),
          dst: fwdPkt.destinationIP.toString(),
          nextHop: nextHopIP.toString(),
          iface: route.iface,
          ttl: fwdPkt.ttl,
          totalLength: fwdPkt.totalLength,
        },
      );
      for (const frag of outgoingFragments) {
        this.counters.ifOutOctets += frag.totalLength;
        this.sendFrame(route.iface, {
          srcMAC: outPort.getMAC(), dstMAC: cached,
          etherType: ETHERTYPE_IPV4, payload: frag,
        });
      }
    } else {
      for (const frag of outgoingFragments) this.queueAndResolve(frag, route.iface, nextHopIP, outPort, undefined, inPort);
    }
  }

  private egressMtu(iface: string, port: Port, packet: IPv4Packet): number {
    const alongPath = (packet.flags & IPV4_FLAG_DF) !== 0 && this.tunnels.isManaged(iface)
      ? this.tunnels.pathMtu(iface) : null;
    return Math.min(port.getMTU(), alongPath ?? port.getMTU());
  }

  /**
   * Replicate globally/admin-scoped multicast data (224.0.1.0-239.255.255.255)
   * out the (*,G) OIL built by PimAgent from IGMP membership and downstream
   * PIM Joins. Drops silently (no PIM/no matching mroute/RPF failure) —
   * strictly no worse than the previous always-drop behavior.
   */
  protected forwardMulticast(inPort: string, ipPkt: IPv4Packet): void {
    const pimAgent = this.getPimAgent();
    if (!pimAgent) return;
    const group = ipPkt.destinationIP.toString();
    const forwarding = pimAgent.forwardData(inPort, ipPkt);
    if (forwarding.kind === 'wrong-interface') {
      Logger.info(this.id, 'router:mcast-rpf-fail',
        `${this.name}: RPF failure for ${ipPkt.sourceIP} → ${group} on ${inPort} (expected ${forwarding.expected})`);
    }
  }

  protected emitMulticast(iface: string, packet: IPv4Packet): void {
    const outPort = this.ports.get(iface);
    if (!outPort || !outPort.getIsUp() || !outPort.isConnected()) return;
    this.counters.ipForwDatagrams++;
    this.counters.ifOutOctets += packet.totalLength;
    this.sendFrame(iface, {
      srcMAC: outPort.getMAC(), dstMAC: new MACAddress(ipv4MulticastToMac(packet.destinationIP.toString())),
      etherType: ETHERTYPE_IPV4, payload: packet,
    });
  }

  // ─── ICMP Error Generation (Control Plane) ────────────────────

  /**
   * Send an ICMP error message back to the source of the offending packet.
   * Supports: Time Exceeded (Type 11), Destination Unreachable (Type 3).
   *
   * RFC 1812 §4.3.2.7: The ICMP error is routed like any other packet —
   * use the routing table to find the egress interface and next-hop,
   * rather than blindly sending on the ingress port.
   */
  private icmpTypeSuppressedByLocalAcl(icmpType: ICMPErrorType): boolean {
    for (const acl of this.aclEngine.getAccessLists()) {
      for (const entry of acl.entries) {
        if (entry.action === 'deny' && entry.protocol === 'icmp' && entry.icmpType === icmpType) {
          return true;
        }
      }
    }
    return false;
  }

  protected receiveControlPlaneUdp(
    _inPort: string, _ipPkt: IPv4Packet, _udp: UDPPacket,
  ): boolean {
    return false;
  }

  protected receiveControlPlaneIpv4(_inPort: string, _ipPkt: IPv4Packet): boolean {
    return false;
  }

  private ownsIPv4Address(destIP: IPAddress): boolean {
    for (const [, port] of this.ports) {
      if (port.ownsIPv4(destIP)) return true;
    }
    return false;
  }

  private addressedToUs(ipPkt: IPv4Packet): boolean {
    const destIP = ipPkt.destinationIP;
    if (classifyIpv4Destination(destIP) !== 'unicast') return true;
    return this.ownsIPv4Address(destIP);
  }

  private baseUdpClaims: Map<number, ControlPlaneUdpClaim> | null = null;

  protected controlPlaneUdpClaims(): Map<number, ControlPlaneUdpClaim> {
    if (this.baseUdpClaims) return this.baseUdpClaims;
    const claims = new Map<number, ControlPlaneUdpClaim>();
    claims.set(UDP_PORT_RIP, {
      owner: 'rip',
      receive: (inPort, ipPkt, udp) => {
        const rip = udp.payload as RIPPacket;
        if (rip && rip.type === 'rip') this.ripEngine.processPacket(inPort, ipPkt.sourceIP, rip);
      },
    });
    claims.set(DHCP_SERVER_PORT, {
      owner: 'dhcpd',
      receive: (inPort, ipPkt, udp) => { this.handleDhcpUdp(inPort, ipPkt, udp); },
    });
    claims.set(DHCP_CLIENT_PORT, {
      owner: 'dhclient',
      receive: (inPort, _ipPkt, udp) => {
        const reply = udp.payload as DHCPPacket | undefined;
        if (reply && reply.type === 'dhcp') this.dhcpClientAgent.deliver(inPort, reply);
      },
    });
    claims.set(UDP_PORT_IKE, {
      owner: 'isakmp',
      receive: (inPort, ipPkt, udp) => { this.ipsecEngine?.handleIkeUdp(inPort, ipPkt, udp); },
    });
    claims.set(UDP_PORT_IKE_NAT_T, {
      owner: 'isakmp-natt',
      receive: (inPort, ipPkt, udp) => { this.ipsecEngine?.handleIkeUdp(inPort, ipPkt, udp); },
    });
    claims.set(MPLS_ECHO_UDP_PORT, {
      owner: 'mpls-oam',
      receive: (inPort, ipPkt) => {
        if (!this.hasMplsEngines()) { this.sendICMPError(inPort, ipPkt, 'destination-unreachable', ICMP_UNREACH_PORT); return; }
        this.getMplsOam().receiveRequest(inPort, ipPkt, [], null);
      },
    });
    claims.set(LDP_PORT, {
      owner: 'ldp',
      receive: (inPort, ipPkt, udp) => { this.ldpEngine?.receiveUdp(inPort, ipPkt.sourceIP, udp.payload); },
    });
    this.baseUdpClaims = claims;
    return claims;
  }

  protected controlPlaneUdpOwner(port: number): string | null {
    return this.controlPlaneUdpClaims().get(port)?.owner ?? null;
  }

  private sendICMPError(
    inPort: string,
    offendingPkt: IPv4Packet,
    icmpType: ICMPErrorType,
    code: number,
    nextHopMTU?: number,
  ): void {
    const errorIP = this.buildIcmpErrorPacket(inPort, offendingPkt, icmpType, code, nextHopMTU);
    if (errorIP !== null) this.sendSelfOriginatedIPv4(errorIP, offendingPkt.sourceIP);
  }

  private buildIcmpErrorPacket(
    inPort: string,
    offendingPkt: IPv4Packet,
    icmpType: ICMPErrorType,
    code: number,
    nextHopMTU?: number,
    extensions?: ICMPErrorOptions['extensions'],
  ): IPv4Packet | null {
    // RFC 1122 §3.2.2: never generate an error about an ICMP error,
    // a fragment, or a broadcast/multicast packet (prevents error storms).
    if (!mayGenerateICMPError(offendingPkt)) return null;

    if (icmpType === 'destination-unreachable'
      && !this.isIcmpUnreachablesEnabled(inPort)) return null;

    const inPortObj = this.ports.get(inPort);
    if (!inPortObj) return null;
    const myIP = inPortObj.getIPAddress();
    if (!myIP) return null;

    if (this.icmpTypeSuppressedByLocalAcl(icmpType)) return null;
    if (icmpType === 'destination-unreachable' && !this.icmpUnreachableRateLimit.admit(code)) return null;

    const errorIP = buildICMPError(
      myIP, offendingPkt, icmpType, code, this.defaultTTL,
      { nextHopMTU: nextHopMTU ?? this.interfaceMTU, ...(extensions ? { extensions } : {}) },
    );

    this.counters.icmpOutMsgs++;
    if (icmpType === 'time-exceeded') this.counters.icmpOutTimeExcds++;
    if (icmpType === 'destination-unreachable') this.counters.icmpOutDestUnreachs++;
    this._debugService?.emitIcmpError(
      icmpType, code,
      offendingPkt.destinationIP.toString(), myIP.toString(),
      offendingPkt.sourceIP.toString());

    return errorIP;
  }

  /**
   * Send ICMP Redirect (Type 5, Code 1 — Redirect for Host) back to the source.
   * Tells the originating host to send future packets directly to `redirectGW`.
   * RFC 792; RFC 1812 §5.2.7.
   */
  private sendSelfOriginatedIPv4(ipPkt: IPv4Packet, destination: IPAddress): boolean {
    const route = this.lookupRoute(destination);
    if (!route) return false;
    const outPort = this.ports.get(route.iface);
    if (!outPort) return false;
    for (const packet of this.throughCryptoMap(ipPkt, route.iface)) {
      this.counters.ifOutOctets += packet.totalLength;
      this.sendIpv4FrameArpAware(
        route.iface, packet, this.nextHopTarget(route.nextHop, destination));
    }
    return true;
  }

  private throughCryptoMap(ipPkt: IPv4Packet, iface: string): readonly IPv4Packet[] {
    const entry = this.ipsecEngine?.findMatchingCryptoEntry(ipPkt, iface);
    if (!this.ipsecEngine || !entry || this.ipsecEngine.awaitsItsPeer(entry, ipPkt)) return [ipPkt];
    return this.ipsecEngine.processOutbound(ipPkt, iface, entry)
      ?? (this.ipsecEngine.consumeClearTextFallback() ? [ipPkt] : []);
  }

  private sendICMPRedirect(inPort: string, offendingPkt: IPv4Packet, redirectGW: IPAddress): void {
    if (!mayGenerateICMPError(offendingPkt)) return;
    if (!this.isIcmpRedirectsEnabled(inPort)) return;
    const inPortObj = this.ports.get(inPort);
    if (!inPortObj) return;
    const myIP = inPortObj.getIPAddress();
    if (!myIP) return;

    const redirectIP = buildICMPError(
      myIP, offendingPkt, 'redirect', ICMP_REDIRECT_HOST, this.defaultTTL, { gateway: redirectGW },
    );

    this.counters.icmpOutMsgs++;
    this.sendSelfOriginatedIPv4(redirectIP, offendingPkt.sourceIP);
  }

  // ─── ARP Resolution + Packet Queue ────────────────────────────

  private queueAndResolve(pkt: IPv4Packet, iface: string, nextHopIP: IPAddress, port: Port, mpls?: MplsPacket, arrivedOn?: string): void {
    const key = nextHopIP.toString();
    const timer = this.routerTimers.setTimeout(() => {
      const abandonnes = this.packetQueue.filter(
        q => q.nextHopIP.equals(nextHopIP) && q.outIface === iface
      );
      this.packetQueue = this.packetQueue.filter(
        q => !(q.nextHopIP.equals(nextHopIP) && q.outIface === iface)
      );
      this.inFlightFwdARPs.delete(key);
      for (const q of abandonnes) {
        this._debugService?.emitLine('ip.packet',
          `IP: s=${q.frame.sourceIP} (${iface}), d=${q.frame.destinationIP}, encapsulation failed`);
        this.sendICMPError(q.arrivedOn ?? iface, q.frame, 'destination-unreachable', 1);
      }
    }, 2000);

    this.packetQueue.push({ frame: pkt, outIface: iface, nextHopIP, timer, ...(mpls ? { mpls } : {}), ...(arrivedOn === undefined ? {} : { arrivedOn }) });

    const askedAt = this.inFlightFwdARPs.get(key);
    const now = this.getRouterScheduler().now();
    if (askedAt === undefined || now - askedAt >= ARP_REQUEST_INTERVAL_MS) {
      this.inFlightFwdARPs.set(key, now);
      const myIP = port.getIPAddress()!;
      const arpReq: ARPPacket = {
        type: 'arp', operation: 'request',
        senderMAC: port.getMAC(), senderIP: myIP,
        targetMAC: MACAddress.broadcast(), targetIP: nextHopIP,
      };
      this.emitArpRequestSent(iface, key);
      this.sendFrame(iface, {
        srcMAC: port.getMAC(), dstMAC: MACAddress.broadcast(),
        etherType: ETHERTYPE_ARP, payload: arpReq,
      });
    }
  }

  /**
   * Émettre une requête ARP pour une adresse, sans paquet à envoyer.
   *
   * C'est ce que `logging server-arp` demande : résoudre le collecteur
   * syslog AU MOMENT où on le configure, plutôt qu'au premier message.
   * Le chemin ordinaire (`sendIpv4FrameArpAware`) résout aussi, mais
   * seulement quand il a déjà un datagramme en main — la différence est
   * exactement celle que ce mot-clé existe pour faire.
   */
  public sendArpRequestFor(ifaceName: string, targetIP: IPAddress): boolean {
    const port = this.ports.get(ifaceName);
    const myIP = port?.getIPAddress();
    if (!port || !myIP || !port.getIsUp()) return false;
    const key = targetIP.toString();
    if (this.arpTable.get(key) || this.inFlightFwdARPs.has(key)) return false;
    this.inFlightFwdARPs.set(key, this.getRouterScheduler().now());
    const arpReq: ARPPacket = {
      type: 'arp', operation: 'request',
      senderMAC: port.getMAC(), senderIP: myIP,
      targetMAC: MACAddress.broadcast(), targetIP,
    };
    this.emitArpRequestSent(ifaceName, key);
    this.sendFrame(ifaceName, {
      srcMAC: port.getMAC(), dstMAC: MACAddress.broadcast(),
      etherType: ETHERTYPE_ARP, payload: arpReq,
    });
    return true;
  }

  private flushPacketQueue(resolvedIP: IPAddress, resolvedMAC: MACAddress): void {
    const ready = this.packetQueue.filter(q => q.nextHopIP.equals(resolvedIP));
    this.packetQueue = this.packetQueue.filter(q => !q.nextHopIP.equals(resolvedIP));
    this.inFlightFwdARPs.delete(resolvedIP.toString());

    for (const q of ready) {
      this.routerTimers.clear(q.timer);
      const outPort = this.ports.get(q.outIface);
      if (outPort) {
        this.counters.ipForwDatagrams++;
        this.counters.ifOutOctets += q.frame.totalLength;
        this.sendFrame(q.outIface, {
          srcMAC: outPort.getMAC(), dstMAC: resolvedMAC,
          ...(q.mpls
            ? { etherType: ETHERTYPE_MPLS_UNICAST, payload: q.mpls }
            : { etherType: ETHERTYPE_IPV4, payload: q.frame }),
        });
      }
    }
  }

  private mplsEngine: MplsEngine | null = null;

  getMplsEngine(): MplsEngine {
    this.mplsEngine ??= new MplsEngine({
      sendLabelled: (iface, nextHop, packet) => {
        const port = this.ports.get(iface);
        if (port) this.sendMplsFrameArpAware(iface, packet, nextHop, port);
      },
      sendUnlabelled: (iface, nextHop, packet) => {
        this.counters.ipForwDatagrams++;
        this.sendIpv4FrameArpAware(iface, packet, nextHop);
      },
      continueAsIp: (inPort, packet, ttlAccounted) => this.processIPv4(inPort, packet, true, ttlAccounted),
      continueInVrf: (inPort, packet, vrf, ttlAccounted) => this.runInVrf(vrf, () => this.processIPv4(inPort, packet, true, ttlAccounted)),
      expired: (inPort, packet) => this.mplsExpired(inPort, packet),
      echoRequest: (inPort, packet) => {
        if (carriesIp(packet)) {
          this.getMplsOam().receiveRequest(inPort, packet.payload, packet.stack.map(entry => entry.label.value), packet.stack[0].ttl);
        }
      },
      deliverGach: (_inPort, delivery) => this.getMplsTpEngine().receive(delivery),
      deliverTransport: (inPort, lsp, packet) => {
        this.getMplsTpEngine().receiveClientPacket(lsp, packet);
        this.processIPv4(inPort, packet, true);
      },
      deliverPseudowire: (inPort, owner, endpoint, payload) => {
        if (owner === 'vpls') this.getVplsEngine().egress(inPort, endpoint, payload);
        else this.getPseudowireEngine().egress(endpoint, payload);
      },
    });
    return this.mplsEngine;
  }

  private mplsTp: MplsTpEngine | null = null;

  getMplsTpEngine(): MplsTpEngine {
    this.mplsTp ??= new MplsTpEngine({
      mpls: () => this.getMplsEngine(),
      sendLabelled: (iface, nextHop, packet) => {
        const port = this.ports.get(iface);
        if (port) this.sendMplsFrameArpAware(iface, packet, nextHop, port);
      },
    });
    return this.mplsTp;
  }

  private tpBfd: TpBfdEngine | null = null;
  private tpPerformance: TpPerformanceEngine | null = null;

  getTpPerformanceEngine(): TpPerformanceEngine {
    this.tpPerformance ??= new TpPerformanceEngine(this.getMplsTpEngine());
    return this.tpPerformance;
  }

  getTpBfdEngine(): TpBfdEngine {
    this.tpBfd ??= new TpBfdEngine(this.getMplsTpEngine(), () => this.getScheduler());
    return this.tpBfd;
  }

  private pseudowires: PseudowireEngine | null = null;
  private vpls: VplsEngine | null = null;

  private pseudowireHost(): PseudowireHost {
    return {
      attachmentMtu: iface => this.ports.get(iface)?.getMTU() ?? 1500,
      attachmentUp: iface => {
        const port = this.ports.get(iface);
        return port !== undefined && port.getIsUp() && port.isConnected();
      },
      sendFrame: (iface, frame) => this.sendFrame(iface, frame),
      transmit: (iface, nextHop, packet) => {
        const port = this.ports.get(iface);
        if (port) this.sendMplsFrameArpAware(iface, packet, nextHop, port);
      },
    };
  }

  getPseudowireEngine(): PseudowireEngine {
    this.pseudowires ??= new PseudowireEngine(this.pseudowireHost(), () => this.getLdpEngine(), () => this.getMplsEngine());
    return this.pseudowires;
  }

  getVplsEngine(): VplsEngine {
    if (this.vpls === null) {
      this.vpls = new VplsEngine(this.pseudowireHost(), () => this.getLdpEngine(), () => this.getMplsEngine());
      this.vpls.attachBgp(this.dynamicRouting.bgp);
    }
    return this.vpls;
  }

  private mplsOam: RouterMplsOam | null = null;

  getMplsOam(): RouterMplsOam {
    this.mplsOam ??= new RouterMplsOam({
      routerAddress: () => this.ldpRouterId(),
      interfaceAddress: iface => this.ports.get(iface)?.getIPAddress() ?? null,
      lfib: () => this.getMplsEngine().lfib,
      mplsEnabled: iface => this.getMplsEngine().isInterfaceEnabled(iface),
      ldpBinding: (prefix, length) => this.ldpEngine?.bindings().find(
        binding => binding.fec.length === length && binding.fec.prefix.equals(prefix)),
      ldpEnabled: iface => this.ldpEngine?.isInterfaceEnabled(iface) ?? false,
      ldpInstalls: label => this.ldpEngine?.installsIlm(label) ?? false,
      interfaceMtu: iface => this.ports.get(iface)?.getMTU() ?? 1500,
      vpnPaths: () => this.dynamicRouting.bgp.vpnSpeaker()?.paths() ?? [],
      pseudowires: () => this.getPseudowireEngine().views(),
      claimPort: (port, receive) => {
        this.controlPlaneUdpClaims().set(port, { owner: 'mpls-oam', receive: (_inPort, packet, udp) => receive(packet, udp) });
      },
      releasePort: port => { this.controlPlaneUdpClaims().delete(port); },
      portTaken: port => this.controlPlaneUdpClaims().has(port),
      sendIp: packet => this.runInVrf(null, () => this.sendSelfOriginatedIPv4(packet, packet.destinationIP)),
      sendLabelled: (iface, nextHop, packet) => {
        const port = this.ports.get(iface);
        if (port) this.sendMplsFrameArpAware(iface, packet, nextHop, port);
      },
      sendUnlabelled: (iface, nextHop, packet) => this.sendIpv4FrameArpAware(iface, packet, nextHop),
    });
    return this.mplsOam;
  }

  private ldpEngine: LdpEngine | null = null;

  hasMplsEngines(): boolean {
    return this.mplsEngine !== null || this.ldpEngine !== null;
  }

  getLdpEngine(): LdpEngine {
    this.ldpEngine ??= new LdpEngine({
      routerId: () => this.ldpRouterId(),
      interfaces: () => [...this.ports.entries()].flatMap(([name, port]) => {
        const address = port.getIPAddress();
        return address ? [{ name, address, up: port.getIsUp(), mtu: port.getMTU() }] : [];
      }),
      routes: () => this.routingTable.map((route): LdpRoute => ({
        prefix: route.network, length: route.mask.toCIDR(), nextHop: route.nextHop, iface: route.iface,
        connected: route.type === 'connected', distance: route.ad, metric: route.metric,
      })).filter(route => route.length > 0),
      sendHello: (iface, payload) => this.sendLdpHello(iface, payload),
      sendTargetedHello: (destination, payload) => this.sendLdpTargetedHello(destination, payload),
      tcp: () => this.tcpv2,
      prefixPermitted: (acl, prefix) => this.aclEngine.permitsAddress(acl, prefix),
    }, this.getMplsEngine(), () => this.getScheduler());
    return this.ldpEngine;
  }

  private ldpAdoptedRouterId: IPAddress | null = null;

  private ldpRouterId(): IPAddress {
    const desired = this.desiredLdpRouterId();
    const engine = this.ldpEngine;
    const inUse = engine !== null && engine.sessions().some(session => session.state === 'operational');
    if (this.ldpAdoptedRouterId !== null && inUse && engine.routerIdSource?.force !== true) return this.ldpAdoptedRouterId;
    this.ldpAdoptedRouterId = desired;
    return desired;
  }

  private desiredLdpRouterId(): IPAddress {
    const source = this.ldpEngine?.routerIdSource;
    if (source) {
      const port = this.ports.get(source.iface);
      const address = port?.getIPAddress();
      if (port && address && port.getIsUp()) return address;
    }
    const addresses = [...this.ports.entries()]
      .flatMap(([name, port]) => { const a = port.getIPAddress(); return a && port.getIsUp() ? [{ name, address: a }] : []; });
    const loopbacks = addresses.filter(entry => /^loopback/i.test(entry.name));
    const pool = loopbacks.length > 0 ? loopbacks : addresses;
    const best = pool.reduce<IPAddress | null>((top, entry) => (top === null || entry.address.toUint32() > top.toUint32() ? entry.address : top), null);
    return best ?? new IPAddress('0.0.0.0');
  }

  setLdpRouterIdSource(iface: string | null, force: boolean): void {
    const engine = this.getLdpEngine();
    engine.routerIdSource = iface === null ? null : { iface, force };
    if (force) engine.resetSessions();
    engine.reconcile();
  }

  private sendLdpTargetedHello(destination: IPAddress, payload: Uint8Array): boolean {
    const udp: UDPPacket = {
      type: 'udp', sourcePort: LDP_PORT, destinationPort: LDP_PORT, length: 8 + payload.length, checksum: 0, payload,
    };
    const packet = createIPv4Packet(this.ldpRouterId(), destination, IP_PROTO_UDP, 255, udp, udp.length);
    return this.runInVrf(null, () => this.sendSelfOriginatedIPv4(packet, destination));
  }

  private sendLdpHello(iface: string, payload: Uint8Array): void {
    const port = this.ports.get(iface);
    const address = port?.getIPAddress();
    if (!port || !address || !port.getIsUp()) return;
    const group = new IPAddress(LDP_ALL_ROUTERS_GROUP);
    const udp: UDPPacket = {
      type: 'udp', sourcePort: LDP_PORT, destinationPort: LDP_PORT, length: 8 + payload.length, checksum: 0, payload,
    };
    const packet = createIPv4Packet(address, group, IP_PROTO_UDP, 1, udp, udp.length);
    this.sendFrame(iface, {
      srcMAC: port.getMAC(), dstMAC: new MACAddress(ipv4MulticastToMac(LDP_ALL_ROUTERS_GROUP)),
      etherType: ETHERTYPE_IPV4, payload: packet,
    });
  }

  private forwardOverVpn(
    inPort: string, packet: IPv4Packet, vpn: { label: import('../mpls/MplsLabel').MplsLabel; bgpNextHop: IPAddress },
  ): void {
    const transport = this.runInVrf(null, () => this.lookupRoute(vpn.bgpNextHop));
    const outPort = transport === null ? undefined : this.ports.get(transport.iface);
    if (transport === null || outPort === undefined) {
      this.counters.ipInAddrErrors++;
      this.sendICMPError(inPort, packet, 'destination-unreachable', 0);
      return;
    }
    const nextHop = this.nextHopTarget(transport.nextHop, vpn.bgpNextHop);
    const labelled = this.getMplsEngine().imposeVpn(packet, vpn.label, vpn.bgpNextHop, transport.iface, nextHop);
    if (labelled === null) {
      this.counters.ipInAddrErrors++;
      this.sendICMPError(inPort, packet, 'destination-unreachable', 0);
      return;
    }
    this.counters.ipForwDatagrams++;
    this.counters.ifOutOctets += packet.totalLength;
    this.sendMplsFrameArpAware(transport.iface, labelled, nextHop, outPort);
  }

  private sendMplsFrameArpAware(iface: string, packet: MplsPacket, nextHop: IPAddress, port: Port): void {
    const cached = this.linkAddressOf(iface, nextHop);
    if (cached) {
      this.sendFrame(iface, {
        srcMAC: port.getMAC(), dstMAC: cached,
        etherType: ETHERTYPE_MPLS_UNICAST, payload: packet,
      });
    } else if (carriesIp(packet)) {
      this.queueAndResolve(packet.payload, iface, nextHop, port, packet);
    } else {
      this.sendArpRequestFor(iface, nextHop);
      const resolved = this.arpTable.get(nextHop.toString());
      if (resolved) {
        this.sendFrame(iface, {
          srcMAC: port.getMAC(), dstMAC: resolved.mac,
          etherType: ETHERTYPE_MPLS_UNICAST, payload: packet,
        });
      }
    }
  }

  private mplsExpired(inPort: string, packet: MplsPacket): void {
    if (!carriesIp(packet)) return;
    const error = this.buildIcmpErrorPacket(
      inPort, packet.payload, 'time-exceeded', 0, undefined, [mplsLabelStackObject(packet.stack)]);
    if (error === null) return;
    if (this.lookupRoute(packet.payload.sourceIP) !== null) {
      this.sendSelfOriginatedIPv4(error, packet.payload.sourceIP);
      return;
    }
    this.getMplsEngine().tunnel(inPort, packet, error);
  }

  /**
   * ARP-aware send for control-plane agents (NTP/SNMP/Syslog/NetFlow/RADIUS,
   * this router's own TCP stack) — queues on a cold ARP cache and resolves
   * the real next-hop MAC instead of broadcasting (PRD audit #26).
   */
  public sendIpv4FrameArpAware(outPortName: string, ipPkt: IPv4Packet, nextHopIP: IPAddress): void {
    const port = this.ports.get(outPortName);
    if (!port) return;
    if (!this.zoneFirewallPermits(null, outPortName, ipPkt)) {
      Logger.info(this.id, 'router:zone-firewall-drop',
        `${this.name}: zone firewall dropped ${ipPkt.sourceIP} → ${ipPkt.destinationIP} from the router (self → ${outPortName})`);
      return;
    }
    const cached = this.linkAddressOf(outPortName, nextHopIP);
    const pieces = (ipPkt.flags & IPV4_FLAG_DF) !== 0 ? [ipPkt] : fragmentIPv4(ipPkt, port.getMTU());
    for (const piece of pieces) {
      if (cached) {
        this.sendFrame(outPortName, {
          srcMAC: port.getMAC(), dstMAC: cached,
          etherType: ETHERTYPE_IPV4, payload: piece,
        });
      } else {
        this.queueAndResolve(piece, outPortName, nextHopIP, port);
      }
    }
  }

  // ═══════════════════════════════════════════════════════════════════
  // IPv6 Data Plane — delegated to IPv6DataPlane
  // ═══════════════════════════════════════════════════════════════════

  configureRA(ifName: string, config: Partial<import('./router/IPv6DataPlane').RAConfig>) { this.ipv6Engine.configureRA(ifName, config); }
  /** Set an interface's ND advertisement parameters (`ipv6 nd …`). */
  setRaParams(ifName: string, params: Partial<import('./router/IPv6DataPlane').RAConfig>): void {
    this.ipv6Engine.setRaParams(ifName, params);
  }

  getRaParams(ifName: string) { return this.ipv6Engine.getRaParams(ifName); }

  addRAPrefix(ifName: string, prefix: IPv6Address, prefixLength: number, options?: {
    onLink?: boolean; autonomous?: boolean; validLifetime?: number; preferredLifetime?: number;
  }) { this.ipv6Engine.addRAPrefix(ifName, prefix, prefixLength, options); }

  // ─── Management Plane: Terminal (vendor-abstracted) ────────────

  async executeCommand(command: string, answers?: HeadlessAnswers): Promise<string> {
    if (!this.isPoweredOn) return '% Device is powered off';
    if (hasHeadlessAnswers(answers) || opensOutboundSession(command)) {
      const dialogue = await this.jouerDialogueSansTerminal(command, answers ?? {});
      if (dialogue !== null) { this.syncRouteDebug(); return dialogue; }
    }
    const porteAaa = this.refusAutorisationAaa(command);
    if (porteAaa !== null) {
      const refus = await porteAaa;
      if (refus !== null) return refus;
    }
    const out = await this.shell.execute(this, command);
    this.syncRouteDebug();
    return out;
  }

  /**
   * `executeCommand` allait droit au gestionnaire du trie, c'est-a-dire
   * de l'autre cote de la porte : sur une machine portant `enable
   * secret`, un appelant programmatique obtenait le niveau 15 sans avoir
   * a produire le moindre mot de passe. Le plan d'interaction — celui-la
   * meme que joue le terminal — est desormais joue ici quand l'appelant
   * fournit une reponse, donc les deux chemins traversent la MEME porte.
   */
  private async jouerDialogueSansTerminal(
    command: string, answers: HeadlessAnswers,
  ): Promise<string | null> {
    const shell = this.shell as unknown as { getMode?: () => string };
    if (!isInteractionPlanner(this.shell)) return null;
    const plan = this.shell.interactionPlanFor(command, {
      mode: shell.getMode?.() ?? 'privileged',
      device: this,
      onVtyLine: false,
    });
    if (!plan) return null;
    return runInteractionPlanHeadless(plan, answers,
      async (c) => this.shell.execute(this, c));
  }

  /**
   * L'autorisation AAA par commande, sur la porte que TOUS les appelants
   * empruntent.
   *
   * `authorizeCommand` etait correcte et n'avait qu'un appelant :
   * `CiscoTerminalSession`. Une session SSH, telnet ou scriptee
   * echappait donc entierement a `aaa authorization commands`, pourtant
   * configuree et rendue dans la configuration. La porte vit ici, une
   * seule fois, parce que deux portes finiraient par ne pas soumettre
   * les memes commandes — et parce que le terminal, en la portant, en
   * chargeait deux fois le serveur.
   *
   * La liste consultee est celle du niveau de la COMMANDE, comme IOS, et
   * non celle du niveau de la session.
   *
   * Rend `null` SYNCHRONEMENT quand il n'y a rien a autoriser, et une
   * promesse seulement sinon. Ce n'est pas une optimisation : `await`
   * sur ce chemin differe l'execution d'un tour de micro-taches, donc
   * change le moment ou une commande prend effet — mesure sur un appelant
   * qui n'attendait pas `executeCommand` et voyait son changement de mode
   * arriver trop tard.
   */
  protected refusAutorisationAaa(command: string): Promise<string | null> | null {
    const ligne = command.trim();
    if (ligne === '') return null;
    const shell = this.shell as unknown as {
      niveauEffectifDe?: (c: string, d?: unknown) => number | null;
      utilisateurDeSession?: () => string | null;
    };
    const utilisateur = shell.utilisateurDeSession?.() ?? null;
    if (!utilisateur) return null;
    const niveau = shell.niveauEffectifDe?.(ligne, this) ?? null;
    if (niveau === null) return null;
    const aaa = this.getAaaAuthenticator();
    if (!aaa.hasCommandAuthorization(niveau)) return null;
    return aaa.authorizeCommand(utilisateur, ligne, niveau)
      .then((v) => (v === 'denied' ? 'Command authorization failed.' : null));
  }

  /**
   * Ouvrir une session EXEC au nom d'un compte, sans terminal.
   *
   * C'est ce que fait une ligne en `login local` quand l'operateur se
   * presente : le compte est verifie, puis la session s'ouvre AU NIVEAU
   * DU COMPTE. Sans cette porte, un appelant programmatique n'avait
   * aucun moyen d'etre quelqu'un — il etait toujours la console anonyme.
   */
  async loginAs(username: string, password: string): Promise<boolean> {
    if (!this.isPoweredOn) return false;
    // `authenticateLine` repond pour la LIGNE : une console sans `login`
    // n'exige rien, donc elle accordait — et `loginAs` rendait `true`
    // pour un compte SUPPRIME, VERROUILLE, ou qui n'a jamais existe.
    // Ce n'est pas la meme question : ouvrir une ligne et DEVENIR
    // quelqu'un sont deux choses, et cette methode demande la seconde.
    const identifie = this.getCredentialStore().authenticate(username, password)
      || await this.authenticateViaAaa(username, password);
    if (!identifie) {
      this.getCredentialStore().recordLoginFailure(username, '', 'bad password', simulationNowMs());
      return false;
    }
    const verdict = await this.authenticateLine('console', { user: username, pass: password });
    if (!verdict) return false;
    // `aaa authorization exec` decide si ce compte obtient un shell, et a
    // quel niveau. Un REFUS refuse la session — il ne la degrade pas vers
    // le niveau du compte local, ce qui reviendrait a ignorer la
    // commande.
    const exec = await this.getAaaAuthenticator().authorizeExec(username);
    if (!exec.allowed) {
      this.getCredentialStore().recordLoginFailure(username, '', 'exec authorization failed', simulationNowMs());
      return false;
    }
    const refus = this.perUserAdmissionRefusal(username, '');
    if (refus !== null) {
      this.getCredentialStore().recordLoginFailure(username, '', refus, simulationNowMs());
      return false;
    }
    const compte = this.getCredentialStore().lookup(username);
    // La precedence qu'IOS documente : AAA > ligne > compte. Le niveau de
    // la ligne est un REMPLACEMENT et non un plancher, donc il vaut aussi
    // quand il est INFERIEUR a celui du compte.
    const niveau = exec.privilegeLevel ?? this.resolveConsoleExecLevel(username);
    const shell = this.shell as unknown as {
      beginExecSession?: (lvl: number, u?: string, vue?: string | null) => void;
    };
    shell.beginExecSession?.(niveau, username, compte?.view ?? null);
    const registre = this.getSshSessionRegistry();
    const ouverte = registre.sessionSurLigne('con');
    if (ouverte) registre.noterAuthentification(ouverte.id, username, niveau);
    else registre.open({ user: username, privilege: niveau, fromIp: '', transport: 'console' });
    const autocommand = this.getCredentialStore().get(username)?.autocommand ?? null;
    this.getCredentialStore().consumeOneTime(username);
    if (autocommand) await this.executeCommand(autocommand);
    return true;
  }

  /**
   * Presenter des identifiants A UNE LIGNE, en respectant la methode que
   * cette ligne declare (`login`, `login local`, `login authentication`).
   *
   * La difference console/vty n'est pas cosmetique : le mode silencieux
   * de `login block-for` ne ferme QUE les lignes reseau — « when the
   * device is in quiet mode, all login requests are denied and the only
   * available connection is through the console » (guide de configuration
   * Login Block). Une console refusee par le mode silencieux enfermerait
   * l'operateur dehors, ce qu'IOS existe precisement pour eviter.
   */
  async authenticateLine(
    kind: 'console' | 'vty' | 'aux', credentials: { user?: string; pass: string },
  ): Promise<boolean> {
    if (!this.isPoweredOn) return false;
    if (kind === 'vty' && this.getLoginBlocker()?.isBlocked()) return false;
    const user = credentials.user ?? '';
    const methode = this.methodeDeLigne(kind);
    if (methode === 'none') return true;
    if (methode === 'password') {
      const attendu = this.motDePasseDeLigne(kind);
      const ok = attendu !== null && attendu === credentials.pass;
      if (!ok) this.getCredentialStore().recordLoginFailure(user, '', 'bad password', simulationNowMs());
      return ok;
    }
    if (methode === 'aaa') {
      const ok = await this.authenticateViaAaa(user, credentials.pass);
      if (!ok) this.getCredentialStore().recordLoginFailure(user, '', 'bad password', simulationNowMs());
      return ok;
    }
    const ok = this.getCredentialStore().authenticate(user, credentials.pass);
    if (!ok) this.getCredentialStore().recordLoginFailure(user, '', 'bad password', simulationNowMs());
    return ok;
  }

  /**
   * Authentifier par la chaine de methodes AAA et DIRE laquelle a
   * tranche. `authenticateViaAaa` rend un booleen, donc « le serveur a
   * refuse » et « aucun serveur n'a repondu, la base locale a tranche »
   * etaient indiscernables — c'est pourtant la distinction que le repli
   * existe pour produire.
   */
  async authenticateAAA(req: {
    user: string; pass: string; methodList?: string; serverAvailable?: boolean;
  }): Promise<{ success: boolean; methodUsed: string }> {
    const outcome = await this.getAaaAuthenticator()
      .authenticate(req.user, req.pass, req.methodList);
    return { success: outcome.accepted, methodUsed: outcome.method };
  }

  private configurationDeConsole(): {
    login: 'password' | 'local' | 'none' | 'aaa' | null; password: string | null;
  } | null {
    const shell = this.shell as unknown as {
      _getConsoleLineConfig?: () => {
        login: 'password' | 'local' | 'none' | 'aaa' | null; password: string | null;
      } | null;
    };
    return shell._getConsoleLineConfig?.() ?? null;
  }

  protected methodeDeLigne(kind: 'console' | 'vty' | 'aux'): 'none' | 'password' | 'local' | 'aaa' {
    // Une seule regle : `resolveVtyLoginMode` connait `login` (IOS) ET
    // `authentication-mode` (VRP). Cette methode-ci ne lisait que le
    // premier, donc sur un routeur Huawei elle rendait toujours `none`
    // et la ligne accordait a n'importe quel mot de passe.
    if (kind === 'vty') return this.resolveVtyLoginMode();
    if (kind === 'aux') return 'none';
    return this.configurationDeConsole()?.login ?? 'none';
  }

  protected motDePasseDeLigne(kind: 'console' | 'vty' | 'aux'): string | null {
    if (kind === 'vty') return this.blocVtyCourant()?.linePassword ?? null;
    if (kind === 'aux') return null;
    return this.configurationDeConsole()?.password ?? null;
  }

  private _routeDebugSnapshot: Map<string, string> | null = null;

  private routeKey(r: RouteEntry): string {
    return `${r.network}/${r.mask.toCIDR()}`;
  }

  syncRouteDebug(): void {
    const svc = this._debugService;
    if (!svc) return;
    const best = new Map<string, RouteEntry>();
    for (const r of this.routingTable) {
      if (r.iface && this.ports.get(r.iface)?.getIsUp() === false) continue;
      if (r.iface && this.ports.get(r.iface)?.isConnected() === false) continue;
      const key = this.routeKey(r);
      const prev = best.get(key);
      if (!prev || r.ad < prev.ad || (r.ad === prev.ad && r.metric < prev.metric)) best.set(key, r);
    }
    const current = new Map<string, string>();
    for (const [key, r] of best) {
      const via = r.nextHop ? String(r.nextHop) : r.iface;
      current.set(key, `${via}, ${routeDebugSource(r.type)} metric [${r.ad}/${r.metric}]`);
    }
    const previous = this._routeDebugSnapshot;
    this._routeDebugSnapshot = current;
    if (!previous) return;
    for (const [key, queue] of previous) {
      if (!current.has(key)) svc.emitLine('ip.routing', `RT: del ${key} via ${queue}`);
    }
    for (const [key, queue] of current) {
      if (!previous.has(key)) svc.emitLine('ip.routing', `RT: add ${key} via ${queue}`);
      else if (previous.get(key) !== queue) {
        svc.emitLine('ip.routing', `RT: del ${key} via ${previous.get(key)}`);
        svc.emitLine('ip.routing', `RT: add ${key} via ${queue}`);
      }
    }
  }

  getPrompt(): string {
    return this.shell.getPrompt(this);
  }

  beginStartup(): void {
    this.shell.beginStartup?.(this);
  }

  async loadStartupConfig(load?: () => Promise<void>): Promise<void> {
    if (this.shell.loadStartupConfig) return this.shell.loadStartupConfig(this, load);
    if (load) await load();
  }

  /** Get CLI help for the given input (used by terminal UI for inline ? behavior) */
  cliExecutablePaths(): string[] {
    return (this.shell as unknown as { executablePathsInCurrentMode?: () => string[] })
      .executablePathsInCurrentMode?.() ?? [];
  }

  cliCommandPaths(): string[] {
    return (this.shell as unknown as { commandPathsInCurrentMode?: () => string[] })
      .commandPathsInCurrentMode?.() ?? [];
  }

  cliDerivedContinuations(): string[] {
    return (this.shell as unknown as { derivedContinuationsInCurrentMode?: () => string[] })
      .derivedContinuationsInCurrentMode?.() ?? [];
  }

  cliUndescribedContinuations(): string[] {
    return (this.shell as unknown as { undescribedContinuationsInCurrentMode?: () => string[] })
      .undescribedContinuationsInCurrentMode?.() ?? [];
  }

  cliHelp(inputBeforeQuestion: string): string {
    return this.shell.getHelp(inputBeforeQuestion, this);
  }

  parseEchoRequest(line: string): ParsedPing | null {
    return this.shell.parseEchoRequest?.(line, this) ?? null;
  }

  /** Get CLI tab completion for the given input (used by terminal UI) */
  cliTabComplete(input: string): string | null {
    return this.shell.tabComplete(input, this);
  }

  override getCompletions(partial: string): string[] {
    return this.shell.tabCandidates(partial, this);
  }

  /** All full-line Tab candidates (static keywords + live device values). */
  cliTabCandidates(input: string): string[] {
    return this.shell.tabCandidates(input, this);
  }

  getAclIdentifiers(): string[] {
    return this.aclEngine.getAccessLists()
      .map((a) => a.name ?? (a.id !== undefined ? String(a.id) : ''))
      .filter((v) => v.length > 0);
  }

  getConfiguredIPv4Addresses(): string[] {
    const out: string[] = [];
    for (const port of this.getPorts()) {
      const ip = port.getIPAddress()?.toString();
      if (ip) out.push(ip);
    }
    return out;
  }

  getKnownHostnames(): string[] {
    return this.hostsTable.entries().map((e) => e.name);
  }

  getKnownMacAddresses(): string[] {
    const seen = new Set<string>();
    const out: string[] = [];
    for (const entry of this._getArpTableInternal().values()) {
      const mac = entry.mac.toString();
      if (seen.has(mac)) continue;
      seen.add(mac);
      out.push(mac);
    }
    return out;
  }

  // ─── vty sessions (per-terminal CLI isolation, §5.1 of terminal_gap.md) ──

  /** Live vty sessions, keyed by their internal id. */
  private readonly vtySessions = new Map<string, CliShellSession>();
  /** Per-device queue serialising swap-and-restore around the shared shell. */
  private vtyExecQueue: Promise<unknown> = Promise.resolve();

  /**
   * Allocate a fresh vty session — one per opened terminal. Each session
   * carries its own mode, selectedInterface, terminalLength, … so two
   * concurrent terminals do not leak privilege escalation or sub-mode
   * pointers across each other.
   */
  openVtySession(): CliShellSession {
    const initialMode = this.getOSType() === 'huawei-vrp' ? 'user-view' : 'user';
    const s = new CliShellSession({ initialMode });
    this.vtySessions.set(s.id, s);
    return s;
  }

  /** Tear down a vty session and remove it from the active set. */
  closeVtySession(sessionOrId: CliShellSession | string): void {
    const id = typeof sessionOrId === 'string' ? sessionOrId : sessionOrId.id;
    const s = this.vtySessions.get(id);
    if (!s) return;
    s.dispose();
    this.vtySessions.delete(id);
  }

  /** Lookup helper. */
  getVtySession(id: string): CliShellSession | undefined {
    return this.vtySessions.get(id);
  }

  /**
   * Like `executeCommand`, but routes through the per-terminal vty
   * session so each terminal observes its own mode / selection context.
   * Sync swap-and-restore around the shared shell instance — async
   * commands are awaited inside the swap window.
   */
  async executeCommandInVty(
    command: string, session: CliShellSession, answers?: HeadlessAnswers,
  ): Promise<string> {
    const shell = this.shell as unknown as {
      snapshotVtyState?: () => import('./shells/vty/CliShellSession').VtySnapshot;
      applyVtyState?: (s: import('./shells/vty/CliShellSession').VtySnapshot) => void;
    };
    // Older shells (HuaweiVRPShell pre-§5.1) may not expose the snapshot
    // hooks yet — degrade gracefully to the legacy shared-state path so
    // commands still work, even if isolation is not yet enforced there.
    if (!shell.snapshotVtyState || !shell.applyVtyState) {
      return this.executeCommand(command, answers);
    }
    const run = async (): Promise<string> => {
      if (!this.isPoweredOn) return '% Device is powered off';
      if (session.disposed) return '';
      const baseline = shell.snapshotVtyState!();
      shell.applyVtyState!(session.state);
      if (session.lineRecordId !== null) {
        this.getSshSessionRegistry().setCurrentSession(session.lineRecordId);
      }
      try {
        const out = await this.executeCommand(command, answers);
        session.state = shell.snapshotVtyState!();
        return out;
      } finally {
        shell.applyVtyState!(baseline);
      }
    };
    const promise = this.vtyExecQueue.then(run, run) as Promise<string>;
    this.vtyExecQueue = promise.catch(() => undefined);
    return promise;
  }

  cliHelpForVty(input: string, session: CliShellSession): string {
    return this.withSwappedVtyState(session, () => this.cliHelp(input)) ?? this.cliHelp(input);
  }

  cliTabCompleteForVty(input: string, session: CliShellSession): string | null {
    return this.withSwappedVtyState(session, () => this.cliTabComplete(input));
  }

  cliTabCandidatesForVty(input: string, session: CliShellSession): string[] {
    return this.withSwappedVtyState(session, () => this.cliTabCandidates(input)) ?? [];
  }

  private withSwappedVtyState<T>(session: CliShellSession, fn: () => T): T | null {
    const shell = this.shell as unknown as {
      snapshotVtyState?: () => import('./shells/vty/CliShellSession').VtySnapshot;
      applyVtyState?: (s: import('./shells/vty/CliShellSession').VtySnapshot) => void;
    };
    if (!shell.snapshotVtyState || !shell.applyVtyState) return null;
    const baseline = shell.snapshotVtyState();
    shell.applyVtyState(session.state);
    try {
      return fn();
    } finally {
      shell.applyVtyState(baseline);
    }
  }

  /** Read the per-vty prompt without disturbing the shared shell state. */
  getPromptForVty(session: CliShellSession): string {
    const shell = this.shell as unknown as {
      snapshotVtyState?: () => import('./shells/vty/CliShellSession').VtySnapshot;
      applyVtyState?: (s: import('./shells/vty/CliShellSession').VtySnapshot) => void;
    };
    if (!shell.snapshotVtyState || !shell.applyVtyState) {
      return this.getPrompt();
    }
    const baseline = shell.snapshotVtyState!();
    shell.applyVtyState!(session.state);
    try {
      return this.getPrompt();
    } finally {
      shell.applyVtyState!(baseline);
    }
  }

  getBanner(type: string = 'motd'): string {
    if (type === 'motd') return this.motdBannerText;
    if (type === 'login') return this.loginBannerText;
    if (type === 'exec') return this.execBannerText;
    if (type === 'incoming') return this.incomingBannerText;
    return '';
  }

  protected motdBannerText: string = '';
  protected loginBannerText: string = '';
  protected execBannerText: string = '';
  protected incomingBannerText: string = '';

  _setMotdBanner(text: string): void { this.motdBannerText = text; }
  _setLoginBanner(text: string): void { this.loginBannerText = text; }
  _setExecBanner(text: string): void { this.execBannerText = text; }
  _setIncomingBanner(text: string): void { this.incomingBannerText = text; }

  // ── Public accessors used by CLI shells ──────────────────────

  /** @internal Used by CLI shells */
  _getRoutingTableInternal(): RouteEntry[] { return this.routingTable; }
  /** @internal Used by CLI shells */
  _getArpTableInternal(): ArpCache {
    this.arpTable.expire();
    return this.arpTable;
  }

  /**
   * Real RIB lookup (LPM) exposed to UDP/TCP agents hosted on this router
   * (e.g. RADIUS) that need genuine egress resolution instead of a
   * same-subnet/first-up-port heuristic — mirrors `resolveRoute` on
   * `TcpHost`. Read-only: no packet mutation, same freshness refresh as
   * the data-path lookup in `forwardPacket`.
   */
  resolveRouteForHost(destIp: string): { iface: string; nextHopIp: string; distance: number; metric: number } | null {
    const dest = new IPAddress(destIp);
    const route = this.lookupRoute(dest);
    if (!route) return null;
    return { iface: route.iface, nextHopIp: this.nextHopTarget(route.nextHop, dest).toString(), distance: route.ad, metric: route.metric };
  }

  /** Add a static ARP entry */
  _addStaticARP(ip: IPAddress, mac: MACAddress, iface: string): void {
    this.arpTable.addStatic(ip.toString(), mac, iface);
  }

  /** Delete an ARP entry by IP */
  _deleteARP(ip: IPAddress): boolean {
    return this.arpTable.delete(ip.toString());
  }

  /** Clear all dynamic ARP entries (preserves static) */
  _clearARPCache(): void {
    this.arpTable.clearDynamic();
  }
  /** @internal Used by CLI shells */
  _getPortsInternal(): Map<string, Port> { return this.ports; }

  _ipsecLocalIp(iface: string): string | null {
    if (!iface) {
      for (const [, port] of this.ports) {
        const any = port.getIPAddress();
        if (any) return any.toString();
      }
      return null;
    }
    if (this.tunnels.isManaged(iface)) {
      const { source } = this.tunnels.state(iface);
      if (source) return source.toString();
    }
    return this.ports.get(iface)?.getIPAddress()?.toString() ?? null;
  }

  _ipsecLocalIps(): string[] {
    const addresses: string[] = [];
    for (const [, port] of this.ports) {
      const ip = port.getIPAddress();
      if (ip) addresses.push(ip.toString());
    }
    return addresses;
  }

  _ipsecLocalEnd(address: string, preferred?: string): Ikev2LocalEnd {
    const wanted = IPAddress.tryParse(address);
    const owns = (iface: string): boolean => wanted !== null && this.ports.get(iface)?.getIPAddress()?.equals(wanted) === true;
    const owners = [...this.ports.keys()].filter(owns);
    const interfaceName = owners.find((iface) => iface === preferred)
      ?? owners.find((iface) => this.vrfOfInterface(iface) === this.activeVrf) ?? owners[0] ?? null;
    return { address, interfaceName, fvrf: interfaceName === null ? null : this.vrfOfInterface(interfaceName) };
  }

  _ipsecInterfaceDown(iface: string): boolean {
    if (/^(Tunnel|Loopback)/i.test(iface)) return false;
    const port = this.ports.get(iface);
    return port !== undefined && !port.isConnected();
  }

  _ipsecEgressInterfaceFor(peerIp: string): string | undefined {
    try {
      return this.lookupRoute(new IPAddress(peerIp))?.iface;
    } catch {
      return undefined;
    }
  }
  /** @internal Used by CLI shells */
  _getHostnameInternal(): string { return this.hostname; }
  /** @internal Used by CLI shells and OSPF */
  _getIPv6RoutingTableInternal() { return this.ipv6Engine.getRoutingTableInternal(); }
  /** @internal Used by CLI shells */
  _getNeighborCacheInternal() { return this.ipv6Engine.getNeighborCacheInternal(); }
  /** @internal Used by CLI shells */
  _getDHCPServerInternal(): DHCPServer { return this.dhcpServer; }

  private dhcpSnooping: DHCPSnoopingConfig = createDefaultSnoopingConfig();
  _getDHCPSnoopingConfig(): DHCPSnoopingConfig { return this.dhcpSnooping; }

  private handleDhcpUdp(inPort: string, ipPkt: IPv4Packet, udp: UDPPacket): void {
    const pkt = udp.payload as DHCPPacket | undefined;
    if (!pkt || !(pkt instanceof DHCPPacket)) return;
    if (pkt.op === 1) {
      const helpers = this.dhcpServer.getHelperAddresses(inPort);
      if (helpers.length > 0) {
        relayDhcpRequest(this.dhcpRelayHost(), inPort, pkt, helpers);
        return;
      }
      if (this.dhcpServer.isEnabled()) this.serveDhcpOnWire(inPort, pkt);
      return;
    }
    if (pkt.op === 2) relayDhcpReply(this.dhcpRelayHost(), pkt);
  }

  protected trustsRelayInformation(_iface: string): boolean { return true; }

  private dhcpRelayHost(): DhcpRelayHost {
    return {
      deviceId: this.id,
      hostname: () => this.getHostname(),
      bus: () => this.getBus(),
      interfaceAddress: (iface) => this.ports.get(iface)?.getIPAddress() ?? null,
      interfaceOwning: (address) => {
        for (const [name, port] of this.ports) {
          if (port.getIPAddress()?.toString() === address) return name;
        }
        return null;
      },
      sendToServer: (server, packet) => {
        const route = this.lookupRoute(server);
        const egress = route ? this.ports.get(route.iface) : undefined;
        if (!route || !egress?.getIPAddress()) return false;
        this.sendFrame(route.iface, {
          srcMAC: egress.getMAC(), dstMAC: MACAddress.broadcast(),
          etherType: ETHERTYPE_IPV4, payload: packet,
        });
        return true;
      },
      deliverReply: (iface, reply, route) => {
        const to = dhcpLinkDestination(route, reply.chaddr);
        this.sendDhcpFrameOnPort(iface, reply, to.address, to.mac, DHCP_CLIENT_PORT);
      },
      relayInformationOption: () => this.dhcpServer.isRelayInformationOptionEnabled(),
      trustsRelayInformation: (iface) => this.trustsRelayInformation(iface),
      countForward: () => this.dhcpServer.countRelayForward(),
      countReply: () => this.dhcpServer.countRelayReply(),
      countDrop: () => this.dhcpServer.countRelayDrop(),
    };
  }

  private serveDhcpOnWire(inPort: string, pkt: DHCPPacket): void {
    const giaddr = pkt.giaddr !== '0.0.0.0' ? pkt.giaddr : undefined;
    const option82 = pkt.getOption(82) as { circuitId: string; remoteId: string } | undefined;
    if (option82) {
      this.getBus().publish({
        topic: 'dhcp.server.option82-received',
        payload: {
          deviceId: this.id, hostname: this.getHostname(),
          messageType: pkt.getMessageType(), clientMac: pkt.chaddr,
          giaddr: giaddr ?? null,
          circuitId: option82.circuitId, remoteId: option82.remoteId,
        },
      });
    }
    // A client that just RELEASEd is the strongest possible signal that
    // this address is free — stronger than staying silent about it. A
    // stale ARP entry left over from while the lease was still active
    // would otherwise make the next DISCOVER's `ip dhcp ping packets`
    // pre-offer conflict check (isCandidateAddressInUse, which consults
    // the ARP table before ever sending a real probe) falsely conclude
    // the just-released address is still in use, skipping past it to
    // the next one instead of re-offering it — the address a real
    // Cisco IOS DHCP server, and this same client on its next DISCOVER,
    // would expect back.
    if (pkt.getMessageType() === 'DHCPRELEASE') this.arpTable.delete(pkt.ciaddr);

    this.dhcpServer.setServerOwnedAddresses(
      [...this.ports.values()]
        .map(p => p.getIPAddress()?.toString())
        .filter((ip): ip is string => !!ip),
    );
    const receivedOn = this.ports.get(inPort)?.getIPAddress();
    if (receivedOn) this.dhcpServer.setServerIdentifier(receivedOn.toString());
    const reply = buildDhcpServerReply(pkt, {
      server: this.dhcpServer,
      localGatewayIP: receivedOn?.toString(),
      isAddressInUse: (ip) => this.isCandidateAddressInUse(new IPAddress(ip)),
    });
    if (!reply) return;
    this.dispatchDhcpReply(inPort, pkt, reply, option82);
  }

  private dispatchDhcpReply(
    inPort: string, pkt: DHCPPacket, reply: DHCPPacket,
    option82: { circuitId: string; remoteId: string } | undefined,
  ): void {
    if (option82) reply.setOption(82, option82);
    const route = dhcpReplyRoute(pkt, reply);
    if (route.kind === 'relay') {
      const dst = new IPAddress(route.relay);
      const egress = this.lookupRoute(dst);
      if (!egress || !this.ports.get(egress.iface)) return;
      this.sendDhcpFrameOnPort(egress.iface, reply, dst, MACAddress.broadcast(), DHCP_SERVER_PORT);
      return;
    }
    const to = dhcpLinkDestination(route, pkt.chaddr);
    this.sendDhcpFrameOnPort(inPort, reply, to.address, to.mac, DHCP_CLIENT_PORT);
  }

  /**
   * `ip dhcp ping packets` — probe a candidate address before offering it,
   * the way real DHCP servers ping-check to avoid double-assigning an
   * address some non-DHCP host already holds (the server's own binding
   * table has no record of it, since it was never leased).
   *
   * DHCP DISCOVER→OFFER is handled synchronously end-to-end on this wire
   * (see DhcpServerChannel.exchange), so the probe uses the router's own
   * synchronous ARP path rather than the timer-driven `executePingSequence`
   * used by the interactive `ping`/`traceroute` commands: an in-use address
   * answers the ARP request within the same call, same as real frame
   * delivery already does for ordinary IP forwarding.
   */
  private isCandidateAddressInUse(candidateIP: IPAddress): boolean {
    const route = this.lookupRoute(candidateIP);
    if (!route) return false;
    const port = this.ports.get(route.iface);
    if (!port) return false;
    return addressAnswersOnLink({
      sendOnLink: (request) => this.getLinkLayer().send(request),
      arpRequestSent: (iface, target) => this.emitArpRequestSent(iface, target),
      hasNeighbour: (ip) => this.arpTable.has(ip),
      neighbourMac: (ip) => this.arpTable.get(ip)?.mac,
      answersEcho: (from, send) => {
        let vu = false;
        const stop = this.getBus().subscribe('host.icmp.echo-reply', (e) => {
          if ((e.payload as { fromIp?: string }).fromIp === from) vu = true;
        });
        try { send(); } finally { stop(); }
        return vu;
      },
    }, route.iface, port, candidateIP);
  }

  private sendDhcpFrameOnPort(
    portName: string,
    pkt: DHCPPacket,
    dstIp: IPAddress,
    dstMac: MACAddress,
    dstPort: number,
  ): void {
    const port = this.ports.get(portName);
    const srcIp = port?.getIPAddress();
    if (!port || !srcIp) return;
    this.sendFrame(portName, dhcpServerReplyFrame(
      pkt, srcIp, port.getMAC(), { address: dstIp, mac: dstMac }, { ttl: this.defaultTTL }, dstPort));
  }
  /** @internal Used by CLI shells */
  _setHostnameInternal(name: string): void { this.hostname = name; this.name = name; }

  defaultHostname(): string { return 'Router'; }

  private _globalToggles = new Map<string, boolean>();
  _setGlobalToggle(key: string, enabled: boolean): void { this._globalToggles.set(key, enabled); }
  _getGlobalToggle(key: string): boolean | undefined { return this._globalToggles.get(key); }
  _undoGlobalToggle(commandTail: string): void {
    const key = commandTail.replace(/\s+enable\s*$/, '').trim();
    this._globalToggles.set(key, false);
    if (key === 'dhcp') this._getDHCPServerInternal().disable();
    if (key === 'ftp server' || key === 'ftp') this._setFtpServerEnabled(false);
  }

  // ─── SSH server surface (SshExecTarget) ────────────────────────
  //
  // Routers and switches that grow an `ip ssh / stelnet server`
  // configuration expose a synchronous SSH server surface so the
  // cross-platform client dispatch can talk to them uniformly.
  // Concrete answers to vendor commands (show / display) come from
  // the per-vendor subclasses (CiscoRouter, HuaweiRouter).

  protected sshServerTurnedOn(): boolean { return true; }
  protected unsetServiceTypeAdmits(): boolean { return true; }
  protected factoryAccountServiceTypes(): AccountServiceType[] { return []; }
  private accountAdmits(user: string, service: AccountServiceType): boolean {
    return this.getCredentialStore().admits(user, service, this.unsetServiceTypeAdmits());
  }
  protected sshPasswordAllowed(_user: string): boolean { return true; }
  protected sshPublicKeyAdmitted?(user: string, offeredKeyMaterial: string): boolean;
  protected sshForcedCommand(_user: string): string | null { return null; }
  protected sshSftpAdmitted(_user: string): boolean { return true; }
  private sshPasswordLoginAdmitted(user: string): boolean {
    return this.accountAdmits(user, 'ssh') && this.sshPasswordAllowed(user);
  }
  protected sshServerLimits(): Partial<SshServerConfig> { return {}; }
  protected sshBannerText: string = '';
  _setSshBanner(text: string): void {
    this.sshBannerText = text;
    if (this._sshHost) this._sshHost.setBanner(text);
  }
  /** Inbound transport list (telnet/ssh/all/none) — mirrors VTY config. */
  protected vtyTransportInput: 'ssh' | 'telnet' | 'all' | 'none' = 'all';
  /**
   * Per-vendor VTY-line configuration registry. CiscoShellBase /
   * HuaweiVRPShell populate it from `exec-timeout`, `idle-timeout`,
   * `access-class`, `acl inbound`, `transport input`, `login local`,
   * etc.; show running-config / display current-configuration walk it.
   */
  readonly vtyLineConfig = new VtyLineConfigStore();
  _getVtyLineConfig(): VtyLineConfigStore { return this.vtyLineConfig; }

  readonly localUserInterfaces = { console: new VtyLineConfigStore(), aux: new VtyLineConfigStore() };
  private _vtyIncomingPolicy: VtyIncomingPolicy | null = null;
  vtyAdmissionVerdict(transport: VtyTransportKind, sourceIp: string, localIp?: string): VtyAdmissionVerdict {
    if (!this._vtyIncomingPolicy) {
      this._vtyIncomingPolicy = new VtyIncomingPolicy({
        lines: () => this.vtyLineConfig,
        evaluateAcl: (name, packet) => this.aclEngine.evaluateACLByName(name, packet),
        localIp: () => this.getPorts()
          .map(p => p.getIPAddress()?.toString())
          .find((ip): ip is string => !!ip) ?? null,
        hasFreeLine: () => this.getSshSessionRegistry().hasFreeLine(),
        loginBlocker: () => this.getLoginBlocker(),
        ligneCandidate: () => this.getSshSessionRegistry().prochaineLigne(),
        transportParDefaut: () => this.vtyTransportInput,
        serverAcl: (transport) => (transport === 'telnet'
          ? this.getManagementService().getTelnet().acl ?? null
          : null),
        serverSourceAddresses: (transport) => {
          const source = transport === 'telnet' ? this.getManagementService().getTelnet().source : undefined;
          if (!source) return null;
          const ip = this.getPort(source)?.getIPAddress();
          return ip ? [ip.toString()] : [];
        },
        quietModeAccessClass: () => {
          const sec = this.securityConfig();
          return sec?.login.quietModeAcl ?? null;
        },
      });
    }
    return this._vtyIncomingPolicy.admit(transport, sourceIp, localIp);
  }

  perUserAdmissionRefusal(user: string, sourceIp: string): string | null {
    const account = this.getCredentialStore().get(user);
    if (!account) return null;
    if (this.getCredentialStore().exceedsMaxLinks(user)) {
      return `user-maxlinks ${account.maxConcurrentSessions} reached`;
    }
    if (account.accessClassIn !== null) {
      const src = IPAddress.tryParse(sourceIp) ?? new IPAddress('0.0.0.0');
      const dst = IPAddress.tryParse(this.getPorts()
        .map(p => p.getIPAddress()?.toString())
        .find((ip): ip is string => !!ip) ?? '') ?? new IPAddress('0.0.0.0');
      const verdict = this.aclEngine
        .evaluateACLByName(String(account.accessClassIn), synthTcpPacket(src, dst));
      if (verdict === 'deny') return `access-class ${account.accessClassIn} denied ${sourceIp}`;
    }
    return null;
  }
  /** Static hostname → IP table (Cisco/Huawei `ip host` directives). */
  consoleLineCount(): number { return 1; }

  readonly hostsTable = new RouterHostsTable();
  _getHostsTable(): RouterHostsTable { return this.hostsTable; }

  private readonly dnsConfig = new CiscoDnsConfig();
  _getDnsConfig(): CiscoDnsConfig { return this.dnsConfig; }
  _getDnsStats() { return this.getDnsService().stats; }
  _syncDnsService(): void { this.getDnsService().sync(); }

  async resolveHostname(name: string): Promise<IPAddress | null> {
    const literal = IPAddress.tryParse(name);
    if (literal !== null) return literal;
    return IPAddress.tryParse((await this.getDnsService().resolve(name)) ?? '');
  }

  private addressOfNamedInterface(name: string | null): IPAddress | null {
    return name === null ? null : this.ports.get(name)?.getIPAddress() ?? null;
  }

  private dnsService: RouterDnsService | null = null;
  getDnsService(): RouterDnsService {
    if (!this.dnsService) {
      this.dnsService = new RouterDnsService(
        () => this.dnsConfig,
        () => this.hostsTable,
        () => this.dnsTransport(),
        (texte) => {
          this._debugService?.emitLine('ip.domain', texte);
          this.getLoggingConfig()?.append('debugging', 'domain', texte, true, 'DOMAIN');
        },
      );
    }
    return this.dnsService;
  }

  private dnsTransport(): DnsTransport {
    return controlPlaneDnsTransport(() => this.getUdpEndpoint(), () => this.addressOfNamedInterface(this.dnsConfig.lookupSourceInterface));
  }
  /** Outbound-SSH known-hosts store (Cisco `show ip ssh known-hosts`). */
  readonly sshKnownHosts = new RouterSshKnownHosts(this);
  _getSshKnownHosts(): RouterSshKnownHosts { return this.sshKnownHosts; }
  /** Vendor-neutral CLI alias table (Huawei command-alias, Cisco alias). */
  readonly commandAliases = new CommandAliasTable();
  _getCommandAliases(): CommandAliasTable { return this.commandAliases; }
  /**
   * Local-user database (vendor-agnostic). Populated by the per-vendor
   * shell when `username … secret …` (Cisco) or `local-user … password
   * …` (Huawei) is executed.
   */
  private _credentialStore: NetworkOsCredentialStore | null = null;
  private _debugService: RouterDebugService | null = null;
  private _ipRoutingEnabled: boolean = true;
  private _ripVersion: 1 | 2 = 2;

  isIpRoutingEnabled(): boolean { return this._ipRoutingEnabled; }
  _setIpRoutingEnabled(enabled: boolean): void { this._ipRoutingEnabled = enabled; }
  getRipVersion(): 1 | 2 { return this._ripVersion; }
  _setRipVersion(v: 1 | 2): void { this._ripVersion = v; }

  private readonly _unhandledConfigLines: string[] = [];

  getUnhandledConfigLines(): readonly string[] { return [...this._unhandledConfigLines]; }
  _recordUnhandledConfigLine(line: string): void {
    if (this._unhandledConfigLines.length < 1024) this._unhandledConfigLines.push(line);
  }
  _removeUnhandledConfigLine(needle: string): void {
    const idx = this._unhandledConfigLines.findIndex(l => l === needle || l.startsWith(needle));
    if (idx >= 0) this._unhandledConfigLines.splice(idx, 1);
  }

  /**
   * `ip address negotiated` (PPP/IPCP) — le mode d'obtention d'adresse
   * déclaré sur une interface. Mémorisé pour la running-config ; il n'y
   * a pas de pile PPP derrière, donc l'interface reste sans adresse,
   * ce qu'un vrai routeur montre aussi tant que la négociation n'a pas
   * abouti.
   */
  private readonly _ifAddressMode = new Map<string, 'negotiated'>();
  setInterfaceAddressMode(iface: string, mode: 'negotiated'): void {
    this._ifAddressMode.set(iface, mode);
  }
  getInterfaceAddressMode(iface: string): 'negotiated' | undefined {
    return this._ifAddressMode.get(iface);
  }

  /**
   * La PROVENANCE de la configuration : quand la running-config a
   * changé pour la dernière fois et par qui, et quand la NVRAM a été
   * écrite pour la dernière fois et par qui.
   *
   * IOS écrit ces deux lignes en tête de `show running-config` et de
   * `show startup-config`, et l'écart entre elles est LE signal d'audit
   * du chapitre : deux dates différentes veulent dire que quelqu'un a
   * modifié sans sauvegarder. Elles n'existaient pas ici, donc la
   * question ne pouvait pas être posée à la machine.
   */
  private _configChangedAtMs: number | null = null;
  private _configChangedBy: string | null = null;
  private _nvramWrittenAtMs: number | null = null;
  private _nvramWrittenBy: string | null = null;

  _noteConfigChange(user: string): void {
    this.ipsecEngine?.refreshReverseRoutes();
    this._configChangedAtMs = this.getSystemClockMs();
    this._configChangedBy = user;
  }
  _noteNvramWrite(user: string): void {
    this._nvramWrittenAtMs = this.getSystemClockMs();
    this._nvramWrittenBy = user;
    // Sauvegarder rend les deux dates égales : c'est exactement ce que
    // l'auditeur vérifie.
    if (this._configChangedAtMs === null) {
      this._configChangedAtMs = this._nvramWrittenAtMs;
      this._configChangedBy = user;
    }
  }
  _getConfigProvenance(): {
    changedAtMs: number | null; changedBy: string | null;
    nvramAtMs: number | null; nvramBy: string | null;
  } {
    return {
      changedAtMs: this._configChangedAtMs, changedBy: this._configChangedBy,
      nvramAtMs: this._nvramWrittenAtMs, nvramBy: this._nvramWrittenBy,
    };
  }

  private _startupConfigSnapshot: string | null = null;
  private readonly _hostnameUsine = this.name;
  _captureStartupConfig(snapshot: string): void { this._startupConfigSnapshot = snapshot; }
  _eraseStartupConfig(): void { this._startupConfigSnapshot = null; }

  /** Real rendered running-config text (`show running-config`), delegated
   *  to the vendor shell since Cisco/Huawei render completely different
   *  dialects (mirrors `getRunningConfigText` on `IRouterShell`). */
  getRunningConfig(): string {
    return this.shell.getRunningConfigText?.(this) ?? '';
  }

  /** `write memory` / `save` — capture the live config text as NVRAM. */
  writeMemory(): string {
    this._startupConfigSnapshot = this.getRunningConfig();
    return '[OK]';
  }

  /** @internal Re-apply NVRAM onto the live config (`copy startup-config
   *  running-config`). Returns false when NVRAM is empty. */
  _restoreStartupConfig(): boolean {
    if (this._startupConfigSnapshot === null) return false;
    this._applyConfigText(this._startupConfigSnapshot);
    return true;
  }

  /** @internal Re-apply arbitrary saved config text onto live state — the
   *  vendor shell owns the parsing since Cisco/Huawei config text differs
   *  (interface naming, `hostname` vs `sysname`, `ip route` vs
   *  `ip route-static`, …), mirroring `getRunningConfig`'s delegation. */
  _applyConfigText(text: string): void {
    this.shell.applyConfigText?.(this, text);
  }

  /**
   * @internal Discard the unsaved slice of running-config that
   * `_applyConfigText` knows how to replay (interface addressing/state and
   * static routes) before a `reload` boots from NVRAM — a real router loses
   * exactly this kind of in-memory-only change on power-cycle. Deliberately
   * scoped to what gets rendered/re-applied above; ACL/NAT/OSPF/etc. object
   * state is untouched here (see rapport 04 §5.9 for the narrower-than-full
   * fidelity this mirrors from `Switch._applyConfigText`).
   */
  _resetConfigurableStateForReload(): void {
    this._setHostnameInternal(this._hostnameUsine);
    for (const ifName of [...this.ports.keys()]) {
      this.unconfigureInterface(ifName);
      this.setInterfaceDescription(ifName, '');
      this.ports.get(ifName)?.setAdminShutdown(false);
    }
    this.routingTable = this.routingTable.filter(r => r.type !== 'static' && r.type !== 'default');
  }

  getStartupConfigSnapshot(): string | null { return this._startupConfigSnapshot; }

  private _routingTableLimit: { max: number; thresholdPct?: number } | null = null;
  getRoutingTableLimit(): { max: number; thresholdPct?: number } | null { return this._routingTableLimit; }
  _setRoutingTableLimit(max: number | null, thresholdPct?: number): void {
    this._routingTableLimit = max === null ? null : { max, thresholdPct };
  }

  private debugLineMatchesAcl(
    aclRef: string,
    line: string,
    faits?: import('./router/diag/RouterDebugService').DebugPacketFacts,
  ): boolean {
    const ref = /^\d+$/.test(aclRef) ? Number(aclRef) : aclRef;
    const acl = typeof ref === 'number'
      ? this.aclEngine.findById(ref)
      : this.aclEngine.findByName(ref);
    if (!acl || acl.entries.length === 0) return true;

    let src = faits?.src;
    let dst = faits?.dst;
    if (!src || !dst) {
      const ips = line.match(/\d{1,3}(?:\.\d{1,3}){3}/g);
      if (!ips || ips.length === 0) return true;
      src = ips[0];
      dst = ips[1] ?? ips[0];
    }

    const proto = faits?.proto ?? 1;
    const ports = faits && (faits.srcPort !== undefined || faits.dstPort !== undefined)
      ? {
        type: proto === 6 ? 'tcp' : 'udp',
        sourcePort: faits.srcPort ?? 0,
        destinationPort: faits.dstPort ?? 0,
      }
      : undefined;

    const probe = {
      version: 4, ihl: 5, dscp: 0, ecn: 0, tos: 0,
      totalLength: 20, identification: 0, flags: 0, fragmentOffset: 0,
      ttl: 255, protocol: proto, headerChecksum: 0,
      sourceIP: new IPAddress(src),
      destinationIP: new IPAddress(dst),
      payload: ports,
    } as unknown as IPv4Packet;

    // Filtre d'AFFICHAGE : il observe, il ne compte pas.
    return this.aclEngine.evaluateACL(ref, probe, undefined, false) !== 'deny';
  }

  /**
   * Put the logging buffer on this device's bus, and gate its severity-7
   * lines behind this device's debug registry: those lines ARE `debug`
   * output, so they may only appear while the matching `debug` is on and
   * must stop on `undebug all`.
   */
  private attachLoggingBus(bus: import('@/events/EventBus').IEventBus): void {
    this.shell.attachLoggingToBus?.(bus, this.id, this);
    const journal = this.shell.getLoggingConfig?.();
    if (journal) {
      (this as unknown as { _loggingConfig?: unknown })._loggingConfig = journal;
    }
    journal?.setDebugGate(
      (tag) => this.getDebugService().isEnabledForSyslogTag(tag));
    if (journal) {
      journal.attachClockSource(deviceClockSource(this));
      this.getDebugService().setJournal({ record: (text) => journal.recordDebugLine(text) });
    }
  }

  getDebugService(): RouterDebugService {
    if (!this._debugService) {
      this._debugService = new RouterDebugService();
      const svc = this._debugService;
      this.natEngine.setDebugEmitter((line) => svc.emitLine('ip.nat', line));
      this._getDHCPServerInternal().setDebugEmitter((line) => svc.emitLine('ip.dhcp.server', line));
      svc.setAclFilterEvaluator((aclName, line, faits) => this.debugLineMatchesAcl(aclName, line, faits));
      svc.setCategoryRenderer('ip.dhcp.server', () => this._getDHCPServerInternal().formatDebugShow());
      this.ipsecEngine?.setDebugEmitter((kind, line) => {
        svc.emitLine(`crypto.${kind}`, line);
      });
      // `no logging on` and `logging rate-limit N` govern debug output too:
      // both are read live, so a change applies to the very next line
      // rather than to the next `debug` command.
      svc.setOutputGate(() => this.shell.getLoggingConfig?.()?.enabled !== false);
      svc.setLocalAddressResolver((address) => [...this.ports.values()].some((port) =>
        port.getIPAddress()?.toString() === address
        || port.getSecondaryIPs().some((entry) => entry.ip.toString() === address)));
      const configuredLimit = () => this.shell.getLoggingConfig?.()?.rateLimit ?? null;
      const followConfiguredLimit = () => {
        const n = configuredLimit();
        if (n !== null && n !== svc.getRateLimit()) svc.setRateLimit(n);
      };
      svc.setRateLimitResolver(followConfiguredLimit);
    }
    this._debugService.attachToBus(this.getBus(), this.id, this);
    return this._debugService;
  }

  getLoggingConfig(): import('./inspection/config/LoggingConfig').LoggingConfig | null {
    const cfg = this.shell.getLoggingConfig?.();
    if (!cfg) return null;
    this.attachLoggingBus(this.getBus());
    return cfg;
  }

  private _nhrpService: NhrpService | null = null;
  private _dmvpnService: DmvpnService | null = null;

  getNhrpService(): NhrpService {
    if (!this._nhrpService) this._nhrpService = new NhrpService();
    return this._nhrpService;
  }

  getDmvpnService(): DmvpnService {
    if (!this._dmvpnService) this._dmvpnService = new DmvpnService(this.getNhrpService());
    return this._dmvpnService;
  }

  private _nhrpEngine: NhrpEngine | null = null;

  getNhrpEngine(): NhrpEngine {
    if (!this._nhrpEngine) {
      this._nhrpEngine = new NhrpEngine(
        {
          id: this.id,
          name: this.name,
          getPorts: () => this.ports,
          sendFrame: (iface, frame) => { this.sendFrame(iface, frame); },
          sendInTunnel: (iface, nbma, packet) => this.tunnels.sendNhrp(iface, nbma, packet, NHRP_PACKET_BYTES),
          getArpEntry: (ip) => this.arpTable.get(ip),
        },
        this.getNhrpService(),
        this.getDmvpnService(),
        () => this.getBus(),
      );
    }
    return this._nhrpEngine;
  }

  receiveNhrpPacket(inPort: string, srcIp: string, pkt: NhrpPacket): void {
    this.getNhrpEngine().processPacket(inPort, srcIp, pkt);
  }

  private _managementService: RouterManagementService | null = null;
  getManagementService(): RouterManagementService {
    if (!this._managementService) this._managementService = new RouterManagementService();
    return this._managementService;
  }

  /**
   * Le serveur HTTP d'IOS (`docs/PRD-Serveur-HTTP-Cisco.md`). Il vit sur
   * l'ÉQUIPEMENT et non sur le shell, pour la raison que `PRD-IP-SLA.md`
   * a déjà rencontrée : `createVtyShell()` fabrique un shell par session,
   * donc un `ip http server` tapé en SSH serait invisible depuis la
   * console de la même machine, et la configuration rendue — qui décrit
   * l'équipement — ne pourrait pas le voir.
   */
  private _httpService: CiscoHttpService | null = null;
  getDeviceClock(): DeviceClockStore { return this.getManagementService().getClockStore(); }

  private wallDateAt(instant: Date): Date {
    return new Date(this.getDeviceClock().readingAt(instant.getTime()).localMs);
  }

  localClock(): { localMs: number; offsetMin: number } {
    const lecture = this.getDeviceClock().readingAt(this.getSystemClockMs());
    return { localMs: lecture.localMs, offsetMin: lecture.offsetMin };
  }

  getHttpService(): CiscoHttpService {
    if (!this._httpService) this._httpService = new CiscoHttpService();
    return this._httpService;
  }

  /**
   * Ouvre ou ferme les ports du serveur web pour qu'ils reflètent la
   * configuration. Appelé par CHAQUE commande `ip http` — y compris
   * celles qui changent le port — parce qu'un serveur qui resterait sur
   * l'ancien port après `ip http port 8080` afficherait une configuration
   * que la machine ne respecte pas.
   */
  _refreshHttpListeners(): void {
    const svc = this.getHttpService();
    const bound = new Set(this.tcpv2.listListeners().map((l) => l.localPort));

    for (const port of [...this._httpBoundPorts]) {
      const wanted = (svc.enabled && port === svc.port)
        || (svc.secureEnabled && port === svc.securePort);
      if (wanted) continue;
      if (bound.has(port)) this._httpSessions.get(port)?.stop();
      this._httpSessions.delete(port);
      this._httpBoundPorts.delete(port);
    }

    if (svc.enabled && !this._httpBoundPorts.has(svc.port)) {
      this.bindHttpListener(svc.port, false);
    }
    if (svc.secureEnabled && !this._httpBoundPorts.has(svc.securePort)) {
      this.bindHttpListener(svc.securePort, true);
    }
  }

  private readonly _httpBoundPorts = new Set<number>();
  private readonly _httpSessions = new Map<number, { stop(): void }>();
  private _httpUi: CiscoHttpUi | null = null;
  private _httpTlsMaterial: ReturnType<typeof generateSelfSignedCertificate> | null = null;

  private buildHttpUi(): CiscoHttpUi {
    if (this._httpUi) return this._httpUi;
    const svc = this.getHttpService();
    this._httpUi = new CiscoHttpUi({
      hostname: () => this.hostname,
      authMethod: () => svc.authMethod,
      permitted: (ip) => this.httpAccessPermitted(ip),
      authenticate: (method, user, password) => this.authenticateHttp(method, user, password),
      runExec: (command, level, user) => this.runHttpExec(command, level, user),
    });
    return this._httpUi;
  }

  /**
   * Le serveur en clair et le serveur chiffré servent la MÊME interface :
   * `ip http secure-server` change le transport, pas ce qu'on obtient.
   * `identity` nomme le processus pour que `show tcp brief` et un scan de
   * ports désignent un propriétaire, comme pour les autres écouteurs.
   */
  private bindHttpListener(port: number, secure: boolean): void {
    const ui = this.buildHttpUi();
    const handler = (request: HttpMessage, peer?: { ip: string; port: number }) => {
      const enrollment = this.certificateServerFor(request);
      if (enrollment && this.httpAccessPermitted(peer?.ip ?? '0.0.0.0')) return enrollment.handle(request);
      return ui.handle(request, peer?.ip ?? '0.0.0.0');
    };
    const identity = { processName: secure ? 'HTTPS CORE' : 'HTTP CORE', pid: 1 };

    const session = secure
      ? new HttpsServerSession(this.tcpv2, port, this.httpTlsConfig(), handler, this.getBus())
      : new Http1ServerSession(this.tcpv2, port, handler, this.getBus());
    session.start(identity);
    this._httpSessions.set(port, session);
    this._httpBoundPorts.add(port);
  }

  /**
   * IOS fabrique un certificat auto-signé la première fois que le
   * serveur sécurisé démarre. Il est gardé pour que deux démarrages
   * successifs présentent le MÊME certificat — en présenter un nouveau à
   * chaque `no ip http secure-server`/`ip http secure-server` se lirait,
   * chez le client, comme une usurpation.
   */
  private httpTlsConfig(): { serverCert: X509Certificate; serverPrivateKey: PkiPrivateKey } {
    if (!this._httpTlsMaterial) {
      this._httpTlsMaterial = generateSelfSignedCertificate(
        `CN = ${this.hostname}`, { now: simulationNowMs(), subjectAltName: [`DNS:${this.hostname}`] });
    }
    return {
      serverCert: this._httpTlsMaterial.cert,
      serverPrivateKey: this._httpTlsMaterial.privateKey,
    };
  }

  private certificateServerFor(request: HttpMessage): IosCertificateServer | null {
    const path = (request.target ?? '').split('?')[0];
    if (path !== ENROLLMENT_PATH) return null;
    const servers = this.securityConfig()?.pkiServers;
    if (!servers) return null;
    return [...servers.values()].find((server) => server.isRunning) ?? null;
  }

  private httpAccessPermitted(sourceIp: string): boolean {
    const acl = this.getHttpService().accessClass;
    if (!acl) return true;
    const src = IPAddress.tryParse(sourceIp);
    if (!src) return true;
    const dst = IPAddress.tryParse(
      this.getPorts().map((p) => p.getIPAddress()?.toString())
        .find((ip): ip is string => !!ip) ?? '0.0.0.0') ?? new IPAddress('0.0.0.0');
    const verdict = this.aclEngine.evaluateACLByName(acl, synthTcpPacket(src, dst));
    // Une ACL qui n'existe pas ne filtre rien : IOS accepte la référence
    // avant la liste (même règle que `ip nat inside source list`), donc
    // un serveur muet le temps qu'on écrive l'ACL serait un piège.
    return verdict === null || verdict === 'permit';
  }

  private async authenticateHttp(
    method: 'enable' | 'local' | 'aaa' | 'tacacs', user: string, password: string,
  ): Promise<{ ok: boolean; privilege: number }> {
    if (method === 'enable') {
      // `enable` ignore le nom d'utilisateur : le mot de passe EST le
      // secret d'activation, et l'accès obtenu est de niveau 15.
      const secret = this.getEnableSecret();
      const ok = secret !== null && password.length > 0
        && ciscoPasswordMatches(password, secret.value, secret.algo);
      return { ok, privilege: ok ? 15 : 1 };
    }
    if (method === 'local') {
      const ok = this.getCredentialStore().authenticate(user, password);
      return { ok, privilege: ok ? (this.getCredentialStore().lookup(user)?.privilege ?? 1) : 1 };
    }
    const ok = await this.authenticateViaAaa(user, password);
    return { ok, privilege: ok ? (this.getCredentialStore().lookup(user)?.privilege ?? 15) : 1 };
  }

  /**
   * L'exec derrière l'URL passe par le MÊME shell que la console : une
   * machine dont `show version` répondrait deux textes selon la porte
   * serait pire qu'une machine sans serveur web.
   */
  private async runHttpExec(command: string, level: number, user: string): Promise<string> {
    if (!command) return '';
    const shell = this.createVtyShell(user);
    try {
      const shellAtLevel = shell as unknown as {
        beginExecSession?: (lvl: number, u?: string) => void;
      };
      shellAtLevel.beginExecSession?.(level, user);
      return String(await shell.execute(command));
    } finally {
      shell.dispose();
    }
  }

  private _snmpService: import('./router/management/SnmpService').SnmpService | null = null;
  getSnmpService(): import('./router/management/SnmpService').SnmpService {
    if (!this._snmpService) {
      this._snmpService = new SnmpService();
    }
    return this._snmpService;
  }

  private _eemService: EemService | null = null;
  private _eemEngine: EemEngine | null = null;
  private _netflowService: NetflowService | null = null;
  private _archiveService: ArchiveService | null = null;
  private _keypairService: KeypairService | null = null;

  getKeypairService(): KeypairService {
    if (!this._keypairService) this._keypairService = new KeypairService();
    return this._keypairService;
  }

  getEemService(): EemService {
    if (!this._eemService) this._eemService = new EemService();
    return this._eemService;
  }

  getEemEngine(): EemEngine {
    if (!this._eemEngine) {
      const host: EemHost = {
        id: this.id,
        getHostname: () => this.getHostname(),
        executeCommand: (command: string) => this.executeCommand(command),
        getSnmpAgent: () => (this as unknown as { getSnmpAgent?: () => SnmpAgent }).getSnmpAgent?.(),
        logSyslog: (severityNum, tag, mnemonic, message) => {
          const journal = this.shell.getLoggingConfig?.();
          if (!journal) return;
          journal.append(SEVERITY_NAMES[severityNum] ?? 'informational', tag, message, true, mnemonic);
        },
      };
      this._eemEngine = new EemEngine(host, this.getEemService(), () => this.getBus(), () => this.getRouterScheduler());
      this._eemEngine.start();
    }
    return this._eemEngine;
  }
  getNetflowService(): NetflowService {
    if (!this._netflowService) this._netflowService = new NetflowService();
    return this._netflowService;
  }
  getArchiveService(): ArchiveService {
    if (!this._archiveService) this._archiveService = new ArchiveService();
    return this._archiveService;
  }

  private _huaweiRoutingExtras: HuaweiRoutingExtras | null = null;
  getHuaweiRoutingExtras(): HuaweiRoutingExtras {
    if (!this._huaweiRoutingExtras) this._huaweiRoutingExtras = new HuaweiRoutingExtras();
    return this._huaweiRoutingExtras;
  }

  /**
   * Cette liste d'acces accepte-t-elle cette source ?
   *
   * Un seul point d'evaluation, partage (lot N6) : NAT, VTY et
   * `ntp access-group` posent la meme question, et deux evaluateurs
   * finiraient par repondre differemment pour la meme liste.
   */
  evaluateAclPermit(acl: string, srcIp: string): boolean {
    // Sonde COMPLÈTE : une liste étendue cherche la destination, et
    // l'objet source-seul d'avant la faisait planter (`as never` avait
    // fait taire le vérificateur qui l'annonçait).
    const dst = this.getPorts().map(p => p.getIPAddress()).find(ip => !!ip) ?? undefined;
    return this.aclEngine.evaluateACLByName(
      acl, sourceProbePacket(new IPAddress(srcIp), dst ?? undefined)) === 'permit';
  }

  private _huaweiBfdService: HuaweiBfdService | null = null;
  getHuaweiBfdService(): HuaweiBfdService {
    if (!this._huaweiBfdService) this._huaweiBfdService = new HuaweiBfdService();
    return this._huaweiBfdService;
  }

  private _huaweiAaaService: HuaweiAaaService | null = null;
  getHuaweiAaaService(): HuaweiAaaService {
    if (!this._huaweiAaaService) this._huaweiAaaService = new HuaweiAaaService();
    return this._huaweiAaaService;
  }
  private _securityAuditLog: SecurityAuditLog | null = null;
  private _loginBlocker: LoginBlocker | null = null;
  private _loginBlockConfig: { attempts: number; withinSeconds: number; blockSeconds: number } | null = null;

  getLoginBlocker(): LoginBlocker | null { return this._loginBlocker; }
  getLoginBlockConfig(): { attempts: number; withinSeconds: number; blockSeconds: number } | null {
    return this._loginBlockConfig;
  }

  _configureLoginBlock(blockSeconds: number, attempts: number, withinSeconds: number): void {
    this._loginBlockConfig = { attempts, withinSeconds, blockSeconds };
    if (this._loginBlocker) this._loginBlocker.detach();
    this._loginBlocker = new LoginBlocker({
      deviceId: this.id, bus: this.getBus(),
      attempts, withinSeconds, blockSeconds,
      onQuietMode: (change) => this.getSecurityAuditLog().recordQuietMode(change),
      now: () => this.getSystemClockMs(),
    });
  }

  _removeLoginBlock(): void {
    this._loginBlockConfig = null;
    if (this._loginBlocker) this._loginBlocker.detach();
    this._loginBlocker = null;
  }

  /** `aaa local authentication attempts max-fail <n>` — per-account lockout. */
  _configureLocalAuthMaxFail(n: number): void {
    this.getCredentialStore().setMaxFailedAttempts(n);
  }

  private _sshSessionRegistry: SshSessionRegistry | null = null;
  private _sshHost: CrossVendorSshHost | null = null;

  protected sshVendorTag(): CrossVendorSshVendor { return 'generic'; }

  protected sshServerIdentification(): string { return SSH_SERVER_IDENTIFICATION; }

  getCredentialStore(): NetworkOsCredentialStore {
    if (!this._credentialStore) {
      this._securityAuditLog = new SecurityAuditLog({
        deviceId: this.id,
        bus: this.getBus(),
      });
      this._sshSessionRegistry = new SshSessionRegistry({
        deviceId: this.id,
        bus: this.getBus(),
        capacity: () => this.vtyLineConfig.lineCapacity(),
        configuredTransport: () => this.sshConfiguredTransport(),
        now: () => this.getSystemClockMs(),
      });
      this.wireExecAccounting();
      this._credentialStore = new NetworkOsCredentialStore({ deviceId: this.id, bus: this.getBus(), now: () => this.getSystemClockMs() });
      this._credentialStore.liveSessionCount = (user) =>
        this._sshSessionRegistry!.list().filter(s => s.user === user && s.state !== 'closed').length;
      this._sshHost = new CrossVendorSshHost({
        deviceId: this.id,
        hostname: this.hostname,
        vendor: this.sshVendorTag(),
        bus: this.getBus(),
        authority: this._credentialStore,
        active: this.sshServerTurnedOn(),
        banner: this.sshBannerText,
        now: () => this.getSystemClockMs(),
      });
      for (const u of ['alice', 'bob', 'carl', 'dave']) {
        const acc = NetworkOsAccount.create({
          name: u, privilege: 1, secret: u, passwordHashAlgorithm: 'md5',
          serviceTypes: this.factoryAccountServiceTypes(),
        }).asFactoryDefault();
        this._credentialStore.upsert(acc);
      }
    }
    return this._credentialStore;
  }

  private wireExecAccounting(): void {
    const bus = this.getBus();
    const driver = () => this.getAaaAuthenticator().execAccounting;
    bus.subscribe('router.ssh.session.opened', (event) => {
      if (event.payload.deviceId !== this.id) return;
      if (event.payload.session.user === '' && event.payload.session.lineKind !== 'vty') return;
      void driver().opened(event.payload.session);
    });
    bus.subscribe('router.ssh.session.authenticated', (event) => {
      if (event.payload.deviceId === this.id) void driver().opened(event.payload.session);
    });
    bus.subscribe('router.ssh.session.closed', (event) => {
      if (event.payload.deviceId === this.id) void driver().closed(event.payload.session);
    });
    bus.subscribe('router.aaa.account.login.failure', (event) => {
      if (event.payload.deviceId === this.id) void driver().authenticationFailed(event.payload.account.name, event.payload.from ?? '');
    });
  }

  getSecurityAuditLog(): SecurityAuditLog {
    if (!this._securityAuditLog) this.getCredentialStore();
    return this._securityAuditLog!;
  }

  getSshSessionRegistry(): SshSessionRegistry {
    if (!this._sshSessionRegistry) this.getCredentialStore();
    return this._sshSessionRegistry!;
  }

  getSshHost(): CrossVendorSshHost {
    if (!this._sshHost) this.getCredentialStore();
    return this._sshHost!;
  }

  _addLocalUser(name: string, privilege: number, secret: string): void {
    this.getSecurityAuditLog();
    const existing = this.getCredentialStore().get(name);
    let acc = (existing ?? NetworkOsAccount.create({ name }))
      .withPrivilege(privilege)
      .withSecret(secret);
    if (acc.factoryDefault) acc = acc.asOperatorOwned();
    this.getCredentialStore().upsert(acc);
  }

  _upsertCiscoUsername(name: string, kv: CiscoUsernamePatch): void {
    this.getSecurityAuditLog();
    const store = this.getCredentialStore();
    const account = applyCiscoUsernamePatch(store.get(name) ?? NetworkOsAccount.create({ name }), kv);
    store.upsert(account);
  }
  _removeLocalUser(name: string): void {
    this.getSecurityAuditLog();
    this.getCredentialStore().remove(name);
  }
  _getLocalUser(name: string): { name: string; privilege: number; secret: string } | undefined {
    const a = this.getCredentialStore().get(name);
    return a ? { name: a.name, privilege: a.privilege, secret: a.secret } : undefined;
  }
  _listLocalUsers(): ReadonlyArray<{ name: string; privilege: number; secret: string; secretAlgo: PasswordHashAlgorithm; view?: string; factoryDefault: boolean; serviceTypes: readonly string[]; noPassword: boolean; oneTime: boolean; noHangup: boolean; autocommand: string | null; description: string | null; accessClassIn: number | null; maxConcurrentSessions: number }> {
    return this.getCredentialStore().list().map(a => ({
      name: a.name, privilege: a.privilege, secret: a.secret,
      secretAlgo: a.passwordHashAlgorithm,
      view: a.view ?? undefined,
      factoryDefault: a.factoryDefault,
      noPassword: a.noPassword, oneTime: a.oneTime, noHangup: a.noHangup,
      autocommand: a.autocommand, description: a.description,
      accessClassIn: a.accessClassIn, maxConcurrentSessions: a.maxConcurrentSessions,
      // Le `service-type` etait stocke par `withServiceTypes()` et
      // laisse de cote par cette projection, si bien que le rendu
      // ecrivait `ssh` en dur : un compte configure `telnet` revenait
      // `ssh` apres rechargement.
      serviceTypes: a.serviceTypes,
    }));
  }

  /**
   * Does the box hold RSA host keys?
   *
   * IOS will not run an SSH server without them: `crypto key generate rsa`
   * is what actually turns SSH on, and `crypto key zeroize rsa` turns it
   * back off — which is the router's own version of deleting a Linux
   * host's `/etc/ssh/ssh_host_*_key` (docs/PRD-Pannes.md §F7.2). Overridden
   * by `CiscoRouter`, which owns the key store; a plain `Router` has no
   * crypto configuration to consult and therefore never withholds SSH.
   */
  hasSshHostKeys(): boolean { return true; }

  /**
   * Re-evaluate whether the SSH listener should be up, after something
   * that changes the answer without touching `transport input` — today,
   * generating or zeroizing the host keys.
   */
  _refreshSshAvailability(): void {
    if (this._sshHost) this._sshHost.setSshActive(this.isSshActive());
    this.syncSshListener();
  }

  // ─── FTP server surface (§2.1.20/P19) ───────────────────────────
  //
  // `ftp server enable` used to just flip a write-only toggle nothing
  // ever read (`_setGlobalToggle('ftp', true)`); this mounts a real
  // FtpServer on the router's own TcpStack, authenticated through the
  // same AAA-backed credential store as SSH (`checkPassword`), serving
  // a minimal flash: file surface (§2.1.19's `RouterSftpFileSystem`,
  // the same adapter the SCP/SFTP side uses for running-config-style
  // files) — real STOR/RETR/LIST against real files, not a config
  // serializer.

  protected ftpServerEnabled = false;
  private ftpServer: FtpServer | null = null;
  private ciscoFs: CiscoFileSystem | null = null;
  private udpEndpoint: ControlPlaneUdpEndpoint | null = null;

  /**
   * Les ports UDP que le plan de contrôle de CETTE machine tient
   * ouverts. Construit à la demande : un routeur qui ne fait aucune
   * copie réseau n'a aucun port éphémère et ne paie rien.
   */
  getUdpEndpoint(): ControlPlaneUdpEndpoint {
    if (!this.udpEndpoint) {
      this.udpEndpoint = new ControlPlaneUdpEndpoint({
        sendUdpBytes: (dst, dstPort, srcPort, payload, source) =>
          this.sendUdpBytesThroughFib(dst, dstPort, srcPort, payload, source),
      }, (port) => this.controlPlaneUdpOwner(port));
    }
    return this.udpEndpoint;
  }

  /**
   * Un datagramme d'octets émis à travers la FIB, comme `_sendIkeUdp` le
   * fait pour IKE. La somme de contrôle est nulle : c'est la clause de
   * retrait d'IPv4 de la RFC 768, et c'est ce que font déjà tous les
   * agents internes de ce simulateur.
   */
  private readonly joinedLocalMulticast = new Map<string, Set<string>>();

  joinLocalMulticast(iface: string, group: string): void {
    const groups = this.joinedLocalMulticast.get(iface) ?? new Set<string>();
    groups.add(group);
    this.joinedLocalMulticast.set(iface, groups);
  }

  leaveLocalMulticast(iface: string, group: string): void {
    this.joinedLocalMulticast.get(iface)?.delete(group);
  }

  sendUdpDatagram(request: UdpSendRequest): boolean {
    const datagram = buildUdpDatagram(request);
    return this.sendIpv4Packet({
      destination: request.destination,
      protocol: IP_PROTO_UDP,
      payload: datagram,
      payloadBytes: datagram.length,
      ...(request.source ? { source: request.source } : {}),
      ...(request.iface === undefined ? {} : { iface: request.iface }),
      ...(request.ttl === undefined ? {} : { ttl: request.ttl }),
      ...(request.tos === undefined ? {} : { tos: request.tos }),
    });
  }

  sourceAddressFor(destination: IPAddress): IPAddress | null {
    if (requiresNamedInterface(destination)) return null;
    const route = this.lookupRoute(destination);
    if (!route) return null;
    return this.ports.get(route.iface)?.getIPAddress() ?? null;
  }

  sendIpv4Packet(request: Ipv4SendRequest): boolean {
    const ttl = request.ttl ?? DEFAULT_IPV4_TTL;
    const options = ipv4HeaderOptionsOf(request);

    if (requiresNamedInterface(request.destination)) {
      return sendOnNamedInterface({
        getPort: (name) => this.getPort(name),
        isInterfaceUsable: (name) => this.interfaceUsable(name),
        sendFrame: (name, frame) => this.sendFrame(name, frame),
      }, request);
    }

    const route = this.lookupRoute(request.destination);
    if (!route) return false;
    const egress = this.ports.get(route.iface);
    if (!egress || !this.interfaceUsable(route.iface)) return false;
    const source = request.source ?? egress.getIPAddress();
    if (!source) return false;

    const packet = createIPv4Packet(source, request.destination, request.protocol, ttl,
      request.payload, request.payloadBytes, options);
    for (const carried of this.throughCryptoMap(packet, route.iface)) {
      this.sendIpv4FrameArpAware(route.iface, carried, route.nextHop ?? request.destination);
    }
    return true;
  }

  private sendUdpBytesThroughFib(
    destination: IPAddress, destinationPort: number,
    sourcePort: number, payload: Uint8Array, source?: IPAddress,
  ): boolean {
    return this.sendUdpDatagram({
      destination, destinationPort, sourcePort,
      payload, payloadBytes: payload.length, source,
    });
  }

  /**
   * Le `flash:`/`nvram:` de CETTE machine, partagé par toutes ses
   * sessions. Il vivait sur le shell, donc `createVtyShell()` en donnait
   * un neuf à chaque session SSH : un fichier copié depuis la console
   * n'existait pas pour SSH, et réciproquement.
   *
   * Le profil châssis vient du shell, seul à le connaître ; il n'est lu
   * qu'à la création, la machine ne changeant pas de châssis.
   */
  _getCiscoFileSystem(
    profile: import('./shells/cisco/CiscoCommonShow').CiscoChassisProfile,
  ): CiscoFileSystem {
    if (!this.ciscoFs) {
      this.ciscoFs = new CiscoFileSystem(profile,
        () => new Date(this.getSystemClockMs()),
        () => this.getManagementService().getClock().offsetMin);
    }
    return this.ciscoFs;
  }

  /**
   * Les trois accesseurs que le serveur FTP/SFTP et `copy` utilisent.
   * Ils écrivaient dans une Map À PART, si bien que
   * `copy running-config flash:X` répondait `[OK]` et que `dir flash:`
   * ne montrait rien : deux magasins pour un seul `flash:`.
   */
  _writeFlashFile(name: string, content: string): void {
    this._getCiscoFileSystem('router-isr2911').write(name, content);
  }
  _readFlashFile(name: string): string | null {
    return this._getCiscoFileSystem('router-isr2911').read(name);
  }
  _listFlashFiles(): readonly string[] {
    return this._getCiscoFileSystem('router-isr2911').list().map((f) => f.name);
  }

  isFtpServerEnabled(): boolean { return this.ftpServerEnabled; }

  _setFtpServerEnabled(enabled: boolean): void {
    this.ftpServerEnabled = enabled;
    this.syncFtpListener();
  }

  private syncFtpListener(): void {
    if (this.ftpServerEnabled && !this.ftpServer) {
      this.ftpServer = this.buildFtpServer();
      this.ftpServer.start();
    }
    if (!this.ftpServerEnabled && this.ftpServer) {
      this.ftpServer.stop();
      this.ftpServer = null;
    }
  }

  private primaryIpAddress(): string {
    for (const port of this.ports.values()) {
      const ip = port.getIPAddress();
      if (ip) return ip.toString();
    }
    return '0.0.0.0';
  }

  private buildFtpServer(): FtpServer {
    const fs = new RouterSftpFileSystem({
      read: (path) => this._readFlashFile(path),
      write: (path, content) => { this._writeFlashFile(path, content); return true; },
      list: () => this._listFlashFiles(),
    });
    return new FtpServer(this.tcpv2, this.primaryIpAddress(), {
      users: new Map(),
      authenticate: (user, password) => this.checkPassword(user, password),
      fs,
      rootPath: '/',
      eventBus: this.getBus(),
    });
  }
  _setVtyTransportInput(t: 'ssh' | 'telnet' | 'all' | 'none', range?: { first: number; last: number }): void {
    if (range) {
      this.vtyLineConfig.upsert({ first: range.first, last: range.last, transportInput: t });
    } else {
      this.vtyTransportInput = t;
    }
    if (this._sshHost) this._sshHost.setSshActive(this.isSshActive());
    this.syncSshListener();
  }

  /**
   * Real `transport input` on the VTY lines — read by peers deciding
   * whether an OUTBOUND telnet/ssh from THEM would be accepted here
   * (`CiscoShellBase.remoteAcceptsTelnet`).
   */
  _getVtyTransportInput(): 'ssh' | 'telnet' | 'all' | 'none' {
    const ssh = this.transportAdmisSurUneVty('ssh');
    const telnet = this.transportAdmisSurUneVty('telnet');
    if (ssh && telnet) return 'all';
    if (ssh) return 'ssh';
    if (telnet) return 'telnet';
    return 'none';
  }

  /**
   * Validate <user, password> through the local-user AAA database the
   * router builds from `username … secret …` (Cisco) or `local-user …
   * password cipher …` (Huawei). Overrides the {@link Equipment} stub
   * so the SSH client doesn't need to know which vendor it's talking
   * to — `device.checkPassword` is the single-call entry point that
   * the LinuxMachine / WindowsPC counterparts already expose.
   */
  checkPassword(username: string, password: string): boolean {
    const authority = this.getSshHost().getAuthority();
    return authority.authenticate(username, password);
  }

  private _aaaAuthenticator: AaaAuthenticator | null = null;
  getAaaAuthenticator(): AaaAuthenticator {
    if (!this._aaaAuthenticator) this._aaaAuthenticator = new AaaAuthenticator(this);
    return this._aaaAuthenticator;
  }

  async authenticateViaAaa(username: string, password: string, methodListName?: string): Promise<boolean> {
    const outcome = await this.getAaaAuthenticator().authenticate(username, password, methodListName);
    return outcome.accepted;
  }

  /** SshExecTarget. */
  getSshHostname(): string { return this.hostname; }
  isSshActive(): boolean {
    return this.sshServerTurnedOn() && this.hasSshHostKeys() && this.transportAdmisSurUneVty('ssh');
  }
  sshdAcceptsLogin(user: string): { ok: boolean; reason?: string } {
    return this.getSshHost().acceptsLogin(user);
  }
  recordSshLogin(
    user: string, fromIp: string, _fromHost: string,
    accepted: boolean, _method?: 'password' | 'publickey' | 'keyboard-interactive',
    localPort: number = 22,
  ): void {
    // Failures feed the same AAA event bus a native `CrossVendorSshHost
    // .evaluate()` login would — required so LoginBlocker/SecurityAuditLog
    // see failures from the interactive `ssh user@router` (bash) path too,
    // not just the synchronous cross-vendor exec path.
    if (!accepted) {
      this.getCredentialStore().recordLoginFailure(user, fromIp, 'bad password', simulationNowMs());
      return;
    }
    // Successes are logged directly to the audit trail rather than through
    // `credentialStore.recordLoginSuccess()` -- that publishes on the same
    // bus topic SshSessionRegistry listens to for auto-opening a vty
    // session, and every caller of this method (sshLauncher.ts,
    // LinuxTerminalSession's cross-vendor ssh push, the cross-platform ssh
    // exec paths) already manages its own session lifecycle explicitly.
    // Going through the bus here would double-book the vty line.
    this.getSecurityAuditLog().record('SEC_LOGIN', 5, 'LOGIN_SUCCESS',
      `Login Success [user: ${user}] [Source: ${fromIp}] [localport: ${localPort}] [Reason: Login Authentication]`);
    this.getCredentialStore().consumeOneTime(user);
  }
  getSshBanner(): string { return this.sshBannerText; }
  getSshMotd(): string { return ''; }
  getSshPolicy(): {
    readonly active: boolean;
    readonly ports: readonly number[];
    readonly permitRootLogin: boolean;
    readonly passwordAuthentication: boolean;
    readonly pubkeyAuthentication: boolean;
    readonly maxAuthTries: number;
    readonly permitEmptyPasswords: boolean;
  } {
    return Object.freeze({
      active: this.sshServerTurnedOn(),
      ports: Object.freeze([this.sshListenPort()]),
      permitRootLogin: true,
      passwordAuthentication: true,
      pubkeyAuthentication: true,
      maxAuthTries: 6,
      permitEmptyPasswords: false,
    });
  }
  getSshHostKey(): {
    readonly type: 'ssh-rsa' | 'ssh-ed25519' | 'ecdsa-sha2-nistp256';
    readonly fingerprintSha256: string;
    readonly publicKey: string;
  } {
    return Object.freeze({
      type: 'ssh-rsa' as const,
      fingerprintSha256: `SHA256:router-${this.id}`,
      publicKey: `ssh-rsa AAAA-router-${this.id}`,
    });
  }

  /**
   * Per-vendor sync command whitelist. Default returns null so the
   * caller falls back; CiscoRouter and HuaweiRouter override with
   * their own pure show/display dispatch.
   */
  runSshCommandSync(_user: string, _command: string): { output: string; exitCode: number } | null {
    return null;
  }

  /**
   * Une commande executee a travers SSH, dans SA propre session vty et
   * AU NIVEAU DE SON COMPTE.
   *
   * Elle retombait sur `executeCommand`, c'est-a-dire sur le shell
   * partage de la console. Deux consequences, toutes deux mesurees :
   * un compte declare `privilege 7` repondait `Current privilege level
   * is 15` — le chapitre « qui a le droit de faire quoi » ne tenait pas
   * sur la porte par laquelle les administrateurs entrent vraiment — et
   * la session heritait du mode ou la console avait ete laissee, donc
   * deux connexions se marchaient dessus.
   *
   * Le niveau vient du compte, la ligne vty pouvant l'imposer par
   * `privilege level N` — c'est la meme regle que la session
   * interactive applique deja, lue ici au meme endroit pour que les
   * deux portes ne puissent pas diverger.
   */
  async runSshCommand(user: string, command: string): Promise<{ output: string; exitCode: number }> {
    const sync = this.runSshCommandSync(user, command);
    if (sync) return sync;
    const session = this.openVtySession();
    try {
      const niveau = this.sshSessionPrivilege(user);
      session.state.privilegeLevel = niveau;
      session.state.mode = niveau >= 15 ? 'privileged' : 'user';
      const output = await this.executeCommandInVty(command, session);
      return { output, exitCode: 0 };
    } finally {
      this.closeVtySession(session);
    }
  }

  /**
   * Le niveau qu'une session distante prend : celui que la ligne vty
   * impose, sinon celui du compte. Une seule regle, lue par le chemin
   * interactif comme par le chemin non interactif — deux portes qui
   * calculeraient le niveau chacune de leur cote finiraient par ne pas
   * donner le meme.
   */
  _niveauPourCompte(user: string): number {
    return this.sshSessionPrivilege(user);
  }

  /** Le niveau qu'une session SSH prend : celui de la ligne vty s'il est impose, sinon celui du compte. */
  private sshSessionPrivilege(user: string): number {
    const ligne = this._getVtyLineConfig().all()[0];
    const impose = (ligne as unknown as { privilege?: number | null } | undefined)?.privilege;
    if (typeof impose === 'number') return impose;
    return this.getCredentialStore().get(user)?.privilege ?? 1;
  }

  sshBanner(): string { return this.getSshBanner(); }
  /** @internal Used by CLI shells */
  setInterfaceDescription(portName: string, desc: string): void { this.interfaceDescriptions.set(portName, desc); }
  /** @internal Used by CLI shells */
  getInterfaceDescription(portName: string): string | undefined { return this.interfaceDescriptions.get(portName); }
  /** @internal Used by CLI shells */
  _getInterfaceDescriptions(): Map<string, string> { return this.interfaceDescriptions; }

  // ─── Ping (router-initiated ICMP echo) ────────────────────────

  /**
   * Execute a full ping sequence from this router.
   * Used by the Cisco IOS `ping` CLI command.
   */
  async executePingSequence(
    targetIP: IPAddress,
    count: number = 5,
    timeoutMs: number = 2000,
    sourceIPStr?: string,
    hooks?: {
      onResult?: (row: { success: boolean; rttMs: number; ttl: number; seq: number; fromIP: string; error?: string }) => void;
      /** IOS extended ping: `Set DF bit in IP header?` and `Type of service`. */
      df?: boolean;
      tos?: number;
      sizeBytes?: number;
      ipOptions?: readonly IPv4Option[];
      shouldStop?: () => boolean;
      vrf?: string;
    },
  ): Promise<Array<{ success: boolean; rttMs: number; ttl: number; seq: number; fromIP: string; error?: string }>> {
    // 127.0.0.0/8 est TOUJOURS local (RFC 1122 §3.2.1.3) : il n'a pas
    // besoin d'être configuré sur une interface pour répondre, et il
    // n'a pas de route. Sans ce cas, `ping 127.0.0.1` — le premier
    // réflexe pour vérifier qu'une pile IP est vivante — échouait à
    // 100 % sur une machine parfaitement saine.
    const boucleLocale = targetIP.toString().startsWith('127.');
    // Self-ping: check all interface IPs
    for (const [, port] of this.ports) {
      const myIP = port.getIPAddress();
      if (boucleLocale || (myIP && myIP.equals(targetIP))) {
        const results = [];
        for (let seq = 1; seq <= count; seq++) {
          if (hooks?.shouldStop?.()) break;
          const row = { success: true, rttMs: 0.01, ttl: this.defaultTTL, seq, fromIP: targetIP.toString() };
          results.push(row);
          hooks?.onResult?.(row);
        }
        return results;
      }
    }

    const route = hooks?.vrf === undefined ? this.lookupRoute(targetIP) : this.runInVrf(hooks.vrf, () => this.lookupRoute(targetIP));
    if (!route) {
      const rows = [];
      for (let seq = 1; seq <= count; seq++) {
        if (hooks?.shouldStop?.()) break;
        const row = { success: false, rttMs: 0, ttl: 0, seq, fromIP: '', error: 'timeout' };
        rows.push(row);
        hooks?.onResult?.(row);
      }
      return rows;
    }

    if (route.vpn) {
      return this.pingOverVpn(targetIP, hooks?.vrf ?? null, route.vpn, count, timeoutMs, sourceIPStr, hooks);
    }
    const outPort = this.ports.get(route.iface);
    if (!outPort) return [];

    // Determine source IP: use explicit source if provided, otherwise egress interface IP
    let myIP: IPAddress;
    if (sourceIPStr) {
      myIP = new IPAddress(sourceIPStr);
    } else {
      const ifIP = outPort.getIPAddress();
      if (!ifIP) return [];
      myIP = ifIP;
    }

    // Determine next-hop IP
    const nextHopIP = this.nextHopTarget(route.nextHop, targetIP);

    const results: Array<{ success: boolean; rttMs: number; ttl: number; seq: number; fromIP: string; error?: string }> = [];
    for (let seq = 1; seq <= count; seq++) {
      if (hooks?.shouldStop?.()) break;
      let row: { success: boolean; rttMs: number; ttl: number; seq: number; fromIP: string; error?: string };
      const nextHopMAC = this.linkAddressOf(route.iface, nextHopIP);
      if (nextHopMAC === null) {
        await this._resolveARPForPing(route.iface, outPort, nextHopIP, timeoutMs);
        row = { success: false, rttMs: 0, ttl: 0, seq, fromIP: '', error: 'timeout' };
        results.push(row);
        hooks?.onResult?.(row);
        await yieldWhenSliceIsSpent();
        continue;
      }
      try {
        row = await this._sendPing(
          route.iface, outPort, myIP, targetIP, nextHopMAC, seq, timeoutMs,
          { df: hooks?.df, tos: hooks?.tos, sizeBytes: hooks?.sizeBytes, ipOptions: hooks?.ipOptions },
        );
      } catch (err) {
        // A probe that ended because a router answered with an ICMP error
        // is not the same event as one nothing answered — the CLI prints a
        // different character for each.
        const cause = (err as { pingCause?: string } | null)?.pingCause ?? 'timeout';
        row = { success: false, rttMs: 0, ttl: 0, seq, fromIP: '', error: cause };
      }
      results.push(row);
      hooks?.onResult?.(row);
      await yieldWhenSliceIsSpent();
    }
    return results;
  }

  private async pingOverVpn(
    targetIP: IPAddress, vrf: string | null, vpn: { label: import('../mpls/MplsLabel').MplsLabel; bgpNextHop: IPAddress },
    count: number, timeoutMs: number, sourceIPStr: string | undefined,
    hooks: { onResult?: (row: { success: boolean; rttMs: number; ttl: number; seq: number; fromIP: string; error?: string }) => void; df?: boolean; tos?: number; sizeBytes?: number; ipOptions?: readonly IPv4Option[]; shouldStop?: () => boolean } | undefined,
  ): Promise<Array<{ success: boolean; rttMs: number; ttl: number; seq: number; fromIP: string; error?: string }>> {
    const source = sourceIPStr === undefined
      ? (vrf === null ? null : this.vrfMemberAddresses(vrf)[0]?.[1] ?? null)
      : new IPAddress(sourceIPStr);
    const results: Array<{ success: boolean; rttMs: number; ttl: number; seq: number; fromIP: string; error?: string }> = [];
    for (let seq = 1; seq <= count; seq++) {
      if (hooks?.shouldStop?.()) break;
      let row: { success: boolean; rttMs: number; ttl: number; seq: number; fromIP: string; error?: string };
      if (source === null) {
        row = { success: false, rttMs: 0, ttl: 0, seq, fromIP: '', error: 'timeout' };
      } else {
        try {
          row = await this._sendPing('', undefined as never, source, targetIP, MACAddress.broadcast(), seq, timeoutMs, {
            df: hooks?.df, tos: hooks?.tos, sizeBytes: hooks?.sizeBytes, ipOptions: hooks?.ipOptions,
            via: (packet) => this.forwardOverVpn('', packet, vpn),
          });
        } catch (err) {
          row = { success: false, rttMs: 0, ttl: 0, seq, fromIP: '', error: (err as { pingCause?: string } | null)?.pingCause ?? 'timeout' };
        }
      }
      results.push(row);
      hooks?.onResult?.(row);
      await yieldWhenSliceIsSpent();
    }
    return results;
  }

  /**
   * The IPv6 counterpart of {@link executePingSequence}. A router had no
   * ICMPv6 emitter at all: it ANSWERED an Echo Request and could not send
   * one, so `ping ipv6` was refused on both vendors and every IPv6 lab on
   * a router was unverifiable from the router itself.
   */
  async executePing6Sequence(
    targetIP: IPv6Address,
    count: number = 5,
    timeoutMs: number = 2000,
    sourceIPStr?: string,
    hooks?: { sizeBytes?: number; shouldStop?: () => boolean },
  ): Promise<CiscoPingRow[]> {
    const targetStr = targetIP.toString();
    const rows: CiscoPingRow[] = [];
    const fill = (row: Omit<CiscoPingRow, 'seq'>): CiscoPingRow[] => {
      for (let seq = 1; seq <= count; seq++) {
        if (hooks?.shouldStop?.()) break;
        rows.push({ ...row, seq });
      }
      return rows;
    };

    let mine = targetIP.isLoopback();
    for (const [, port] of this.ports) {
      if (port.getIPv6Addresses().some((e) => e.address.equals(targetIP))) mine = true;
    }
    if (mine) {
      return fill({ success: true, rttMs: 0.01, ttl: 64, fromIP: targetStr });
    }

    const egress = this.ipv6Engine.resolveEgress(targetIP, sourceIPStr);
    if (!egress) return fill({ success: false, rttMs: 0, ttl: 0, fromIP: '', error: 'timeout' });

    // IOS counts the whole datagram: 40 bytes of IPv6 header and 8 of
    // ICMPv6 come off before the payload.
    const dataSize = Math.max(0, (hooks?.sizeBytes ?? 100) - 48);
    for (let seq = 1; seq <= count; seq++) {
      if (hooks?.shouldStop?.()) break;
      await yieldWhenSliceIsSpent();
      this.pingIdCounter++;
      const id = this.pingIdCounter;
      const sentAt = PathClock.now();
      const outcome = armEchoWait(
        { bus: this.getBus(), scheduler: this.getRouterScheduler(), deviceId: this.id },
        { id, seq, target: targetStr, anySource: false }, timeoutMs);

      this.ipv6Engine.sendEchoRequest(egress, targetIP, id, seq, dataSize);
      this.emitIcmpEchoSent({
        fromIp: egress.sourceIP.toString(), toIp: targetStr,
        id, seq, ttl: 64, size: 8 + dataSize,
      });

      try {
        const winner = await outcome();
        if (winner.kind === 'failed') {
          rows.push({
            success: false, rttMs: 0, ttl: 0, seq, fromIP: winner.r.fromIp,
            error: winner.r.reason,
          });
          continue;
        }
        const rtt = PathClock.now() - sentAt;
        if (rtt > timeoutMs) {
          rows.push({ success: false, rttMs: 0, ttl: 0, seq, fromIP: '', error: 'timeout' });
          continue;
        }
        rows.push({ success: true, rttMs: rtt, ttl: winner.r.ttl, seq, fromIP: targetStr });
      } catch {
        rows.push({ success: false, rttMs: 0, ttl: 0, seq, fromIP: '', error: 'timeout' });
      }
    }
    return rows;
  }

  /**
   * The IPv6 counterpart of {@link executeTraceroute}. An intermediate
   * router answers Time Exceeded without echoing an identifier, so a
   * probe is correlated by the wildcard the failure path already uses
   * (`id === -1`) rather than by sequence — the same rule the IPv4 side
   * relies on for its own ICMP errors.
   */
  async executeTraceroute6(
    targetIP: IPv6Address,
    maxHops: number = 30,
    timeoutMs: number = 2000,
    probesPerHop: number = 3,
    firstHopLimit: number = 1,
    probeKind: TraceProbeKind = { kind: 'icmp' },
  ): Promise<TracerouteHop[]> {
    const egress = this.ipv6Engine.resolveEgress(targetIP);
    if (!egress) return [];
    const targetStr = targetIP.toString();
    const udpSourcePort = EPHEMERAL_TRACE_PORT_BASE + (++this.pingIdCounter % EPHEMERAL_TRACE_PORT_SPAN);
    let udpPort = probeKind.kind === 'udp' ? probeKind.basePort : 0;

    return collectTraceHops({ firstTtl: firstHopLimit, maxHops, probesPerHop }, undefined, async (hopLimit, p) => {
      if (probeKind.kind === 'udp') {
        const destinationPort = udpPort++;
        return this.udpTraceProbe(destinationPort, timeoutMs,
          () => this.ipv6Engine.sendUdpProbe(egress, targetIP, udpSourcePort, destinationPort, hopLimit));
      }
      this.pingIdCounter++;
      const id = this.pingIdCounter;
      const seq = p + 1;
      const sentAt = PathClock.now();

      const replyP = waitForEvent(
        this.getBus(), 'host.icmp.echo-reply',
        (pl) => pl.deviceId === this.id && pl.fromIp === targetStr
          && pl.id === id && pl.seq === seq,
        { timeoutMs, scheduler: this.getRouterScheduler() },
      );
      const failP = waitForEvent(
        this.getBus(), 'host.icmp.echo-failed',
        (pl) => pl.deviceId === this.id && (pl.id === -1 || (pl.id === id && pl.seq === seq)),
        { timeoutMs, scheduler: this.getRouterScheduler() },
      );
      const replyOutcome = replyP.then((pl): TraceProbeOutcome => ({
        ip: pl.fromIp, rttMs: PathClock.now() - sentAt, timeout: false, reached: true,
      }));
      const failOutcome = failP.then((pl): TraceProbeOutcome => ({
        ip: pl.fromIp, rttMs: PathClock.now() - sentAt, timeout: false, reached: false,
        unreachable: pl.reason === 'unreachable',
      }));
      replyOutcome.catch(() => {});
      failOutcome.catch(() => {});

      this.ipv6Engine.sendEchoRequest(egress, targetIP, id, seq, 56, hopLimit);

      const answered = await Promise.race([replyOutcome, failOutcome]).catch((err): TraceProbeOutcome => {
        if (err instanceof WaitForEventTimeoutError) return { timeout: true, reached: false };
        throw err;
      });
      return answered.rttMs !== undefined && answered.rttMs > timeoutMs
        ? { timeout: true, reached: false }
        : answered;
    }) as Promise<TracerouteHop[]>;
  }

  /**
   * Execute a traceroute from this router to `targetIP`.
   * Used by Cisco IOS `traceroute` and Huawei VRP `tracert` CLI commands.
   * Sends ICMP echo probes with incrementing TTL and collects Time Exceeded / echo-reply.
   */
  async executeTraceroute(
    targetIP: IPAddress,
    maxHops: number = 30,
    timeoutMs: number = 2000,
    probesPerHop: number = 3,
    firstTtl: number = 1,
    probeKind: TraceProbeKind = { kind: 'icmp' },
  ): Promise<TracerouteHop[]> {
    const route = this.lookupRoute(targetIP);
    if (!route) return [];

    const outPort = this.ports.get(route.iface);
    if (!outPort) return [];
    const myIP = outPort.getIPAddress();
    if (!myIP) return [];

    const nextHopIP = this.nextHopTarget(route.nextHop, targetIP);

    // ARP resolve first-hop MAC
    let nextHopMAC = this.linkAddressOf(route.iface, nextHopIP);
    if (!nextHopMAC) {
      nextHopMAC = await this._resolveARPForPing(route.iface, outPort, nextHopIP, timeoutMs);
      if (!nextHopMAC) return [{ hop: 1, timeout: true, probes: [{ responded: false }] }];
    }

    const udpSourcePort = EPHEMERAL_TRACE_PORT_BASE + (++this.pingIdCounter % EPHEMERAL_TRACE_PORT_SPAN);
    let udpPort = probeKind.kind === 'udp' ? probeKind.basePort : 0;

    return collectTraceHops({ firstTtl, maxHops, probesPerHop }, undefined, async (ttl, p) => {
      if (probeKind.kind === 'udp') {
        const destinationPort = udpPort++;
        return this.udpTraceProbe(destinationPort, timeoutMs, () => this.sendFrame(route.iface, {
          srcMAC: outPort.getMAC(),
          dstMAC: nextHopMAC!,
          etherType: ETHERTYPE_IPV4,
          payload: buildUdpOverIpv4(myIP, {
            destination: targetIP, destinationPort, sourcePort: udpSourcePort, payload: null, payloadBytes: 0, ttl,
          }),
        }));
      }
      this.pingIdCounter++;
      const id = this.pingIdCounter;
      const seq = p + 1;
      const targetIpStr = targetIP.toString();
      const sentAt = PathClock.now();

      const replyP = waitForEvent(
        this.getBus(),
        'host.icmp.echo-reply',
        (pl) => pl.deviceId === this.id && pl.fromIp === targetIpStr && pl.id === id && pl.seq === seq,
        { timeoutMs, scheduler: this.getRouterScheduler() },
      );
      const failP = waitForEvent(
        this.getBus(),
        'host.icmp.echo-failed',
        (pl) => pl.deviceId === this.id && pl.id === id && pl.seq === seq,
        { timeoutMs, scheduler: this.getRouterScheduler() },
      );

      const icmp: ICMPPacket = {
        type: 'icmp', icmpType: 'echo-request', code: 0,
        id, sequence: seq, dataSize: 56,
      };
      const ipPkt = createIPv4Packet(myIP, targetIP, IP_PROTO_ICMP, ttl, icmp, 64);

      if (this.zoneFirewallPermits(null, route.iface, ipPkt)) {
        this.sendFrame(route.iface, {
          srcMAC: outPort.getMAC(),
          dstMAC: nextHopMAC!,
          etherType: ETHERTYPE_IPV4,
          payload: ipPkt,
        });
      }

      const replyOutcome = replyP.then((pl): TraceProbeOutcome => ({
        ip: pl.fromIp, rttMs: PathClock.now() - sentAt, timeout: false, reached: true,
      }));
      const failOutcome = failP.then((pl): TraceProbeOutcome => ({
        ip: pl.fromIp, rttMs: PathClock.now() - sentAt, timeout: false, reached: false,
        unreachable: pl.reason.includes('Destination unreachable'),
      }));
      replyOutcome.catch(() => {});
      failOutcome.catch(() => {});

      const answered = await Promise.race([replyOutcome, failOutcome]).catch((err): TraceProbeOutcome => {
        if (err instanceof WaitForEventTimeoutError) return { timeout: true, reached: false };
        throw err;
      });
      return answered.rttMs !== undefined && answered.rttMs > timeoutMs
        ? { timeout: true, reached: false }
        : answered;
    }) as Promise<TracerouteHop[]>;
  }

  private async udpTraceProbe(
    destinationPort: number, timeoutMs: number, send: () => void,
  ): Promise<TraceProbeOutcome> {
    const answer = await awaitQuotedIcmpError(
      { bus: this.getBus(), scheduler: this.getRouterScheduler(), deviceId: this.id }, timeoutMs,
      (pl) => pl.origProtocol === IP_PROTO_UDP && pl.origDestPort === destinationPort, send);
    if (answer === null) return { timeout: true, reached: false };
    const { payload: reply, rttMs } = answer;
    const outcome: TraceProbeOutcome = { timeout: false, reached: false, rttMs, ip: reply.fromIp };
    if (reply.code === 'ttl-exceeded') return outcome;
    if (reply.code === 'port-unreachable') return { ...outcome, reached: true };
    return { ...outcome, unreachable: true, code: reply.code };
  }

  /** @internal Resolve ARP for ping, returns MAC or null on timeout */
  private async _resolveARPForPing(iface: string, port: Port, nextHopIP: IPAddress, timeoutMs: number): Promise<MACAddress | null> {
    const cached = this.linkAddressOf(iface, nextHopIP);
    if (cached) return cached;

    const myIP = port.getIPAddress()!;
    const key = nextHopIP.toString();

    // Phase 5.8: await the reactive learn event instead of a pendingARPs callback.
    const waitPromise = waitForEvent(
      this.getBus(),
      'host.arp.entry-learned',
      (p) => p.deviceId === this.id && p.ip === key,
      { timeoutMs, scheduler: this.getRouterScheduler() },
    );

    const arpReq: ARPPacket = {
      type: 'arp', operation: 'request',
      senderMAC: port.getMAC(), senderIP: myIP,
      targetMAC: MACAddress.broadcast(), targetIP: nextHopIP,
    };
    this.emitArpRequestSent(iface, key);
    this.sendFrame(iface, {
      srcMAC: port.getMAC(), dstMAC: MACAddress.broadcast(),
      etherType: ETHERTYPE_ARP, payload: arpReq,
    });

    try {
      const learned = await waitPromise;
      return new MACAddress(learned.mac);
    } catch (err) {
      if (err instanceof WaitForEventTimeoutError) return null;
      throw err;
    }
  }

  /** @internal Send a single ping and wait for reply */
  private async _sendPing(
    iface: string, port: Port, myIP: IPAddress, targetIP: IPAddress,
    dstMAC: MACAddress, seq: number, timeoutMs: number,
    opts?: { df?: boolean; tos?: number; sizeBytes?: number; ipOptions?: readonly IPv4Option[]; via?: (packet: IPv4Packet) => void },
  ): Promise<{ success: boolean; rttMs: number; ttl: number; seq: number; fromIP: string }> {
    // Line protocol down — the probe fails immediately instead of burning a
    // full timeout waiting for a reply the severed link can never carry
    // (docs/PRD-Link-State.md §2.1 P4).
    if (!opts?.via && !this.interfaceUsable(iface)) {
      throw new Error(`Destination unreachable from ${myIP}`);
    }

    this.pingIdCounter++;
    const id = this.pingIdCounter;

    const targetIpStr = targetIP.toString();
    const sentAt = PathClock.now();

    const outcome = armEchoWait(
      { bus: this.getBus(), scheduler: this.getRouterScheduler(), deviceId: this.id },
      { id, seq, target: targetIpStr, anySource: false }, timeoutMs);

    const dataSize = echoDataBytesForDatagram(opts?.sizeBytes ?? CISCO_ECHO_DATAGRAM_BYTES);
    const icmp: ICMPPacket = {
      type: 'icmp', icmpType: 'echo-request', code: 0,
      id, sequence: seq, dataSize,
    };
    const icmpSize = 8 + dataSize;
    const ipPkt = createIPv4Packet(myIP, targetIP, IP_PROTO_ICMP, this.defaultTTL, icmp, icmpSize,
      {
        tos: opts?.tos ?? 0, flags: opts?.df ? IPV4_FLAG_DF : 0,
        ...(opts?.ipOptions === undefined ? {} : { ipOptions: [...opts.ipOptions] }),
      });

    this.emitIcmpEchoSent({
      fromIp: myIP.toString(), toIp: targetIpStr,
      id, seq, ttl: this.defaultTTL, size: icmpSize,
    });

    // IPSec outbound processing for locally-originated packets
    if (opts?.via) {
      opts.via(ipPkt);
    } else if (!this.zoneFirewallPermits(null, iface, ipPkt)) {
      Logger.info(this.id, 'router:zone-firewall-drop',
        `${this.name}: zone firewall dropped ${ipPkt.sourceIP} → ${ipPkt.destinationIP} from the router (self → ${iface})`);
    } else {
      const mtu = this.egressMtu(iface, port, ipPkt);
      for (const packet of this.throughCryptoMap(ipPkt, iface)) {
        if (opts?.df && packet === ipPkt && packet.totalLength > mtu) {
          this.emitIcmpEchoFailed({
            fromIp: myIP.toString(), toIp: targetIpStr, id, seq,
            reason: `Destination unreachable (from ${myIP}) code 4`,
          });
          continue;
        }
        for (const piece of fragmentIPv4(packet, port.getMTU())) {
          this.sendFrame(iface, {
            srcMAC: port.getMAC(), dstMAC,
            etherType: ETHERTYPE_IPV4, payload: piece,
          });
        }
      }
    }

    try {
      const winner = await outcome();
      if (winner.kind === 'failed') {
        const err = new Error(winner.r.reason) as Error & { pingCause?: string };
        // IOS marks the probe by the ICMP type that answered it: a
        // Destination Unreachable is `U`, a Time Exceeded is `&`.
        err.pingCause = /Time to live exceeded/i.test(winner.r.reason)
          ? 'ttl-exceeded'
          : /code 4\b/.test(winner.r.reason)
            ? 'frag-needed'
            : /Destination unreachable/i.test(winner.r.reason)
              ? 'unreachable'
              : 'timeout';
        throw err;
      }
      const rtt = PathClock.now() - sentAt;
      if (rtt > timeoutMs) {
        this.emitIcmpEchoTimeout({ toIp: targetIpStr, id, seq });
        throw new Error('timeout');
      }
      return {
        success: true,
        rttMs: rtt,
        ttl: winner.r.ttl,
        seq,
        fromIP: targetIpStr,
      };
    } catch (err) {
      if (err instanceof WaitForEventTimeoutError) {
        this.emitIcmpEchoTimeout({ toIp: targetIpStr, id, seq });
        throw new Error('timeout');
      }
      throw err;
    }
  }

  /** @internal Used by CLI shells for NAT configuration */
  _getNATEngine(): NATEngine { return this.natEngine; }

  /** @internal Lazily create + return the IPSec engine for this router */
  _ikeRsaProvider(): IkeRsaProvider | null {
    return null;
  }

  _ipsecInterfaceMtu(iface: string): number | undefined {
    return this.ports.get(iface)?.getMTU();
  }

  _secretVault(): SecretVault | undefined { return undefined; }

  _getOrCreateIPSecEngine(): IPSecEngine {
    if (!this.ipsecEngine) {
      this.ipsecEngine = new IPSecEngine(this);
      this.ipsecEngine.setEventBus(this.getBus());
      this.ipsecEngine.setScheduler(this.getRouterScheduler());
      this.ipsecEngine.start();
      this.attachEzvpn(this.ipsecEngine);
      const svc = this._debugService;
      if (svc) {
        this.ipsecEngine.setDebugEmitter((kind, line) => {
          svc.emitLine(`crypto.${kind}`, line);
        });
      }
    }
    return this.ipsecEngine;
  }

  private aclSourceNetworks(acl: string): string[] {
    const found = this.getAccessLists().find((a) => a.name === acl || String(a.id) === acl);
    const networks: string[] = [];
    for (const entry of found?.entries ?? []) {
      const wildcard = entry.srcWildcard.toString();
      if (entry.action !== 'permit' || wildcard === '255.255.255.255') continue;
      networks.push(`${entry.srcIP.toString()}/${wildcard.split('.').map((o) => 255 - Number(o)).join('.')}`);
    }
    return networks;
  }

  private attachEzvpn(engine: IPSecEngine): void {
    this.getBus().subscribe('track.state.changed', (event) => {
      const payload = (event as { payload?: { deviceId?: string; objectId?: number; newState?: string } }).payload;
      if (payload?.deviceId === this.id && typeof payload.objectId === 'number') {
        engine.ezvpnClient.trackChanged(payload.objectId, payload.newState === 'up');
      }
    });
    engine.ezvpnClient.attach({
      engine: () => engine,
      interfaceAddress: (iface) => {
        const port = this.ports.get(iface);
        const ip = port?.getIPAddress();
        const mask = port?.getSubnetMask();
        return ip && mask ? { address: ip.toString(), mask: mask.toString() } : null;
      },
      aclSources: (acl) => this.aclSourceNetworks(acl),
      aclPermits: (acl, packet) => this.aclEngine.evaluateACLByName(acl, packet) === 'permit',
      trackIsUp: (id) => this.trackService.get(id) === undefined || this.trackService.isUp(id),
      nowMs: () => this.getRouterScheduler().now(),
      after: (ms, fn) => this.getRouterScheduler().setTimeout(fn, ms),
      cancel: (handle) => this.getRouterScheduler().clear(handle as never),
      resolve: (host) => IPAddress.tryParse(host)?.toString() ?? this.hostsTable.resolve(host),
      createLoopback: (address, mask) => {
        const name = 'Loopback10000';
        this._createVirtualInterface(name);
        this.ports.get(name)?.configureIP(new IPAddress(address), new SubnetMask(mask), 'manual');
        return name;
      },
      removeLoopback: (name) => { this._removeVirtualInterface(name); },
      nat: {
        setInside: (iface) => this.natEngine.setInsideInterface(iface),
        setOutside: (iface) => this.natEngine.setOutsideInterface(iface),
        removeInside: (iface) => this.natEngine.removeInsideInterface(iface),
        removeOutside: (iface) => this.natEngine.removeOutsideInterface(iface),
        addRule: (aclId, iface) => this.natEngine.addDynamicRule({ aclId, type: 'overload', interfaceName: iface, overload: true }),
        removeRule: (aclId) => this.natEngine.removeDynamicRule(aclId),
      },
      log: (line) => {
        Logger.info(this.id, 'ezvpn', `${this.name}: ${line}`);
        (this as unknown as { getLoggingConfig?: () => { append: (s: string, t: string, m: string, r?: boolean, mn?: string) => void } | null })
          .getLoggingConfig?.()?.append('notifications', 'crypto', line, true, 'EZVPN');
      },
    });

    const methodsOf = (phase: 'authentication' | 'authorization', service: string, list: string): string[] | null => {
      const sec = this.securityConfig();
      if (!sec || !sec.aaaNewModel) return null;
      const entry = sec.aaaMethods.find((m) => m.phase === phase && m.service === service && m.listName === list);
      return entry ? entry.methods : null;
    };
    engine.ezvpn.attach({
      isLive: (peer) => engine.hasIkeSA(peer),
      clientPolicyFor: (peer) => engine.clientPolicyForPeer(peer),
      ingressInterface: (peer) => this._ipsecEgressInterfaceFor(peer) ?? null,
      authenticate: (list, user, password) => {
        if (methodsOf('authentication', 'login', list) === null) return 'denied';
        return this.getAaaAuthenticator().authenticate(user, password, list)
          .then((outcome) => (outcome.accepted ? 'accepted' as const : 'denied' as const), () => 'denied' as const);
      },
      authorize: (list, group) => {
        const methods = methodsOf('authorization', 'network', list);
        if (methods === null) return 'denied';
        return methods.includes('local') && engine.ezvpn.groups.has(group) ? 'accepted' : 'denied';
      },
      splitNetworks: (acl) => this.aclSourceNetworks(acl),
    });
  }

  scheduleAfter(ms: number, fn: () => void): unknown { return this.getRouterScheduler().setTimeout(fn, ms); }

  cancelScheduled(handle: unknown): void { this.getRouterScheduler().clear(handle as never); }

  /** @internal Return IPSec engine (null if not yet configured) */
  _getIPSecEngineInternal(): IPSecEngine | null { return this.ipsecEngine; }

  // ─── ACL Public API — delegated to ACLEngine ──────────────────

  getAccessLists() { return this.aclEngine.getAccessLists(); }
  /**
   * Quelle plage de numéros désigne quel type de liste. IOS par défaut ;
   * les sous-classes VRP posent la leur, les deux conventions se
   * contredisant sur 2000-2699.
   */
  _setAclNumberingPolicy(fn: AclNumbering) { this.aclEngine.setNumberingPolicy(fn); }
  _setAclSequencingPolicy(fn: AclSequencing, step: number) { this.aclEngine.setSequencingPolicy(fn, step); }
  _setAclUnmatchedDataPlaneAction(a: 'permit' | 'deny') { this.aclEngine.setUnmatchedDataPlaneAction(a); }
  _aclEnsure(id: number) { this.aclEngine.ensureAccessList(id); }
  _aclSetStep(ref: number | string, step: number) { return this.aclEngine.setStep(ref, step); }
  _aclSetDescription(ref: number | string, t: string) { return this.aclEngine.setDescription(ref, t); }
  _aclRemoveEntry(ref: number | string, seq: number) { return this.aclEngine.removeEntryBySequence(ref, seq); }
  _aclFind(ref: number | string) { return this.aclEngine.findRef(ref); }
  _aclDefaultStep() { return this.aclEngine.getDefaultStep(); }
  _aclEvaluateDataPlane(ref: number | string, pkt: IPv4Packet) { return this.aclEngine.evaluateForDataPlane(ref, pkt); }
  addAccessListEntry(...args: Parameters<ACLEngine['addAccessListEntry']>) { this.aclEngine.addAccessListEntry(...args); }
  addNamedAccessListEntry(...args: Parameters<ACLEngine['addNamedAccessListEntry']>) { this.aclEngine.addNamedAccessListEntry(...args); }
  removeAccessList(id: number) { this.aclEngine.removeAccessList(id); }
  removeNamedAccessList(name: string) { this.aclEngine.removeNamedAccessList(name); }
  setInterfaceACL(ifName: string, direction: 'in' | 'out', aclRef: number | string) { this.aclEngine.setInterfaceACL(ifName, direction, aclRef); }
  removeInterfaceACL(ifName: string, direction: 'in' | 'out') { this.aclEngine.removeInterfaceACL(ifName, direction); }
  getInterfaceACL(ifName: string, direction: 'in' | 'out') { return this.aclEngine.getInterfaceACL(ifName, direction); }
  evaluateACLByName(name: string, ipPkt: IPv4Packet, now?: Date) {
    return this.aclEngine.evaluateACLByName(name, ipPkt, now);
  }

  _getReflexiveSessions() { return this.aclEngine.getReflexiveSessions(); }

  _ensureNamedAccessList(name: string, type: 'standard' | 'extended') { this.aclEngine.ensureNamedAccessList(name, type); }
  _aclHasSequence(name: string, seq: number) { return this.aclEngine.hasSequence(name, seq); }
  _getAccessListsInternal() { return this.aclEngine.getAccessListsInternal(); }

  /** @internal Le moteur d'ACL lui-meme, pour les groupes d'objets. */
  _getACLEngineInternal() { return this.aclEngine; }
  _getInterfaceACLBindingsInternal() { return this.aclEngine.getInterfaceACLBindingsInternal(); }
  _removeNamedACLEntryBySequence(name: string, seq: number) { return this.aclEngine.removeNamedACLEntryBySequence(name, seq); }
  _resequenceNamedACL(name: string, start: number, step: number) { return this.aclEngine.resequenceNamedACL(name, start, step); }
  _findNamedACL(name: string) { return this.aclEngine.findByName(name); }
  _findNumberedACL(id: number) { return this.aclEngine.findById(id); }
  resetAclCounters(aclRef: number | string): boolean { return this.aclEngine.resetCounters(aclRef); }
  resetAllAclCounters(): void { this.aclEngine.resetAllCounters(); }

  // ─── DHCP Server Public API ────────────────────────────────────

  getDHCPServer(): DHCPServer { return this.dhcpServer; }

  // ═══════════════════════════════════════════════════════════════════
  // OSPF Engine Integration — delegated to RouterOSPFIntegration
  // ═══════════════════════════════════════════════════════════════════

  /** @internal Used by CLI shells */
  _enableOSPF(processId: number = 1): void { this.ospfIntegration.enableOSPF(processId); }

  /** @internal Used by CLI shells */
  _disableOSPF(): void { this.ospfIntegration.disableOSPF(); }

  /** @internal Used by CLI shells */
  _enableOSPFv3(processId: number = 1): void { this.ospfIntegration.enableOSPFv3(processId); }

  _disableOSPFv3(): void { this.ospfIntegration.disableOSPFv3(); }

  /** Overridden by vendor subclasses that actually own a BfdAgent. */
  getBfdAgent(): import('../bfd/BfdAgent').BfdAgent | undefined { return undefined; }

  /** Overridden by vendor subclasses that actually own a PimAgent. */
  getPimAgent(): import('../pim/PimAgent').PimAgent | undefined { return undefined; }

  /** @internal */
  _getOSPFEngineInternal() { return this.ospfIntegration.getOSPFEngine(); }

  /** @internal */
  _getOSPFv3EngineInternal() { return this.ospfIntegration.getOSPFv3Engine(); }

  isOSPFEnabled(): boolean { return this.ospfIntegration.isOSPFEnabled(); }

  /** @internal */
  _getOSPFExtraConfig() { return this.ospfIntegration.getExtraConfig(); }

  /** @internal */
  _getOSPFIntegration(): RouterOSPFIntegration { return this.ospfIntegration; }

  /** Trigger OSPF convergence. @internal */
  _ospfAutoConverge(): void { this.ospfIntegration.autoConverge(); }

  reconvergeRouting(): void {
    this._ospfAutoConverge();
    if (this.dynamicRouting?.hasActive()) this.convergeDynamicRouting();
  }

  // ─── OS Info ───────────────────────────────────────────────────

  getOSType(): string { return this.shell.getOSType(); }
}

registerDeviceFamily('Router', Router);
