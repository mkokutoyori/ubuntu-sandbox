import { registerDeviceFamily } from '../deviceFamilies';
import { AccessProxyRegistry } from './ztna/AccessProxyRegistry';
import type { ShaperStore } from './model/TrafficShaper';
import { SdwanRateMeter } from './sdwan/SdwanRateMeter';
import { PathClock } from '../../core/time/PathClock';
import { Equipment } from '../../equipment/Equipment';
import type { SshHostKey, SshKeyAlgorithm } from '../../protocols/ssh/SshHostKey';
import type { SshAlgorithmPreferences } from '../../protocols/ssh/transport/SshTransport';
import { LacpAgent } from '@/network/lacp/LacpAgent';
import type { BgpConfiguration } from './routing/DynamicRoutingTypes';
import { BfdAgent } from '@/network/bfd/BfdAgent';
import { VxlanAgent } from '@/network/vxlan/VxlanAgent';
import { ProxyAddresses } from './proxy/ProxyAddresses';
import { ExplicitWebProxy, type ExplicitProxySettings, type ProxyPolicy } from './proxy/ExplicitWebProxy';
import { SdwanDuplication, type DuplicationRule } from './sdwan/SdwanDuplication';
import { GreAgent } from '@/network/gre/GreAgent';
import { NetFlowAgent } from '@/network/netflow/NetFlowAgent';
import { IP_PROTO_GRE } from '@/network/gre/types';
import { IP_PROTO_IGMP } from '@/network/igmp/types';
import { ipv4HeaderOptionsOf, type Ipv4SendRequest } from '@/network/layers/internet/Ipv4Egress';
import { UDP_PORT_BFD_CONTROL, UDP_PORT_BFD_ECHO, UDP_PORT_BFD_MULTIHOP } from '@/network/bfd/types';
import { LldpAgent } from '@/network/lldp/LldpAgent';
import { ETHERTYPE_LLDP } from '@/network/lldp/types';
import { resolveLldp } from './l2/LldpIntent';
import type { SessionDirtyMode } from './session/SessionDirty';
import type {
  LldpIntent, LldpSetting, LldpVdomIntent, LldpVdomSetting,
} from './l2/LldpIntent';
import type { AggregateSpec } from './l2/AggregateSpec';
import { buildUdpOverIpv4, type UdpSendRequest } from '../../layers/transport/UdpEgress';
import { Port } from '../../hardware/Port';
import type { NeighborParameters } from '../host/NeighborCache';
import { interfacesBootShutdown } from '../inspection/InterfaceStatusView';
import { VlanSubInterfaceTable, type VlanSubInterface } from '../../layers/link/vlan/VlanSubInterfaces';
import { isPriorityTagged } from '../../layers/link/vlan/VlanTag';
import { selectBundleMember } from '@/network/lacp/loadBalance';
import { aggregateAlgorithmToLoadBalance } from './l2/AggregateSpec';
import {
  ETHERTYPE_ARP,
  ETHERTYPE_IPV4,
  ETHERTYPE_IPV6,
  IPv6Address,
  type NDPRouterAdvertisement,
  type IPv6Packet,
  IPAddress,
  IP_PROTO_ICMP,
  IP_PROTO_UDP,
  IP_PROTO_TCP,
  createIPv4Packet,
  ethernetFrameBytesWithoutFcs,
  MACAddress,
  type ARPPacket,
  type DeviceType,
  type EthernetFrame,
  type IPv4Packet,
  type UDPPacket,
} from '../../core/types';
import { millisecondsSinceUtcMidnight } from '@/network/core/SystemClock';
import { recordRoute, recordTimestamp, type TimestampStamp } from '../../layers/internet/Ipv4Options';
import {
  buildICMPError, mayGenerateICMPError,
  ICMP_TTL_EXPIRED_IN_TRANSIT, ICMP_UNREACH_FRAG_NEEDED, ICMP_UNREACH_PORT,
  ICMP_FRAG_REASSEMBLY_TIME_EXCEEDED,
} from '../../core/IcmpErrors';
import { fragmentIPv4, IPV4_FLAG_DF } from '../../core/Ipv4Fragmentation';
import { FragmentReassembly } from './l3/FragmentReassembly';
import { Ipv6FragmentReassembly } from './l3/Ipv6FragmentReassembly';
import {
  INGRESS_INTERFACE_DEFAULTS,
  type IngressInterfaceOptions, type IngressInterfaceOptionsReader,
} from './l3/IngressInterfaceOptions';
import { isIPv4Fragment } from '../../core/Ipv4Fragmentation';
import { SessionHelperTable, type SessionHelperEntry } from './session/SessionHelperTable';
import { IpMacBindings } from './session/IpMacBindings';
import type { CryptoRsaKey, PkiTrustpoint, PkiTrustpool } from '../router/security/CiscoSecurityConfig';
import type { CryptoEcKey, CryptoEdKey } from '../router/pki/EcKeyPairs';
import type { HttpMessage } from '../../http/semantics/types';
import { MulticastPolicies } from './session/MulticastPolicies';
import { DnsObservations } from './inspection/DnsObservations';
import { InterfacePolicies, type InterfacePolicy } from './inspection/InterfacePolicies';
import { PacketSniffers, type SnifferProfile } from './inspection/PacketSniffers';
import { SystemLoad, type InspectionPosture, type MemoryWorkload } from './health/SystemLoad';
import { buildAutomation, type FirewallAutomation } from './automation/AutomationWiring';
import type { AutomationEngine } from './automation/AutomationEngine';
import { NO_EMAIL_SERVER, type EmailServerSettings } from './mgmt/EmailService';
import type { BanCause, BannedSources } from './policy/BannedSources';
import { conserveLogDraft } from './health/ConserveEvent';
import { vdomFootprint, cacheFootprint } from './health/MemoryFootprint';
import { StreamAssembler, oversizeLimitBytes } from './inspection/StreamAssembler';
import { BridgeFdb } from './l2/BridgeFdb';
import { RevisionStore } from './config/RevisionStore';
import { LdbMonitorTable } from './health/LdbMonitor';
import { LinkMonitorTable, type LinkMonitorStatus } from './health/LinkMonitor';
import { linkMonitorLogDraft } from './health/LinkMonitorEvent';
import { dialTcp, parseDialAddress } from '../../tcp/dial';
import { isDialFailure, TCP_BASE_HEADER_BYTES, type TcpSegment } from '../../tcp/types';
import { closingDataSegment, keepAliveSegmentAt, resetSegmentAt, resetSegmentFor, segmentPayloadSize } from '../../tcp/TcpStack';
import { PortNumber } from '../../core/ports/PortNumber';
import {
  RealServerPool, type LdbMethod, type RealServer,
} from './nat/RealServerPool';
import { TimeZone } from '../../core/time/TimeZone';
import { localMsAt, offsetMinutesAt, utcMsForLocal } from '../../core/time/TimeZoneRegistry';
import { decryptFromTunnel, sealedLegs, type SealedLeg, type TunnelArrival } from './vpn/IpsecDataPlane';
import {
  cryptoMapHostPorts, peerProtecting, reverseRouteRecords, sealByCryptoMap, seenFromPeer, REVERSE_ROUTE_SOURCE, type CryptoMapPolicy,
} from './vpn/CryptoMapDataPlane';
import { ikeDatagram, ipsecHostFacts } from './vpn/FirewallIpsecHost';
import { InterfaceTable, type InterfaceConfig } from './l3/InterfaceTable';
import { RouteTable, type DeclaredStaticRoute, type VrfLeak } from './l3/RouteTable';
import {
  ProxyArpTable, proxyOwnerKey, publishPoolProxyArp, type ProxyArpEntry,
} from './l3/ProxyArpTable';
import { ArpService } from './l3/ArpService';
import { IpConflictDetection } from './l3/IpConflictDetection';
import { ZoneTable } from './model/ZoneTable';
import { ObjectStore } from './model/ObjectStore';
import { PolicyStore } from './model/PolicyStore';
import { SessionTable } from './session/SessionTable';
import { NatPolicyStore } from './nat/NatPolicyStore';
import { FirewallNatEngine, type FirewallNatEngineDeps, clearVdomTranslations } from './nat/FirewallNatEngine';
import { IpPoolAllocator, type IpPool } from './nat/IpPool';
import { PolicyRouteTable } from './l3/PolicyRouteTable';
import type { SessionTtlTable } from './session/SessionTtlTable';
import { FirewallPipeline, PipelineStageRegistry } from './pipeline/FirewallPipeline';
import { PipelineCache } from './pipeline/PipelineCache';
import { bgpDownCause, bgpNeighborDraft } from './logging/BgpNeighborEvent';
import { ospf6NeighborDraft } from './logging/OspfNeighborEvent';
import { makePacketContext, type PacketContext } from './pipeline/PacketContext';
import { blockedDnsReply } from './inspection/DnsBlockReply';
import type { UtmVerdict } from './inspection/ContentInspector';
import { ProxiedSessions } from './session/ProxiedSessions';
import { answersProxiedConnection, upstreamLegOf, type UpstreamLeg } from './inspection/TcpInterceptor';
import { withHostHeader, safeSearchRewrite, translatedRequest } from './inspection/ContentInspector';
import { createCoreStages, type BridgeDecision, type FirewallServices, firstBlocking, inspectedFlowOf, sessionTimeoutFor, tcpTimeoutsFor } from './pipeline/stages/coreStages';
import type { MssBounds } from './pipeline/stages/coreStages';
import { buildSimulatedPacket } from './pipeline/SimulatedPacket';
import {
  UnknownSimulationInterfaceError,
  summariseSimulation,
  type SimulationRequest,
  type SimulationResult,
} from './pipeline/Simulation';
import {
  GENERIC_PROFILE, type DeploymentMode, type FirewallProfile, type FirewallPortSpec,
  type SessionTimeoutProfile,
} from './FirewallProfile';
import { ROOT_VDOM, VdomRegistry, type VdomContext } from './vdom/VdomRegistry';
import { VdomLinkTable } from './vdom/VdomLinkTable';
import { clusterVirtualMac } from './ha/clusterVirtualMac';
import { decrementForForwarding, ipv4HeaderProblem } from '../../layers/internet/InternetLayer';
import { GeoIpOverrides, type GeoIpOverride } from './model/GeoIpOverrides';
import {
  SwitchGroupTable, spanCopies,
  type SwitchGroup, type SwitchGroupPatch,
} from './l3/SwitchGroupTable';
import { logFactsOf } from './logging/logFacts';
import { emitFirewallEvent, emitNumberedMessage, logPipelineOutcome, type FirewallEventSink } from './logging/emitFirewallEvent';
import {
  arpFrame, buildEgressFrame, egressDepsOf, udpDatagram,
  type BridgedFrame, type EgressDeps,
} from './l3/FirewallEgress';
import { deliverLocally } from './l3/LocalDelivery';
import { ControlPlaneUdpEndpoint } from '../udp/ControlPlaneUdpEndpoint';
import { dhcpServerId, type FirewallDhcp } from './l3/FirewallDhcp';
import { DeviceInventory, observationOf, type DetectedDevice } from './identity/DeviceInventory';
import type { TcpConnectOptions, TcpSocket, TcpStack } from '../../tcp/TcpStack';
import type { TcpInfo } from '../../tcp/TcpInfo';
import { buildFirewallAgents } from './FirewallAgents';
import { isBgpSegment } from './routing/FirewallBgp';
import { AccessMatrix, SUPER_ADMIN } from './authz/AccessMatrix';
import { AuthPortal, type RemoteAuthOutcome } from './auth/AuthPortal';
import type { FirewallPortals, PortalPorts } from './auth/FirewallPortals';
import {
  remoteAuthenticate, type AdminAccountDraft, type ApiPrincipal, type ApiUserDraft, type RadiusRound,
} from './identity/AdminAccounts';
import { authenticateOverLdap, type LdapAuthenticationResult, type LdapServerProfile } from './identity/LdapAuthentication';
import type { PasswordHistory } from './identity/PasswordHistory';
import { FirewallIpv6, probeOf } from './l3/FirewallIpv6';
import { FirewallNat66, type Nat66Rules } from './nat/FirewallNat66';
import type { PolicyDecision } from './policy/PolicyEvaluator';
import type { Dhcpv6RelayBindings, Dhcpv6RelayDestination } from '@/network/dhcpv6/Dhcpv6RelayBindings';
import { FirewallDhcp6, type Dhcp6Scope } from './l3/FirewallDhcp6';
import type { PolicyGateways, PolicyProbe } from './policy/PolicyProbe';
import { FirewallPing6 } from './diag/FirewallPing6';
import type { TimerHandle } from '@/events/Scheduler';
import type { IEventBus } from '@/events/EventBus';
import type { BgpNeighborStateChangedPayload } from '../../bgp/events';
import type { OspfNeighborStateChangedPayload } from '../../ospf/events';
import { isBgpFsmState } from '../../snmp/Bgp4MibNotifications';
import type { IPv6RouteEntry, Ipv6ClientTunnel, Ipv6Counters } from '../router/IPv6DataPlane';
import type { RadiusClientAgent, RadiusRoundOutcome } from '../../radius/RadiusClientAgent';
import { FORTINET_GROUP_NAME, FORTINET_VENDOR_ID, textVsaValues } from '../../radius/dictionary';
import type { RadiusAccountingClient } from '../../radius/RadiusAccountingClient';
import type { TacacsClientAgent } from '../../tacacs/TacacsClientAgent';
import type { IdentityTable } from './identity/IdentityTable';
import type { RemoteServer, UserDirectory } from './identity/UserDirectory';
import { ceilingOf, type VdomResource, type VdomResourceLimits } from './vdom/VdomLimits';
import type { GatewaySecurityAssociation, IpsecTunnelTable, Phase1Tunnel, Phase2Tunnel } from './vpn/IpsecTunnelTable';
import type { CertificateStore } from './vpn/CertificateStore';
import type { PkiPeerStore } from './vpn/PkiPeers';
import type { X509Certificate } from '../../pki/X509Certificate';
import type { CrlPolicyDeps, CrlPolicyStore, CrlVerdict } from './vpn/CrlPolicy';
import type { OcspPolicyStore } from './vpn/OcspPolicy';
import type { IpsecConcentratorStore } from './vpn/IpsecConcentratorStore';
import type { FirewallRouting } from './routing/FirewallRouting';
import { buildL3Services, type L3Services } from './l3/L3ServiceWiring';
import { classifyIpv4, ingressHostOf, type Ipv4IngressHost } from './l3/Ipv4Ingress';
import type { FirewallNtp } from './mgmt/FirewallNtp';
import {
  FirewallSnmp, type DhcpTrapType, type FirewallSnmpIdentity, type FirewallTrapFact,
} from './mgmt/FirewallSnmp';
import { buildManagementServices } from './mgmt/ManagementWiring';
import type {
  AdminHttpApp, AdminHttpServer, AdminServerCertificate, AdminServerCertificateMaterial,
} from './mgmt/AdminHttpServer';
import {
  DEFAULT_MANAGEMENT_DIALECT, type AdminAccessKind, type AdminLoginFacts, type ManagementCli, type ManagementDialect,
} from './mgmt/FirewallCliServer';
import { ManagementPlane, type ManagementSource, type PasswordExpiryPolicy } from './mgmt/ManagementPlane';
import { MANAGEMENT_SERVICES, type ManagementPorts } from './mgmt/ManagementAccess';
import type { CaptivePortalRedirect } from './auth/CaptivePortalRedirect';
import { SslDeepInspection } from './inspection/SslDeepInspection';
import { getPacketDstPort } from '@/network/nat/rewrite';
import { HandshakeProxy } from './inspection/HandshakeProxy';
import { DeadConnectionDetection, type DeadDetection, type DeadDetectionEvent } from './session/DeadConnectionDetection';
import type { FlowTreatmentReader } from './session/FlowTreatment';
import { ClearHttpProxy } from './inspection/ClearHttpProxy';
import { FACTORY_DEVICE_CERT } from './vpn/FactoryCertificates';
import { WebFilterOverrides, type WebFilterOverrideSettings } from './inspection/WebFilterOverrides';
import { renderReplacementPage, replacementPageFor } from './inspection/ReplacementMessages';
import { SslOffload, type SslOffloadMode } from './inspection/SslOffload';
import { ModeCfgPool } from './vpn/ModeCfgPool';
import type { CryptoMapEntry, IkeConfigReply, IkeConfigRequest } from '../../ipsec/IPSecTypes';
import type { NtpAgent } from '../../ntp/NtpAgent';
import { FirewallPing, hostAddressOf, isPingRefusal, type EchoSettings, type FirewallPingEgress } from './diag/FirewallPing';
import type { TracedRoute } from './diag/FirewallTraceroute';
import { inSameSubnet, ipv4MulticastToMac, isMulticastIpv4, isValidIPv4, isValidIPv6, uint32ToIp } from '../../core/ip';
import { Logger } from '../../core/Logger';
import { ipv6FromBigInt } from '@/network/core/Ipv6Arithmetic';
import type { Nat64VipDefinition } from '@/network/nat/nat64/Nat64Vip';
import { prefixLengthSpanning, subnetSpanning } from '@/network/core/SubnetRange';
import { FirewallNat64, nat64RouteId, nat64RuleId } from './nat/FirewallNat64';
import { FirewallNat46, nat46PoolRouteId, nat46VipRouteId, type Nat46Pool } from './nat/FirewallNat46';
import { closeCrossFamily, isNafInterface, nafInterface } from './nat/CrossFamilySession';
import type { Nat64NexthopMtu } from '@/network/nat/nat64/PacketTranslation';
import type { Nat46VipDefinition } from '@/network/nat/nat46/Nat46Vip';
import { PingOptions } from './diag/PingOptions';
import { AdminSessionTable, type AdminTransport } from './mgmt/AdminSessionTable';
import { FortiGuardDatabases } from './mgmt/FortiGuardDatabases';
import { FirewallTraceroute6 } from './diag/FirewallTraceroute6';
import { ConsoleSettings } from './mgmt/ConsoleSettings';
import { LoginBanners } from './mgmt/LoginBanners';
import { FirewallObservables } from './diag/FirewallObservables';
import type { HostObservables } from '../host/observables';
import {
  beginSniffer, type SnifferRun, type SnifferSelection,
} from './diag/FirewallSniffer';
import { buildEchoRequest } from '../../icmp/IcmpEcho';
import { FirewallTraceroute } from './diag/FirewallTraceroute';
import {
  DNS_PORT, FirewallDnsClient, } from './l3/FirewallDnsClient';
import { FirewallDdns } from './l3/FirewallDdns';
import { DhcpDebug } from './l3/DhcpDebug';
import { VpnEventLog, type VpnEventOwner } from './vpn/VpnEventLog';
import { ikeDebugLine } from './vpn/IkeDebugLines';
import { FirewallDnsServer, type FirewallDns64Settings } from './l3/FirewallDnsServer';
import { transferTransportOf } from '../../dns/transfer/ZoneTransferClient';
import type { SdwanService } from './sdwan/SdwanService';
import { ETHERTYPE_FGCP, type HaAgent, type HaTransition } from './ha/HaAgent';
import { serialNumberOf, type FirewallHa } from './ha/FirewallHa';
import { HA_DEFAULTS, type HaConfiguration } from './ha/HaTypes';
import type {
  SdwanConfiguration, SdwanHealthTransition, SdwanTable,
} from './sdwan/SdwanTable';
import type { SslVpnPortal, SslVpnPortalProfile, SslVpnSettings } from './vpn/SslVpnPortal';
import { SSL_VPN_TUNNEL_MTU, isSslVpnInterface, sslVpnInterface } from './vpn/SslVpnInterface';
import type { SslVpnTunnelHost } from './vpn/SslVpnTunnels';
import type { IPSecEngine } from '../../ipsec/IPSecEngine';
import { ikePayloadLength } from '../../ipsec/exchange/IkeWire';
import { bringUpTunnel, cryptoEntriesFor, programIpsecEngine, selectorsOf } from './vpn/IpsecProgramming';
import { RouterHostsTable } from '../router/dns/RouterHostsTable';
import type { VdomServices } from './pipeline/stages/coreStages';
import { ScheduleStore, type ScheduleObject } from './model/ScheduleObject';
import { FirewallLogStore, type FirewallLogRecord } from './logging/FirewallLogStore';
import { PolicyCaptureStore } from './diag/PolicyCaptureStore';
import type { LocalTrafficKind, LogSettings } from './logging/LogSettings';
import { flowKeyFromPacket, type FlowKey } from './session/FlowKey';
import { classifyIpv4Destination } from '../../layers/internet/InternetLayer';
import { LogDisk } from './logging/LogDisk';
import { SavedConfiguration } from './config/ConfigSaveMode';
import { PacketCapture } from './diag/PacketCapture';
import { TraceRing, TRACE_HISTORY } from './diag/TraceRing';
import type { UtmProfileStore } from './inspection/UtmProfiles';
import type { FirewallSession, SessionCloseReason } from './session/SessionTable';
import type { FlowDirection } from './session/TcpStateMachine';
import { isDenyAction, type SecurityRule } from './model/SecurityRule';
import {
  localInTrafficOfIpv4, localInVerdict,
  type LocalInTraffic, type LocalInVerdict,
} from './policy/LocalInPolicy';
import { anomalyDefaultThresholds, anomalyIndex } from './dos/AnomalyCatalog';
import type { DosPolicyStore } from './dos/DosPolicyStore';
import { DOS_DETECTION_WINDOW_MS, type AnomalyAction, type DosFinding } from './dos/DosSensor';
import { dosFinding, dosTrafficOfIpv4, type DosTraffic } from './dos/DosGate';
import { LoggingConfig, type Severity } from '../inspection/config/LoggingConfig';
import { localOriginatedSessions } from './session/LocalOriginatedSessions';
import { SyslogAgent, type SyslogStream, type SyslogStreamOptions } from '../../syslog/SyslogAgent';
import { DeferredLogRelay } from './logging/DeferredLogRelay';
import { SyslogCollectorTable } from './logging/SyslogCollectors';
import { projectLoggingOntoSyslogAgent } from '../../syslog/loggingProjection';
import { LogRoller } from './logging/LogRoller';
import {
  type FirewallLogEvent,
  type FirewallLogFacts,
} from './logging/SyslogCatalog';

export interface FirewallOptions {
  profile?: FirewallProfile;
  now?: () => number;
}

export interface LocalTrafficFacts {
  readonly kind: LocalTrafficKind;
  readonly iface: string;
  readonly vdom: string;
  readonly flow: FlowKey;
}

export interface TrafficLogger {
  onSessionOpened(session: FirewallSession, rule?: SecurityRule): void;
  onSessionClosed(session: FirewallSession, reason: SessionCloseReason): void;
  onDenied(context: PacketContext): void;
  onTransitDenied6?(probe: PolicyProbe, rule: SecurityRule): void;
  onDosAnomaly?(finding: DosFinding, iface: string, traffic: DosTraffic): void;
  onLocalTraffic?(facts: LocalTrafficFacts): void;
  onInspected?(context: PacketContext, verdict: UtmVerdict): void;
  onDeadDetection?(session: FirewallSession, event: DeadDetectionEvent): void;
}

const REPLACED_VERDICTS: ReadonlySet<UtmVerdict['kind']> = new Set([
  'virus', 'url-blocked', 'category-blocked', 'file-type-blocked',
]);

const QUARANTINE_CAUSES: Readonly<Partial<Record<UtmVerdict['kind'], BanCause>>> = Object.freeze({
  virus: 'AV', 'ips-blocked': 'IPS', 'application-blocked': 'APP',
});

function clientOf(context: PacketContext): string | undefined {
  if (context.session !== undefined) return context.session.c2s.sourceIP;
  return context.originalPacket.type === 'ipv4' ? context.originalPacket.sourceIP.toString() : undefined;
}

const ETHERNET_OVERHEAD_BYTES = 18;

function frameBytes(frame: EthernetFrame): number {
  const payload = frame.payload as { totalLength?: number } | undefined;
  return ETHERNET_OVERHEAD_BYTES + (payload?.totalLength ?? 46);
}

const ICMP_ERROR_TTL = 64;
const ROUTING_VRFS: readonly number[] = Object.freeze([0]);
const UNSPECIFIED_IPV4 = '0.0.0.0';
const UNSPECIFIED_IPV6 = '::';
const DEFAULT_INTERFACE_MTU = 1500;

export type RebootReason = 'power cycle' | 'warm reboot';

interface LocalTrafficOrigin {
  readonly iface?: string;
  readonly source?: string;
}

const GENERIC_SESSION_HELPERS: readonly SessionHelperEntry[] = Object.freeze([
  { id: 1, name: 'ftp', protocol: 6, port: 21 },
]);

export interface ReplayRejection {
  readonly line: string;
  readonly reply: string;
}

const REPLAY_REFUSAL = /Command fail|Unknown action|parse error|^% ?Invalid|Invalid input|unknown command/im;

const LINK_FAILED_SIGNAL_MS = 1000;

const SINGLE_VDOM_LEGACY_BLOCKS: readonly string[] = ['config vdom', 'config system vdom-property'];

const KBPS_PER_MBPS = 1000;
const MAX_SDWAN_CATCH_UP_ROUNDS = 12;

const NAF_ROUTE_PRIORITY = 1024;
const ZERO_MAC = new MACAddress([0, 0, 0, 0, 0, 0]);

const UNLIMITED_LOGIN_SECONDS = 2 ** 31;

export interface FirewallFile { readonly name: string; readonly content?: string; readonly modifiedMs: number; readonly directory?: boolean }

export interface FirewallCertificateStore {
  readonly pkiTrustpoints: ReadonlyMap<string, PkiTrustpoint>;
  cryptoKeys: CryptoRsaKey[];
  ecKeys: CryptoEcKey[];
  edKeys?: CryptoEdKey[];
  readonly trustpool?: PkiTrustpool;
  ensurePkiTrustpoint(name: string): PkiTrustpoint;
  restored(): void;
}

export interface ClientTunnel { readonly mtu: number; readonly transmit: (packet: IPv4Packet) => void }

export class Firewall extends Equipment {
  private readonly packetSizes = new Map<number, number>();
  private readonly logDisk = new LogDisk();
  private readonly logRoller = new LogRoller({
    store: () => this.getLogStore(), disk: () => this.getLogDisk(),
    now: () => this.now(), scheduler: () => this.getScheduler(),
  });
  private readonly savedConfig = new SavedConfiguration();
  consoleLineCount(): number { return 1; }

  applyDeviceName(name: string): void {
    this.setName(name);
    this.setHostname(name);
  }

  private readonly interfaces = new InterfaceTable((name) => this.getPort(name));
  private readonly vdoms: VdomRegistry;
  private readonly switchGroups = new SwitchGroupTable();
  private readonly geoIp = new GeoIpOverrides();
  private readonly vdomLinks: VdomLinkTable;
  private readonly bridges = new Map<string, BridgeFdb>();
  private readonly fragments = new FragmentReassembly();
  private readonly fragments6 = new Ipv6FragmentReassembly(() => this.getScheduler());
  private readonly sessionTimers: { -readonly [K in keyof SessionTimeoutProfile]: SessionTimeoutProfile[K] };
  private readonly sessionHelpers: SessionHelperTable;
  private readonly ipMacBindings = new IpMacBindings();
  private readonly multicastPolicies = new MulticastPolicies();
  private readonly interfacePolicies = new InterfacePolicies();
  private readonly dnsObservations = new DnsObservations();
  private readonly ipTranslations = new Map<string, { id: string; start: number; end: number; mapStart: number }>();
  private readonly sniffers = new PacketSniffers();
  private ingressOptions: IngressInterfaceOptionsReader =
    () => INGRESS_INTERFACE_DEFAULTS;

  private readonly ipv6 = new FirewallIpv6({
    id: this.id,
    name: this.name,
    ports: () => this.portMap(),
    sendFrame: (iface, frame) => { this.sendFrame(iface, frame); },
    bus: () => this.getBus(),
    scheduler: () => this.getScheduler(),
    managementAllows: (iface, service) => this.ipv6.allowsAccess(iface, service),
    onEchoReply: (payload) => {
      this.ping6.observeReply(payload);
      this.traceroute6.observeReply(payload.fromIp);
    },
    onEchoFailed: (payload) => {
      if (payload.reason === 'ttl-exceeded') this.traceroute6.observeHopExpiry(payload.fromIp);
    },
    clientTunnel: (packet) => this.clientTunnelTowards6(packet),
    transitDecision: (probe, packet) => this.transitDecision6(probe, packet),
    forwardsTransit: () => this.forwardsTransit(),
    routesInterface: (iface) => this.routesInterface(iface),
    egressBehind: (iface, packet) => this.egressBehind6(iface, packet),
    addressHolderOf: (iface) => this.interfaces.addressHolderOf(iface),
    neighborParameters: (iface) => this.neighborParameters(iface),
    testsAddress: (iface, address) => this.testsAddress6(iface, address),
    onAddressContested: (iface, address, holder) => { this.addressContested6(iface, address, holder); },
    acceptsWithoutSyn: (iface) => this.vdoms.contextOfInterface(iface).settings.tcpSessionWithoutSyn,
    idleTimeout: (iface, flow, rule) => sessionTimeoutFor(
      { sessionTimeouts: this.sessionTimers }, this.vdoms.contextOfInterface(iface).sessionTtl, flow, rule),
    tcpTimeouts: (iface) => tcpTimeoutsFor(this.sessionTimers, this.vdoms.contextOfInterface(iface).sessionTtl),
    onSessionOpened: (session, rule) => { this.trafficLogger?.onSessionOpened(session, rule); },
    onTransitDenied: (probe, decision) => { this.trafficLogger?.onTransitDenied6?.(probe, decision.rule); },
    observeForwarded: (packet) => { this.dnsObservations.observe(packet, this.services.now()); },
    localInVerdict: (iface, traffic) => this.localInVerdict6(iface, traffic),
    dosVerdict: (iface, traffic) => this.dosVerdict6(iface, traffic),
    sessions: (iface) => this.vdoms.contextOfInterface(iface).sessions,
    dhcpv6Server: () => this.dhcp6.getServer(),
    dhcpv6PoolFor: (iface) => this.dhcp6.poolOfInterface(iface),
    deliverUdp: (iface, packet, udp) => this.bfdClaims(iface, packet.sourceIP.withScopeId(null).toString(), udp, packet.hopLimit) || this.claimsDhcpv6(iface, packet, udp) || this.claimsSnmp6(iface, packet) || this.dnsServer.handleUdp(iface, packet, udp),
    dhcpv6RelayTo: (iface) => this.dhcpv6RelayTo(iface),
    dhcpv6RelayBindings: () => this.dhcpv6RelayBindings(),
    deliverTcp: (iface, packet) => { if (answersProxiedConnection(this.tcp, packet) || (isBgpSegment(packet) && this.runsRoutingDaemons())) this.tcp.handleIp6(iface, packet.sourceIP, packet); },
    deliverOspfv3: (iface, packet) => { if (this.runsRoutingDaemons()) this.l3.routingForInterface(iface).receiveOspf6(iface, packet); },
    nat64Forward: (ingress, packet) => this.forwardAcrossFamilies(ingress, packet),
    nat66Ingress: (packet, ingress) => this.nat66.ingress(packet, ingress),
    onRouterAdvertisement: (iface, router, advertisement) => this.routerAdvertised(iface, router, advertisement),
    proxiesNeighbor: (iface, target) => this.nat66.answersFor(iface, target),
    nat66Egress: (probe, packet) => this.nat66.egress(probe, packet),
  });

  private readonly nat66 = new FirewallNat66({
    rules: () => this.nat66Rules(),
    decide: (probe) => this.policyDecision(probe),
    centralNat: (probe) => this.vdoms.contextOfInterface(probe.ingressInterface || probe.egressInterface).settings.centralNat === true,
    matchesAddress: (names, address) => names.includes('all6') || names.includes('all') || this.getObjectStore().matchesAnyAddress(names, address),
    interfaceAddress: (iface) => this.portMap().get(iface)?.getGlobalIPv6() ?? undefined,
  });

  private readonly nexthopMtu: Nat64NexthopMtu = {
    ipv4: (destination) => {
      const iface = this.routedEgress(destination.toString(), this.activeVdom)?.iface;
      return iface === undefined ? undefined : this.getPort(iface)?.getMTU();
    },
    ipv6: (destination) => {
      const iface = this.ipv6.dataPlane().lookupRoute(destination)?.iface;
      return iface === undefined ? undefined : this.getPort(iface)?.getIPv6MTU();
    },
  };

  private readonly nat46 = new FirewallNat46({
    nexthopMtu: this.nexthopMtu,
    vdomOf: (iface) => this.vdoms.vdomOfInterface(iface),
    sessions: (vdom) => this.getVdom(vdom).sessions,
    reassemble: (ingress, packet) => this.fragments6.accept(ingress, packet),
    sharesPoolAddresses: () => this.nat66Rules() !== undefined,
    routedToNaf4: (vdom, address) => isNafInterface(this.getVdom(vdom).routes.resolveNextHop(address)?.iface ?? ''),
    routedToNaf6: (address) => isNafInterface(this.ipv6.dataPlane().lookupRoute(address)?.iface ?? ''),
    egress6: (address) => this.ipv6.dataPlane().lookupRoute(address)?.iface,
    injectIpv6: (packet) => { this.ipv6.dataPlane().forwardTranslated(packet); },
    receiveIpv4: (iface, packet) => { this.handleIpv4Frame(iface, packet); },
    refuseOversized: (ingress, packet, mtu) => { this.sendFragmentationNeeded(ingress, packet, mtu); },
    observe: (iface, direction, packet) => { this.captureOnVirtualInterface(iface, direction, packet); },
    log: (line) => { Logger.info(this.id, 'nat46:drop', `${this.name}: ${line}`); },
  });

  private readonly nat64 = new FirewallNat64({
    nexthopMtu: this.nexthopMtu,
    vdomOf: (iface) => this.vdoms.vdomOfInterface(iface),
    vdoms: () => this.vdoms.names(),
    allocator: (vdom) => this.getVdom(vdom).pools,
    sessions: (vdom) => this.getVdom(vdom).sessions,
    reassemble: (ingress, packet) => this.fragments6.accept(ingress, packet),
    admit: (ingress, packet, leg) => this.ipv6.admitTranslated(ingress, packet, leg),
    sharesPoolAddresses: () => this.nat66Rules() !== undefined,
    servedByNaf: (destination, ingress) => this.nat66Rules()?.crosses64(ingress, destination) ?? isNafInterface(this.ipv6.dataPlane().lookupRoute(destination)?.iface ?? ''),
    poolsFor: (vdom, ingress, packet, rule) => this.nat66Rules()?.pools64(ingress, packet) ?? (this.getVdom(vdom).settings.centralNat === true
      ? this.nat66.crossFamilyPoolsFor('nat64', probeOf('', packet, ingress)) : rule.natPools ?? []),
    routeOf: (vdom, target) => this.routedEgress(target, vdom),
    forward: (iface, packet, nextHop) => { this.forward(iface, packet, nextHop); },
    injectIpv6: (packet) => { this.ipv6.dataPlane().forwardTranslated(packet); },
    observe: (iface, direction, packet) => { this.captureOnVirtualInterface(iface, direction, packet); },
    now: () => this.getSystemClockMs(),
    log: (line) => { Logger.info(this.id, 'nat64:drop', `${this.name}: ${line}`); },
  });

  private readonly dhcp6 = new FirewallDhcp6({
    systemDnsServers: () => {
      const settings = this.dnsClient.getSettings();
      return [settings.primary, settings.secondary].filter(server => server.length > 0);
    },
    now: () => this.getSystemClockMs(),
  });

  getDhcp6(): FirewallDhcp6 { return this.dhcp6; }

  private readonly traceroute6 = new FirewallTraceroute6(
    () => this.ipv6.dataPlane(), (name) => this.resolveHostName6(name));

  runTraceroute6(target: string): string { return this.traceroute6.run(target); }

  private readonly ping6 = new FirewallPing6(
    () => this.ipv6.dataPlane(), (name) => this.resolveHostName6(name), () => this.ping6Options);

  private readonly ipv6Routes = new Map<string, IPv6RouteEntry>();
  private readonly revisions: RevisionStore;
  private revisionOnLogout = false;
  private configSnapshot?: () => string;
  private readonly proxyArp = new ProxyArpTable();
  private readonly adminSessions = new AdminSessionTable();
  private rebootReason: RebootReason = 'power cycle';
  private readonly fortiguard = new FortiGuardDatabases({ now: () => this.now() });
  private readonly arp: ArpService;
  private readonly ipConflicts: IpConflictDetection;
  private readonly devices: DeviceInventory;
  private readonly registry = new PipelineStageRegistry();
  private readonly pipelines: PipelineCache;
  private readonly services: FirewallServices;
  protected readonly profile: FirewallProfile;
  private readonly logging = this.createLogging();
  private readonly syslog: SyslogAgent;
  private readonly syslogCollectors: SyslogCollectorTable;
  private readonly boundPolicyInterfaces = new Set<string>();
  private readonly capture = new PacketCapture();
  private readonly access = new AccessMatrix();
  protected readonly tcp: TcpStack;
  private readonly portal: AuthPortal;
  private readonly sslVpn: SslVpnPortal;
  private readonly portals: FirewallPortals;
  private readonly sdwan: SdwanService;
  private readonly sdwanRoutes = new Map<string, DeclaredStaticRoute>();
  private readonly dhcp: FirewallDhcp;
  private readonly l3: L3Services;
  private readonly ntp: FirewallNtp;
  private readonly captivePortal: CaptivePortalRedirect;
  private authPortalSecureHttp = false;
  private readonly modeCfg = new ModeCfgPool(() => this.now());
  private readonly proxiedSessions = new ProxiedSessions();
  private readonly deepInspection = new SslDeepInspection({
    tcp: () => this.tcp,
    localCertificate: (name) => this.getCertificateStore().local(name),
    trustAnchors: () => this.getCertificateStore().trustAnchors(),
    matchesAddress: (name, candidate) =>
      this.getObjectStore().matchesAddress(name, candidate),
    now: () => this.services.now(),
    claimPort: (port) => { this.adminServer?.yieldPort(port); },
    releasePort: (port) => { this.adminServer?.reclaimPort(port); },
    onUnclaimed: (socket) => { this.serveUninterceptedConnection(socket); },
  });
  private readonly clearHttpProxy = new ClearHttpProxy({
    tcp: () => this.tcp,
    claimPort: (port) => { this.adminServer?.yieldPort(port); },
    releasePort: (port) => { this.adminServer?.reclaimPort(port); },
    onUnclaimed: (socket) => { this.serveUninterceptedConnection(socket); },
  });
  private readonly handshakeProxy = new HandshakeProxy({
    tcp: () => this.tcp,
    claimPort: (port) => { this.adminServer?.yieldPort(port); },
    releasePort: (port) => { this.adminServer?.reclaimPort(port); },
    onUnclaimed: (socket) => { this.serveUninterceptedConnection(socket); },
  });
  private readonly webFilterOverrides = new WebFilterOverrides({
    tcp: () => this.tcp,
    now: () => this.services.now(),
    certificate: () => this.getCertificateStore().local(FACTORY_DEVICE_CERT),
    authenticate: (address, credentials) => this.portal.authenticate(address, credentials),
  });
  private readonly sslOffload = new SslOffload({
    tcp: () => this.tcp,
    localCertificate: (name) => this.getCertificateStore().local(name),
    trustAnchors: () => this.getCertificateStore().trustAnchors(),
    claimPort: (port) => { this.adminServer?.yieldPort(port); },
    releasePort: (port) => { this.adminServer?.reclaimPort(port); },
    onUnclaimed: (socket) => { this.serveUninterceptedConnection(socket); },
  });
  private readonly sslOffloadVips = new Map<string, {
    name: string; mode: SslOffloadMode; certificate: string; port: number; clientCertificate?: { emptyAction: 'accept' | 'block' };
  }>();
  private adminServer: AdminHttpServer | null = null;
  private readonly management: ManagementPlane;
  private readonly load: SystemLoad;
  private readonly streams = new StreamAssembler();
  private readonly serverPools = new Map<string, RealServerPool>();
  private readonly poolMonitors = new Map<string, string[]>();
  private readonly ldbMonitors = new LdbMonitorTable({
    ping: async (address) => this.answersEcho(address),
    tcp: async (address, port) => {
      const destination = parseDialAddress(address);
      if (!destination || !PortNumber.isValid(port)) return false;
      const outcome = await dialTcp(this.tcp, destination, PortNumber.of(port));
      if (isDialFailure(outcome)) return false;
      outcome.close();
      return true;
    },
  });
  private readonly linkMonitors = new LinkMonitorTable({
    now: () => this.now(),
    scheduler: () => this.getScheduler(),
    send: (iface, packet, gateway) => { this.forward(iface, packet, gateway); },
    localIp: (iface) => this.interfaces.get(iface)?.ip,
    gatewayTowards: (address, iface) => this.gatewayTowards(address, iface),
    resolve: (server) => (isValidIPv4(server) ? server : this.resolveHostName(server) ?? undefined),
    onChange: (status) => { this.onLinkMonitorChange(status); },
    probes: () => this.isPoweredOn && this.runsRoutingDaemons(),
  });
  private readonly declaredStaticRoutes = new Map<string, DeclaredStaticRoute>();

  private readonly haService: FirewallHa;
  private readonly ipsec: IPSecEngine;
  private readonly hostsTable = new RouterHostsTable();
  protected readonly radius: RadiusClientAgent;
  protected readonly radiusAccounting: RadiusAccountingClient;
  protected readonly tacacs: TacacsClientAgent;
  private readonly traces = new TraceRing();
  private sessionObserver?: (session: FirewallSession, reason: SessionCloseReason) => void;
  private trafficLogger?: TrafficLogger;
  private sameSecurityInter = false;
  private sameSecurityIntra = false;
  private multiVdom = false;
  private activeVdom = ROOT_VDOM;
  private readonly fqdnVips = new Map<string, () => void>();

  static chassisPorts(profile: FirewallProfile): readonly FirewallPortSpec[] {
    if (profile.ports !== undefined) return profile.ports;
    const first = profile.portFirstIndex;
    return Array.from({ length: profile.portCount }, (_unused, offset) => ({
      name: `${profile.portPrefix}${first + offset}`,
      role: 'undefined' as const,
    }));
  }

  constructor(
    deviceType: DeviceType, name: string, x = 0, y = 0, options: FirewallOptions = {},
  ) {
    super(deviceType, name, x, y, options.now);

    this.attachReassemblyTimeout();

    const profile = options.profile ?? GENERIC_PROFILE;
    this.profile = profile;
    this.pipelines = new PipelineCache(this.id, profile, this.registry);

    for (const declare of Firewall.chassisPorts(profile)) {
      const port = new Port(declare.name, 'ethernet', undefined, { adminDown: profile.portsBootShutdown === true && interfacesBootShutdown() });
      this.addPort(port);
      this.watchBridgePort(port);
      this.interfaces.configure(port.getName(), {
        up: port.getIsUp() && !port.isAdminDown(),
        ...(declare.ip ? { ip: declare.ip, mask: declare.mask } : {}),
      });
    }

    this.vdomLinks = new VdomLinkTable({
      deviceId: this.id,
      port: (name) => this.getPort(name),
      addPort: (port) => { this.addPort(port); },
      declareInterface: (name) => { this.interfaces.configure(name, { up: true }); },
      forgetInterface: (name) => {
        this.interfaces.remove(name);
        this.vdoms.releaseInterface(name);
      },
    });

    const now = () => this.getSystemClockMs();
    this.load = new SystemLoad({
      now,
      cpuCount: profile.chassis.cpuCount,
      memoryKib: profile.chassis.memoryMb * 1024,
      baseMemoryKib: profile.chassis.firmwareMemoryMb * 1024,
      packetsPerSecondPerCpu: profile.chassis.packetsPerSecondPerCpu,
      onConserveChange: (transition) => {
        this.getLogStore().append(conserveLogDraft(now(), transition));
        if (transition.entered) this.snmpService?.raise({ kind: 'conserve-entered' });
      },
      onActivity: () => { this.sampleLoadForTraps(); },
    });
    this.load.addWorkload(() => this.measureWorkload());
    this.revisions = new RevisionStore({ now });
    this.automation = this.createAutomation();
    this.syslog = new SyslogAgent(this, () => this.getBus());
    this.syslogCollectors = new SyslogCollectorTable(() => this.syslog, () => this.now(), (name) => this.resolveHostName(name));
    this.vdoms = new VdomRegistry({
      natEngine: (engineDeps) => this.createNatEngine(engineDeps),
      policyRoutes: () => this.createPolicyRoutes(),
      now,
      monotonicNow: () => this.getMonotonicClockMs(),
      onRoutesChanged: (vdom, source) => {
        if (source !== 'bgp') this.l3?.routingOf(vdom).getBgp().scheduleReadvertisement();
        if (source !== 'ospf') this.l3?.routingOf(vdom).refreshOspfRedistribution();
      },
      scheduler: () => this.getScheduler(),
      timezone: () => this.getTimeZone(),
      deviceId: this.id,
      bus: () => this.getBus(),
      onTunnelInterface: (vdom, tunnel) => {
        this.interfaces.configure(tunnel, { up: true });
        this.assignInterfaceToVdom(tunnel, vdom);
      },
      onTunnelRemoved: (_vdom, tunnel) => { this.interfaces.remove(tunnel); },
      onTunnelStatus: (_vdom, tunnel, status) => {
        const local = this.interfaces.get(tunnel.boundInterface)?.ip;
        if (local === undefined || IPAddress.tryParse(tunnel.remoteGateway) === null) return;
        this.snmpService?.raise({
          kind: 'vpn-tunnel', up: status === 'up', phase1: tunnel.name,
          local: new IPAddress(local), remote: new IPAddress(tunnel.remoteGateway),
        });
      },
      onLogRecord: (record) => {
        if (record.type === 'event' && record.subtype === 'vpn') this.vpnRecordRelay.accept(record);
        else this.relayLogRecord(record);
      },
      policyKeyedBy: profile.policyKeyedBy,
      policyNamesZones: profile.policyNamesZones,
      implicitPolicy: profile.implicitPolicy,
      applicationShift: profile.applicationShift,
      maxGroupNesting: profile.maxGroupNesting,
      tcpSessionWithoutSyn: !profile.tcpSynCheckDefault,
      recordsDeniedSessions: profile.recordsDeniedSessions,
      resolveFqdn: (fqdn) => this.dnsClient.resolve(fqdn),
      countryOf: (candidate) => this.geoIp.countryOf(candidate),
      observedNames: (candidate) => this.dnsObservations.namesOf(candidate, this.services.now()),
      predefinedAddresses: profile.predefinedAddresses,
      predefinedServices: profile.predefinedServices,
      connectedRoutes: (vdom) => this.interfaces.connectedRoutes()
        .filter(route => this.vdoms.vdomOfInterface(route.iface) === vdom && this.holdsConnectedRoute(route.iface)),
      interfaceForDestination: (vdom, address) => {
        const iface = this.interfaces.interfaceForDestination(address);
        return iface !== undefined && this.vdoms.vdomOfInterface(iface) === vdom && this.holdsConnectedRoute(iface)
          ? iface
          : undefined;
      },
      isInterfaceUp: (iface) => isNafInterface(iface) || isSslVpnInterface(iface) || this.interfaces.isUp(iface),
      interfaceAddress: (iface) => this.interfaces.get(iface)?.ip,
      interfaceHasBoundPolicy: (iface) => this.boundPolicyInterfaces.has(iface),
      securityLevelOf: (vdom, zone) => this.vdoms.require(vdom).zones.getZone(zone)?.securityLevel,
      sameSecurityInterAllowed: () => this.sameSecurityInter,
      onSessionTraffic: (session, direction, bytes) => this.sessionCarried(session, direction, bytes),
      onPolicyHit: (rule) => this.policyMatched(rule),
      outlivesIdle: (sessions, session) => this.deadConnections.outlivesIdle(sessions, session),
      onSessionClosed: (vdom, session, reason) => {
        this.streams.forget(session.c2s);
        this.deadConnections.forget(session);
        const translatedLeg = session.crossFamily?.leg === 2;
        closeCrossFamily(this.getVdom(vdom).sessions, session);
        if (translatedLeg) return;
        if (reason === 'timeout') this.resetExpiredSession(vdom, session);
        if (reason === 'appliance-reset') this.resetBothEnds(vdom, session);
        this.trafficLogger?.onSessionClosed(session, reason);
        this.exportNetflow(session);
        this.sessionObserver?.(session, reason);
      },
      realServerPool: (name) => this.serverPools.get(name),
      onSessionCountChanged: (count, created) => {
        this.load.observeSessionCount(count);
        if (created) this.load.recordSessionCreated();
        this.load.reassess();
      },
    });
    this.getLogStore().addSink(() => { this.logRoller.onAppend(); });
    this.ipConflicts = new IpConflictDetection({
      ownAddresses: () => this.interfaces.all()
        .filter((iface) => iface.ip !== undefined && iface.ip !== '0.0.0.0')
        .map((iface) => ({ iface: iface.name, address: iface.ip! })),
      owningInterface: (address) => this.interfaces.owningInterface(address),
      hardwareAddressOf: (iface) => {
        const port = this.getPort(iface);
        return port && !port.isLoopback() ? port.getMAC() : null;
      },
      indexOf: (iface) => this.interfaceIndex(iface),
      vdomOf: (iface) => this.vdoms.vdomOfInterface(iface),
      emitArp: (packet, iface) => { this.emitArp(packet, iface); },
      now,
      log: (vdom, draft) => { this.getLogStore(vdom).append(draft); },
      trap: (iface) => { this.snmpService?.raise({ kind: 'interface-ip-conflict', iface }); },
    });
    this.devices = new DeviceInventory({
      now: () => this.getMonotonicClockMs(),
      vdomOf: (iface) => this.vdoms.vdomOfInterface(iface),
      onDetected: (device) => { this.raiseDeviceNewTrap(device); },
    });
    this.arp = new ArpService({
      interfaces: this.interfaces,
      macOf: (iface) => this.portMac(iface),
      scopeOf: (iface) => this.vdoms.vdomOfInterface(iface),
      now,
      onRequestNeeded: (request, iface) => this.emitArp(request, iface),
      onDuplicateAddress: (report) => { this.ipConflicts.report(report); this.addressContested(report.iface); },
      proxyOwns: (address, iface) => this.proxyArpAnswers(address, iface),
      onCacheChanged: () => { this.liveState.refresh(); },
    });

    this.sessionTimers = { ...profile.timeouts };
    this.sessionHelpers = new SessionHelperTable(profile.sessionHelpers ?? GENERIC_SESSION_HELPERS);
    this.services = {
      interfaces: this.interfaces,
      vdomOf: (iface) => vdomServices(this.vdoms.contextOfInterface(iface)),
      sdwan: () => this.sdwan,
      ha: () => ({ forwardsTransit: () => this.forwardsTransit() }),
      policyKeyedBy: profile.policyKeyedBy,
      isManagementOnly: (iface) => this.managementOnlyInterfaces.has(iface),
      refusesHairpin: (context) => profile.implicitPolicy === 'security-level' && !this.sameSecurityIntra && this.turnsBack(context),
      gatewaysBetween: (ingress, egress) => this.gatewaysBetween(ingress, egress),
      gatewaysOf: (context) => this.gatewaysOf(context),
      admitsReturn: (context, packet) => this.admitsReturn(context, packet),
      hasEgressPolicy: (iface) => this.egressPolicyInterfaces.has(iface),
      routesInterface: (iface) => this.routesInterface(iface),
      sessionTimeouts: this.sessionTimers,
      discardTimeoutSec: profile.deniedSessionSec,
      sessionHelperFor: (protocol, port) => this.sessionHelpers.helperFor(protocol, port),
      refusesNewSessions: () => this.refusesNewConnections(),
      proxyInspectionPosture: () => this.observePosture('proxy', this.load.proxyInspectionPosture()),
      flowInspectionPosture: () => this.observePosture('flow', this.load.flowInspectionPosture()),
      assembleStream: (key, chunk, limitMb) =>
        this.streams.append(key, chunk, oversizeLimitBytes(limitMb)),
      onInspection: () => { this.load.recordPacket('inspection'); },
      isBannedSource: (address) => this.automation.bans.isBanned(address),
      onUtmVerdict: (verdict, context) => {
        this.quarantine(clientOf(context), verdict.quarantineSec, QUARANTINE_CAUSES[verdict.kind] ?? 'IPS');
        if (verdict.kind === 'virus') this.raiseOncePerSession(context, { kind: 'virus', name: verdict.detail });
        if (verdict.kind === 'dns-blocked' && verdict.blocked) this.answerBlockedDns(verdict, context);
      },
      settleWebVerdict: (verdict, context) => this.settleWebVerdict(verdict, context),
      onFlowBlocked: (verdict, context) => { this.answerBlockedHttp(verdict, context); },
      onBlockedSessionPacket: (context) => { this.resetAnsweredSession(context); },
      onOversize: (blocked, context) => { this.raiseOncePerSession(context, { kind: 'oversize', blocked }); },
      onDosAnomaly: (finding, iface, packet) => {
        this.quarantine(packet.sourceIP, finding.quarantineSec, 'DOS');
        this.raiseAnomalyTrap(finding, packet);
        if (!finding.log) return;
        this.trafficLogger?.onDosAnomaly?.(finding, iface, packet);
      },
      ingressOptions: (iface) => this.ingressOptions(iface),
      bridgedWith: (ingress, egress) => this.sameSwitchInterface(ingress, egress),
      intraSwitchPolicy: (ingress) =>
        this.switchGroups.groupOf(ingress)?.intraSwitchPolicy,
      bridgeDecision: (context) => this.bridgeDecision(context),
      staysOnBridge: (context) => this.staysOnBridge(context),
      portBehind: (iface, nextHop) => this.portBehind(iface, nextHop),
      nat46: {
        destinationOf: (...arrival) => this.nat46.destinationOf(...arrival),
        egressOf: (destination) => this.nat46.egressOf(destination),
        nafOf: (ingress) => this.nat46.nafOf(ingress),
        matchesRealAddresses: () => this.nat66Rules() !== undefined,
        poolsFor: (rule, probe) => this.nat66Rules()?.pools46(probe) ?? (this.vdoms.contextOfInterface(probe.ingressInterface).settings.centralNat === true
          ? this.nat66.crossFamilyPoolsFor('nat46', probe) : rule.natPool6 ?? []),
        reserve: (...request) => this.nat46.reserve(...request),
      },
      natOrder: {
        natIsPolicyField: profile.natIsPolicyField,
        policySeesPreNatSource: profile.natOrder.policySeesPreNatSource,
        policySeesPreNatDestination: profile.natOrder.policySeesPreNatDestination,
      },
      now,
    };

    for (const stage of createCoreStages(this.services)) this.registry.register(stage);

    const agents = buildFirewallAgents({
      scheduler: () => this.getScheduler(),
      id: this.id,
      name: this.name,
      hostname: () => this.getHostname(),
      hostsTable: () => this.hostsTable,
      bus: () => this.getBus(),
      port: (n) => this.getPort(n),
      ports: () => this.getPorts(),
      send: (p, f) => { this.sendFrame(p, f); },
      sendArpAware: (p, packet, nextHop) =>
        this.sendIpv4FrameArpAware(p, packet, nextHop),
      sendUdpDatagram: (request) => this.sendUdpDatagram(request),
      tcpRoutes6: this.ipv6.dataPlane().tcpRoutes(),
      sourceAddressFor: (destination) => this.sourceAddressFor(destination),
      resolveRoute: (target, source) => {
        const egress = this.localEgress(target, { source });
        return egress === undefined ? null : { iface: egress.iface, nextHopIp: egress.nextHop ?? target };
      },
      virtualInterface: (name) => {
        const entry = this.interfaces.get(name);
        const ip = entry?.ip ?? this.interfaces.get(this.tunnelBoundInterface(name) ?? '')?.ip;
        return entry === undefined || ip === undefined ? undefined : { ip, mtu: entry.mtu, up: entry.up };
      },
      isLocalAddress: (ip) => this.interfaces.owningInterface(ip.toString()) !== undefined,
      sendUdp: (destIp, port, payload, destinationPort) => this.sendUdpToPeer(destIp, port, payload, destinationPort),
      cryptoMaps: cryptoMapHostPorts(() => this.cryptoMapPolicy, (routes) => {
        this.getVdom().routes.replaceSourceRoutes(REVERSE_ROUTE_SOURCE, reverseRouteRecords(routes, (peer) => this.localEgress(peer, {})?.iface));
      }),
      ...ipsecHostFacts({
        interfaces: this.interfaces,
        egressFor: (peer) => this.tunnelInterfaceTowards(peer) ?? this.localEgress(peer, {})?.iface,
        connected: (iface) => this.getPort(iface)?.isConnected(),
      }),
    });
    this.tcp = agents.tcp;
    this.ipsec = agents.ipsec;
    this.getBus().subscribe('ipsec.sa.deleted', (event) => {
      if (event.payload.reason === 'replaced' || event.payload.deviceId !== this.id) return;
      for (const vdom of this.vdoms.names()) {
        const tunnels = this.getVdom(vdom).tunnels;
        for (const tunnel of tunnels.all()) {
          if (tunnel.remoteGateway === event.payload.peerIp) tunnels.markDown(tunnel.name, null);
          else if (tunnel.type === 'dynamic') this.releaseDialupPeer(vdom, tunnel.name, event.payload.peerIp);
        }
      }
    });
    this.radius = agents.radius;
    this.radiusAccounting = agents.radiusAccounting;
    this.tacacs = agents.tacacs;

    this.management = new ManagementPlane(this.access, now);
    for (const declared of Firewall.chassisPorts(profile)) {
      if (declared.allowaccess) this.management.setAllowedAccess(declared.name, declared.allowaccess);
    }

    const mgmt = buildManagementServices({
      deviceId: this.id, deviceName: name, hostname: () => this.getName(),
      bus: () => this.getBus(), now, tcp: () => this.tcp,
      vdom: (v?: string) => this.getVdom(v),
      certificates: () => this.getCertificateStore(),
      vdomOfClient: (address) => this.vdomOfClient(address),
      sslVpnNeighbour: {
        claimPort: (port) => { this.adminServer?.yieldPort(port); },
        releasePort: (port) => { this.adminServer?.reclaimPort(port); },
        interfaceOwning: (address) => this.interfaces.owningInterface(address),
        servesAdministration: (iface, port) => this.management.servesPort(iface, port),
        onUnclaimed: (socket) => { this.serveUninterceptedConnection(socket); },
      },
      sslVpnTunnelHost: (vdom) => this.sslVpnTunnelHost(vdom),
      remoteAuthenticate: (vdom, s1, u, p) => this.remoteAuthenticate(vdom, s1, u, p),
      deliverSecondFactorCode: (vdom, recipient, code) => this.deliverSecondFactorCode(vdom, recipient, code),
      serial: () => this.serialNumber(),
      cpuStates: () => this.getSystemLoad().cpuStates(),
      conserveThresholdPercent: () => this.getSystemLoad().getThresholds().redPercent,
      deadMonitorsWeight: (ifaces) => this.linkMonitors.dead().filter(({ config }) => ifaces.includes(config.srcintf))
        .reduce((total, { config }) => total + config.haPriority, 0),
      memoryPercent: () => {
        const memory = this.getSystemLoad().memory();
        return Math.round((memory.usedKib / memory.totalKib) * 100);
      },
      port: (iface) => this.getPort(iface),
      ports: () => [...this.getPorts().values()],
      sendUdpDatagram: (request) => this.sendUdpDatagram(request),
      systemClock: () => this.getSystemClock(),
      scheduler: () => this.getScheduler(),
      sendFrame: (iface, frame) => { this.sendFrame(iface, frame); },
      sessions: () => this.vdoms.names().map((vdom) => ({ vdom, table: this.getVdom(vdom).sessions })),
      routes: () => this.vdoms.names().map((vdom) => ({ vdom, table: this.getVdom(vdom).routes })),
      ipv6DataPlane: () => this.ipv6.dataPlane(),
      connectedRoutes: () => this.interfaces.connectedRoutes(),
      addressOf: (iface) => this.interfaces.get(iface)?.ip,
      authenticated: (iface, address) =>
        this.vdoms.contextOfInterface(iface).identities.lookup(address) !== undefined,
      authRequiredByPolicy: () => this.vdoms.names().some((vdom) => this.getVdom(vdom).policy.ordered()
        .some(r => (r.authUsers?.length ?? 0) > 0 || (r.authGroups?.length ?? 0) > 0 || r.disclaimer === true)),
      portalUsesHttps: () => this.authPortalSecureHttp,
      managementPorts: () => this.management.managementPorts(),
      managementDialect: () => this.managementDialect(),
      createManagementCli: (user, origin) => this.createManagementCli(user, origin),
      resolveName: (name) => this.resolveHostName(name),
      routingVrfs: () => this.routingVrfs(),
      leaveCluster: (iface, ip, mask) => this.leaveCluster(iface, ip, mask),
      setDevicePriority: (priority) => this.setDevicePriority(priority),
      authenticateAdmin: (user, password, source) =>
        this.adminSessions.list().length < this.adminLoginMax
        && (this.adminConcurrent || !this.adminSessions.list().some(s => s.username === user))
        && this.management.login(user, password, source),
      adminAcceptsPublicKey: (user, material, source) =>
        this.management.acceptsPublicKey(user, material, source),
      adminReaches: (user, localAddress) => this.adminReaches(user, localAddress),
      knownAdmin: (user) => this.knowsAdministrator(user),
      refuseManagementSource: (source) => this.management.refusesSource(source),
      managementIdleTimeoutMs: (user) => this.management.idleTimeoutMs(user),
      sshIdentification: () => this.managementSshIdentification(),
      sshAlgorithms: () => this.management.sshAlgorithms(),
      sshPasswordAllowed: () => this.management.sshPasswordAllowed(),
      sshHostKeyAlgorithm: () => this.managementSshHostKeyAlgorithm(),
      sshHostKeys: () => this.managementSshHostKeys(),
      runningConfig: () => this.managementRunningConfig(),
      onManagementLogin: (session) => {
        this.management.noteLogin(session.username);
        this.logAdminAccess('login-success', session);
        this.adminSessions.open({
          username: session.username,
          type: 'CLI',
          transport: session.transport,
          localInterface: this.interfaces.names()
            .find(name => this.interfaces.get(name)?.ip === session.local.ip) ?? '',
          local: session.local,
          remote: session.remote,
          ...(session.algorithms === undefined ? {} : { algorithms: session.algorithms }),
          vdom: this.getAccessMatrix().getAdmin(session.username)?.vdoms[0] ?? this.managementVdom(),
        });
      },
      onAdminLogout: (user) => { this.onAdminLogout(user); },
      onManagementAuthFailure: (failure) => {
        this.management.noteAuthFailure(failure.username);
        this.logAdminAccess('login-failed', failure);
      },
      loginBannerLines: (stage) => this.loginBanners.lines(stage),
      adminHttpsRedirect: () => this.management.adminHttpsRedirect(),
      adminServerCertificate: () => this.adminServerCertificate(),
      managementServedAnywhere: (service) => this.management.servedAnywhere(service),
      adminHttpApp: () => this.adminHttpApp(),
      capturedAnswer: (client, request) => this.capturedAnswer(client, request),
    });
    this.portals = mgmt.portals;
    this.portal = mgmt.portals.auth;
    this.sslVpn = mgmt.portals.sslVpn;
    this.haService = mgmt.ha;
    this.haService.agent.onTransition((transition) => {
      this.raiseHaTrap(transition);
      this.announceTakeover(transition);
      if (transition.kind === 'takeover') this.resumeRouting();
      if (transition.kind === 'demoted') this.suspendRouting();
      if (transition.kind === 'takeover') this.linkMonitors.restart();
      if (transition.kind === 'demoted') this.signalFailedLinks();
      if (transition.kind === 'takeover') this.automation.engine.raise('ha-failover');
    });
    this.ntp = mgmt.ntp;
    this.captivePortal = mgmt.captivePortal;
    this.management.attachCliServer(mgmt.cli);
    this.adminServer = mgmt.admin;
    this.management.attachAdminServer(mgmt.admin);

    const l3 = buildL3Services({
      deviceId: this.id,
      now,
      hostname: () => this.getName(),
      bus: () => this.getBus(),
      tcp: () => this.tcp,
      vdomRoutes: (vdom) => this.getVdom(vdom).routes,
      vdomOfInterface: (iface) => this.vdoms.vdomOfInterface(iface),
      routesOf: (iface) => this.getVdom(this.vdomOfLocalTraffic({ iface })).routes,
      interfaces: () => this.interfaces,
      port: (iface) => this.getPort(iface),
      resolvedMac: (ip, iface) => this.arp.resolved(ip, iface),
      runsRoutingDaemons: () => this.runsRoutingDaemons(),
      routesInterface: (iface) => this.routesInterface(iface),
      speaksRoutingOn: (iface) => this.speaksRoutingOn(iface),
      interfaceForwards: (iface) => this.interfaceForwards(iface),
      emitFrame: (iface, frame) => {
        this.capture.record({ at: this.services.now(), iface, direction: 'out', frame });
        this.sendFrame(iface, frame);
      },
      emitArpAware: (iface, packet, nextHop) =>
        this.sendIpv4FrameArpAware(iface, packet, nextHop),
      ensureBfdSession: (iface, neighborIp) => { this.getBfdAgent().ensureSession(iface, neighborIp); },
      ipv6DataPlane: () => this.ipv6.dataPlane(),
      ports: () => [...this.portMap().values()],
      interfaceIndex: (iface) => this.interfaceIndex(iface),
      probeAddress: (iface, address) => this.probeAddressOnLink(iface, address),
      assignAddress: (iface, ip, mask) => { this.configureInterface(iface, { ip, mask }); },
      forward: (iface, packet, gateway) => { this.forward(iface, packet, gateway); },
      systemDnsServers: () => {
        const settings = this.dnsClient.getSettings();
        return [settings.primary, settings.secondary]
          .filter(server => server.length > 0 && server !== '0.0.0.0');
      },
      resolveName: (name) => this.resolveHostName(name) ?? undefined,
      systemNtpServers: () => this.ntp.serverAddresses(),
      ddns: () => this.ddns,
      debug: () => this.dhcpDebug,
    });

    this.l3 = l3;
    this.dhcp = l3.dhcp;
    this.sdwan = l3.sdwan;
    this.sdwan.getTable().setRouteReach({
      prefixLengthTowards: (iface, destination) =>
        this.vdoms.contextOfInterface(iface).routes.prefixLengthTowards(iface, destination),
    });
    this.sdwan.onHealthChange((changes) => { this.onSdwanHealthChange(changes); });
    this.sdwan.getTable().setEgressRate((iface) => this.sdwanRates.kbps(iface));
    this.attachTrapSources();
  }

  private detachTrapSources: (() => void) | null = null;

  private attachTrapSources(): void {
    this.detachTrapSources?.();
    const bus = this.getBus();
    const ours = (payload: { deviceId?: string }) => payload.deviceId === this.id;
    const unsubscribers = [
      bus.subscribeWhere('bgp.neighbor.state-changed', ours, (event) => {
        this.raiseBgpPeerTrap(event.payload);
        this.logBgpNeighborChange(event.payload);
      }),
      bus.subscribeWhere('ospf.neighbor.state-changed', ours, (event) => {
        if (event.payload.version === 2) this.raiseOspfNeighborTrap(event.payload);
        else if (event.payload.logged) this.logOspf6NeighborChange(event.payload.iface);
      }),
      bus.subscribeWhere('dhcp.pool.utilization', ours, (event) => {
        if (event.payload.crossing === 'high') this.raiseDhcpServerTrap('pool-usage', event.payload.pool);
      }),
      bus.subscribeWhere('dhcp.pool.conflict', ours, (event) => {
        if (event.payload.pool !== null) this.raiseDhcpServerTrap('conflict', event.payload.pool);
      }),
      bus.subscribeWhere('dhcp.nak.received', ours, (event) => {
        this.raiseDhcpTrap('nak', event.payload.iface, null);
      }),
      bus.subscribeAll((event) => {
        if (!event.topic.startsWith('ipsec.')) return;
        const payload = event.payload as { deviceId?: string };
        if (!ours(payload)) return;
        this.vpnEvents.observe(event);
        const line = ikeDebugLine(event, (peer) => this.tunnelNameForPeer(peer));
        if (line !== null) this.dhcpDebug.emitRaw('ike', line);
      }),
    ];
    this.detachTrapSources = () => { for (const unsubscribe of unsubscribers) unsubscribe(); };
  }

  private readonly vpnRecordRelay = new DeferredLogRelay((record) => this.relayLogRecord(record));

  private relayLogRecord(record: FirewallLogRecord): void {
    this.logRecordRelay?.(record);
    this.automation?.engine.observe(record);
  }

  private readonly vpnEvents = new VpnEventLog({
    now: () => this.now(),
    childrenOf: (peer) => this.ipsec.getIPSecSAs(peer).length,
    ownerOf: (peer) => this.tunnelOfPeer(peer),
    addressOf: (iface) => this.interfaces.get(iface)?.ip,
    append: (vdom, draft) => { this.getLogStore(vdom).append(draft); },
  });

  private tunnelOfPeer(peer: string): VpnEventOwner | undefined {
    const negotiated = this.ipsec.negotiatedEntryFor(peer);
    const owner = (negotiated && this.tunnelNegotiatedBy(negotiated)) ?? this.declaredTunnelTowards(peer);
    return owner && { ...owner, assignment: this.modeCfg.assignmentOf(owner.tunnel.name, peer) };
  }

  private declaredTunnelTowards(peer: string): VpnEventOwner | undefined {
    const declared = this.vdoms.names().flatMap((vdom) => this.getVdom(vdom).tunnels.all().map((tunnel) => ({ tunnel, vdom })));
    return declared.find(({ tunnel }) => tunnel.remoteGateway === peer) ?? declared.find(({ tunnel }) => tunnel.type === 'dynamic');
  }

  selectorIsUp(selector: Phase2Tunnel, tunnel: Phase1Tunnel): boolean {
    const peers = tunnel.type === 'dynamic' ? this.ikeGatewaysOf(tunnel.name).map((gateway) => gateway.peer) : [tunnel.remoteGateway];
    return peers.some((peer) => this.ipsec.carriesSelectors(peer, selectorsOf(selector)));
  }

  private tunnelNameForPeer(peer: string): string {
    return this.tunnelOfPeer(peer)?.tunnel.name ?? peer;
  }

  override setEventBus(bus: IEventBus | null): void {
    super.setEventBus(bus);
    this.attachTrapSources();
  }

  vdomIndex(name: string): number {
    return this.vdomNames().indexOf(name) + 1;
  }

  vdomKernelIndex(name: string): number {
    return this.vdomIndex(name) - 1;
  }

  private raiseDhcpServerTrap(trapType: DhcpTrapType, pool: string): void {
    const scope = this.dhcp.scopeOfPool(pool);
    if (scope !== undefined) this.raiseDhcpTrap(trapType, scope.iface, dhcpServerId(scope));
  }

  private raiseDhcpTrap(trapType: DhcpTrapType, iface: string, serverId: number | null): void {
    const vdomName = this.vdoms.vdomOfInterface(iface);
    this.snmpService?.raise({
      kind: 'dhcp', trapType, iface, serverId, vdomName, vdomIndex: this.vdomIndex(vdomName),
    });
  }

  private logBgpNeighborChange(payload: BgpNeighborStateChangedPayload): void {
    const wasUp = payload.oldState === 'Established';
    const isUp = payload.newState === 'Established';
    if (wasUp === isUp) return;
    const vdom = this.vdomNames().find(name => this.getRouting(name).getBgp().getConfig().neighbours.some(peer => peer.ip === payload.neighborIp));
    if (vdom === undefined) return;
    const bgp = this.getRouting(vdom).getBgp();
    if (!bgp.getConfig().logsNeighborChanges) return;
    this.getLogStore(vdom).append(bgpNeighborDraft(
      this.now(), payload.neighborIp, isUp ? 'Up' : bgpDownCause(bgp.isLosingInterface(), payload.lastError)));
  }

  private raiseBgpPeerTrap(payload: BgpNeighborStateChangedPayload): void {
    const snmp = this.snmpService;
    const remoteAddress = IPAddress.tryParse(payload.neighborIp);
    if (!snmp || remoteAddress === null) return;
    if (!isBgpFsmState(payload.oldState) || !isBgpFsmState(payload.newState)) return;
    snmp.raise({
      kind: 'bgp-peer',
      transition: {
        remoteAddress, from: payload.oldState, to: payload.newState,
        lastError: payload.lastError,
      },
    });
  }

  private logOspf6NeighborChange(iface: string): void {
    this.getLogStore(this.vdoms.vdomOfInterface(iface)).append(ospf6NeighborDraft(this.now()));
  }

  private raiseOspfNeighborTrap(payload: OspfNeighborStateChangedPayload): void {
    const snmp = this.snmpService;
    const iface = this.l3.routingForInterface(payload.iface).ospfInterface(payload.iface);
    const neighbor = iface?.neighbors.get(payload.neighborId);
    const routerId = IPAddress.tryParse(payload.routerId);
    const neighborAddress = IPAddress.tryParse(neighbor?.ipAddress ?? '');
    const neighborRouterId = IPAddress.tryParse(payload.neighborId);
    if (!snmp || !iface || routerId === null || neighborAddress === null || neighborRouterId === null) return;
    snmp.raise({
      kind: 'ospf-neighbor',
      transition: {
        routerId, neighborAddress, neighborRouterId, from: payload.oldState, to: payload.newState,
        multiAccess: iface.networkType === 'broadcast' || iface.networkType === 'nbma',
        designatedRouter: iface.state === 'DR',
      },
    });
  }

  private processPipeline(context: PacketContext) {
    const vdom = this.vdoms.contextOfInterface(context.ingressPort);
    return this.pipelines.forMode(vdom.settings.opmode).process(context);
  }

  getTcpStack(): TcpStack { return this.tcp; }
  getAccessMatrix(): AccessMatrix { return this.access; }
  getAuthPortal(): AuthPortal { return this.portal; }

  setWebFilterOverrides(settings: WebFilterOverrideSettings): void { this.webFilterOverrides.configure(settings); }
  getIpsecEngine(): IPSecEngine { return this.ipsec; }
  getCertificateStore(v?: string): CertificateStore { return this.getVdom(v).certificates; }
  getSslVpnPortal(): SslVpnPortal { return this.sslVpn; }
  getSdwan(): SdwanService { return this.sdwan; }

  private readonly liveState = new FirewallObservables({
    arp: () => this.arp,
    routes: () => this.getVdom().routes,
    tcp: () => this.tcp,
  });

  readonly observables: HostObservables = this.liveState.published;

  refreshLiveState(): void { this.liveState.refresh(); }

  private readonly ping = new FirewallPing({
    resolve: (destination) => this.resolveEgress(destination),
    resolveName: (name) => this.resolveHostName(name),
    send: (iface, packet, gateway) => {
      this.liveState.countEchoSent();
      this.forward(iface, packet, gateway);
    },
    options: () => this.pingOptions,
    onReply: (payload) => {
      this.liveState.countEchoReceived();
      this.getBus().publish({
        topic: 'host.icmp.echo-reply',
        payload: { deviceId: this.id, hostname: this.getHostname(), rttMs: 0, ...payload },
      });
    },
  });

  runPing(target: string, count?: number): string { return this.ping.run(target, count); }

  resolvedAddressOf(target: string): string | null { return hostAddressOf(target, { resolveName: (name) => this.resolveHostName(name) }); }

  probeTcp(address: string, port: number, opts: Pick<TcpConnectOptions, 'localIp' | 'localPort'> = {}): boolean {
    const socket = this.tcp.connect(address, port, opts);
    const established = socket !== null && socket.state === 'established';
    socket?.close();
    return established;
  }

  localAddressToward(address: string): string | undefined { return this.resolveEgress(address)?.source; }

  egressInterfaceOf(address: string): string | undefined {
    if (isValidIPv6(address)) return this.ipv6.dataPlane().resolveEgress(new IPv6Address(address))?.iface;
    return this.routedEgress(address, this.activeVdom)?.iface;
  }

  runTelnet(target: string, rawPort: string | undefined): string {
    const port = rawPort === undefined ? 23 : Number(rawPort);
    if (!Number.isInteger(port) || !PortNumber.isValid(port)) return `telnet: ${rawPort}: bad port`;
    const address = hostAddressOf(target, { resolveName: (name) => this.resolveHostName(name) });
    if (address === null) return `telnet: ${target}: Name or service not known`;
    const lines = [`Trying ${address}...`];
    const socket = this.tcp.connect(address, port);
    if (socket === null || socket.state !== 'established') {
      socket?.close();
      lines.push(socket?.connectRefused === true
        ? `telnet: Unable to connect to remote host: Connection refused`
        : `telnet: Unable to connect to remote host: Connection timed out`);
      return lines.join('\n');
    }
    let banner = '';
    socket.onData((data) => { banner += String(data); });
    lines.push(`Connected to ${address}.`, `Escape character is '^]'.`);
    if (banner.length > 0) lines.push(banner.replace(/\r?\n$/, ''));
    socket.close();
    lines.push('Connection closed by foreign host.');
    return lines.join('\n');
  }

  beginPing(target: string, asked?: EchoSettings) { return this.ping.begin(target, asked); }

  private answersEcho(address: string): boolean {
    const run = this.ping.begin(address);
    return !isPingRefusal(run) && run.step(1) !== null;
  }

  pingRepeatCount(): number { return this.ping.defaultCount(); }

  getPingOptions(): PingOptions { return this.pingOptions; }

  getPing6Options(): PingOptions { return this.ping6Options; }

  getConsoleSettings(): ConsoleSettings { return this.consoleSettings; }

  getLoginBanners(): LoginBanners { return this.loginBanners; }

  beginSniffer(selection: SnifferSelection): SnifferRun {
    const capture = this.capture;
    return beginSniffer({
      observe: (listener) => capture.observe(listener),
    }, selection);
  }

  override powerOff(): void {
    super.powerOff();
    this.ipsec.clearAllSAs();
    this.sslVpn.closeEverything();
    this.haService.agent.powerLost();
    for (const routing of this.l3.routings()) routing.powerLost();
    for (const vdom of this.vdomNames()) this.getVdom(vdom).sessions.clear();
    this.arp.forgetLearned();
  }

  shutdownNow(): void { this.powerOff(); }

  rebootNow(): void {
    this.powerOff();
    this.powerOn();
    this.rebootReason = 'warm reboot';
    this.automation.bans.keepAcrossReboot(this.banPersistency);
    this.automation.engine.raise('reboot');
  }

  lastRebootReason(): RebootReason { return this.rebootReason; }

  powerOn(): void {
    const booting = !this.isPoweredOn;
    super.powerOn();
    if (booting) {
      this.haService.agent.boot();
      for (const routing of this.l3.routings()) routing.boot();
      this.linkMonitors.restart();
    }
    this.rebootReason = 'power cycle';
    this.ipConflicts?.probeWhenEnabled();
  }

  getIpConflictDetection(): IpConflictDetection { return this.ipConflicts; }

  getDeviceInventory(): DeviceInventory { return this.devices; }

  private raiseDeviceNewTrap(device: DetectedDevice): void {
    const now = this.getMonotonicClockMs();
    this.snmpService?.raise({
      kind: 'device-new', mac: device.mac, vdomIndex: this.vdomKernelIndex(device.vdom),
      createdSecondsAgo: Math.floor((now - device.createdAt) / 1000),
      lastSeenSecondsAgo: Math.floor((now - device.lastSeenAt) / 1000),
    });
  }

  private resolveEgress(destination: string): FirewallPingEgress | null {
    const egress = this.routedEgress(destination, this.activeVdom);
    const source = egress === undefined
      ? undefined
      : this.interfaces.get(egress.iface)?.ip ?? this.interfaces.get(this.tunnelBoundInterface(egress.iface) ?? '')?.ip;
    if (egress === undefined || source === undefined) {
      this.rememberUnroutable(destination);
      return null;
    }
    return { iface: egress.iface, gateway: egress.nextHop, source };
  }

  private resolveHostName(name: string): string | null {
    return this.dnsClient.resolve(name).find(isValidIPv4) ?? null;
  }

  settlesLater(name: string, family: 'ipv4' | 'ipv6' = 'ipv4'): boolean {
    const literal = family === 'ipv4' ? isValidIPv4(name) : isValidIPv6(name);
    if (literal) return false;
    const answered = family === 'ipv4' ? this.resolveHostName(name) : this.resolveHostName6(name);
    return answered === null && this.dnsClient.awaitingReply(name, family);
  }

  async awaitHostReply(name: string): Promise<string | null> {
    return (await this.dnsClient.awaitReply(name)).find(isValidIPv4) ?? null;
  }

  async awaitHostName(name: string, family: 'ipv4' | 'ipv6' = 'ipv4'): Promise<void> {
    await this.dnsClient.resolveAwaiting(name, family);
  }

  private resolveHostName6(name: string): string | null {
    return this.dnsClient.resolve(name, 'ipv6').find(isValidIPv6) ?? null;
  }

  private rememberUnroutable(destination: string): void {
    const context = makePacketContext({
      ingressPort: 'local',
      packet: buildEchoRequest('0.0.0.0', destination, 0, 0),
      arrivedAt: this.services.now(),
    });
    context.verdict = { action: 'drop', reason: 'no-route', stage: 'route-lookup' };
    this.traces.remember(context);
  }

  private readonly pingOptions = new PingOptions();

  private readonly ping6Options = new PingOptions('ipv6');

  private readonly consoleSettings = new ConsoleSettings();
  private readonly loginBanners = new LoginBanners();

  private readonly traceroute = new FirewallTraceroute({
    resolve: (destination) => this.resolveEgress(destination),
    resolveName: (name) => this.resolveHostName(name),
    send: (iface, packet, gateway) => { this.forward(iface, packet, gateway); },
  });

  runTraceroute(target: string): string { return this.traceroute.run(target); }

  traceRoute(target: string, maxHops?: number): TracedRoute | null { return this.traceroute.trace(target, maxHops); }

  private readonly dnsClient = new FirewallDnsClient({
    send: (destination, sourcePort, payload) => this.sendUdpDatagram({
      destination: new IPAddress(destination),
      destinationPort: DNS_PORT, sourcePort, payload,
      payloadBytes: payload.length,
    }),
    now: () => this.getSystemClockMs(),
    learnedServers: () => this.dhcp.learnedDnsServers(),
  });

  getDnsClient(): FirewallDnsClient { return this.dnsClient; }

  private readonly ddns = new FirewallDdns({
    send: (destination, sourcePort, payload) => this.sendUdpDatagram({
      destination: new IPAddress(destination),
      destinationPort: DNS_PORT, sourcePort, payload,
      payloadBytes: payload.length,
    }),
    now: () => this.getSystemClockMs(),
  });

  getDdns(): FirewallDdns { return this.ddns; }

  private readonly dhcpDebug = new DhcpDebug(() => this.getSystemClockMs());

  getDhcpDebug(): DhcpDebug { return this.dhcpDebug; }

  private udpEndpoint: ControlPlaneUdpEndpoint | null = null;

  getUdpEndpoint(): ControlPlaneUdpEndpoint {
    if (!this.udpEndpoint) {
      this.udpEndpoint = new ControlPlaneUdpEndpoint({
        sendUdpBytes: (destinationIP, destinationPort, sourcePort, payload) =>
          this.sendUdpDatagram({
            destination: destinationIP, destinationPort, sourcePort, payload,
            payloadBytes: payload instanceof Uint8Array ? payload.length : 64,
          }),
      });
    }
    return this.udpEndpoint;
  }

  private deliverToUdpSocket(packet: IPv4Packet): boolean {
    if (packet.protocol !== IP_PROTO_UDP || this.udpEndpoint === null) return false;
    const udp = packet.payload as UDPPacket | undefined;
    if (udp?.type !== 'udp') return false;
    return this.udpEndpoint.deliver(
      packet.sourceIP, udp.destinationPort, udp.sourcePort, udp.payload);
  }

  openTcpStream(ip: string, port: number, { onOpen, onClose }: SyslogStreamOptions): SyslogStream | null {
    return this.tcp.connect(ip, port, { onOpen, onClose });
  }

  async tcpConnect(destination: string, port: number): Promise<TcpSocket | null> {
    const target = parseDialAddress(destination);
    if (!target || !PortNumber.isValid(port)) return null;
    const outcome = await dialTcp(this.tcp, target, PortNumber.of(port));
    return isDialFailure(outcome) ? null : outcome;
  }

  private readonly dnsServer = new FirewallDnsServer({
    resolveExternal: (name, family) => this.dnsClient.resolution(name, family),
    dns64On: (iface) => this.vdoms.contextOfInterface(iface).settings.dns64,
    transferTransport: () => transferTransportOf(this.getUdpEndpoint(), this),
    reply: (iface, to, port, payload) => {
      if (isValidIPv6(to)) { this.replyDnsOverIpv6(to, port, payload); return; }
      const source = this.interfaces.get(iface)?.ip;
      if (source === undefined) return;
      this.forward(iface,
        udpDatagram(source, to, DNS_PORT, port, payload),
        this.vdoms.contextOfInterface(iface).routes.resolveNextHop(to)?.nextHop);
    },
  });

  private replyDnsOverIpv6(to: string, port: number, payload: Uint8Array): void {
    this.sendUdpDatagram6(new IPv6Address(to), port, DNS_PORT, payload);
  }

  private claimsSnmp6(iface: string, packet: IPv6Packet): boolean {
    if (this.snmpService === null || !this.snmpService.listensOn(packet) || !this.servesSnmp6To(iface, packet)) return false;
    this.snmpService.handleUdp(iface, packet);
    return true;
  }

  sendUdpDatagram6(
    destination: IPv6Address, destinationPort: number, sourcePort: number, payload: unknown, payloadBytes?: number,
    options: { sourceIp?: IPv6Address; iface?: string } = {},
  ): boolean {
    const plane = this.ipv6.dataPlane();
    const scoped = options.iface !== undefined && destination.isLinkLocal() ? destination.withScopeId(options.iface) : destination;
    const egress = plane.resolveEgress(scoped, options.sourceIp?.toString());
    if (egress === null || (options.iface !== undefined && egress.iface !== options.iface)) return false;
    plane.sendUdpDatagram(egress, destination, { sourcePort, destinationPort, payload, payloadBytes });
    return true;
  }

  setDns64(settings: FirewallDns64Settings | undefined, vdom?: string): void {
    this.getVdom(vdom).settings.dns64 = settings;
  }

  getDnsServer(): FirewallDnsServer { return this.dnsServer; }

  bindIngressInterfaceOptions(reader: IngressInterfaceOptionsReader): void {
    this.ingressOptions = reader;
  }

  ingressInterfaceOptions(iface: string): IngressInterfaceOptions {
    return this.ingressOptions(iface);
  }

  listL3Interfaces(): readonly import('./l3/InterfaceTable').L3Interface[] {
    return this.interfaces.all();
  }

  interfaceIndex(name: string): number {
    return this.interfaces.names().indexOf(name) + 1;
  }
  getRouting(vdom?: string): FirewallRouting { return this.l3.routingOf(vdom ?? this.activeVdom); }
  getDhcp(): FirewallDhcp { return this.dhcp; }

  applyDhcp6Scope(scope: Dhcp6Scope): void { this.dhcp6.upsertScope(scope); }

  removeDhcp6Scope(id: string): void { this.dhcp6.removeScope(id); }
  getNtp(): FirewallNtp { return this.ntp; }
  getNtpAgent(): NtpAgent { return this.ntp.getAgent(); }
  getCaptivePortal(): CaptivePortalRedirect { return this.captivePortal; }

  setCaptivePortalInterface(iface: string, on: boolean): void {
    this.captivePortal.setInterfaceMode(iface, on);
  }

  refreshCaptivePortal(): void {
    this.captivePortal.refresh();
    if (this.captivePortal.isArmed()) this.portals.startAuth();
  }

  getHa(): HaAgent { return this.haService.agent; }

  private snmpService: FirewallSnmp | null = null;

  getSnmp(): FirewallSnmp {
    if (!this.snmpService) {
      this.snmpService = new FirewallSnmp({
        deviceId: this.id,
        deviceName: this.name,
        hostname: () => this.getName(),
        port: (name) => this.getPort(name),
        ports: () => this.getPorts(),
        sendFrame: (name, frame) => { this.sendFrame(name, frame); },
        sendUdpDatagram: (request) => this.sendUdpDatagram(request),
        sendUdpDatagram6: (destination, destinationPort, sourcePort, payload, payloadBytes, options) =>
          this.sendUdpDatagram6(destination, destinationPort, sourcePort, payload, payloadBytes, options),
        sourceAddressFor: (destination, iface) => this.sourceAddressFor(destination, iface),
        sdwanEgress: (destination, sourcePort, destinationPort) => this.localOutSteering({
          destination, protocol: IP_PROTO_UDP, sourcePort, destinationPort,
        }),
        vrfs: () => this.routingVrfs(),
        bus: () => this.getBus(),
        scheduler: () => this.getScheduler(),
        identity: () => this.snmpIdentity(),
        vdomOfInterface: (name) => this.vdoms.vdomOfInterface(name),
        interfaceDescription: (name) => this.interfaceDescription(name),
        haManagementInterfaces: () => {
          const configuration = this.haService.agent.getConfiguration();
          return configuration.mode !== 'standalone' && configuration.managementStatus
            ? configuration.managementInterfaces : [];
        },
      });
    }
    return this.snmpService;
  }

  protected snmpIdentity(): FirewallSnmpIdentity {
    return { engineId: () => new Uint8Array(0), sysObjectId: '0.0', objects: new Map(), tables: () => new Map(), traps: () => [] };
  }

  private signalFailedLinks(): void {
    if (!this.haConfiguration.linkFailedSignal) return;
    const flapped = [...this.portMap().values()].filter(port => !this.belongsToTheMember(port.getName()));
    for (const port of flapped) port.setDevicePowered(false);
    this.getScheduler().setTimeout(() => {
      if (this.isPoweredOn) for (const port of flapped) port.setDevicePowered(true);
    }, LINK_FAILED_SIGNAL_MS);
  }

  protected resumeRouting(): void { for (const routing of this.l3.routings()) routing.resumeOspfAfterTakeover(); }

  protected suspendRouting(): void { for (const routing of this.l3.routings()) routing.clearOspfProcesses(); }

  announceAddresses(): void {
    for (const { name, ip } of this.interfaces.all()) {
      if (ip === undefined || this.belongsToTheMember(name) || this.getPort(name)?.isOperationallyUp() !== true) continue;
      this.announceAddress(name);
    }
  }

  protected announceAddress(iface: string): void {
    const packet = this.arp.buildGratuitous(iface);
    if (packet !== undefined) this.emitArp(packet, iface);
  }

  askWhoHas(address: string, iface: string): void {
    const request = this.arp.buildRequest(address, iface);
    if (request !== undefined) this.emitArp(request, iface);
  }

  private announceTakeover(transition: HaTransition): void {
    if (transition.kind !== 'takeover' && transition.kind !== 'elected') return;

    const { gratuitousArps, gratuitousArpIntervalSec } = this.haConfiguration;
    if (gratuitousArps === 0) return;
    const announce = (): void => { this.announceAddresses(); };
    announce();
    for (let sent = 1; sent < gratuitousArps; sent++) {
      this.getScheduler().setTimeout(announce, sent * gratuitousArpIntervalSec * 1000);
    }
  }

  private raiseHaTrap(transition: HaTransition): void {
    const snmp = this.snmpService;
    if (!snmp) return;
    if (transition.kind === 'elected' || transition.kind === 'demoted') return;
    if (transition.kind === 'takeover') {
      snmp.raise({ kind: 'ha-switch' });
      return;
    }
    if (transition.kind === 'member-lost') snmp.raise({ kind: 'ha-heartbeat-failure' });
    snmp.raise({ kind: 'ha-member', up: transition.kind === 'member-joined', serial: transition.serial });
  }

  private sampleLoadForTraps(): void {
    const snmp = this.snmpService;
    if (!snmp?.watchesLoad()) return;
    const memory = this.load.memory();
    const share = (kib: number) => (kib / memory.totalKib) * 100;
    const disk = this.getProfile().logDisk;
    snmp.observeLoad({
      cpuPercent: this.load.cpuUsagePercent(),
      memoryUsedPercent: share(memory.usedKib),
      memoryFreePercent: share(memory.freeKib),
      memoryFreeablePercent: share(memory.freeableKib),
      logDiskPercent: disk === undefined ? null : (this.logDiskUsedBytes() / disk.partitionBytes) * 100,
    });
  }

  private readonly trappedSessions = new WeakSet<object>();
  private readonly trappedAnomalies = new Map<string, number>();
  private readonly inspectionPostures = new Map<'proxy' | 'flow', InspectionPosture>();

  private raiseOncePerSession(context: PacketContext, fact: FirewallTrapFact): void {
    const session = context.session;
    if (session !== undefined) {
      if (this.trappedSessions.has(session)) return;
      this.trappedSessions.add(session);
    }
    this.snmpService?.raise(fact);
  }

  private raiseAnomalyTrap(finding: DosFinding, traffic: DosTraffic): void {
    const snmp = this.snmpService;
    const source = IPAddress.tryParse(traffic.sourceIP);
    const signatureId = anomalyIndex(finding.anomaly);
    if (!snmp || source === null || signatureId < 0) return;
    const key = `${finding.anomaly}|${traffic.sourceIP}`;
    const at = this.services.now();
    const last = this.trappedAnomalies.get(key);
    if (last !== undefined && at - last < DOS_DETECTION_WINDOW_MS) return;
    this.trappedAnomalies.set(key, at);
    snmp.raise({ kind: 'anomaly', signatureId, anomaly: finding.anomaly, source });
  }

  private observePosture(kind: 'proxy' | 'flow', posture: InspectionPosture): InspectionPosture {
    const previous = this.inspectionPostures.get(kind) ?? 'normal';
    this.inspectionPostures.set(kind, posture);
    if (posture === 'bypass' && previous !== 'bypass') {
      this.snmpService?.raise({ kind: kind === 'proxy' ? 'av-bypass' : 'ips-fail-open' });
    }
    return posture;
  }

  routingVrfs(): readonly number[] {
    return ROUTING_VRFS;
  }

  localOutSteering(flow: {
    destination: IPAddress; protocol: number; sourcePort: PortNumber; destinationPort: PortNumber;
  }): string | null {
    const vdom = this.getVdom(this.managementVdom());
    const destination = flow.destination.toString();
    const source = this.sourceAddressFor(flow.destination)?.toString() ?? UNSPECIFIED_IPV4;
    const decision = vdom.policyRoutes?.evaluate({
      ingressInterface: '', sourceIP: source, destinationIP: destination, protocol: flow.protocol,
      sourcePort: flow.sourcePort.value, destinationPort: flow.destinationPort.value,
    });
    if (decision && decision.action !== 'deny' && decision.outputDevice !== undefined) {
      return this.interfaces.isUp(decision.outputDevice) ? decision.outputDevice : null;
    }
    const steered = this.sdwan.steer({ sourceIP: source, destinationIP: destination },
      (names, candidate) => vdom.objects.matchesAnyAddress(names, candidate));
    return steered !== undefined && this.interfaces.isUp(steered.iface) ? steered.iface : null;
  }

  protected interfaceDescription(name: string): string {
    return this.getPort(name)?.getDescriptionText() ?? '';
  }

  logDiskUsedBytes(): number {
    let used = 0;
    for (const name of this.vdomNames()) used += this.getLogStore(name).usedBytes();
    return used + this.getLogDisk().rolledBytes();
  }

  forwardsTransit(): boolean {
    const ha = this.haService.agent;
    return ha.getConfiguration().mode !== 'a-p' || ha.role() !== 'slave';
  }

  protected runsRoutingDaemons(): boolean { return this.haService.agent.role() !== 'slave'; }

  leaveCluster(iface: string, ip: string, mask: string): string {
    const configuration = this.haService.agent.getConfiguration();
    if (configuration.mode === 'standalone') {
      return 'this unit is not part of a cluster.';
    }
    this.applyHa({ ...configuration, mode: 'standalone' });

    for (const name of this.interfaces.names()) {
      this.configureInterface(name, { ip: '0.0.0.0', mask: '0.0.0.0' });
      this.setAllowedAccess(name, []);
    }
    if (this.interfaces.get(iface)) {
      this.configureInterface(iface, { ip, mask });
      this.setAllowedAccess(iface, MANAGEMENT_SERVICES);
    }
    return '';
  }

  setDevicePriority(priority: number): string {
    const configuration = this.haService.agent.getConfiguration();
    if (configuration.mode === 'standalone') {
      return 'this unit is not part of a cluster.';
    }
    this.applyHa({ ...configuration, priority });
    return '';
  }

  applyHa(c: HaConfiguration): string | undefined {
    this.haConfiguration = c;
    this.haService.agent.configure(c);
    this.applyClusterVirtualMacs(c);
    this.syncHaClock(c);
    return undefined;
  }

  private haClock: TimerHandle | null = null;
  private haClockPeriodMs = 0;

  private syncHaClock(c: HaConfiguration): void {
    const period = c.mode === 'standalone' ? 0 : c.heartbeatIntervalMs;
    if (period === this.haClockPeriodMs) return;
    if (this.haClock !== null) this.getScheduler().clear(this.haClock);
    this.haClock = period === 0
      ? null
      : this.getScheduler().setInterval(() => { if (this.isPoweredOn) this.haService.agent.tick(); }, period);
    this.haClockPeriodMs = period;
  }

  private haConfiguration: HaConfiguration = HA_DEFAULTS;

  isHaManagementInterface(iface: string): boolean {
    return this.haConfiguration.managementStatus
      && this.haConfiguration.managementInterfaces.includes(iface);
  }

  private readonly permanentMacs = new Map<string, MACAddress>();
  private readonly factoryMacs = new Map<string, string>();

  setInterfaceMacOverride(name: string, mac: string): void {
    const port = this.getPort(name);
    if (port === undefined) return;
    this.rememberFactoryMac(name, port.getMAC());
    const cleared = mac === '00:00:00:00:00:00';
    const target = new MACAddress(cleared ? this.factoryMacs.get(name)! : mac);
    this.permanentMacs.set(name, target);
    if (this.haConfiguration.mode === 'standalone') port.setMAC(target);
  }

  private rememberFactoryMac(name: string, mac: MACAddress): void {
    if (!this.factoryMacs.has(name)) this.factoryMacs.set(name, mac.toString());
  }

  private applyClusterVirtualMacs(c: HaConfiguration): void {
    this.getPorts().forEach((port, index) => {
      const name = port.getName();
      this.rememberFactoryMac(name, port.getMAC());
      if (!this.permanentMacs.has(name)) this.permanentMacs.set(name, port.getMAC());
      const permanent = this.permanentMacs.get(name);
      if (!permanent) return;
      port.setMAC(c.mode === 'standalone' || this.belongsToTheMember(name)
        ? permanent
        : clusterVirtualMac(c.groupId, index));
    });
  }

  private serial: string = this.factorySerialOf(this.name);

  factorySerialOf(name: string): string { return serialNumberOf(name); }

  serialNumber(): string { return this.serial; }

  keepSerialNumber(serial: string): void { this.serial = serial; }
  private readonly sdwanDuplication = new SdwanDuplication();

  private duplicationMatches(
    rule: DuplicationRule, ingress: string, egress: string | undefined, packet: IPv4Packet,
  ): boolean {
    const objects = this.getVdom().objects;
    const names = (iface: string): readonly string[] => {
      const zone = this.getVdom().zones.zoneOf(iface);
      return zone === undefined ? [iface] : [iface, zone];
    };
    if (rule.srcIntf.length > 0 && !names(ingress).some(name => rule.srcIntf.includes(name))) return false;
    if (egress !== undefined && rule.dstIntf.length > 0 && !names(egress).some(name => rule.dstIntf.includes(name))) return false;
    if (rule.srcAddr.length > 0 && !objects.matchesAnyAddress(rule.srcAddr, packet.sourceIP.toString())) return false;
    if (rule.dstAddr.length > 0 && !objects.matchesAnyAddress(rule.dstAddr, packet.destinationIP.toString())) return false;
    if (rule.services.length === 0) return true;
    const l4 = packet.payload as { sourcePort?: number; destinationPort?: number; icmpType?: number } | undefined;
    return objects.matchesAnyService(rule.services, {
      protocol: packet.protocol, sourcePort: l4?.sourcePort, destPort: l4?.destinationPort,
    });
  }

  private discardsDuplicate(ingress: string, packet: IPv4Packet): boolean {
    for (const rule of this.sdwanDuplication.list()) {
      if (!rule.deDuplicate || !this.duplicationMatches(rule, ingress, undefined, packet)) continue;
      const l4 = packet.payload as { sequence?: number; seq?: number; sourcePort?: number } | undefined;
      const key = `${packet.sourceIP}>${packet.destinationIP}|${packet.protocol}|${packet.identification}|${packet.fragmentOffset}|${l4?.sequence ?? l4?.seq ?? ''}`;
      if (this.sdwanDuplication.seenBefore(key)) return true;
    }
    return false;
  }

  private duplicateOverZone(ingress: string, egress: string, packet: IPv4Packet): void {
    const table = this.sdwan.getTable();
    const member = table.allMembers().find(entry => entry.iface === egress);
    if (member === undefined) return;
    const rule = this.sdwanDuplication.list().find(entry =>
      entry.mode === 'force' && this.duplicationMatches(entry, ingress, egress, packet));
    if (rule === undefined) return;
    for (const other of table.membersOfZone(member.zone)) {
      if (other.iface === egress || !this.interfaces.isUp(other.iface)) continue;
      this.forward(other.iface, { ...packet }, other.gateway === '0.0.0.0' ? undefined : other.gateway);
    }
  }

  applyVrfLeaks(leaks: readonly VrfLeak[]): void {
    this.getRouteTable().setLeaks(leaks, (routeMap, network, mask) =>
      this.getRouting().routeMapPermits(routeMap, network, mask));
  }

  applySdwan(c: SdwanConfiguration): string | undefined {
    const refusal = this.sdwan.apply(c);
    if (refusal !== undefined) return refusal;
    this.sdwanDuplication.replace(c.duplications ?? []);
    for (const member of c.members) {
      this.sdwanRates.baseline(member.iface);
      this.receivedRates.baseline(member.iface);
    }
    this.publishSdwanZones();
    this.refreshSdwanRoutes();
    this.sdwanProbedAt = this.sdwan.probingPeriod() === undefined ? undefined : this.now();
    return undefined;
  }

  private readonly sdwanZoneNames = new Set<string>();

  private readonly receivedRates = new SdwanRateMeter({
    bytes: (iface) => this.getPort(iface)?.getCounters().bytesIn ?? 0,
    nowMs: () => PathClock.horizon(),
  });

  localAddressOf(iface: string): string | undefined { return this.interfaces.get(iface)?.ip; }

  availableBandwidthKbps(iface: string): { readonly up: number; readonly down: number } {
    const capacity = (this.getPort(iface)?.getNegotiatedSpeed() ?? 0) * KBPS_PER_MBPS;
    const left = (used: number) => Math.max(0, capacity - Math.floor(used));
    return { up: left(this.sdwanRates.kbps(iface)), down: left(this.receivedRates.kbps(iface)) };
  }

  private readonly sdwanRates = new SdwanRateMeter({
    bytes: (iface) => this.getPort(iface)?.getCounters().bytesOut ?? 0,
    nowMs: () => PathClock.horizon(),
  });

  private publishSdwanZones(): void {
    const zones = this.getVdom().zones;
    const declared = new Set(this.sdwan.getTable().zoneNames());

    for (const stale of this.sdwanZoneNames) {
      if (declared.has(stale)) continue;
      for (const iface of zones.interfacesOf(stale)) zones.removeInterface(iface);
      zones.deleteZone(stale);
      this.sdwanZoneNames.delete(stale);
    }

    for (const name of declared) {
      if (!zones.getZone(name)) zones.createZone(name);
      this.sdwanZoneNames.add(name);

      zones.setInterfaces(name,
        [...new Set(this.sdwan.getTable().membersOfZone(name).map(member => member.iface))]);
    }
  }

  getSdwanTable(): SdwanTable { return this.sdwan.getTable(); }
  runSdwanHealthChecks(): Promise<void> { return this.sdwan.runHealthChecks(); }

  private sdwanProbedAt: number | undefined;

  sdwanProbingDue(): boolean {
    const period = this.sdwan.probingPeriod();
    return period !== undefined && this.sdwanProbedAt !== undefined && this.now() - this.sdwanProbedAt >= period;
  }

  async catchUpSdwanProbing(): Promise<void> {
    const period = this.sdwan.probingPeriod();
    if (period === undefined || this.sdwanProbedAt === undefined) return;
    const now = this.now();
    const rounds = Math.min(MAX_SDWAN_CATCH_UP_ROUNDS, Math.floor((now - this.sdwanProbedAt) / period));
    this.sdwanProbedAt = now;
    for (let round = 0; round < rounds; round++) await this.sdwan.runHealthChecks();
  }

  private readonly bfdStaticRoutes = new Map<string, DeclaredStaticRoute>();
  private readonly bfdDownGateways = new Set<string>();

  private trackStaticRouteBfd(route: DeclaredStaticRoute): boolean {
    this.bfdStaticRoutes.delete(route.id);
    const watched = route.bfd === true && route.gateway !== '0.0.0.0'
      && route.iface !== '' && this.getPort(route.iface) !== undefined;
    if (!watched) return false;

    this.bfdStaticRoutes.set(route.id, route);
    this.getBfdAgent().ensureSession(route.iface, route.gateway);
    return this.bfdDownGateways.has(`${route.iface}|${route.gateway}`);
  }

  private onBfdSessionChanged(iface: string, neighborIp: string, up: boolean): void {
    const key = `${iface}|${neighborIp}`;
    if (up) this.bfdDownGateways.delete(key); else this.bfdDownGateways.add(key);
    for (const route of [...this.bfdStaticRoutes.values()]) {
      if (route.iface === iface && route.gateway === neighborIp) this.applySdwanStaticRoute(route);
    }
  }

  applySdwanStaticRoute(route: DeclaredStaticRoute): void {
    this.declaredStaticRoutes.set(route.id, route);
    this.sdwanRoutes.delete(route.id);
    const routes = this.getRouteTable();
    routes.removeStaticById(route.id);
    routes.removeStaticsBySource(route.id);
    const withdrawn = this.trackStaticRouteBfd(route) || this.deadLinkCarries(route.iface, route.gateway, 'updateStaticRoute');
    if (!route.enabled || withdrawn) return;
    if (route.blackhole) {
      routes.addStatic(route.destination, route.mask, undefined, {
        distance: route.distance, priority: route.priority, weight: route.weight, id: route.id, vrf: route.vrf, blackhole: true,
      });
      return;
    }

    const namesZones = (route.sdwanZones ?? []).length > 0;
    if (namesZones || this.sdwan.getTable().membersOfZone(route.iface).length > 0) {
      this.sdwanRoutes.set(route.id, route);
      this.installSdwanRoute(route);
      return;
    }

    routes.addStatic(route.destination, route.mask,
      route.gateway === '0.0.0.0' ? undefined : route.gateway,
      {
        iface: route.iface || undefined, distance: route.distance,
        priority: route.priority, weight: route.weight, id: route.id, vrf: route.vrf,
      });
  }

  forgetSdwanStaticRoute(id: string): void {
    this.declaredStaticRoutes.delete(id);
    this.sdwanRoutes.delete(id);
    this.bfdStaticRoutes.delete(id);
  }

  private sdwanZonesOf(route: DeclaredStaticRoute): readonly string[] {
    const zones = route.sdwanZones ?? [];
    return zones.length > 0 ? zones : [route.iface];
  }

  private installSdwanRoute(route: DeclaredStaticRoute): void {
    const table = this.sdwan.getTable();
    for (const member of this.sdwanZonesOf(route).flatMap(zone => table.membersOfZone(zone))) {
      if (!this.memberCarriesRoutes(member.sequence)) continue;
      this.getRouteTable().addStatic(route.destination, route.mask,
        member.gateway === '0.0.0.0' ? undefined : member.gateway,
        {
          iface: member.iface, distance: route.distance,
          priority: member.priority, weight: route.weight, id: `${route.id}:sdwan-${member.sequence}`,
        });
    }
  }

  private memberCarriesRoutes(sequence: number): boolean {
    const table = this.sdwan.getTable();
    for (const check of table.allHealthChecks()) {
      if (!check.members.includes(sequence)) continue;
      if (!check.updateStaticRoute) continue;
      if (table.healthOf(check.name, sequence)?.alive === false) return false;
    }
    return true;
  }

  private refreshSdwanRoutes(): void {
    for (const route of [...this.sdwanRoutes.values()]) {
      this.applySdwanStaticRoute(route);
    }
  }

  private onSdwanHealthChange(changes: readonly SdwanHealthTransition[]): void {
    for (const route of this.sdwanRoutes.values()) {
      this.getRouteTable().removeStaticsBySource(route.id);
      this.installSdwanRoute(route);
    }
    for (const change of changes) {
      if (change.alive) continue;
      const member = this.sdwan.getTable().member(change.sequence);
      if (member) this.closeSessionsOn(member.iface);
    }
  }

  private closeSessionsOn(iface: string): void {
    this.vdoms.contextOfInterface(iface).sessions.clearMatching(
      session => session.egressInterface === iface);
  }

  bindHaConfiguration(read: () => string, apply: (text: string) => void): void {
    this.haService.bindConfiguration(read, apply);
  }

  applySslVpnSettings(s: SslVpnSettings): string | undefined { return this.sslVpn.apply({ ...s, vdom: this.getVdom().name }); }

  applySslVpnPortalProfile(profile: SslVpnPortalProfile): void { this.sslVpn.setProfile(profile); }

  removeSslVpnPortalProfile(name: string): void { this.sslVpn.removeProfile(name); }

  private sslVpnTunnelHost(vdom: string): Omit<SslVpnTunnelHost, 'random'> {
    const iface = sslVpnInterface(vdom);
    const { routes, identities } = this.getVdom(vdom);
    return {
      attach: ({ address, user, groups, routed }) => {
        if (routed) routes.addStatic(address, '255.255.255.255', undefined, { iface, id: `sslvpn-client:${address}` });
        identities.bind({
          address, user, source: 'local', groups, groupIds: this.getUserDirectory(vdom).groupIdsOf(groups),
          timeoutSec: this.sslVpn.sessionTable().getAuthTimeout() || UNLIMITED_LOGIN_SECONDS, livesWithTunnel: true,
        });
      },
      detach: ({ address }) => {
        routes.removeStatic(address, '255.255.255.255');
        identities.release(address);
      },
      receive: (packet) => {
        this.captureOnVirtualInterface(iface, 'in', packet);
        this.handleIpv4Frame(iface, packet);
      },
    };
  }

  capturesOn(iface: string): boolean {
    return this.getPort(iface) !== undefined || isNafInterface(iface) || isSslVpnInterface(iface);
  }

  private admitsPublishedTcp(iface: string, packet: IPv4Packet): boolean {
    const segment = packet.payload as { readonly destinationPort?: number } | undefined;
    const serving = this.servingInterface(iface, packet);
    const port = segment?.destinationPort;
    if (this.publishesService(serving, port)) return true;
    if (!this.sslVpn.isListening() || port !== this.sslVpn.port()) return this.management.admitsTcp(serving, packet);
    if (!this.sslVpn.claims(serving)) return this.management.isServicePort(port) && this.management.admitsTcp(serving, packet);
    const objects = this.getObjectStore(this.sslVpn.vdom());
    return this.sslVpn.admitsSource(iface, (names) => objects.matchesAnyAddress(names, packet.sourceIP.toString()));
  }

  syncIpsecTunnels(v?: string) {
    const vdom = this.getVdom(v);
    programIpsecEngine(this.ipsec, vdom.tunnels, vdom.certificates, this.services.now, {
      groupMembers: (name) => vdom.users.getGroup(name)?.members ?? [],
      mschapSecretOf: (user) => vdom.users.mschapSecretOf(user),
      serverName: () => this.getHostname(),
      pkiPeers: vdom.pkiPeers,
      ocsp: { policy: vdom.ocsp, deps: { tcpStack: () => this.tcp, now: this.services.now } },
      crls: { policy: vdom.crls, deps: this.crlDeps() },
    });
    this.ipsec.setConfigMethod((peer, request, negotiated) => this.answerConfigMethod(peer, request, negotiated));
  }

  getPkiPeers(v?: string): PkiPeerStore { return this.getVdom(v).pkiPeers; }

  getOcspPolicy(v?: string): OcspPolicyStore { return this.getVdom(v).ocsp; }

  getCrlPolicy(v?: string): CrlPolicyStore { return this.getVdom(v).crls; }

  updateCrl(name: string, v?: string): boolean { return this.getCrlPolicy(v).update(name, this.crlDeps()); }

  crlVerdictFor(certificate: X509Certificate, issuer: X509Certificate, v?: string): CrlVerdict {
    return this.getCrlPolicy(v).verdictFor(certificate, issuer, this.crlDeps());
  }

  private crlDeps(): CrlPolicyDeps {
    return { tcpStack: () => this.tcp, now: this.services.now, resolve: (name) => this.resolveHostName(name) };
  }

  getIpsecConcentrators(v?: string): IpsecConcentratorStore { return this.getVdom(v).ipsecConcentrators; }

  applyIpsecConcentrator(
    id: number, concentrator: { name: string; members: readonly string[]; srcCheck: boolean }, v?: string,
  ): string | undefined {
    const tunnels = this.getVdom(v).tunnels;
    for (const member of concentrator.members) {
      if (tunnels.getPhase1(member) === undefined) return `interface ${member} is not a declared IPsec tunnel.`;
    }
    this.getVdom(v).ipsecConcentrators.set({ id, ...concentrator });
    return undefined;
  }

  removeIpsecConcentrator(id: number, v?: string): void {
    this.getVdom(v).ipsecConcentrators.remove(id);
  }

  concentratorDisablesSrcCheck(iface: string, v?: string): boolean {
    return this.getVdom(v).ipsecConcentrators.disablesSrcCheck(iface);
  }

  getModeCfgPool(): ModeCfgPool { return this.modeCfg; }

  localGatewayOf(tunnel: string): string {
    return this.interfaces.get(this.tunnelBoundInterface(tunnel) ?? '')?.ip ?? '0.0.0.0';
  }

  ikeGatewaysOf(tunnel: string): readonly GatewaySecurityAssociation[] {
    const entries = cryptoEntriesFor(this.ipsec, tunnel);
    return this.ipsec.observables.ikeSAs.get()
      .filter(sa => entries.some(entry => entry === this.ipsec.negotiatedEntryFor(sa.peerIp)) && this.ipsec.hasIkeSA(sa.peerIp))
      .map(sa => ({
        peer: sa.peerIp, peerPort: this.ipsec.peerPortOf(sa.peerIp), local: sa.localIp, createdAt: sa.createdAt,
        natTraversal: this.ipsec.getIPSecSAs(sa.peerIp)[0]?.natT === true,
      }));
  }

  private answerConfigMethod(
    peer: string, request: IkeConfigRequest, negotiated?: CryptoMapEntry | null,
  ): IkeConfigReply | string | undefined {
    const selected = negotiated ? this.tunnelNegotiatedBy(negotiated) : undefined;
    if (!request.wantAddress) {
      const xauth = request.identity === undefined ? undefined
        : selected === undefined ? this.xauthTunnelFor(peer)
          : selected.tunnel.authUserGroup === undefined ? undefined : selected;
      if (xauth === undefined) return undefined;
      return this.xauthAdmits(xauth.tunnel, xauth.vdom, request) ? undefined : 'AUTHENTICATION_FAILED';
    }

    const owned = selected === undefined ? this.modeCfgTunnelFor(peer)
      : this.modeCfg.configuredFor(selected.tunnel) ? selected : undefined;
    if (!owned) return 'IPv4 pool is not configured';
    const { tunnel, vdom } = owned;

    if (tunnel.authUserGroup !== undefined && !this.xauthAdmits(tunnel, vdom, request)) return 'AUTHENTICATION_FAILED';

    const assignment = this.modeCfg.assign(tunnel, peer, request.identity);
    if (assignment === undefined) return 'IPv4 pool is not configured';
    if (assignment === 'exhausted') return 'IPv4 address pool is exhausted';

    const clientRoutes = this.getVdom(vdom).routes;
    clientRoutes.removeStatic(assignment.address, '255.255.255.255');
    clientRoutes.addStatic(assignment.address, '255.255.255.255', undefined, {
      iface: tunnel.name, id: `modecfg-client:${tunnel.name}:${assignment.address}`,
    });
    this.getVdom(vdom).tunnels.markUp(tunnel.name);
    if (tunnel.authUserGroup !== undefined && request.identity !== undefined) {
      const directory = this.getUserDirectory(vdom);
      const groups = directory.groupsOf(request.identity);
      this.getVdom(vdom).identities.bind({
        address: assignment.address, user: request.identity, source: 'local', groups,
        groupIds: directory.groupIdsOf(groups), timeoutSec: tunnel.keyLifeSeconds, livesWithTunnel: true,
      });
    }

    return {
      address: assignment.address,
      netmask: assignment.netmask,
      splitInclude: this.splitSubnetsOf(vdom, assignment.splitInclude),
      dnsServers: assignment.dnsServers,
    };
  }

  private xauthAdmits(tunnel: Phase1Tunnel, vdom: string, request: IkeConfigRequest): boolean {
    if (tunnel.authUserGroup === undefined) return false;
    const directory = this.getUserDirectory(vdom);
    const user = request.identity ?? '';
    const authenticated = request.authenticatedBy === 'eap'
      ? tunnel.eap === true
      : directory.authenticateLocal(user, request.credential ?? '');
    return user.length > 0 && authenticated && directory.groupsOf(user).includes(tunnel.authUserGroup);
  }

  private xauthTunnelFor(peer: string): { tunnel: Phase1Tunnel; vdom: string } | undefined {
    let fallback: { tunnel: Phase1Tunnel; vdom: string } | undefined;
    for (const vdom of this.vdoms.names()) {
      for (const tunnel of this.getVdom(vdom).tunnels.all()) {
        if (tunnel.authUserGroup === undefined) continue;
        if (tunnel.remoteGateway === peer) return { tunnel, vdom };
        if (tunnel.type === 'dynamic') fallback ??= { tunnel, vdom };
      }
    }
    return fallback;
  }

  private releaseDialupPeer(vdom: string, tunnel: string, peer: string): void {
    const held = this.modeCfg.assignmentOf(tunnel, peer);
    if (held === undefined) return;
    this.modeCfg.release(tunnel, peer);
    const context = this.getVdom(vdom);
    context.routes.removeStatic(held.address, '255.255.255.255');
    context.identities.release(held.address);
    if (this.modeCfg.assignmentsOf(tunnel).length > 0) return;
    context.tunnels.markDown(tunnel, null);
    context.tunnels.markGateway(tunnel, false);
  }

  private tunnelNegotiatedBy(entry: CryptoMapEntry): { tunnel: Phase1Tunnel; vdom: string } | undefined {
    for (const vdom of this.vdoms.names()) {
      for (const tunnel of this.getVdom(vdom).tunnels.all()) {
        if (cryptoEntriesFor(this.ipsec, tunnel.name).includes(entry)) return { tunnel, vdom };
      }
    }
    return undefined;
  }

  private modeCfgTunnelFor(peer: string): { tunnel: Phase1Tunnel; vdom: string } | undefined {
    let fallback: { tunnel: Phase1Tunnel; vdom: string } | undefined;
    for (const vdom of this.vdoms.names()) {
      for (const tunnel of this.getVdom(vdom).tunnels.all()) {
        if (!this.modeCfg.configuredFor(tunnel)) continue;
        if (tunnel.remoteGateway === peer) return { tunnel, vdom };
        fallback ??= { tunnel, vdom };
      }
    }
    return fallback;
  }

  private splitSubnetsOf(vdom: string, name: string | undefined): readonly string[] {
    if (name === undefined) return [];
    const object = this.getObjectStore(vdom).getAddress(name);
    if (object?.value === undefined) return [];
    return object.careMask === undefined
      ? [object.value]
      : [`${object.value}/${object.careMask}`];
  }

  bringUpIpsecTunnel(name: string, v?: string): boolean {
    this.syncIpsecTunnels(v);
    const brought = bringUpTunnel(this.ipsec, this.getVdom(v).tunnels, name);
    this.applyAssignedConfiguration(name, v);
    return brought;
  }

  private applyAssignedConfiguration(name: string, v?: string): void {
    const vdom = this.getVdom(v);
    const assignment = vdom.tunnels.receivedAssignment(name);
    if (!assignment) return;

    this.interfaces.configure(name, {
      up: true, ip: assignment.address, mask: assignment.netmask,
    });
    for (const subnet of assignment.splitInclude) {
      const [network, mask] = subnet.split('/');
      vdom.routes.addStatic(network, mask ?? '255.255.255.255', undefined, {
        iface: name, id: `modecfg:${name}:${network}`,
      });
    }
  }

  clearIpsecGateway(name: string, v?: string): void {
    const tunnels = this.getVdom(v).tunnels;
    if (this.hangUpDialupClients(name, v)) return;
    if (!this.dropIpsecGateway(name, v)) return;
    this.syncIpsecTunnels(v);
    bringUpTunnel(this.ipsec, tunnels, name);
  }

  private hangUpDialupClients(name: string, v?: string): boolean {
    const dialup = this.dialupGatewaysNamed(name, v);
    for (const gateway of dialup ?? []) this.ipsec.clearSAsForPeer(gateway.peer);
    return dialup !== undefined;
  }

  knowsIpsecGateway(name: string, v?: string): boolean {
    return this.getVdom(v).tunnels.getPhase1(name) !== undefined || (this.dialupGatewaysNamed(name, v)?.length ?? 0) > 0;
  }

  private dialupGatewaysNamed(name: string, v?: string): readonly GatewaySecurityAssociation[] | undefined {
    const tunnels = this.getVdom(v).tunnels;
    if (tunnels.getPhase1(name)?.type === 'dynamic') return this.ikeGatewaysOf(name);
    const instance = /^(.+)_(\d+)$/.exec(name);
    if (instance === null || tunnels.getPhase1(name) !== undefined || tunnels.getPhase1(instance[1])?.type !== 'dynamic') return undefined;
    return this.ikeGatewaysOf(instance[1]).slice(Number(instance[2]), Number(instance[2]) + 1);
  }

  bringDownIpsecTunnel(name: string, v?: string): boolean {
    return this.hangUpDialupClients(name, v) || this.dropIpsecGateway(name, v);
  }

  private dropIpsecGateway(name: string, v?: string): boolean {
    const tunnels = this.getVdom(v).tunnels;
    const tunnel = tunnels.getPhase1(name);
    if (!tunnel) return false;

    this.ipsec.clearSAsForPeer(tunnel.remoteGateway);
    tunnels.markDown(name, null);
    tunnels.markGateway(name, false);
    return true;
  }

  private sendUdpToPeer(destIp: string, port: number, payload: unknown, destinationPort = port): boolean {
    const iface = this.tunnelInterfaceTowards(destIp);
    return this.sendUdpDatagram({
      destination: new IPAddress(destIp),
      destinationPort, sourcePort: port, payload,
      payloadBytes: ikePayloadLength(payload),
      ...(iface === undefined ? {} : { iface }),
    });
  }

  tunnelBoundInterface(tunnelName: string): string | undefined {
    for (const vdom of this.vdoms.names()) {
      const tunnel = this.getVdom(vdom).tunnels.all().find((entry) => entry.name === tunnelName);
      if (tunnel !== undefined && tunnel.boundInterface.length > 0) return tunnel.boundInterface;
    }
    return undefined;
  }

  private tunnelInterfaceTowards(peer: string): string | undefined {
    for (const vdom of this.vdoms.names()) {
      const tunnel = this.getVdom(vdom).tunnels.all()
        .find((entry) => entry.remoteGateway === peer && entry.boundInterface.length > 0);
      if (tunnel !== undefined) return tunnel.boundInterface;
    }
    return undefined;
  }

  sourceAddressFor(destination: IPAddress, iface?: string): IPAddress | null {
    const egress = this.localEgress(destination.toString(), { iface })?.iface;
    const source = egress === undefined ? undefined : this.interfaces.get(egress)?.ip;
    return source === undefined ? null : new IPAddress(source);
  }

  private localEgress(
    target: string, from: LocalTrafficOrigin,
  ): { iface: string; nextHop?: string } | undefined {
    return this.routedEgress(target, this.vdomOfLocalTraffic(from), from.iface);
  }

  private vdomOfLocalTraffic(from: LocalTrafficOrigin): string {
    if (from.iface !== undefined) return this.vdoms.vdomOfInterface(from.iface);
    const owner = from.source === undefined ? undefined : this.interfaces.owningInterface(from.source);
    return owner === undefined ? this.managementVdom() : this.vdoms.vdomOfInterface(owner);
  }

  managementVdom(): string { return ROOT_VDOM; }

  private vdomOfClient(address: string): string {
    const iface = this.interfaces.interfaceForDestination(address);
    return iface === undefined ? this.managementVdom() : this.vdoms.vdomOfInterface(iface);
  }

  private routedEgress(
    target: string, vdom: string, iface?: string,
  ): { iface: string; nextHop?: string } | undefined {
    const routes = this.getVdom(vdom).routes;
    if (iface !== undefined) {
      const via = routes.resolveNextHopVia(target, iface);
      return via === undefined ? undefined : { iface, nextHop: via.nextHop };
    }
    const route = routes.resolveNextHop(target);
    return route === undefined ? undefined : { iface: route.iface, nextHop: route.nextHop };
  }

  sendUdpDatagram(request: UdpSendRequest): boolean {
    const egress = this.localEgress(request.destination.toString(), {
      iface: request.iface, source: request.source?.toString(),
    });
    const iface = egress?.iface;
    const source = request.source?.toString()
      ?? (iface === undefined ? undefined : this.interfaces.get(iface)?.ip);
    if (iface === undefined || source === undefined) return false;

    const packet = buildUdpOverIpv4(new IPAddress(source), request);
    this.logLocalOut(iface, packet);
    this.forward(iface, packet, egress?.nextHop);
    return true;
  }

  sendIpv4FrameArpAware(
    iface: string, packet: IPv4Packet, nextHop: IPAddress,
  ): void {
    this.proxiedSessions.account(packet);
    this.forward(iface, packet, nextHop.toString());
  }

  private emailServer: EmailServerSettings = NO_EMAIL_SERVER;

  applyEmailServer(settings: EmailServerSettings): void { this.emailServer = settings; }
  getEmailServer(): EmailServerSettings { return this.emailServer; }

  private deliverSecondFactorCode(_vdom: string, recipient: string, code: string): Promise<boolean> {
    return this.automation.email.send({
      recipients: [recipient], subject: 'Authentication code', body: `Your authentication code is ${code}`,
    });
  }

  private readonly automation: FirewallAutomation;
  private banPersistency = 'disabled';
  private logTextOf: (record: FirewallLogRecord) => string = () => '';

  getAutomation(): AutomationEngine { return this.automation.engine; }
  getBannedSources(): BannedSources { return this.automation.bans; }
  setBanPersistency(persistency: string): void { this.banPersistency = persistency; }
  bindLogText(render: (record: FirewallLogRecord) => string): void { this.logTextOf = render; }

  protected runAutomationScript(accessProfile: string, lines: readonly string[]): string | null {
    void accessProfile;
    void lines;
    return null;
  }

  private createAutomation(): FirewallAutomation {
    return buildAutomation({
      now: () => this.getSystemClockMs(),
      localNow: () => this.localNow(),
      scheduler: () => this.getScheduler(),
      tcp: () => this.tcp,
      hostname: () => this.getHostname(),
      emailSettings: () => this.emailServer,
      trustAnchors: () => this.getCertificateStore().trustAnchors(),
      addressOf: (name) => this.addressOfHost(name),
      localAddressToward: (address) => this.localAddressToward(address),
      appendLog: (draft) => { this.getLogStore(this.managementVdom()).append(draft); },
      logText: (record) => this.logTextOf(record),
      runScript: (profile, lines) => this.runAutomationScript(profile, lines),
      system: {
        reboot: () => { this.rebootNow(); },
        shutdown: () => { this.shutdownNow(); },
        'backup-config': () => { this.recordConfigRevision('admin', '', this.configSnapshot?.() ?? ''); },
      },
    });
  }

  private quarantine(address: string | undefined, seconds: number | undefined, cause: BanCause): void {
    if (address === undefined || seconds === undefined) return;
    this.automation.bans.ban(address, { cause, seconds });
  }

  remoteAuthenticate(
    vdom: string, server: string, user: string, password: string, authType?: string,
  ): Promise<RemoteAuthOutcome> {
    return remoteAuthenticate({
      ldapRound: (servers, profile, name, secret) => this.ldapRound(servers, profile, name, secret),
      server: (n) => this.getVdom(vdom).users.getServer(n),
      radiusRound: (address, name, secret, authType) => this.radiusRound(address, name, secret, authType),
      tacacs: this.tacacs,
    }, server, user, password, authType);
  }

  private async ldapRound(
    servers: readonly string[], profile: LdapServerProfile, user: string, password: string,
  ): Promise<LdapAuthenticationResult> {
    let last: LdapAuthenticationResult = { kind: 'unreachable', groups: [] };
    for (const server of servers) {
      const address = await this.addressOfHost(server);
      if (address === null) continue;
      last = authenticateOverLdap({
        tcp: this.tcp,
        authority: (name) => this.getCertificateStore().authority(name)?.certificate,
      }, address, server, profile, user, password);
      if (last.kind !== 'unreachable') return last;
    }
    return last;
  }

  protected async addressOfHost(name: string): Promise<string | null> {
    if (isValidIPv4(name)) return name;
    await this.awaitHostName(name);
    return this.resolveHostName(name);
  }

  private async radiusExchange(
    method: string, user: string, password: string, address: string,
  ): Promise<RadiusRoundOutcome> {
    if (method !== 'ms_chap_v2') return this.radius.authenticateWithAttributes(user, password, method === 'chap' ? 'chap' : 'pap', address);
    const outcome = await this.radius.authenticateMsChapV2(user, password, address);
    return { result: outcome.kind, attributes: outcome.kind === 'accept' ? outcome.attributes : [] };
  }

  private async radiusRound(
    address: string, user: string, password: string, authType: string | undefined,
  ): Promise<RadiusRound> {
    const methods = authType === 'pap' ? ['pap']
      : authType === 'chap' ? ['chap']
        : authType === 'ms_chap_v2' ? ['ms_chap_v2']
          : ['pap', 'ms_chap_v2', 'chap'];
    const reached = await this.reachableRadiusServer(address);
    if (reached === null) return { result: 'timeout', groups: [] };
    for (const method of methods) {
      const round = await this.radiusExchange(method, user, password, reached);
      if (round.result !== 'reject') {
        return { result: round.result, groups: textVsaValues(round.attributes, FORTINET_VENDOR_ID, FORTINET_GROUP_NAME) };
      }
    }
    return { result: 'reject', groups: [] };
  }

  private async reachableRadiusServer(declared: string): Promise<string | null> {
    const address = await this.addressOfHost(declared);
    if (address === null || address === declared) return address;
    const settings = this.radius.getConfig().servers.find((server) => server.ip === declared);
    this.radius.addServer(address, settings?.sharedSecret ?? '', { port: settings?.authPort });
    return address;
  }

  registerRadiusServer(server: Pick<RemoteServer,
    'address' | 'secret' | 'port' | 'secondaryAddress' | 'secondarySecret' | 'tertiaryAddress' | 'tertiarySecret'>,
  ): void {
    const declared: ReadonlyArray<readonly [string | undefined, string | undefined]> = [
      [server.address, server.secret],
      [server.secondaryAddress, server.secondarySecret],
      [server.tertiaryAddress, server.tertiarySecret],
    ];
    for (const [address, secret] of declared) {
      if (address === undefined || address === '' || address === '0.0.0.0') continue;
      this.radius.addServer(address, secret ?? '', { port: server.port });
    }
  }

  forgetRadiusServer(server: Pick<RemoteServer, 'address' | 'secondaryAddress' | 'tertiaryAddress'>): void {
    const stillDeclared = new Set<string>();
    const directory = this.getUserDirectory();
    for (const name of directory.serverNames()) {
      const other = directory.getServer(name);
      if (other?.kind !== 'radius') continue;
      for (const address of [other.address, other.secondaryAddress, other.tertiaryAddress]) {
        if (address !== undefined) stillDeclared.add(address);
      }
    }
    for (const address of [server.address, server.secondaryAddress, server.tertiaryAddress]) {
      if (address !== undefined && !stillDeclared.has(address)) this.radius.removeServer(address);
    }
  }

  setAuthPortalPorts(httpPort: number, httpsPort: number): void {
    this.portals.setPorts(httpPort, httpsPort);
  }

  setAuthPortalSecureHttp(on: boolean): void { this.authPortalSecureHttp = on; }
  authPortalUsesHttps(): boolean { return this.authPortalSecureHttp; }

  getAuthPortalPorts(): PortalPorts { return this.portals.ports(); }
  startAuthPortal(): boolean { return this.portals.startAuth(); }

  applyAdminAccount(admin: AdminAccountDraft): void { this.management.applyAdmin(admin); }
  removeAdminAccount(name: string): boolean { return this.management.removeAdmin(name); }
  protected setAdminSecretMatcher(matches: (stored: string, typed: string) => boolean): void { this.management.setSecretMatcher(matches); }
  applyApiUser(user: ApiUserDraft): void { this.management.applyApiUser(user); }
  removeApiUser(name: string): void { this.management.removeApiUser(name); }
  authenticateApiKey(key: string, source: string): ApiPrincipal | null { return this.management.authenticateApiKey(key, source, name => this.getVdom().schedules.activeAt(name, this.services.now())); }

  applyPasswordExpiry(policy: PasswordExpiryPolicy): void {
    this.management.applyPasswordExpiry(policy);
  }

  adminPasswordExpired(name: string): boolean {
    return this.management.passwordExpired(name);
  }

  getPasswordHistory(): PasswordHistory { return this.management.passwordHistory(); }

  adminNames(): readonly string[] { return this.access.adminNames(); }

  getAdminAccount(name: string) { return this.access.getAdmin(name); }

  adminMustChoosePassword(name: string): boolean {
    return this.management.requiresPasswordChange(name);
  }

  authenticateAdmin(name: string, password: string, source?: string): boolean {
    return this.management.login(name, password, source);
  }

  failedLoginsOf(name: string): number { return this.management.failedLoginsOf(name); }

  forgetFailedLogins(name: string): void { this.management.noteLogin(name); }

  adminIsLockedOut(name: string): boolean {
    return this.management.isLockedOut(name);
  }

  vdomsAssignedTo(admin: string): readonly string[] | null {
    const account = this.access.getAdmin(admin);
    if (!this.multiVdom || account === undefined || account.profile === SUPER_ADMIN) return null;
    return account.vdoms.length === 0 ? [this.managementVdom()] : account.vdoms;
  }

  adminReaches(admin: string, localAddress: string): boolean {
    const assigned = this.vdomsAssignedTo(admin);
    return assigned === null
      || this.interfaces.owningInterface(localAddress, (iface) => assigned.includes(this.vdoms.vdomOfInterface(iface))) !== undefined;
  }

  adminTrustsSource(name: string, source: string): boolean {
    return this.management.trustsSource(name, source);
  }

  configureInterface(name: string, config: InterfaceConfig): void {
    const before = this.interfaces.get(name);
    this.interfaces.configure(name, config);
    for (const routing of this.l3.routings()) routing.refreshInterfaces();
    const after = this.interfaces.get(name);
    if (before?.ip !== after?.ip || before?.mask !== after?.mask) {
      this.snmpService?.raise({ kind: 'interface-address', port: name });
      this.ipConflicts.probeWhenEnabled(name);
    }
  }

  protected override addPort(port: Port): void {
    super.addPort(port);
    port.onLinkChange((state) => {
      this.snmpService?.raise({ kind: 'link', port: port.getName(), up: state === 'up' });
      this.logInterfaceStatus(port.getName(), state === 'up');
      for (const routing of this.l3.routings()) {
        routing.linkChanged(port.getName(), state === 'up');
        if (state === 'up') routing.getBgp().scheduleReadvertisement();
        else routing.getBgp().interfaceWentDown(port.getName());
      }
    });
  }

  interfaceForwards(name: string): boolean { return this.interfaces.isUp(name); }

  protected routesInterface(iface: string): boolean {
    void iface;
    return true;
  }

  protected holdsConnectedRoute(_iface: string): boolean { return true; }

  protected speaksRoutingOn(iface: string): boolean { return this.routesInterface(iface); }

  protected logInterfaceStatus(iface: string, up: boolean): void {
    void iface;
    void up;
  }

  simulate(request: SimulationRequest): SimulationResult {
    if (!this.getPort(request.ingressPort)) {
      throw new UnknownSimulationInterfaceError(request.ingressPort);
    }
    const context = makePacketContext({
      ingressPort: request.ingressPort, packet: buildSimulatedPacket(request),
      arrivedAt: this.services.now(), simulated: true,
    });
    const accepted = this.processPipeline(context).verdict === 'accepted';
    this.traces.remember(context);
    return summariseSimulation(context, accepted);
  }

  protected packetRefused(context: PacketContext, frame: EthernetFrame | undefined): void {
    void context;
    void frame;
  }

  protected reachesTheBox(_iface: string, _traffic: LocalInTraffic, _arrival?: TunnelArrival): boolean { return true; }

  admitsToTheBox(iface: string, packet: IPv4Packet): boolean {
    if (!this.reachesTheBox(iface, localInTrafficOfIpv4(packet))) return false;
    if (this.localInVerdict(iface, packet) === 'deny') return false;
    const serving = this.servingInterface(iface, packet);
    if (packet.protocol === IP_PROTO_ICMP) return this.allowsAccess(serving, 'ping');
    if (packet.protocol === IP_PROTO_TCP) return this.management.servesSource(iface, getPacketDstPort(packet), packet.sourceIP.toString());
    return (this.snmpService?.listensOn(packet) ?? false) && this.allowsAccess(serving, 'snmp');
  }

  setInterfaceMtu(name: string, mtu: number | undefined): void {
    this.interfaces.configure(name, { mtu: mtu ?? DEFAULT_INTERFACE_MTU });
  }

  setInterfaceUp(name: string, up: boolean): void {
    const wasUp = this.interfaces.get(name)?.up === true;
    this.adminIntent.set(name, up);
    this.interfaces.setUp(name, up);
    if (up && !wasUp) this.ipConflicts.probeWhenEnabled(name);
  }

  now(): number { return this.services.now(); }

  getSessionHelpers(): SessionHelperTable { return this.sessionHelpers; }
  getIpMacBindings(): IpMacBindings { return this.ipMacBindings; }
  getMulticastPolicies(): MulticastPolicies { return this.multicastPolicies; }
  getInterfacePolicies(): InterfacePolicies { return this.interfacePolicies; }
  getIpTranslations(): Map<string, { id: string; start: number; end: number; mapStart: number }> { return this.ipTranslations; }
  getSniffers(): PacketSniffers { return this.sniffers; }

  private cryptoMapPolicy?: CryptoMapPolicy;

  protected protectTrafficWith(policy: CryptoMapPolicy): void {
    this.cryptoMapPolicy = policy;
    this.services.bypassesInterfaceRules = (arrival) => arrival.byCryptoMap && policy.bypassesInterfaceRules();
    this.services.tunnelFilterRefuses = (context, flow) => {
      if (context.arrival !== undefined) return !policy.admitsTunnelled(context.arrival.peer, flow);
      const peer = this.tunnelPeerTowards(context.egressPort, context.packet);
      return peer !== undefined && !policy.admitsTunnelled(peer, seenFromPeer(flow));
    };
  }

  protected tunnelPeerTowards(egressPort: string | undefined, packet: PacketContext['packet']): string | undefined {
    if (egressPort === undefined || packet.type !== 'ipv4') return undefined;
    return this.clientPeerTowards(packet) ?? this.vdoms.contextOfInterface(egressPort).tunnels.getPhase1(egressPort)?.remoteGateway
      ?? peerProtecting(this.ipsec, egressPort, packet);
  }

  protected clientPeerTowards(_packet: IPv4Packet): string | undefined { return undefined; }

  protected publishesService(_iface: string, _port: number | undefined): boolean { return false; }

  protected refusesNewConnections(): boolean { return this.load.refusesNewSessions(); }

  protected ageArpAfter(seconds: number): void { this.arp.setAging(seconds); }

  protected treatFlowsWith(reader: FlowTreatmentReader): void { this.services.treatmentFor = reader; }

  setSessionTimers(timers: Partial<SessionTimeoutProfile>): void {
    Object.assign(this.sessionTimers, timers);
  }

  private timezone = TimeZone.of('Europe/Paris');

  setTimezone(name: string): void {
    const zone = TimeZone.parse(name);
    if (zone) this.timezone = zone;
  }

  getTimezone(): string { return this.timezone.name; }

  getTimeZone(): TimeZone { return this.timezone; }

  localNow(): number { return this.localTimeOf(this.now()); }

  localClock(): { localMs: number; offsetMin: number } {
    const at = this.now();
    return {
      localMs: this.localTimeOf(at),
      offsetMin: offsetMinutesAt(this.timezone, at),
    };
  }
  localTimeOf(at: number): number { return localMsAt(this.timezone, at); }

  setLocalClock(localMs: number): void {
    this._setSystemClock(utcMsForLocal(this.timezone, localMs));
  }

  managementIdleTimeoutMs(): number { return this.management.idleTimeoutMs(); }

  protected managementSshIdentification(): string | undefined { return undefined; }

  protected managementSshHostKeyAlgorithm(): SshKeyAlgorithm { return 'ssh-ed25519'; }

  protected managementSshHostKeys(): readonly SshHostKey[] { return []; }

  protected createLogging(): LoggingConfig { return new LoggingConfig(); }

  getLoggingConfig(): LoggingConfig { return this.logging; }

  managementSockets(): readonly TcpSocket[] {
    return this.tcp.listSockets().filter((socket) => socket.state !== 'closed' && socket.state !== 'listen');
  }

  managementSocketInfo(socket: TcpSocket): TcpInfo { return this.tcp.infoOf(socket); }

  localOriginatedSessions(): FirewallSession[] {
    return localOriginatedSessions({
      sockets: () => this.tcp.listSockets(),
      now: () => this.now(),
      egressInterface: (destination) => this.getRouteTable().resolveNextHop(destination)?.iface ?? '',
      tcpTimeoutSec: 3600,
    });
  }
  getSyslogAgent(): SyslogAgent { return this.syslog; }
  getSyslogCollectors(): SyslogCollectorTable { return this.syslogCollectors; }

  private logRecordRelay: ((record: FirewallLogRecord) => void) | undefined;

  bindLogRecordRelay(relay: (record: FirewallLogRecord) => void): void {
    this.logRecordRelay = relay;
  }

  syncSyslogAgent(): void { projectLoggingOntoSyslogAgent(this.logging, this.syslog); }

  logFirewallEvent(event: FirewallLogEvent, facts: FirewallLogFacts): void {
    emitFirewallEvent(this.eventSink(), event, facts);
  }

  protected logMessage(id: string, severity: Severity, text: string): void { emitNumberedMessage(this.eventSink(), id, severity, text); }

  private eventSink(): FirewallEventSink {
    return {
      catalog: this.profile.syslogCatalog, osName: this.profile.osName, logging: this.logging, syslog: this.syslog,
      relayToSyslog: this.profile.composesRemoteSyslog !== true,
    };
  }

  clearTranslations(matches?: (session: FirewallSession) => boolean): number {
    return clearVdomTranslations(this.vdoms.all(), matches);
  }

  setSchedule(schedule: ScheduleObject, vdom?: string): boolean {
    return this.getVdom(vdom).schedules.upsert(schedule);
  }

  setAllowedAccess(iface: string, services: readonly string[]): void {
    this.management.setAllowedAccess(iface, services);
  }

  allowsAccess(iface: string, service: string): boolean {
    return this.management.allowsAccess(iface, service);
  }

  setManagementSources(service: string, iface: string, sources: readonly ManagementSource[]): void {
    this.management.setServiceSources(service, iface, sources);
  }

  clearManagementSources(service: string, iface: string): void {
    this.management.clearServiceSources(service, iface);
  }

  allowedAccessOn(iface: string): readonly string[] {
    return this.management.allowedAccessOn(iface);
  }

  setSshPasswordAllowed(allowed: boolean): void {
    this.management.setSshPasswordAllowed(allowed);
  }

  setSshAlgorithms(algorithms: SshAlgorithmPreferences): void {
    this.management.setSshAlgorithms(algorithms);
  }

  setManagementPorts(patch: Partial<ManagementPorts>): void {
    this.management.setManagementPorts(patch);
  }

  setAdminIdleTimeout(minutes: number): void { this.management.setIdleTimeout(minutes); }

  setAdminHttpsRedirect(enabled: boolean): void {
    this.management.setAdminHttpsRedirect(enabled);
  }

  setAdminServerCertificate(name: string): void {
    this.management.setAdminServerCertificate(name);
  }

  protected adminHttpApp(): AdminHttpApp | null { return null; }

  private adminServerCertificate(): AdminServerCertificate | undefined {
    const store = this.getCertificateStore();
    const name = this.management.adminServerCertificateName();
    if (!store.hasLocal(name)) return undefined;
    let resolved: AdminServerCertificateMaterial | undefined;
    return {
      name,
      material: () => {
        if (resolved === undefined) {
          const declared = store.local(name)!;
          resolved = { certificate: declared.certificate, privateKey: declared.privateKey };
        }
        return resolved;
      },
    };
  }



  setAdminLockout(threshold: number, durationSec: number): void {
    this.management.setLockout(threshold, durationSec);
  }

  protected createManagementCli(
    _user: string, _origin: string,
  ): ManagementCli | null { return null; }

  protected managementDialect(): ManagementDialect { return DEFAULT_MANAGEMENT_DIALECT; }

  protected managementRunningConfig(): string { return ''; }

  savedConfiguration(): string | null { return null; }

  certificateStore(): FirewallCertificateStore | undefined { return undefined; }

  flashFiles(): readonly FirewallFile[] { return []; }

  restoreFlashFiles(_files: readonly FirewallFile[]): void { return; }

  keepSavedConfiguration(_text: string): void { return; }

  getRunningConfig(): string { return this.managementRunningConfig(); }

  protected configurationLines(text: string): readonly string[] {
    return text.split('\n').map((line) => line.trim()).filter((line) => line.length > 0);
  }

  protected replayLine(line: string): Promise<string> {
    return this.executeCommand(line);
  }

  private restoringConfiguration = false;

  isRestoringConfiguration(): boolean { return this.restoringConfiguration; }

  async replayConfig(text: string): Promise<ReplayRejection[]> {
    this.restoringConfiguration = true;
    try {
      return await this.replayLines(text);
    } finally {
      this.restoringConfiguration = false;
    }
  }

  private async replayLines(text: string): Promise<ReplayRejection[]> {
    const rejected: ReplayRejection[] = [];
    let skippedDepth = 0;
    for (const trimmed of this.configurationLines(text)) {
      if (skippedDepth > 0) {
        if (trimmed.startsWith('config ')) skippedDepth++;
        else if (trimmed === 'end') skippedDepth--;
        continue;
      }
      if (!this.multiVdom && SINGLE_VDOM_LEGACY_BLOCKS.includes(trimmed)) {
        skippedDepth = 1;
        continue;
      }
      const reply = await this.replayLine(trimmed);
      if (REPLAY_REFUSAL.test(reply)) rejected.push({ line: trimmed, reply: reply.split('\n')[0] });
    }
    return rejected;
  }

  getVdomRegistry(): VdomRegistry { return this.vdoms; }

  getVdom(name?: string): VdomContext {
    return this.vdoms.require(name ?? this.activeVdom);
  }

  setActiveVdom(name: string): void {
    this.vdoms.require(name);
    this.activeVdom = name;
  }

  activeVdomName(): string { return this.activeVdom; }

  vdomNames(): readonly string[] { return this.vdoms.names(); }

  maxVdoms(): number { return this.profile.maxVirtualDomains ?? 1; }

  private readonly vdomLimits = new Map<string, VdomResourceLimits>();

  applyVdomProperty(vdom: string, limits: VdomResourceLimits): string | undefined {
    if (!this.vdoms.has(vdom)) return `vdom ${vdom} does not exist.`;
    this.vdomLimits.set(vdom, limits);
    this.vdoms.require(vdom).sessions.setMaxSessions(ceilingOf(limits, 'session'));
    return undefined;
  }

  vdomCeiling(resource: VdomResource, vdom: string = this.activeVdom): number | undefined {
    return ceilingOf(this.vdomLimits.get(vdom), resource);
  }
  setMultiVdom(enabled: boolean): void { this.multiVdom = enabled; }
  multiVdomEnabled(): boolean { return this.multiVdom; }
  assignInterfaceToVdom(iface: string, vdom: string): void {
    if (this.vdoms.vdomOfInterface(iface) !== vdom) this.arp.clearInterface(iface);
    this.vdoms.assignInterface(iface, vdom);
  }
  vdomOfInterface(i: string): string { return this.vdoms.vdomOfInterface(i); }
  createVdomLink(n: string): readonly string[] { return this.vdomLinks.create(n); }
  removeVdomLink(n: string): boolean { return this.vdomLinks.remove(n); }
  vdomLinkEnds(n: string): readonly string[] { return this.vdomLinks.ends(n); }
  vdomLinkPeer(i: string): string | undefined { return this.vdomLinks.peer(i); }

  setSwitchInterface(n: string, patch: SwitchGroupPatch): void {
    this.switchGroups.set(n, patch);
  }

  switchGroupOf(iface: string): SwitchGroup | undefined {
    return this.switchGroups.groupOf(iface);
  }

  applyGeoIpOverride(override: GeoIpOverride): void {
    this.geoIp.apply(override);
  }

  removeGeoIpOverride(name: string): boolean {
    return this.geoIp.remove(name);
  }

  getGeoIpOverrides(): GeoIpOverrides { return this.geoIp; }

  removeSwitchInterface(n: string): boolean { return this.switchGroups.remove(n); }
  switchInterfaces(): readonly string[] { return this.switchGroups.names(); }
  switchMembers(n: string): readonly string[] { return this.switchGroups.members(n); }

  sameSwitchInterface(left: string, right: string): boolean {
    return this.switchGroups.sameGroup(left, right);
  }

  setOperationMode(mode: DeploymentMode, vdom?: string): void {
    this.getVdom(vdom).settings.opmode = mode;
  }

  operationMode(vdom?: string): DeploymentMode {
    return this.getVdom(vdom).settings.opmode;
  }

  setManagementAddress(ip: string, mask: string, gateway?: string, vdom?: string): void {
    const settings = this.getVdom(vdom).settings;
    settings.manageIP = ip;
    settings.manageMask = mask;
    settings.gateway = gateway;
  }

  managementAddress(vdom?: string): string | undefined {
    return this.getVdom(vdom).settings.manageIP;
  }

  getInterfaceTable(): InterfaceTable { return this.interfaces; }
  getZoneTable(vdom?: string): ZoneTable { return this.getVdom(vdom).zones; }
  getSystemLoad(): SystemLoad { return this.load; }

  getStreamAssembler(): StreamAssembler { return this.streams; }

  private measureWorkload(): MemoryWorkload {
    let used = 0;
    let freeable = 0;
    for (const context of this.vdoms.all()) {
      const footprint = vdomFootprint({
        sessions: context.sessions.count(),
        policies: context.policy.ordered().length,
        addresses: context.objects.listAddresses().length,
        services: context.objects.listServices().length,
        routes: context.routes.all().length,
        logReserveBytes: context.logs.getMaxBytes() ?? 0,
        logRecordBytes: context.logs.usedBytes(),
      });
      used += footprint.usedBytes;
      freeable += footprint.freeableBytes;
    }
    const caches = cacheFootprint(this.arp.getCache().size);
    return { usedBytes: used + caches.usedBytes, freeableBytes: freeable + caches.freeableBytes };
  }

  getObjectStore(vdom?: string): ObjectStore { return this.getVdom(vdom).objects; }
  getPolicyStore(vdom?: string): PolicyStore { return this.getVdom(vdom).policy; }
  getSessionTable(vdom?: string): SessionTable { return this.getVdom(vdom).sessions; }
  getRouteTable(vdom?: string): RouteTable { return this.getVdom(vdom).routes; }
  getArpService(): ArpService { return this.arp; }
  bindFqdnVip(name: string, apply: () => void): void {
    this.fqdnVips.set(name, apply);
    apply();
  }

  unbindFqdnVip(name: string): void { this.fqdnVips.delete(name); }

  refreshFqdnVips(): void {
    for (const apply of this.fqdnVips.values()) apply();
  }

  getNatPolicy(vdom?: string): NatPolicyStore { return this.getVdom(vdom).natPolicy; }
  protected createPolicyRoutes(): PolicyRouteTable | undefined { return undefined; }

  protected createNatEngine(deps: FirewallNatEngineDeps): FirewallNatEngine { return new FirewallNatEngine(deps); }

  getNatEngine(vdom?: string): FirewallNatEngine { return this.getVdom(vdom).nat; }
  getIpPools(vdom?: string): IpPoolAllocator { return this.getVdom(vdom).pools; }
  getPolicyRoutes(vdom?: string): PolicyRouteTable { return this.getVdom(vdom).policyRoutes; }

  getSessionTtl(vdom?: string): SessionTtlTable { return this.getVdom(vdom).sessionTtl; }
  getScheduleStore(vdom?: string): ScheduleStore { return this.getVdom(vdom).schedules; }
  getShaperStore(vdom?: string): ShaperStore { return this.getVdom(vdom).shapers; }
  getLogStore(vdom?: string): FirewallLogStore { return this.getVdom(vdom).logs; }

  getLogSettings(vdom?: string): LogSettings { return this.getVdom(vdom).logSettings; }

  getPolicyCaptures(): PolicyCaptureStore { return this.policyCaptures; }

  private readonly policyCaptures = new PolicyCaptureStore();

  private capturePolicyPacket(
    context: PacketContext, frame: EthernetFrame | undefined,
  ): void {
    if (!frame) return;
    const rule = context.matchedPolicy;
    if (rule?.capturePackets !== true) return;

    this.policyCaptures.record(rule.id, {
      at: this.services.now(),
      iface: context.ingressPort,
      direction: 'in',
      frame,
    });
  }

  private logLocalTraffic(iface: string, packet: IPv4Packet, accepted: boolean): void {
    const kind: LocalTrafficKind = accepted
      ? 'local-in-allow'
      : classifyIpv4Destination(packet.destinationIP) === 'unicast'
        ? 'local-in-deny-unicast' : 'local-in-deny-broadcast';
    this.appendLocalTrafficLog(iface, packet, kind);
  }

  private logLocalOut(iface: string, packet: IPv4Packet): void {
    this.appendLocalTrafficLog(iface, packet, 'local-out');
  }

  private appendLocalTrafficLog(
    iface: string, packet: IPv4Packet, kind: LocalTrafficKind,
  ): void {
    const context = this.vdoms.contextOfInterface(iface);
    if (!context.logSettings.logs(kind)) return;

    this.trafficLogger?.onLocalTraffic?.({
      kind, iface, vdom: context.name, flow: flowKeyFromPacket(packet),
    });
  }
  getLogDisk(): LogDisk { return this.logDisk; }
  getLogRoller(): LogRoller { return this.logRoller; }
  getSavedConfiguration(): SavedConfiguration { return this.savedConfig; }
  getUtmProfiles(vdom?: string): UtmProfileStore { return this.getVdom(vdom).utm; }
  getIdentityTable(vdom?: string): IdentityTable { return this.getVdom(vdom).identities; }
  getUserDirectory(vdom?: string): UserDirectory { return this.getVdom(vdom).users; }
  getTunnelTable(vdom?: string): IpsecTunnelTable { return this.getVdom(vdom).tunnels; }
  getProfile(): FirewallProfile { return this.profile; }

  setCentralNat(enabled: boolean, vdom?: string): void {
    this.getVdom(vdom).settings.centralNat = enabled;
  }

  setTcpSessionWithoutSyn(allowed: boolean, vdom?: string): void {
    this.getVdom(vdom).settings.tcpSessionWithoutSyn = allowed;
  }

  setRecordsDeniedSessions(recorded: boolean, vdom?: string): void {
    this.getVdom(vdom).settings.recordsDeniedSessions = recorded;
  }

  setDeniedSessionTimeout(seconds: number): void {
    this.services.discardTimeoutSec = seconds;
  }

  setStrictSourceCheck(strict: boolean, vdom?: string): void {
    this.getVdom(vdom).settings.strictSourceCheck = strict;
  }

  setAsymmetricRouting(routing: { tcp: boolean; icmp: boolean }, vdom?: string): void {
    this.getVdom(vdom).settings.asymmetricRouting = { ...routing };
  }

  allowsTcpSessionWithoutSyn(vdom?: string): boolean {
    return this.getVdom(vdom).settings.tcpSessionWithoutSyn;
  }

  centralNatEnabled(vdom?: string): boolean {
    return this.getVdom(vdom).settings.centralNat;
  }

  setIpPool(pool: IpPool, vdom?: string): void {
    this.getVdom(vdom).pools.upsert(pool);
    this.nat64.forgetPool(this.vdomNamed(vdom), pool.name);
    this.routePoolToNaf(pool, vdom);
    publishPoolProxyArp(this.proxyArp, pool);
  }

  removeIpPool(name: string, vdom?: string): void {
    this.getVdom(vdom).pools.remove(name);
    this.nat64.forgetPool(this.vdomNamed(vdom), name);
    this.getVdom(vdom).routes.removeStaticById(nat64RouteId(name));
    this.proxyArp.clear(proxyOwnerKey('ippool', name));
  }

  applyNat64Vip(definition: Nat64VipDefinition, options: { readonly ruleId: string; readonly addRoute: boolean }): void {
    this.nat64.setVip(definition, options.ruleId);
    this.applyIpv6StaticRoute({
      id: nat64RuleId(definition.name), enabled: options.addRoute, iface: nafInterface(this.activeVdom), gateway: '::', distance: 1,
      priority: NAF_ROUTE_PRIORITY, destination: ipv6FromBigInt(definition.externalFrom).toString(),
      prefixLength: prefixLengthSpanning(definition.externalFrom, definition.externalTo, 128),
    });
  }

  removeNat64Vip(name: string): void {
    this.nat64.removeVip(name);
    this.removeIpv6StaticRoute(nat64RuleId(name));
  }

  applyNat46Vip(definition: Nat46VipDefinition, options: { readonly ruleId: string; readonly addRoute: boolean }): void {
    const vdom = this.activeVdom;
    this.nat46.setVip(vdom, definition, options.ruleId);
    const { routes } = this.getVdom(vdom);
    routes.removeStaticById(nat46VipRouteId(definition.name));
    if (!options.addRoute) return;
    const subnet = subnetSpanning(uint32ToIp(Number(definition.externalFrom)), uint32ToIp(Number(definition.externalTo)));
    if (subnet === null) return;
    routes.addStatic(subnet.network, subnet.mask, undefined, { iface: nafInterface(vdom), id: nat46VipRouteId(definition.name) });
  }

  removeNat46Vip(name: string): void {
    this.nat46.removeVip(this.activeVdom, name);
    this.getVdom().routes.removeStaticById(nat46VipRouteId(name));
  }

  applyNat46Pool(pool: Nat46Pool, options: { readonly addRoute: boolean }): void {
    this.nat46.setPool(this.activeVdom, pool);
    this.applyIpv6StaticRoute({
      id: nat46PoolRouteId(pool.name), enabled: options.addRoute, iface: nafInterface(this.activeVdom), gateway: '::', distance: 1,
      priority: NAF_ROUTE_PRIORITY, destination: ipv6FromBigInt(pool.from).toString(),
      prefixLength: prefixLengthSpanning(pool.from, pool.to, 128),
    });
  }

  removeNat46Pool(name: string): void {
    this.nat46.removePool(this.activeVdom, name);
    this.removeIpv6StaticRoute(nat46PoolRouteId(name));
  }

  private vdomNamed(vdom: string | undefined): string { return vdom ?? this.activeVdom; }

  private routePoolToNaf(pool: IpPool, vdom?: string): void {
    const { routes } = this.getVdom(vdom);
    routes.removeStaticById(nat64RouteId(pool.name));
    if (!pool.nat64 || !pool.addNat64Route) return;
    const subnet = subnetSpanning(pool.startIP, pool.endIP);
    if (subnet === null) return;
    routes.addStatic(subnet.network, subnet.mask, undefined, {
      iface: nafInterface(this.vdomNamed(vdom)), id: nat64RouteId(pool.name),
    });
  }

  private captureOnVirtualInterface(iface: string, direction: 'in' | 'out', packet: IPv4Packet | IPv6Packet): void {
    this.capture.record({
      at: this.services.now(), iface, direction,
      frame: {
        srcMAC: ZERO_MAC, dstMAC: ZERO_MAC,
        etherType: packet.type === 'ipv6' ? ETHERTYPE_IPV6 : ETHERTYPE_IPV4, payload: packet,
      },
    });
  }

  private readonly staticArpOwners = new Map<string, { readonly address: string; readonly iface: string }>();

  bindStaticArp(owner: string, address: string, mac: string, iface: string): void {
    this.unbindStaticArp(owner);
    this.arp.setStatic(address, new MACAddress(mac), iface);
    this.staticArpOwners.set(owner, { address, iface });
  }

  unbindStaticArp(owner: string): void {
    const held = this.staticArpOwners.get(owner);
    if (held === undefined) return;
    this.arp.removeStatic(held.address, held.iface);
    this.staticArpOwners.delete(owner);
  }

  setProxyArpEntries(owner: string, entries: readonly ProxyArpEntry[]): void {
    this.proxyArp.set(owner, entries);
  }

  clearProxyArpEntries(owner: string): void {
    this.proxyArp.clear(owner);
  }

  proxyArpAnswers(address: string, iface: string): boolean {
    return this.proxyArp.answers(address, iface)
      || this.vdoms.contextOfInterface(iface).nat.publishes(address, this.getZoneTable().zoneOf(iface) ?? iface);
  }

  proxyArpAddresses(): readonly ProxyArpEntry[] {
    return this.proxyArp.all();
  }

  bindPolicyToInterface(iface: string): void { this.boundPolicyInterfaces.add(iface); }
  unbindPolicyFromInterface(iface: string): void { this.boundPolicyInterfaces.delete(iface); }

  private readonly egressPolicyInterfaces = new Set<string>();
  private readonly managementOnlyInterfaces = new Set<string>();

  setManagementOnly(iface: string, reserved: boolean): void {
    if (reserved) this.managementOnlyInterfaces.add(iface);
    else this.managementOnlyInterfaces.delete(iface);
  }

  isManagementOnly(iface: string): boolean { return this.managementOnlyInterfaces.has(iface); }


  setPolicyBindings(ingress: readonly string[], egress: readonly string[]): void {
    this.boundPolicyInterfaces.clear();
    for (const iface of ingress) this.boundPolicyInterfaces.add(iface);
    this.egressPolicyInterfaces.clear();
    for (const iface of egress) this.egressPolicyInterfaces.add(iface);
  }
  hasPolicyBound(iface: string): boolean { return this.boundPolicyInterfaces.has(iface); }

  setSameSecurityTraffic(kind: 'inter-interface' | 'intra-interface', enabled: boolean): void {
    if (kind === 'inter-interface') this.sameSecurityInter = enabled;
    else this.sameSecurityIntra = enabled;
  }

  sameSecurityTrafficEnabled(kind: 'inter-interface' | 'intra-interface'): boolean {
    return kind === 'inter-interface' ? this.sameSecurityInter : this.sameSecurityIntra;
  }
  getPipeline(mode: DeploymentMode = 'nat'): FirewallPipeline {
    return this.pipelines.forMode(mode);
  }

  getPacketCapture(): PacketCapture { return this.capture; }

  onSessionClosed(
    observer: (session: FirewallSession, reason: SessionCloseReason) => void,
  ): void {
    this.sessionObserver = observer;
  }

  setTrafficLogger(logger: TrafficLogger): void {
    this.trafficLogger = logger;
  }

  recentTraces(limit = TRACE_HISTORY): readonly PacketContext[] {
    return this.traces.recent(Math.max(1, limit));
  }

  clearTraces(): void { this.traces.clear(); }

  private lacpAgentInstance: LacpAgent | null = null;
  private lldpAgentInstance: LldpAgent | null = null;
  private readonly aggregates = new Map<string, AggregateSpec>();

  getLldpAgent(): LldpAgent {
    if (!this.lldpAgentInstance) {
      this.lldpAgentInstance = new LldpAgent(
        {
          id: this.id, name: this.name,
          getHostname: () => this.getHostname(),
          getType: () => this.getType(),
          getPort: (n: string) => this.getPort(n),
          getPorts: () => this.getPorts(),
          sendOnLink: (request) => this.getLinkLayer().send(request),
        },
        () => this.getBus(),
      );
      this.lldpAgentInstance.start();
    }
    return this.lldpAgentInstance;
  }

  private bfdAgentInstance: BfdAgent | null = null;

  getBfdAgent(): BfdAgent {
    if (!this.bfdAgentInstance) {
      this.bfdAgentInstance = new BfdAgent(
        {
          id: this.id, name: this.name,
          getHostname: () => this.getHostname(),
          getPort: (n: string) => this.getPort(n),
          getPorts: () => [...this.getPorts().values()],
          sendFrame: (iface, frame) => { this.sendFrame(iface, frame); },
          sendIpv4FrameArpAware: (iface, packet, nextHop) => this.sendIpv4FrameArpAware(iface, packet, nextHop),
          sendIpv6FrameNdpAware: (iface, packet, nextHop) => { this.ipv6.dataPlane().sendFrameNdpAware(iface, packet, nextHop); },
          sendUdpDatagram: (request) => this.sendUdpDatagram(request),
          sendUdpDatagram6: (destination, destinationPort, sourcePort, payload, payloadBytes) => this.sendUdpDatagram6(destination, destinationPort, sourcePort, payload, payloadBytes),
        },
        () => this.getBus(),
        () => this.getScheduler(),
      );
      this.bfdAgentInstance.start();
      this.getBus().subscribe('bfd.session.changed', (event) => {
        if (event.payload.deviceId !== this.id) return;
        const up = event.payload.newState === 'up';
        this.onBfdSessionChanged(event.payload.iface, event.payload.neighborIp, up);
        if (!up) this.getRouting().onBfdSessionDown(event.payload.iface, event.payload.neighborIp);
        const bgp = this.getRouting().getBgp();
        if (!bgp.bfdNeighbours().includes(event.payload.neighborIp)) return;
        bgp.holdDown(event.payload.neighborIp, !up);
      });
    }
    return this.bfdAgentInstance;
  }

  applyBgpWithBfd(config: BgpConfiguration): string | undefined {
    const failure = this.getRouting().applyBgp(config);
    if (failure !== undefined) return failure;
    const bfdPeers = this.getRouting().getBgp().bfdNeighbours();
    const agent = bfdPeers.length > 0 ? this.getBfdAgent() : this.bfdAgentInstance;
    for (const peer of config.neighbours) {
      if (peer.bfd !== true) this.getRouting().getBgp().holdDown(peer.ip, false);
    }
    for (const ip of bfdPeers) {
      if (agent !== null) this.watchBgpPeer(agent, ip, this.egressInterfaceOf(ip));
    }
    return undefined;
  }

  protected watchBgpPeer(agent: BfdAgent, ip: string, egress: string | undefined): void {
    if (egress !== undefined && this.getPort(egress) !== undefined) agent.ensureSession(egress, ip);
  }

  applyBfdNeighbors(neighbours: ReadonlyArray<{ ip: string; interface: string }>): string | undefined {
    const agent = this.getBfdAgent();
    const wanted = new Set(neighbours.map(entry => `${entry.interface}|${entry.ip}`));
    for (const session of agent.listSessions()) {
      if (!wanted.has(`${session.iface}|${session.neighborIp}`)) agent.removeSession(session.iface, session.neighborIp);
    }
    for (const entry of neighbours) {
      if (this.getPort(entry.interface) === undefined) return `interface ${entry.interface} is not a physical port BFD can run on.`;
      agent.ensureSession(entry.interface, entry.ip);
    }
    return undefined;
  }

  protected servesSnmpTo(_iface: string, _packet: IPv4Packet): boolean { return true; }

  protected servesSnmp6To(iface: string, packet: IPv6Packet): boolean { return this.ipv6.allowsAccessTo(iface, packet.destinationIP, 'snmp'); }

  protected reportsClosedPort(_packet: IPv4Packet): boolean { return false; }

  protected knowsAdministrator(user: string): boolean { return this.access.getAdmin(user) !== undefined; }

  private answeredByRadius(packet: IPv4Packet): boolean {
    if (packet.protocol !== IP_PROTO_UDP) return false;
    const udp = packet.payload as UDPPacket | undefined;
    const reply = udp?.payload as { type?: string; code?: string } | undefined;
    if (udp?.type !== 'udp' || reply?.type !== 'radius') return false;
    if (reply.code === 'accounting-response') {
      this.radiusAccounting.handleUdp('', packet.sourceIP, udp);
      return true;
    }
    if (reply.code !== 'access-accept' && reply.code !== 'access-reject' && reply.code !== 'access-challenge') return false;
    this.radius.handleUdp('', packet.sourceIP, udp);
    return true;
  }

  private readonly explicitProxyInterfaces = new Set<string>();
  private readonly explicitProxy = new ExplicitWebProxy({
    tcp: () => this.tcp,
    claimPort: (port) => { this.adminServer?.yieldPort(port); },
    releasePort: (port) => { this.adminServer?.reclaimPort(port); },
    resolve: async (name) => {
      return this.addressOfHost(name);
    },
    ingressInterface: (localIp) => this.interfaces.owningInterface(localIp),
    egressInterface: (destination) => this.getRouteTable().resolveNextHop(destination)?.iface,
    zoneOf: (iface) => this.getVdom().zones.zoneOf(iface),
    matchesAddress: (names, candidate) => this.getVdom().objects.matchesAnyAddress(names, candidate),
    scheduleActive: (name) => this.getVdom().schedules?.activeAt(name, this.services.now()) ?? name === 'always',
    proxyAddresses: () => this.proxyAddresses,
  });
  private readonly proxyAddresses = new ProxyAddresses({
    matchesAddress: (names, candidate) => this.getVdom().objects.matchesAnyAddress(names, candidate),
  });

  getProxyAddresses(): ProxyAddresses { return this.proxyAddresses; }

  applyExplicitProxy(settings: ExplicitProxySettings): void { this.explicitProxy.apply(settings); }

  private readonly proxyPolicies = new Map<string, ProxyPolicy>();

  applyProxyPolicy(id: string, policy: ProxyPolicy): void {
    this.proxyPolicies.set(id, policy);
    this.explicitProxy.setPolicies([...this.proxyPolicies.values()]);
  }

  removeProxyPolicy(id: string): void {
    this.proxyPolicies.delete(id);
    this.explicitProxy.setPolicies([...this.proxyPolicies.values()]);
  }

  setExplicitProxyInterface(name: string, enabled: boolean): void {
    if (enabled) this.explicitProxyInterfaces.add(name); else this.explicitProxyInterfaces.delete(name);
  }

  private admitsExplicitProxy(iface: string, packet: IPv4Packet): boolean {
    const port = this.explicitProxy.port();
    const l4 = packet.payload as { destinationPort?: number } | undefined;
    if (port === null || l4?.destinationPort !== port) return true;
    return this.explicitProxyInterfaces.has(iface);
  }

  private vxlanAgentInstance: VxlanAgent | null = null;
  private readonly vxlanDevices = new Map<string, { vni: number; underlay: string; remoteIps: readonly string[]; port: number }>();

  getVxlanAgent(): VxlanAgent {
    if (!this.vxlanAgentInstance) {
      this.vxlanAgentInstance = new VxlanAgent({
        id: this.id, name: this.name,
        getHostname: () => this.getHostname(),
        getPort: (n: string) => this.getPort(n),
        getPorts: () => [...this.getPorts().values()],
        sendFrame: (iface, frame) => { this.sendFrame(iface, frame); },
        sendIpv4Packet: (request) => this.sendLocalIpv4(request),
        onVxlanDecapsulated: (vni, inner) => { this.receiveVxlan(vni, inner); },
      }, () => this.getBus());
      this.vxlanAgentInstance.start();
    }
    return this.vxlanAgentInstance;
  }

  applyVxlan(
    name: string,
    device: { interface: string; vni: number; port: number; remoteIps: readonly string[]; learn: boolean },
  ): string | void {
    for (const [other, known] of this.vxlanDevices) {
      if (other !== name && known.vni === device.vni) return `VNI ${device.vni} is already carried by ${other}.`;
      if (other !== name && known.port !== device.port) return `every VXLAN device of this unit shares one destination port (${known.port} is set by ${other}).`;
    }
    const agent = this.getVxlanAgent();
    const previous = this.vxlanDevices.get(name);
    if (previous) {
      agent.unbindVni(name, previous.vni);
      for (const ip of previous.remoteIps) agent.removeRemoteVtep(previous.vni, ip);
    }
    if (!this.getPort(name)) {
      const nic = new Port(name, 'ethernet', undefined, { carrierless: true });
      nic.setUp(true);
      this.addPort(nic);
      this.interfaces.reproject(name);
    }
    this.vxlanDevices.set(name, { vni: device.vni, underlay: device.interface, remoteIps: [...device.remoteIps], port: device.port });
    agent.setPort(device.port);
    agent.setLearning(device.learn);
    agent.bindVni(name, device.vni, this.interfaces.get(device.interface)?.ip ?? '');
    for (const ip of device.remoteIps) agent.addRemoteVtep(device.vni, ip);
  }

  vxlanDeviceNames(): readonly string[] { return [...this.vxlanDevices.keys()]; }

  vxlanDeviceView(name: string): { vni: number; underlay: string; remoteIps: readonly string[]; port: number; localIp: string } | undefined {
    const device = this.vxlanDevices.get(name);
    return device === undefined ? undefined : { ...device, localIp: this.interfaces.get(device.underlay)?.ip ?? '' };
  }

  removeVxlan(name: string): void {
    const known = this.vxlanDevices.get(name);
    if (!known) return;
    const agent = this.getVxlanAgent();
    agent.unbindVni(name, known.vni);
    for (const ip of known.remoteIps) agent.removeRemoteVtep(known.vni, ip);
    this.vxlanDevices.delete(name);
    this.ports.delete(name);
    this.interfaces.remove(name);
  }

  private encapsulateVxlan(name: string, frame: EthernetFrame): boolean {
    const device = this.vxlanDevices.get(name);
    if (!device) return false;
    const agent = this.getVxlanAgent();
    agent.ensureInterface(name, this.interfaces.get(device.underlay)?.ip ?? null);
    return agent.encapsulateAndSend(device.vni, frame);
  }

  private receiveVxlan(vni: number, inner: EthernetFrame): void {
    for (const [name, device] of this.vxlanDevices) {
      if (device.vni === vni) { this.handleFrame(name, inner); return; }
    }
  }

  private answeredByVxlan(iface: string, packet: IPv4Packet): boolean {
    if (packet.protocol !== IP_PROTO_UDP || this.vxlanAgentInstance === null) return false;
    const udp = packet.payload as UDPPacket | undefined;
    if (udp?.type !== 'udp') return false;
    return this.vxlanAgentInstance.handleUdp(iface, packet.sourceIP, udp);
  }

  private answeredByBfd(iface: string, packet: IPv4Packet): boolean {
    if (packet.protocol !== IP_PROTO_UDP) return false;
    const udp = packet.payload as UDPPacket | undefined;
    return udp?.type === 'udp' && this.bfdClaims(iface, packet.sourceIP.toString(), udp, packet.ttl);
  }

  protected claimsDhcpv6(_iface: string, _packet: IPv6Packet, _udp: UDPPacket): boolean { return false; }

  protected dhcpv6RelayTo(_iface: string): readonly Dhcpv6RelayDestination[] { return []; }

  protected dhcpv6RelayBindings(): Dhcpv6RelayBindings | undefined { return undefined; }

  protected countsUnexpectedBfd(): boolean { return false; }

  private bfdClaims(iface: string, source: string, udp: UDPPacket, hopLimit: number): boolean {
    if (udp.destinationPort !== UDP_PORT_BFD_CONTROL && udp.destinationPort !== UDP_PORT_BFD_MULTIHOP) return false;
    if (this.bfdAgentInstance === null && !this.countsUnexpectedBfd()) return false;
    this.getBfdAgent().handleUdp(iface, source, udp, hopLimit);
    return true;
  }

  private bfdEchoes(iface: string, packet: IPv4Packet): boolean {
    if (this.bfdAgentInstance === null || packet.protocol !== IP_PROTO_UDP) return false;
    return (packet.payload as UDPPacket | undefined)?.destinationPort === UDP_PORT_BFD_ECHO && this.bfdAgentInstance.handleEcho(iface, packet);
  }

  private netflowAgentInstance: NetFlowAgent | null = null;
  private readonly netflowSamplers = new Map<string, 'tx' | 'rx' | 'both'>();

  getNetflowAgent(): NetFlowAgent {
    if (!this.netflowAgentInstance) {
      this.netflowAgentInstance = new NetFlowAgent(
        {
          id: this.id, name: this.name,
          getHostname: () => this.getHostname(),
          getPort: (n: string) => this.getPort(n),
          getPorts: () => [...this.getPorts().values()],
          sendFrame: (iface, frame) => { this.sendFrame(iface, frame); },
          sendUdpDatagram: (request) => this.sendUdpDatagram(request),
        },
        () => this.getBus(),
        () => this.getScheduler(),
      );
      this.netflowAgentInstance.setVersion(9);
      this.netflowAgentInstance.start();
    }
    return this.netflowAgentInstance;
  }

  setNetflowSampler(iface: string, mode: 'disable' | 'tx' | 'rx' | 'both'): void {
    if (mode === 'disable') this.netflowSamplers.delete(iface); else this.netflowSamplers.set(iface, mode);
  }

  applyNetflow(settings: {
    activeTimeoutSec: number; inactiveTimeoutSec: number; templateTxCounter: number; templateTxTimeoutSec: number;
    collectors: ReadonlyArray<{ ip: string; port: number }>;
  }): void {
    const agent = this.getNetflowAgent();
    agent.setActiveTimeoutSec(settings.activeTimeoutSec);
    agent.setInactiveTimeoutSec(settings.inactiveTimeoutSec);
    agent.setTemplateRefreshPackets(settings.templateTxCounter);
    agent.setTemplateRefreshSeconds(settings.templateTxTimeoutSec);
    const wanted = new Set(settings.collectors.map(collector => collector.ip));
    for (const present of agent.listCollectors()) if (!wanted.has(present.ip)) agent.removeCollector(present.ip);
    for (const collector of settings.collectors) agent.addCollector(collector.ip, collector.port);
    agent.setEnabled(settings.collectors.length > 0);
  }

  private exportNetflow(session: FirewallSession): void {
    const agent = this.netflowAgentInstance;
    if (agent === null || this.netflowSamplers.size === 0) return;
    const received = this.netflowSamplers.get(session.ingressInterface);
    const sent = this.netflowSamplers.get(session.egressInterface);
    const sampled = received === 'rx' || received === 'both' || sent === 'tx' || sent === 'both';
    if (!sampled) return;
    const input = this.interfaceIndex(session.ingressInterface);
    const output = this.interfaceIndex(session.egressInterface);
    const { counters, c2s, s2c } = session;
    if (counters.packetsC2S > 0) {
      agent.recordFlow({
        sourceIp: c2s.sourceIP, destinationIp: c2s.destIP, sourcePort: c2s.sourcePort, destinationPort: c2s.destPort,
        protocol: c2s.protocol, bytes: counters.bytesC2S, packets: counters.packetsC2S,
        inputIfIndex: input, outputIfIndex: output,
      });
    }
    if (counters.packetsS2C > 0) {
      agent.recordFlow({
        sourceIp: s2c.sourceIP, destinationIp: s2c.destIP, sourcePort: s2c.sourcePort, destinationPort: s2c.destPort,
        protocol: s2c.protocol, bytes: counters.bytesS2C, packets: counters.packetsS2C,
        inputIfIndex: output, outputIfIndex: input,
      });
    }
  }

  private greAgentInstance: GreAgent | null = null;

  getGreAgent(): GreAgent {
    if (!this.greAgentInstance) {
      this.greAgentInstance = new GreAgent(
        {
          id: this.id, name: this.name,
          getHostname: () => this.getHostname(),
          getPort: (n: string) => this.getPort(n),
          getPorts: () => [...this.getPorts().values()],
          sendFrame: (iface, frame) => { this.sendFrame(iface, frame); },
          sendIpv4Packet: (request) => this.sendLocalIpv4(request),
        },
        () => this.getBus(),
      );
      this.greAgentInstance.start();
    }
    return this.greAgentInstance;
  }

  greTunnelNames(): readonly string[] {
    return this.greAgentInstance === null ? [] : this.greAgentInstance.listTunnels().map(tunnel => tunnel.tunnelId);
  }

  applyGreTunnel(name: string, tunnel: {
    boundInterface: string; localGateway: string; remoteGateway: string;
    keyInbound: number | null; keyOutbound: number | null;
    checksumTransmission: boolean; checksumReception: boolean;
    sequenceTransmission: boolean; sequenceReception: boolean;
  }): string | undefined {
    const bound = tunnel.boundInterface === '' ? undefined : this.interfaces.get(tunnel.boundInterface);
    if (tunnel.boundInterface !== '' && bound === undefined) return `interface ${tunnel.boundInterface} does not exist.`;
    const local = tunnel.localGateway !== '0.0.0.0' ? tunnel.localGateway : bound?.ip;
    if (local === undefined) return 'a GRE tunnel needs a local-gw or an interface that carries an address.';
    const agent = this.getGreAgent();
    const created = agent.addTunnel(name, local, tunnel.remoteGateway, {
      ...(tunnel.keyOutbound === null ? {} : { key: tunnel.keyOutbound }),
      keyInbound: tunnel.keyInbound,
      checksumReception: tunnel.checksumReception,
      sequenceReception: tunnel.sequenceReception,
    });
    created.key = tunnel.keyOutbound;
    agent.setChecksumEnabled(name, tunnel.checksumTransmission);
    agent.setSequenceEnabled(name, tunnel.sequenceTransmission);
    this.interfaces.configure(name, { up: true });
    this.assignInterfaceToVdom(name, bound === undefined ? ROOT_VDOM : this.vdoms.vdomOfInterface(bound.name));
    return undefined;
  }

  removeGreTunnel(name: string): void {
    this.greAgentInstance?.removeTunnel(name);
    this.interfaces.remove(name);
  }

  protected sendLocalIpv4(request: Ipv4SendRequest): boolean {
    const onLink = request.iface !== undefined && isMulticastIpv4(request.destination.toString());
    const egress = onLink ? { iface: request.iface!, nextHop: undefined } : this.localEgress(request.destination.toString(), {
      iface: request.iface, source: request.source?.toString(),
    });
    const iface = egress?.iface;
    const source = request.source?.toString()
      ?? (iface === undefined ? undefined : this.interfaces.get(iface)?.ip);
    if (iface === undefined || source === undefined) return false;
    const packet = createIPv4Packet(
      new IPAddress(source), request.destination, request.protocol, request.ttl ?? 64,
      request.payload, request.payloadBytes, ipv4HeaderOptionsOf(request));
    this.logLocalOut(iface, packet);
    if (onLink) this.emitMulticast(iface, packet);
    else this.forward(iface, packet, egress?.nextHop);
    return true;
  }

  private decapsulateGre(packet: IPv4Packet): { tunnel: string; inner: IPv4Packet } | null {
    if (this.greAgentInstance === null) return null;
    const opened = this.greAgentInstance.decapsulate('', packet.sourceIP, packet);
    return opened === null ? null : { tunnel: opened.tunnelId, inner: opened.inner };
  }

  getLacpAgent(): LacpAgent {
    if (!this.lacpAgentInstance) {
      this.lacpAgentInstance = new LacpAgent(
        {
          id: this.id, name: this.name,
          getHostname: () => this.getHostname(),
          getPort: (n: string) => this.getPort(n),
          getPorts: () => this.getPorts(),
          sendOnLink: (request) => this.getLinkLayer().send(request),
        },
        () => this.getBus(),
        this.getPorts()[0]?.getMAC().toString() ?? '00:00:00:00:00:00',
        () => this.getScheduler(),
      );
      this.lacpAgentInstance.start();
    }
    return this.lacpAgentInstance;
  }

  private sessionDirtyMode: SessionDirtyMode = 'check-all';

  setSessionDirtyMode(mode: SessionDirtyMode): void {
    this.sessionDirtyMode = mode;
  }

  getSessionDirtyMode(): SessionDirtyMode { return this.sessionDirtyMode; }

  onPolicyChanged(policyId: string, policyMode: SessionDirtyMode): number {
    const effective = this.sessionDirtyMode === 'check-policy-option'
      ? policyMode : this.sessionDirtyMode;
    if (effective !== 'check-all') return 0;
    return this.getSessionTable()
      .clearMatching(session => session.policyId === policyId);
  }

  private globalLldp = { tx: false, rx: false };
  private vdomLldp: LldpVdomIntent = { tx: 'global', rx: 'global' };
  private readonly lldpIntent = new Map<string, LldpIntent>();

  setGlobalLldp(transmit: boolean, receive: boolean): void {
    this.globalLldp = { tx: transmit, rx: receive };
    this.applyLldpIntent();
  }

  setVdomLldp(transmission: LldpVdomSetting, reception: LldpVdomSetting): void {
    this.vdomLldp = { tx: transmission, rx: reception };
    this.applyLldpIntent();
  }

  getVdomLldp(): LldpVdomIntent { return this.vdomLldp; }

  setInterfaceLldp(iface: string, transmission: LldpSetting, reception: LldpSetting): void {
    this.lldpIntent.set(iface, { tx: transmission, rx: reception });
    this.applyLldpIntent();
  }

  getInterfaceLldp(iface: string): LldpIntent {
    return this.lldpIntent.get(iface) ?? { tx: 'vdom', rx: 'vdom' };
  }

  transmitsLldpOn(iface: string): boolean {
    return resolveLldp(this.getInterfaceLldp(iface).tx, this.vdomLldp.tx, this.globalLldp.tx);
  }

  receivesLldpOn(iface: string): boolean {
    return resolveLldp(this.getInterfaceLldp(iface).rx, this.vdomLldp.rx, this.globalLldp.rx);
  }

  private applyLldpIntent(): void {
    const agent = this.getLldpAgent();
    let live = false;
    for (const port of this.getPorts()) {
      const name = port.getName();
      const tx = this.transmitsLldpOn(name);
      const rx = this.receivesLldpOn(name);
      live ||= tx || rx;
      agent.setPortTransmit(name, tx);
      agent.setPortReceive(name, rx);
    }
    agent.setEnabled(live);
  }

  getAggregates(): ReadonlyMap<string, AggregateSpec> { return this.aggregates; }

  declareAggregate(name: string, spec: AggregateSpec): void {
    const ancien = this.aggregates.get(name);
    if (ancien) for (const m of ancien.members) this.releaseAggregateMember(m);
    this.aggregates.set(name, spec);
    const primaire = this.getPort(spec.members[0] ?? '');
    if (!this.getPort(name)) {
      const nic = new Port(name, 'ethernet',
        primaire ? new MACAddress(primaire.getMAC().toString()) : undefined,
        { carrierless: true });
      nic.setUp(false);
      this.addPort(nic);
      this.interfaces.reproject(name);
    }
    for (const m of spec.members) this.adoptAggregateMember(name, m);
    this.applyAggregate(name);
  }

  removeAggregate(name: string): void {
    const spec = this.aggregates.get(name);
    if (spec) for (const m of spec.members) this.releaseAggregateMember(m);
    this.aggregates.delete(name);
    this.ports.delete(name);
  }

  private readonly vlanInterfaces = new VlanSubInterfaceTable();

  logicalPortOf(portName: string, frame: EthernetFrame): string {
    const outer = this.aggregateIngressPort(portName) ?? portName;
    return this.vlanInterfaces.ingress(outer, frame)?.iface ?? outer;
  }

  vlanInterfaceNames(): readonly string[] { return this.vlanInterfaces.names(); }

  getVlanInterface(name: string): VlanSubInterface | undefined {
    return this.vlanInterfaces.get(name);
  }

  declareVlanInterface(name: string, parent: string, vid: number | null): void {
    const known = this.vlanInterfaces.get(name);
    if (known?.parent === parent && known.vid === vid) return;
    const parentPort = this.getPort(parent);
    const nic = this.getPort(name) ?? this.createVlanPort(name, parentPort);
    this.vlanInterfaces.register(name, parent, vid);
    nic.setUp(parentPort?.isOperationallyUp() ?? false);
    parentPort?.onLinkChange((state) => {
      if (this.vlanInterfaces.get(name)?.parent === parent) nic.setUp(state === 'up');
    });
    this.interfaces.reproject(name);
  }

  private createVlanPort(name: string, parentPort: Port | undefined): Port {
    const nic = new Port(name, 'ethernet',
      parentPort ? new MACAddress(parentPort.getMAC().toString()) : undefined,
      { carrierless: true });
    this.addPort(nic);
    return nic;
  }

  removeVlanInterface(name: string): boolean {
    if (!this.vlanInterfaces.unregister(name)) return false;
    this.withdrawPort(name);
    return true;
  }

  protected withdrawPort(name: string): void {
    this.interfaces.remove(name);
    this.vdoms.releaseInterface(name);
    this.ports.delete(name);
  }

  isPhysicalPort(name: string): boolean {
    return this.getPort(name) !== undefined && !this.aggregates.has(name) && !this.vlanInterfaces.has(name)
      && this.vdomLinkPeer(name) === undefined;
  }

  aggregateOwning(member: string): string | null {
    for (const [name, spec] of this.aggregates) {
      if (spec.members.includes(member)) return name;
    }
    return null;
  }

  private readonly aggregateSavedMacs = new Map<string, string>();

  permanentMacOf(member: string): string {
    return this.factoryMacs.get(member)
      ?? this.getPort(member)?.getMAC().toString()
      ?? '00:00:00:00:00:00';
  }

  private adoptAggregateMember(aggregate: string, member: string): void {
    const nic = this.getPort(aggregate);
    const port = this.getPort(member);
    if (!nic || !port) return;
    this.rememberFactoryMac(member, port.getMAC());
    if (!this.aggregateSavedMacs.has(member)) {
      this.aggregateSavedMacs.set(member, port.getMAC().toString());
    }
    port.setMAC(new MACAddress(nic.getMAC().toString()));
    port.onLinkChange(() => this.refreshAggregates());
  }

  private releaseAggregateMember(member: string): void {
    this.getLacpAgent().removePort(member);
    const rendue = this.aggregateSavedMacs.get(member);
    if (rendue) {
      this.getPort(member)?.setMAC(new MACAddress(rendue));
      this.aggregateSavedMacs.delete(member);
    }
  }

  activeAggregateMembers(name: string): string[] {
    const spec = this.aggregates.get(name);
    if (!spec) return [];
    const agent = this.getLacpAgent();
    return spec.members.filter((m) => {
      if (this.getPort(m)?.isOperationallyUp() !== true) return false;
      return spec.lacpMode === 'static' || agent.getPortInfo(m)?.bundled === true;
    });
  }

  protected override aggregateMemberFor(
    portName: string, frame: EthernetFrame,
  ): string | null | undefined {
    const spec = this.aggregates.get(portName);
    if (!spec) return undefined;
    return selectBundleMember(this.activeAggregateMembers(portName), frame,
      aggregateAlgorithmToLoadBalance(spec.algorithm));
  }

  protected override aggregateIngressPort(portName: string): string | undefined {
    return this.aggregateOwning(portName) ?? undefined;
  }

  private readonly adminIntent = new Map<string, boolean>();

  private aggregateGroupId(name: string): number {
    const m = /(\d+)$/.exec(name);
    return m ? Number(m[1]) : 1;
  }

  private applyAggregate(name: string): void {
    const spec = this.aggregates.get(name);
    if (!spec) return;
    const agent = this.getLacpAgent();
    agent.setGroupLimits(this.aggregateGroupId(name), { minLinks: spec.minLinks });
    const mode = spec.lacpMode === 'static' ? 'on' : spec.lacpMode;
    for (const membre of spec.members) {
      if (!this.getPort(membre)) continue;
      agent.addPortToGroup(membre, this.aggregateGroupId(name), mode);
      agent.setPortFastRate(membre, spec.lacpSpeed === 'fast' ? true : null);
    }
    this.refreshAggregates();
  }

  private refreshAggregates(): void {
    for (const [name, spec] of this.aggregates) {
      const actifs = this.activeAggregateMembers(name);
      const assez = actifs.length > 0 && actifs.length >= spec.minLinks;
      const up = assez && (this.adminIntent.get(name) ?? true);
      if (spec.minLinksDown === 'administrative') this.interfaces.setUp(name, up);
      else this.getPort(name)?.setUp(up);
    }
  }

  private countPacketSize(frame: EthernetFrame): void {
    const size = ethernetFrameBytesWithoutFcs(frame);
    this.packetSizes.set(size, (this.packetSizes.get(size) ?? 0) + 1);
  }

  packetDistribution(): ReadonlyMap<number, number> { return this.packetSizes; }

  protected handleFrame(portName: string, frame: EthernetFrame): void {
    this.countPacketSize(frame);
    const claimed = this.vlanInterfaces.ingress(this.aggregateIngressPort(portName) ?? portName, frame);
    if (claimed !== undefined) {
      this.getPort(claimed.iface)?.receiveFrame(claimed.frame);
      return;
    }
    this.load.recordPacket('kernel');
    this.load.recordBytes('in', frameBytes(frame));
    this.capture.record({
      at: this.services.now(), iface: portName, direction: 'in', frame,
    });
    if (!this.admitsArrival(portName, frame)) return;
    const sniffing = this.sniffers.listening(portName);
    if (sniffing.length > 0) { this.sniffFrame(portName, frame, sniffing); return; }
    if (this.bridgeSoftSwitch(portName, frame) === 'consumed') return;
    if (!this.acceptsAtLinkLayer(portName, frame)) return;
    if (this.claimedByPeering(portName, frame)) return;

    if (frame.etherType === ETHERTYPE_FGCP) {
      this.haService.agent.receive(frame);
      return;
    }
    if (frame.etherType === 0x8809) {
      this.getLacpAgent().handleFrame(portName, frame);
      this.refreshAggregates();
      return;
    }
    if (frame.etherType === ETHERTYPE_LLDP) {
      this.getLldpAgent().handleFrame(portName, frame);
      return;
    }
    if (frame.dot1q !== undefined && !isPriorityTagged(frame.dot1q) && !this.isTransparentOn(portName)) return;
    const logical = this.aggregateIngressPort(portName);
    if (logical !== undefined
      && frame.srcMAC.equals(this.getPort(portName)?.getMAC() ?? frame.dstMAC)) return;
    const iface = logical ?? portName;
    this.devices.observe(iface, frame.srcMAC, observationOf(frame));

    if (frame.etherType === ETHERTYPE_ARP) {
      this.handleArpFrame(iface, frame);
      return;
    }
    if (frame.etherType === ETHERTYPE_IPV6) {
      this.handleIpv6Frame(iface, frame);
      return;
    }
    if (frame.etherType === ETHERTYPE_IPV4) {
      if (this.refusesSource(iface, frame.payload as IPv4Packet)) return;
      this.handleIpv4Frame(iface, frame.payload as IPv4Packet, frame);
      return;
    }
    if (this.bridgesForeignFrame(iface, frame)) this.crossBridge(iface, frame);
  }

  protected handleIpv6Frame(iface: string, frame: EthernetFrame): void {
    this.ipv6.dataPlane().processPacket(iface, this.preparedIpv6(frame.payload as IPv6Packet), frame.srcMAC);
  }

  protected neighborParameters(_iface: string): NeighborParameters | undefined { return undefined; }

  protected testsAddress6(_iface: string, _address: IPv6Address): boolean { return false; }

  protected addressContested6(_iface: string, _address: IPv6Address, _holder: MACAddress): void {}

  protected egressBehind6(iface: string, _packet: IPv6Packet): string { return iface; }

  protected admitsArrival(portName: string, frame: EthernetFrame): boolean {
    this.bridgeOf(portName).learn(frame.srcMAC.toString(), portName);
    return true;
  }

  protected bridgesForeignFrame(_portName: string, _frame: EthernetFrame): boolean { return false; }

  protected bridgesGroupPacket(_portName: string, _frame: EthernetFrame): boolean { return false; }

  protected sessionCarried(_session: FirewallSession, _direction: FlowDirection, _bytes: number): void { return; }

  protected nat66Rules(): Nat66Rules | undefined { return undefined; }

  protected packetDecapsulated(_iface: string, _packet: IPv4Packet): void { return; }

  protected connectionIntercepted(_context: PacketContext, _arrived: IPv4Packet): void { return; }

  protected routerAdvertised(_iface: string, _router: IPv6Address, _advertisement: NDPRouterAdvertisement): void { return; }

  private forwardAcrossFamilies(ingress: string, packet: IPv6Packet): boolean {
    const whole = this.nat66Rules()?.crosses64(ingress, packet.destinationIP) === true ? this.fragments6.accept(ingress, packet) : packet;
    if (whole === null) return true;
    return this.nat46.forward6(ingress, whole, whole !== packet) || this.nat64.forward6(ingress, whole, whole !== packet);
  }

  protected policyMatched(_rule: SecurityRule): void { return; }

  protected refusesArp(_iface: string, _packet: ARPPacket): boolean { return false; }

  protected bridgeRefusesArp(_iface: string, _packet: ARPPacket): boolean { return false; }

  protected neighbourAwaited(_resolved: boolean): void { return; }

  protected addressContested(_iface: string): void { return; }

  protected admitsReturn(_context: PacketContext, _packet: IPv4Packet): boolean { return false; }

  protected capturedAnswer(_client: { ip: string; port: number }, _request: HttpMessage): Promise<HttpMessage> | null { return null; }

  reinject(iface: string, packet: IPv4Packet, arrival?: TunnelArrival): void { this.handleIpv4Frame(iface, packet, undefined, arrival); }

  protected arriving6?: TunnelArrival;

  reinject6(iface: string, packet: IPv6Packet, arrival: TunnelArrival): void {
    this.arriving6 = arrival;
    try { this.ipv6.dataPlane().processPacket(iface, packet); } finally { this.arriving6 = undefined; }
  }

  protected clientTunnelTowards6(_packet: IPv6Packet): Ipv6ClientTunnel | undefined { return undefined; }

  protected clientPeerTowards6(_packet: IPv6Packet): string | undefined { return undefined; }

  private transitDecision6(probe: PolicyProbe, packet: IPv6Packet): PolicyDecision {
    const { arriving6: arrival, cryptoMapPolicy: policy } = this;
    const decision = this.policyDecision(probe);
    if (policy === undefined) return decision;
    const towards = this.clientPeerTowards6(packet);
    const flow = { ...probe, tos: probe.tos ?? 0, sourcePort: probe.sourcePort ?? 0, destPort: probe.destPort ?? 0 };
    const refused = (arrival !== undefined && !policy.admitsTunnelled(arrival.peer, flow)) || (towards !== undefined && !policy.admitsTunnelled(towards, seenFromPeer(flow)));
    if (refused) return { ...decision, action: 'deny' };
    return arrival?.byCryptoMap === true && policy.bypassesInterfaceRules() ? { ...decision, rule: this.vdoms.contextOfInterface(probe.ingressInterface).evaluator.implicitRule(), action: 'allow' } : decision;
  }

  protected preparedIpv6(packet: IPv6Packet): IPv6Packet { return packet; }

  protected refusesLocally(_iface: string, _packet: IPv4Packet): boolean { return false; }

  protected answerClosedPortsWhen(answers: (iface: string) => boolean): void { this.tcp.setClosedPortAnswers(answers); }

  protected localRefused(_iface: string, _packet: IPv4Packet): void { return; }

  protected answersRefusal(_context: PacketContext): boolean { return false; }

  protected fragmentCeiling(_packet: IPv4Packet): number | undefined { return undefined; }

  protected boundMssWith(bounds: () => MssBounds): void { this.services.mssBounds = bounds; }

  protected refusesSource(_iface: string, _packet: IPv4Packet): boolean { return false; }

  protected claimedByPeering(_portName: string, _frame: EthernetFrame): boolean { return false; }

  sendFrame(portName: string, frame: EthernetFrame): boolean {
    const tagged = this.vlanInterfaces.egress(portName, frame);
    if (tagged !== undefined) {
      const sent = this.sendFrame(tagged.parent, tagged.frame);
      if (sent) this.getPort(portName)?.recordOutboundFrame(frame);
      return sent;
    }
    if (this.subordinateIsSilentOn(portName) && !this.secondarySpeaksLacpOn(portName, frame)) {
      return false;
    }
    if (this.vxlanDevices.has(portName)) return this.encapsulateVxlan(portName, frame);
    const sent = super.sendFrame(portName, frame);
    if (sent) this.mirrorEgressToSpan(portName, frame);
    return sent;
  }

  private mirrorEgressToSpan(egress: string, frame: EthernetFrame): void {
    if (this.spanning) return;
    const group = this.switchGroups.groupOf(egress);
    if (group === undefined || !spanCopies(group, egress, 'tx')) return;
    this.spanning = true;
    try {
      super.sendFrame(group.spanDestination, { ...frame });
    } finally {
      this.spanning = false;
    }
  }

  private secondarySpeaksLacpOn(portName: string, frame: EthernetFrame): boolean {
    if (frame.etherType !== 0x8809) return false;
    const owner = this.aggregateOwning(portName);
    return owner !== null && this.aggregates.get(owner)?.lacpHaSecondary === true;
  }

  protected subordinateIsSilentOn(portName: string): boolean {
    return !this.forwardsTransit() && !this.belongsToTheMember(portName);
  }

  private belongsToTheMember(iface: string): boolean {
    return this.haConfiguration.heartbeatDevices.some((device) => device.iface === iface) || this.isHaManagementInterface(iface);
  }

  private bridgeSoftSwitch(
    ingress: string, frame: EthernetFrame,
  ): 'consumed' | 'kept' {
    const group = this.switchGroups.groupOf(ingress);
    if (group === undefined) return 'kept';

    this.mirrorToSpan(group, ingress, frame);

    const flooded = frame.dstMAC.isGroup();
    if (!flooded && this.ownsMac(frame.dstMAC)) return 'kept';
    if (!flooded && group.intraSwitchPolicy === 'explicit'
      && isRoutableEtherType(frame.etherType)) {
      return 'kept';
    }

    for (const member of this.bridgeEgressPorts(group, ingress, frame, flooded)) {
      this.sendFrame(member, { ...frame });
    }
    return flooded ? 'kept' : 'consumed';
  }

  private bridgeEgressPorts(
    group: SwitchGroup, ingress: string,
    frame: EthernetFrame, flooded: boolean,
  ): readonly string[] {
    const others = [...group.members].filter(member => member !== ingress);
    if (flooded || group.type === 'hub') return others;
    const learned = this.bridgeOf(ingress).lookup(frame.dstMAC.toString());
    return learned !== undefined && learned !== ingress && group.members.has(learned)
      ? [learned] : others;
  }

  private spanning = false;

  private mirrorToSpan(
    group: SwitchGroup, ingress: string, frame: EthernetFrame,
  ): void {
    if (!spanCopies(group, ingress, 'rx')) return;
    this.spanning = true;
    try {
      super.sendFrame(group.spanDestination, { ...frame });
    } finally {
      this.spanning = false;
    }
  }

  private ownsMac(destination: MACAddress): boolean {
    return this.getPorts().some(port => port.getMAC().equals(destination));
  }

  private sniffFrame(portName: string, frame: EthernetFrame, profiles: readonly SnifferProfile[]): void {
    if (frame.etherType !== ETHERTYPE_IPV4) return;
    const packet = frame.payload as IPv4Packet;
    if (!packet || packet.type !== 'ipv4' || ipv4HeaderProblem(packet)) return;
    for (const profile of profiles) {
      if (this.sniffers.selects(profile, packet)) this.inspectPassively(portName, packet, profile);
    }
  }

  private monitorOnInterface(portName: string, packet: IPv4Packet): void {
    const vdom = this.vdoms.contextOfInterface(portName);
    const chosen = this.interfacePolicies.selecting(portName, packet, {
      addresses: (names, address) => names.some(name => name === 'all' || vdom.objects.matchesAddress(name, address)),
      services: (names, probe) => names.some(name => name === 'ALL' || vdom.objects.matchesService(name, probe)),
    });
    for (const policy of chosen) this.inspectPassively(portName, packet, policy);
  }

  private inspectPassively(
    portName: string, packet: IPv4Packet,
    profile: Pick<InterfacePolicy, 'logTraffic' | 'applicationList' | 'ipsSensor' | 'antivirusProfile' | 'webFilterProfile'> & { readonly fileFilterProfile?: string },
  ): void {
    const utm = this.vdoms.contextOfInterface(portName).utm;
    if (utm === undefined) return;
    const options = utm.getProtocolOptions(undefined);
    const flow = inspectedFlowOf(packet, options, (key, chunk, limitMb) => this.streams.append(key, chunk, oversizeLimitBytes(limitMb)));
    if (flow === undefined) return;
    const transport = packet.protocol === IP_PROTO_TCP ? 'tcp' : packet.protocol === IP_PROTO_UDP ? 'udp' : undefined;
    const verdict = firstBlocking(flow, {
      antivirusProfile: profile.antivirusProfile, webFilterProfile: profile.webFilterProfile,
      fileFilterProfile: profile.fileFilterProfile, applicationList: profile.applicationList,
      ipsSensor: profile.ipsSensor,
    } as SecurityRule, utm, undefined, transport, true);
    if (verdict === undefined || profile.logTraffic === 'disable') return;
    const context = makePacketContext({ ingressPort: portName, packet, arrivedAt: this.services.now() });
    this.trafficLogger?.onInspected?.(context, { ...verdict, blocked: false });
  }

  private acceptsAtLinkLayer(portName: string, frame: EthernetFrame): boolean {
    if (this.bridgesOn(portName)) return true;
    return this.getLinkLayer().deliver(portName, frame) !== null;
  }

  private isTransparentOn(portName: string): boolean {
    return this.vdoms.contextOfInterface(portName).settings.opmode === 'transparent';
  }

  protected bridgesOn(portName: string): boolean { return this.isTransparentOn(portName); }

  protected bridgeDecision({ ingressPort, ingressFrameDestination }: PacketContext): BridgeDecision {
    if (!this.bridgesOn(ingressPort)) return { kind: 'routed' };
    const egress = ingressFrameDestination === undefined ? undefined : this.lookupMac(ingressFrameDestination, ingressPort);
    return egress === undefined ? { kind: 'flooded' } : { kind: 'bridged', egress };
  }

  protected staysOnBridge({ ingressPort }: PacketContext): boolean { return this.bridgesOn(ingressPort); }

  protected keepsFrame(context: PacketContext): boolean { return context.bridged === true || this.staysOnBridge(context); }

  protected portBehind(iface: string, _nextHop: string): string { return iface; }

  protected turnsBack({ ingressPort, egressPort }: PacketContext): boolean { return ingressPort === egressPort; }

  protected gatewaysBetween(_ingress: string, _egress: string): PolicyGateways { return {}; }

  protected gatewaysOf({ ingressPort, egressPort = '' }: PacketContext): PolicyGateways { return this.gatewaysBetween(ingressPort, egressPort); }

  protected servicePortOf(ingress: string): string { return ingress; }

  protected bridgePeersOf(portName: string): readonly string[] {
    if (!this.isTransparentOn(portName)) return [];
    const scope = this.vdoms.contextOfInterface(portName).name;
    const wire = this.getVlanInterface(portName)?.parent ?? portName;
    return this.getPorts().map(port => port.getName()).filter(name => (this.getVlanInterface(name)?.parent ?? name) !== wire
      && this.vdoms.contextOfInterface(name).name === scope);
  }

  private crossBridge(ingress: string, frame: EthernetFrame): void {
    const peers = this.bridgePeersOf(ingress);
    const learned = this.portHoldingMac(ingress, frame.dstMAC);
    if (learned === ingress) return;
    for (const peer of learned !== undefined && peers.includes(learned) ? [learned] : peers) this.leaveBridge(peer, { ...frame });
  }

  protected leaveBridge(egress: string, frame: EthernetFrame): void { this.sendFrame(egress, frame); }

  protected portHoldingMac(ingress: string, mac: MACAddress): string | undefined { return this.bridgeOf(ingress).lookup(mac.toString()); }

  private lookupMac(destination: MACAddress, ingress: string): string | undefined {
    const learned = this.portHoldingMac(ingress, destination);
    return learned === undefined || learned === ingress ? undefined : learned;
  }

  getRevisions(): RevisionStore { return this.revisions; }

  getLdbMonitors(): LdbMonitorTable { return this.ldbMonitors; }

  getLinkMonitors(): LinkMonitorTable { return this.linkMonitors; }

  linkMonitorStatuses(): readonly LinkMonitorStatus[] {
    return this.linkMonitors.statuses();
  }

  gatewayTowards(address: string, iface: string): string {
    const own = this.interfaces.get(iface);
    if (own?.ip !== undefined && own.mask !== undefined && inSameSubnet(own.ip, address, own.mask)) return address;
    const route = this.getRouteTable().resolveNextHop(address);
    if (route?.iface === iface && route.nextHop !== undefined) return route.nextHop;
    return [...this.declaredStaticRoutes.values()].find(entry => entry.iface === iface && entry.gateway !== '0.0.0.0')?.gateway ?? address;
  }

  private onLinkMonitorChange(status: LinkMonitorStatus): void {
    const { srcintf, serviceDetection } = status.config;
    this.getLogStore(this.vdomOfInterface(srcintf)).append(linkMonitorLogDraft(this.now(), status));
    if (serviceDetection) return;
    for (const route of [...this.declaredStaticRoutes.values()]) {
      if (route.iface === srcintf) this.applySdwanStaticRoute(route);
    }
    for (const context of this.vdoms.all()) {
      context.policyRoutes.suspend(route => this.deadLinkCarries(route.outputDevice, route.gateway, 'updatePolicyRoute'));
    }
  }

  private deadLinkCarries(
    iface: string | undefined, gateway: string | undefined, updates: 'updateStaticRoute' | 'updatePolicyRoute',
  ): boolean {
    return this.linkMonitors.dead().some(({ config }) => config[updates] && !config.serviceDetection && config.srcintf === iface
      && (config.gatewayIp === '0.0.0.0' || config.gatewayIp === gateway));
  }

  getFragmentReassembly(): FragmentReassembly { return this.fragments; }

  private attachReassemblyTimeout(): void {
    this.fragments.setTimeoutHandler((firstFragment, ingressPort) => {
      this.sendIcmpError(ingressPort, firstFragment, 'time-exceeded',
        ICMP_FRAG_REASSEMBLY_TIME_EXCEEDED, {});
    });
  }

  private portMap(): Map<string, Port> {
    const map = new Map<string, Port>();
    for (const port of this.getPorts()) map.set(port.getName(), port);
    return map;
  }

  getIpv6(): FirewallIpv6 { return this.ipv6; }

  applyIpv6RouterAdvertisement(iface: string, options: Parameters<FirewallIpv6['setRouterAdvertisement']>[1]): void {
    this.ipv6.setRouterAdvertisement(iface, options);
  }

  getIpv6Counters(): Ipv6Counters { return this.ipv6.counterView(); }

  configureIpv6Interface(iface: string, address: string, prefixLength: number): boolean {
    if (address === UNSPECIFIED_IPV6) return false;
    const configured = this.ipv6.dataPlane()
      .configureInterface(iface, new IPv6Address(address), prefixLength);
    if (configured) this.l3.routingForInterface(iface).refreshOspf6Interfaces();
    return configured;
  }

  setIpv6AllowAccess(iface: string, services: readonly string[]): void {
    this.ipv6.setAllowAccess(iface, services);
  }

  getPing6(): FirewallPing6 { return this.ping6; }

  protected policyDecision(probe: PolicyProbe): PolicyDecision {
    const vdom = this.vdoms.contextOfInterface(probe.ingressInterface || probe.egressInterface);
    const zoneOf = (iface: string): string => vdom.zones.zoneOf(iface) ?? '';
    const asked = {
      ...this.gatewaysBetween(probe.ingressInterface, probe.egressInterface), ...probe, centralNat: vdom.settings.centralNat === true,
      ingressZone: probe.ingressZone || zoneOf(probe.ingressInterface), egressZone: probe.egressZone || zoneOf(probe.egressInterface),
    };
    const ingress = vdom.evaluator.evaluate(vdom.policy.ordered(), asked);
    const denied: PolicyDecision = { ...ingress, rule: vdom.evaluator.implicitRule(), action: 'deny', implicit: true };
    if (this.profile.implicitPolicy === 'security-level' && probe.ingressInterface === probe.egressInterface && !this.sameSecurityIntra) return denied;
    if (this.isManagementOnly(probe.ingressInterface) || this.isManagementOnly(probe.egressInterface)) return denied;
    const leaving = [probe.egressInterface, asked.egressGateway?.iface].some((iface) => iface !== undefined && this.egressPolicyInterfaces.has(iface));
    if (!leaving || isDenyAction(ingress.action)) return ingress;
    return vdom.evaluator.evaluateExplicit(vdom.egressPolicy.ordered(), asked) ?? denied;
  }

  getNat66(): FirewallNat66 { return this.nat66; }

  applyIpv6StaticRoute(route: {
    id: string; destination: string; prefixLength: number;
    gateway: string; iface: string; distance: number; priority: number; enabled: boolean;
  }): void {
    this.removeIpv6StaticRoute(route.id);
    if (!route.enabled) return;
    const entry = this.ipv6.dataPlane().addStaticRoute(
      new IPv6Address(route.destination), route.prefixLength,
      new IPv6Address(route.gateway), route.iface);
    entry.ad = route.distance;
    entry.priority = route.priority;
    this.ipv6Routes.set(route.id, entry);
    this.l3.routingForInterface(route.iface).refreshOspf6Redistribution();
  }

  removeIpv6StaticRoute(id: string): void {
    const removed = this.ipv6Routes.get(id);
    if (removed === undefined) return;
    this.ipv6Routes.delete(id);
    this.ipv6.dataPlane().setRoutingTable(
      this.ipv6.dataPlane().getRoutingTableInternal()
        .filter(route => route !== removed));
    for (const routing of this.l3.routings()) routing.refreshOspf6Redistribution();
  }

  getRealServerPool(name: string): RealServerPool | undefined {
    return this.serverPools.get(name);
  }

  applyRealServerPool(
    name: string, method: LdbMethod, servers: readonly RealServer[],
    monitors: readonly string[],
  ): void {
    const pool = this.serverPools.get(name)
      ?? new RealServerPool(name, method, {
        sessionsTo: (address, port) => this.sessionsTo(address, port),
      });
    pool.setMethod(method);
    pool.setServers(servers);
    this.serverPools.set(name, pool);
    this.poolMonitors.set(name, [...monitors]);
  }

  removeRealServerPool(name: string): void {
    this.serverPools.delete(name);
    this.poolMonitors.delete(name);
  }

  async runLdbMonitors(): Promise<void> {
    for (const [name, pool] of this.serverPools) {
      const monitors = this.poolMonitors.get(name) ?? [];
      for (const server of pool.list()) {
        const alive = await this.ldbMonitors.check(
          monitors, `${name}|${server.id}`,
          { address: server.address, port: server.port });
        const wentDown = !alive && !pool.isDead(server.id);
        pool.markDead(server.id, !alive);
        const address = IPAddress.tryParse(server.address);
        if (wentDown && address !== null) {
          this.snmpService?.raise({ kind: 'real-server-down', server: address, virtualServer: name });
        }
      }
    }
  }

  private sessionsTo(address: string, port: number): number {
    return this.getSessionTable().view().find(session =>
      session.translation?.translatedDest === address
      && session.translation?.translatedDestPort === port).length;
  }

  setRevisionOnLogout(enabled: boolean): void { this.revisionOnLogout = enabled; }

  revisionOnLogoutEnabled(): boolean { return this.revisionOnLogout; }

  bindConfigSnapshot(render: () => string): void { this.configSnapshot = render; }

  private adminLoginMax = 100;
  private adminConcurrent = true;

  setAdminConcurrent(allowed: boolean): void { this.adminConcurrent = allowed; }

  setAdminLoginMax(limit: number): void { this.adminLoginMax = limit; }

  getAdminSessions(): AdminSessionTable { return this.adminSessions; }

  getFortiGuard(): FortiGuardDatabases { return this.fortiguard; }

  protected logAdminAccess(kind: AdminAccessKind, facts: AdminLoginFacts): void {
    void kind;
    void facts;
  }

  recordConfigRevision(admin: string, comment: string, text: string): void {
    this.revisions.record({ admin, firmware: `v${this.profile.defaultVersion}`, comment, text });
  }

  onConsoleLogin(admin: string): void {
    this.adminSessions.open({
      username: admin, type: 'CLI', transport: 'console', remote: { ip: '', port: 0 },
      vdom: this.getAccessMatrix().getAdmin(admin)?.vdoms[0] ?? this.managementVdom(),
    });
  }

  onAdminLogout(admin: string, transport?: AdminTransport): void {
    const closing = this.adminSessions.list()
      .filter(s => s.username === admin && (transport === undefined || s.transport === transport)).pop();
    if (closing) {
      this.logAdminAccess('logout', {
        username: admin, transport: closing.transport, local: closing.local, remote: closing.remote,
      });
      this.adminSessions.close(closing.index);
    }
    if (!this.revisionOnLogout) return;
    const text = this.configSnapshot?.();
    if (text === undefined) return;
    this.revisions.record({
      admin,
      firmware: `v${this.profile.defaultVersion}`,
      comment: 'Automatic backup (logout)',
      text,
    });
  }

  getBridge(vdom?: string): BridgeFdb {
    return this.bridgeNamed(vdom ?? this.activeVdom);
  }

  bridgeNames(): readonly string[] {
    return Object.freeze(this.vdoms.names().map(name => `${name}.b`));
  }

  private watchBridgePort(port: Port): void {
    port.onLinkChange((state) => {
      if (state === 'up') return;
      const name = port.getName();
      for (const bridge of this.bridges.values()) bridge.forgetPort(name);
    });
  }

  private bridgeOf(iface: string): BridgeFdb {
    return this.bridgeNamed(this.vdoms.contextOfInterface(iface).name);
  }

  private bridgeNamed(vdom: string): BridgeFdb {
    const known = this.bridges.get(vdom);
    if (known) return known;
    const created = new BridgeFdb({ now: () => this.services.now() });
    this.bridges.set(vdom, created);
    return created;
  }

  private handleArpFrame(portName: string, frame: EthernetFrame): void {
    const packet = frame.payload as ARPPacket;
    if (!packet || packet.type !== 'arp' || this.bridgeRefusesArp(portName, packet)) return;
    if (!this.subordinateIsSilentOn(portName)) this.crossBridge(portName, frame);
    if (this.refusesArp(portName, packet)) return;
    if (packet.operation === 'reply') { this.arp.handleReply(packet, portName); return; }
    if (this.subordinateIsSilentOn(portName)) return;
    const answer = this.arp.handleRequest(packet, portName);
    if (answer) this.emitArp(answer, portName);
  }

  private handleIpv4Frame(
    portName: string, packet: IPv4Packet, frame?: EthernetFrame, arrival?: TunnelArrival,
  ): void {
    if (!packet || packet.type !== 'ipv4') return;
    if (ipv4HeaderProblem(packet)) return;
    if (this.bfdEchoes(portName, packet)) return;

    if (isIPv4Fragment(packet)) {
      const options = this.ingressOptions(portName);
      if (options.dropFragment) return;
      if (options.dropOverlappedFragment && this.fragments.overlaps(packet)) return;
    }

    const recolle = this.fragments.accept(packet, this.services.now(), portName);
    if (recolle === null) return;
    packet = recolle;
    this.noteIgmp(portName, packet);

    if (this.nat64.forward4(packet)) return;
    const flooded = frame !== undefined && this.bridgesGroupPacket(portName, frame);
    if (flooded) for (const peer of this.bridgePeersOf(portName)) this.carryTransit(portName, packet, frame, undefined, peer);

    const vdom = this.vdoms.contextOfInterface(portName);
    const decision = classifyIpv4(this.ingressHost(), portName, vdom, packet, frame);
    if (decision.kind === 'consumed') return;
    if (decision.kind === 'decapsulated') {
      this.packetDecapsulated(decision.tunnel, decision.inner);
      this.handleIpv4Frame(decision.tunnel, decision.inner, undefined, decision.arrival);
      return;
    }
    if (arrival === undefined && this.ipsec.rejectsClearText(portName, packet)) return;
    if (frame !== undefined) {
      const scope = decision.kind === 'local' ? 'to' : 'through';
      if (!this.ipMacBindings.permits(packet.sourceIP, frame.srcMAC, scope)) return;
    }
    this.monitorOnInterface(portName, packet);
    if (decision.kind === 'local') {
      if (!this.reachesTheBox(portName, localInTrafficOfIpv4(packet), arrival)) return;
      if (frame === undefined || !this.refusesLocally(portName, packet)) this.deliverLocally(portName, packet);
      return;
    }

    if (flooded) return;
    if (this.carriesRoutedMulticast(packet)) { this.forwardMulticast(portName, packet); return; }

    if (this.discardsDuplicate(portName, packet)) return;
    if (this.deadConnections.takesAnswer(vdom.sessions, packet)) return;
    if (this.deepInspection.owns(packet)) {
      this.proxiedSessions.account(packet);
      this.deepInspection.resume(portName, packet);
      return;
    }
    if (this.clearHttpProxy.owns(packet)) {
      this.proxiedSessions.account(packet);
      this.clearHttpProxy.resume(portName, packet);
      return;
    }
    if (this.handshakeProxy.owns(packet)) {
      this.proxiedSessions.account(packet);
      this.handshakeProxy.resume(portName, packet);
      return;
    }
    if (answersProxiedConnection(this.tcp, packet)) {
      this.tcp.handleIp(portName, packet.sourceIP, packet);
      return;
    }
    if (this.sslOffload.owns(packet)) {
      this.sslOffload.resume(portName, packet);
      return;
    }
    this.carryTransit(portName, packet, frame, arrival);
  }

  private carryTransit(portName: string, packet: IPv4Packet, frame?: EthernetFrame, arrival?: TunnelArrival, floodedTo?: string): void {
    const context = makePacketContext({
      ingressPort: portName, packet, arrivedAt: this.services.now(),
      ingressFrameDestination: frame?.dstMAC,
      ingressFrameSource: frame?.srcMAC,
      arrival, floodedTo,
    });
    const outcome = this.processPipeline(context);
    this.traces.remember(context);
    this.logPipelineOutcome(context, outcome.verdict === 'accepted');
    this.capturePolicyPacket(context, frame);
    if (outcome.verdict !== 'accepted') {
      this.packetRefused(context, frame);
      if (context.verdict?.reason === 'auth-required') {
        this.captivePortal.capture(portName, packet);
      }
      if (context.verdict?.reason === 'policy-deny' && context.matchedPolicy?.sendDenyPacket === true || this.answersRefusal(context)) {
        this.sendDenyReply(portName, packet);
      }
      if (context.verdict?.reason === 'ttl-expired') {
        this.sendTimeExceeded(portName, packet);
      }
      if (context.verdict?.reason === 'mtu-exceeded-df') {
        this.sendFragmentationNeeded(portName, packet, context.egressMtu);
      }
      return;
    }

    this.dnsObservations.observe(packet, this.services.now());
    const forwarded = outcome.payload ?? context;
    const leg = upstreamLegOf(forwarded.packet as IPv4Packet);
    const { installOnHandshake } = context;
    if (installOnHandshake !== undefined) {
      this.connectionIntercepted(context, packet);
      this.handshakeProxy.capture(portName, packet, {
        ports: [getPacketDstPort(packet)], upstream: leg, maxSegmentSize: context.interceptMss,
        onCompleted: () => { installOnHandshake(); return this.trackProxied(packet, context); },
      });
      return;
    }
    if (this.interceptForDeepInspection(portName, packet, context, leg)) return;
    if (this.interceptForClearHttp(portName, packet, context, leg)) return;
    if (this.interceptForSslOffload(portName, packet, context)) return;
    if (forwarded.egressPort === undefined) return;
    if (isNafInterface(forwarded.egressPort)) {
      this.nat46.deliver(portName, packet, forwarded.packet as IPv4Packet, forwarded.session);
      return;
    }
    const recorded = this.recordRouteOnEgress(
      forwarded.egressPort, forwarded.packet as IPv4Packet);
    if (!recorded) return;
    this.forward(forwarded.egressPort, recorded,
      forwarded.policyRouteGateway,
      bridgedFrameOf(frame, this.keepsFrame(forwarded)));
    this.duplicateOverZone(portName, forwarded.egressPort, recorded);
  }

  private noteIgmp(portName: string, packet: IPv4Packet): void {
    if (packet.protocol !== IP_PROTO_IGMP) return;
    const message = packet.payload as { type?: string; messageType?: string; groupAddress?: string } | undefined;
    if (message?.type !== 'igmp' || message.groupAddress === undefined) return;
    if (message.messageType === 'v1-membership-report' || message.messageType === 'v2-membership-report') {
      this.multicastPolicies.noteReport(portName, message.groupAddress, this.services.now());
    } else if (message.messageType === 'leave-group') {
      this.multicastPolicies.noteLeave(portName, message.groupAddress);
    }
  }

  private carriesRoutedMulticast(packet: IPv4Packet): boolean {
    const destination = packet.destinationIP.toString();
    return packet.protocol !== IP_PROTO_IGMP && isMulticastIpv4(destination) && !destination.startsWith('224.0.0.');
  }

  protected forwardMulticast(portName: string, packet: IPv4Packet): void {
    if (!this.multicastPolicies.routingEnabled()) return;
    const vdom = this.vdoms.contextOfInterface(portName);
    if (vdom.routes.resolveNextHop(packet.sourceIP.toString())?.iface !== portName) return;
    const verdict = this.multicastPolicies.decide(portName, packet, {
      source: (names, address) => names.some(name => name === 'all' || vdom.objects.matchesAddress(name, address)),
      destination: (names, address) => this.multicastPolicies.addressContains(names, address),
    });
    if (verdict.kind !== 'accept') return;
    const egress = verdict.policy.dstIntf;
    if (!this.interfaces.isUp(egress)) return;
    if (!this.multicastPolicies.hasMember(egress, packet.destinationIP.toString(), this.services.now())) return;
    const aged = decrementForForwarding(packet);
    if (aged.kind === 'expired') return;
    this.emitMulticast(egress, this.multicastPolicies.translate(verdict.policy, aged.packet, this.interfaces.get(egress)?.ip));
  }

  protected emitMulticast(egress: string, packet: IPv4Packet): void {
    const destination = new MACAddress(ipv4MulticastToMac(packet.destinationIP.toString()));
    for (const piece of this.fittingPieces(egress, packet)) {
      const frame: EthernetFrame = {
        srcMAC: this.portMac(egress), dstMAC: destination, etherType: ETHERTYPE_IPV4, payload: piece,
      };
      this.load.recordBytes('out', frameBytes(frame));
      this.capture.record({ at: this.services.now(), iface: egress, direction: 'out', frame });
      this.sendFrame(egress, frame);
    }
  }

  private timestampStampFor(address: IPAddress): TimestampStamp {
    return {
      address,
      msOfDay: millisecondsSinceUtcMidnight(this.getSystemClockMs()),
      owns: named => this.interfaces.all().some(iface => iface.ip === named.toString()),
    };
  }

  private recordRouteOnEgress(egressPort: string, packet: IPv4Packet): IPv4Packet | null {
    const address = this.interfaces.get(egressPort)?.ip;
    if (!address) return packet;
    const outcome = recordRoute(packet, new IPAddress(address));
    if (outcome.kind === 'error') return null;
    const stamped = recordTimestamp(outcome.packet, this.timestampStampFor(new IPAddress(address)));
    return stamped.kind === 'error' ? null : stamped.packet;
  }

  private resetExpiredSession(vdomName: string, session: FirewallSession): void {
    const rule = this.vdoms.require(vdomName).policy.ordered().find(r => r.id === session.policyId);
    if (rule?.timeoutSendRst === true || session.treatment?.resetsIdle === true) this.resetBothEnds(vdomName, session);
  }

  private readonly deadConnections = new DeadConnectionDetection({
    settingsOf: (session) => this.deadDetectionOf(session),
    probe: (session, toward) => { this.probeEnd(session, toward); },
    notify: (session, event) => { this.trafficLogger?.onDeadDetection?.(session, event); },
  });

  protected deadDetectionOf(session: FirewallSession): DeadDetection | undefined { return session.treatment?.deadDetection; }

  private probeEnd(session: FirewallSession, toward: FlowDirection): void {
    const { sourceIP, sourcePort, destIP, destPort } = toward === 'c2s' ? session.c2s : session.s2c;
    const next = this.sequencesSeen(session)[toward === 'c2s' ? 's2c' : 'c2s'];
    const acknowledged = session.nextSequence?.[toward];
    if (acknowledged === undefined || next === undefined) return;
    this.sendSegmentToward(this.vdoms.vdomOfInterface(session.ingressInterface), destIP, sourceIP,
      keepAliveSegmentAt(destPort, sourcePort, next, acknowledged, destIP, sourceIP));
  }

  private sequencesSeen({ nextSequence, streamShift }: FirewallSession): { readonly c2s?: number; readonly s2c?: number } {
    const seen = (direction: FlowDirection): number | undefined => {
      const own = nextSequence?.[direction];
      return own === undefined ? undefined : streamShift?.shifted(direction, own) ?? own;
    };
    return { c2s: seen('c2s'), s2c: seen('s2c') };
  }

  private resetBothEnds(vdomName: string, session: FirewallSession): void {
    if (session.c2s.protocol !== IP_PROTO_TCP || session.nextSequence === undefined) return;
    const { c2s: towardServer, s2c: towardClient } = this.sequencesSeen(session);
    if (towardServer !== undefined) {
      this.sendSessionReset(vdomName, session.s2c.destIP, session.s2c.destPort,
        session.s2c.sourceIP, session.s2c.sourcePort, towardServer);
    }
    if (towardClient !== undefined) {
      this.sendSessionReset(vdomName, session.c2s.destIP, session.c2s.destPort,
        session.c2s.sourceIP, session.c2s.sourcePort, towardClient);
    }
  }

  private sendSessionReset(
    vdomName: string, fromIp: string, fromPort: number, toIp: string, toPort: number, sequence: number,
  ): void {
    this.sendSegmentToward(vdomName, fromIp, toIp, resetSegmentAt(fromPort, toPort, sequence, fromIp, toIp));
  }

  private sendSegmentToward(vdomName: string, fromIp: string, toIp: string, segment: TcpSegment): void {
    const route = this.vdoms.require(vdomName).routes.resolveNextHop(toIp);
    if (route === undefined) return;
    this.forward(route.iface, createIPv4Packet(
      new IPAddress(fromIp), new IPAddress(toIp), IP_PROTO_TCP, ICMP_ERROR_TTL, segment,
      TCP_BASE_HEADER_BYTES + segmentPayloadSize(segment)), route.nextHop);
  }

  protected sendDenyReply(ingressPort: string, packet: IPv4Packet): void {
    if (packet.protocol === IP_PROTO_UDP) {
      this.sendIcmpError(ingressPort, packet, 'destination-unreachable', ICMP_UNREACH_PORT, {});
      return;
    }
    const offending = packet.payload as TcpSegment | undefined;
    if (packet.protocol !== IP_PROTO_TCP || offending?.type !== 'tcp' || offending.flags.rst) return;
    const local = packet.destinationIP.toString();
    const remote = packet.sourceIP.toString();
    const reset = resetSegmentFor(offending, local, remote);
    const route = this.vdoms.contextOfInterface(ingressPort).routes.resolveNextHop(remote);
    this.forward(route?.iface ?? ingressPort, createIPv4Packet(
      packet.destinationIP, packet.sourceIP, IP_PROTO_TCP, ICMP_ERROR_TTL, reset, 20));
  }

  private sendTimeExceeded(ingressPort: string, packet: IPv4Packet): void {
    this.sendIcmpError(ingressPort, packet, 'time-exceeded',
      ICMP_TTL_EXPIRED_IN_TRANSIT, {});
  }

  private answerBlockedHttp(verdict: UtmVerdict, context: PacketContext): void {
    const { session, packet } = context;
    if (session === undefined || packet.type !== 'ipv4' || !REPLACED_VERDICTS.has(verdict.kind)) return;
    const segment = packet.payload as TcpSegment | undefined;
    if (packet.protocol !== IP_PROTO_TCP || segment?.type !== 'tcp') return;

    const vdom = this.vdoms.vdomOfInterface(session.ingressInterface);
    const fromClient = context.sessionDirection !== 's2c';
    const towardClient = fromClient ? segment.acknowledgement : segment.sequence;
    const towardServer = fromClient ? segment.sequence : segment.acknowledgement;
    session.utmAnswered = true;
    this.sendSessionReset(vdom, session.s2c.destIP, session.s2c.destPort,
      session.s2c.sourceIP, session.s2c.sourcePort, towardServer);
    const { sourceIP: client, sourcePort: clientPort, destIP: server, destPort: serverPort } = session.c2s;
    if (!fromClient && !String(segment.payload).startsWith('HTTP/')) {
      this.sendSessionReset(vdom, server, serverPort, client, clientPort, towardClient);
      return;
    }
    const acknowledged = fromClient ? segment.sequence + segmentPayloadSize(segment) : segment.acknowledgement;
    this.sendSegmentToward(vdom, server, client, closingDataSegment(
      serverPort, clientPort, towardClient, acknowledged, renderReplacementPage(replacementPageFor(verdict)), server, client));
  }

  private resetAnsweredSession(context: PacketContext): void {
    const { session, packet } = context;
    if (session?.utmAnswered !== true || context.sessionDirection === 's2c' || packet.type !== 'ipv4') return;
    const segment = packet.payload as TcpSegment | undefined;
    if (segment?.type !== 'tcp' || !segment.flags.fin) return;
    this.sendDenyReply(context.ingressPort, packet);
    this.vdoms.contextOfInterface(session.ingressInterface).sessions.close(session, 'tcp-rst');
  }

  private answerBlockedDns(verdict: UtmVerdict, context: PacketContext): void {
    const profile = verdict.profile === undefined ? undefined : this.getUtmProfiles().getDnsFilter(verdict.profile);
    const query = context.originalPacket;
    if (query.type !== 'ipv4') return;
    const udp = query.payload as { type?: string; sourcePort?: number; destinationPort?: number; payload?: unknown };
    if (profile === undefined || udp?.type !== 'udp' || !(udp.payload instanceof Uint8Array)) return;

    const answer = blockedDnsReply(udp.payload, profile);
    if (answer === undefined) return;

    const reply = buildUdpOverIpv4(query.destinationIP, {
      destination: query.sourceIP,
      destinationPort: udp.sourcePort ?? 0,
      sourcePort: udp.destinationPort ?? 53,
      payload: answer,
      payloadBytes: answer.length,
    });
    const route = this.vdoms.contextOfInterface(context.ingressPort).routes
      .resolveNextHop(query.sourceIP.toString());
    this.forward(route?.iface ?? context.ingressPort, reply, route?.nextHop);
  }

  protected admitsIcmpError(): boolean { return true; }

  private sendIcmpError(
    ingressPort: string, packet: IPv4Packet,
    kind: 'time-exceeded' | 'destination-unreachable', code: number,
    options: { nextHopMTU?: number },
  ): void {
    if (!mayGenerateICMPError(packet)) return;

    const source = this.interfaces.get(ingressPort)?.ip;
    if (!source || !this.admitsIcmpError()) return;

    const error = buildICMPError(
      new IPAddress(source), packet, kind, code, ICMP_ERROR_TTL, options);
    const route = this.vdoms.contextOfInterface(ingressPort).routes
      .resolveNextHop(packet.sourceIP.toString());
    this.forward(route?.iface ?? ingressPort, error, route?.nextHop);
  }

  private sendFragmentationNeeded(
    ingressPort: string, packet: IPv4Packet, nextHopMTU: number | undefined,
  ): void {
    this.sendIcmpError(ingressPort, packet, 'destination-unreachable',
      ICMP_UNREACH_FRAG_NEEDED, { nextHopMTU });
  }

  getDeepInspection(): SslDeepInspection { return this.deepInspection; }

  private readonly accessProxies = new AccessProxyRegistry();
  getAccessProxies(): AccessProxyRegistry { return this.accessProxies; }

  setSslOffload(
    ruleId: string, name: string,
    config: { mode: SslOffloadMode; certificate: string; port: number; clientCertificate?: { emptyAction: 'accept' | 'block' } } | undefined,
  ): void {
    if (config === undefined) this.sslOffloadVips.delete(ruleId);
    else this.sslOffloadVips.set(ruleId, { name, ...config });
  }

  private interceptForSslOffload(
    portName: string, packet: IPv4Packet, context: PacketContext,
  ): boolean {
    const ruleId = context.destinationNatRuleId;
    const vip = ruleId === undefined ? undefined : this.sslOffloadVips.get(ruleId);
    if (vip === undefined) return false;

    return this.sslOffload.capture(portName, packet, {
      name: vip.name,
      ports: [vip.port],
      mode: vip.mode,
      certificate: vip.certificate,
      ...(vip.clientCertificate === undefined ? {} : { clientCertificate: vip.clientCertificate }),
      pickServer: () => this.serverPools.get(vip.name)?.pick(),
    });
  }

  private scanDecrypted(
    rule: SecurityRule, direction: 'request' | 'response', payload: string, context: PacketContext, hostOverride?: string,
  ): UtmVerdict | undefined {
    const profiles = this.getUtmProfiles();
    const scanned = hostOverride !== undefined && direction === 'request' ? withHostHeader(payload, hostOverride) : payload;
    const flow = Object.freeze({ protocol: 'http' as const, sourcePort: 0, destinationPort: 80, payload: scanned });
    const translated = direction === 'request' ? translatedRequest(scanned, profiles.searchEngineList()) : undefined;
    const settle = (candidate: UtmVerdict) => this.settleWebVerdict(candidate, context);
    const verdict = firstBlocking(flow, rule, profiles, undefined, 'tcp', direction === 'request', settle)
      ?? (translated === undefined ? undefined : firstBlocking(Object.freeze({ ...flow, payload: translated }), rule, profiles, undefined, 'tcp', true, settle));
    if (verdict === undefined) {
      const web = rule.webFilterProfile === undefined ? undefined : profiles.getWebFilter(rule.webFilterProfile);
      const rewritten = direction === 'request' && web !== undefined ? safeSearchRewrite(payload, web, profiles.searchEngineList()) : undefined;
      return rewritten === undefined ? undefined : { kind: 'clean', blocked: false, detail: 'safe-search', rewrittenRequest: rewritten };
    }
    context.utmVerdict = verdict;
    this.services.onUtmVerdict?.(verdict, context);
    this.trafficLogger?.onInspected?.(context, verdict);
    return verdict;
  }

  private settleWebVerdict(verdict: UtmVerdict, context: PacketContext): UtmVerdict {
    const packet = context.originalPacket;
    const client = context.session?.c2s.sourceIP ?? (packet.type === 'ipv4' ? packet.sourceIP.toString() : '');
    const secure = this.getUtmProfiles().getProtocolOptions(context.matchedPolicy?.protocolOptions).httpsPorts.includes(context.session?.c2s.destPort ?? 0);
    return this.webFilterOverrides.settle(verdict, client, this.localAddressToward(client), secure ? 'https' : 'http');
  }

  private serveUninterceptedConnection(socket: TcpSocket): void {
    if (this.adminServer === null) { socket.close(); return; }
    this.adminServer.adopt(socket);
  }

  private trackProxied(packet: IPv4Packet, context: PacketContext): (() => void) | undefined {
    if (context.session === undefined) return undefined;
    return this.proxiedSessions.track(packet, context.session, this.getVdom(context.vdom).sessions);
  }

  private rewritesRequests(rule: SecurityRule): boolean {
    const web = rule.webFilterProfile === undefined ? undefined : this.getUtmProfiles().getWebFilter(rule.webFilterProfile);
    const restricts = (web?.youtubeRestrict ?? 'none') !== 'none' || (web?.vimeoRestrict ?? '') !== '';
    return (web?.safeSearch ?? []).length > 0 || restricts;
  }

  private answersWithReplacementPages(rule: SecurityRule): boolean {
    return (rule.webFilterProfile ?? rule.antivirusProfile ?? rule.fileFilterProfile) !== undefined;
  }

  private interceptForClearHttp(
    portName: string, packet: IPv4Packet, context: PacketContext, upstream: UpstreamLeg,
  ): boolean {
    const rule = context.matchedPolicy;
    if (rule === undefined || rule.utmEnabled !== true || rule.inspectionMode !== 'proxy') return false;
    if (!this.rewritesRequests(rule) && !this.answersWithReplacementPages(rule)) return false;
    return this.clearHttpProxy.capture(portName, packet, {
      name: rule.webFilterProfile ?? rule.id,
      upstream,
      onReleased: this.trackProxied(packet, context),
      ports: this.getUtmProfiles().getProtocolOptions(rule.protocolOptions).httpPorts,
      inspect: (direction, payload) => this.scanDecrypted(rule, direction, payload, context),
    });
  }

  private interceptForDeepInspection(
    portName: string, packet: IPv4Packet, context: PacketContext, upstream: UpstreamLeg,
  ): boolean {
    const rule = context.matchedPolicy;
    const name = rule?.sslSshProfile;
    if (!name) return false;
    const profile = this.getUtmProfiles().getSslSsh(name);
    if (!profile || profile.httpsMode !== 'deep-inspection') return false;

    return this.deepInspection.capture(portName, packet, {
      name: profile.name,
      ports: profile.httpsPorts,
      upstream,
      onReleased: this.trackProxied(packet, context),
      caName: profile.caName,
      untrustedCaName: profile.untrustedCaName ?? 'Fortinet_CA_Untrusted',
      serverCertMode: profile.serverCertMode ?? 're-sign',
      untrustedCert: profile.untrustedCert ?? 'allow',
      clientCertificate: profile.clientCertificate ?? 'bypass',
      sniServerCertCheck: profile.sniServerCertCheck ?? 'enable',
      ...(rule?.utmEnabled === true ? { inspect: (direction: 'request' | 'response', payload: string, hostOverride?: string) => this.scanDecrypted(rule, direction, payload, context, hostOverride) } : {}),
      minSslVersion: rule?.inspectionMode === 'proxy' ? profile.minSslVersion : undefined,
      exemptions: (profile.exemptions ?? []).map(entry => ({
        type: entry.type,
        category: entry.category,
        regex: entry.regex,
        addressName: entry.addressName,
      })),
    });
  }

  dosMeterCount(): number {
    return this.vdoms.all().reduce((total, context) => total + context.dosSensor.meterCount() + context.dosSensor6.meterCount(), 0);
  }

  private logPipelineOutcome(context: PacketContext, accepted: boolean): void {
    logPipelineOutcome(
      (event, facts) => { this.logFirewallEvent(event, facts); }, context,
      logFactsOf(context, this.vdoms.contextOfInterface(context.ingressPort).zones),
      accepted, this.trafficLogger, this.now());
  }

  protected answeredByPlatform(_packet: IPv4Packet): boolean { return false; }

  private deliverLocally(portName: string, packet: IPv4Packet): void {
    if (this.dosVerdict4(portName, packet) === 'block') return;
    deliverLocally({
      ikeDatagram: (p) => ikeDatagram(p),
      msOfDay: () => millisecondsSinceUtcMidnight(this.getSystemClockMs()),
      handleIke: (iface, p, d) => { this.ipsec.handleIkeUdp(iface, p, d as never); },
      observedBySdwan: (p) => this.reportsClosedPort(p) || this.answeredByRadius(p) || this.dnsClient.observe(p) || this.ddns.observe(p)
        || this.traceroute.observe(p) || this.answeredByPlatform(p) || this.ping.observeReply(p)
        || this.sdwan.observeReply(p) || this.linkMonitors.observeReply(p) || this.deliverToUdpSocket(p),
      answeredByDnsServer: (iface, p) => {
        if (p.protocol !== IP_PROTO_UDP) return false;
        const udp = p.payload as UDPPacket | undefined;
        return udp?.type === 'udp' && this.dnsServer.handleUdp(iface, p, udp);
      },
      answeredByNtp: (iface, p) => this.ntp.observe(iface, p),
      answeredByBfd: (iface, p) => this.answeredByBfd(iface, p),
      answeredByVxlan: (iface, p) => this.answeredByVxlan(iface, p),
      snmpListens: (p) => this.snmpService?.listensOn(p) ?? false,
      allowsSnmp: (iface, p) => this.allowsAccess(this.servingInterface(iface, p), 'snmp') && this.servesSnmpTo(this.servingInterface(iface, p), p),
      handleSnmp: (iface, p) => { this.snmpService?.handleUdp(iface, p); },
      handleTcp: (iface, p) => { this.tcp.handleIp(iface, p.sourceIP, p); },
      admitsTcp: (iface, p) => this.admitsExplicitProxy(this.servingInterface(iface, p), p)
        && this.admitsPublishedTcp(iface, p),
      allowsPing: (iface, p) => this.allowsAccess(this.servingInterface(iface, p), 'ping'),
      reply: (iface, p) => { this.forward(iface, p); },
      localInVerdict: (iface, p) => this.localInVerdict(iface, p),
      logLocalIn: (iface, p, accepted) => { this.logLocalTraffic(iface, p, accepted); if (!accepted) this.localRefused(iface, p); },
    }, portName, packet);
  }

  private servingInterface(ingress: string, packet: IPv4Packet): string {
    const vdom = this.vdoms.vdomOfInterface(ingress);
    const owner = this.interfaces.owningInterface(packet.destinationIP.toString(), (iface) => this.vdoms.vdomOfInterface(iface) === vdom);
    return owner === undefined || owner === this.interfaces.addressHolderOf(ingress) ? ingress : owner;
  }

  localInVerdict(iface: string, packet: IPv4Packet): LocalInVerdict {
    return this.localInDecision(iface, localInTrafficOfIpv4(packet), 'localIn');
  }

  localInVerdict6(iface: string, traffic: LocalInTraffic): LocalInVerdict {
    return this.localInDecision(iface, traffic, 'localIn6');
  }

  private localInDecision(
    iface: string, traffic: LocalInTraffic, store: 'localIn' | 'localIn6',
  ): LocalInVerdict {
    if (this.profile.selfTrafficHandling === 'control-plane-acl') return this.controlPlaneVerdict(iface, traffic);
    if (this.profile.selfTrafficHandling !== 'local-in-policy') return 'no-match';
    const context = this.vdoms.contextOfInterface(iface);
    return localInVerdict({
      rules: context[store].ordered(),
      evaluator: context.evaluator,
      zoneOf: (name) => context.zones.zoneOf(name) ?? '',
      isHaManagementInterface: (name) => this.isHaManagementInterface(name),
    }, iface, traffic);
  }

  private controlPlaneVerdict(iface: string, traffic: LocalInTraffic): LocalInVerdict {
    const context = this.vdoms.contextOfInterface(iface);
    const verdict = localInVerdict({
      rules: context.localIn.ordered(), evaluator: context.evaluator,
      zoneOf: (name) => context.zones.zoneOf(name) ?? '',
    }, iface, traffic);
    const managed = verdict === 'deny' && traffic.protocol === IP_PROTO_TCP && traffic.destPort !== undefined
      && this.management.servesSource(iface, traffic.destPort, traffic.sourceIP);
    return managed ? 'no-match' : verdict;
  }

  getLocalInPolicy(vdom?: string): PolicyStore { return this.getVdom(vdom).localIn; }

  getLocalInPolicy6(vdom?: string): PolicyStore { return this.getVdom(vdom).localIn6; }

  getDosPolicy(vdom?: string): DosPolicyStore { return this.getVdom(vdom).dos; }

  getDosPolicy6(vdom?: string): DosPolicyStore { return this.getVdom(vdom).dos6; }

  dosVerdict6(iface: string, traffic: DosTraffic): AnomalyAction | 'none' {
    const context = this.vdoms.contextOfInterface(iface);
    const finding = dosFinding({
      policies: context.dos6,
      evaluator: context.evaluator,
      sensor: context.dosSensor6,
      zoneOf: (name) => context.zones.zoneOf(name) ?? '',
    }, iface, traffic);
    if (!finding) return 'none';
    this.raiseAnomalyTrap(finding, traffic);
    if (finding.log) this.trafficLogger?.onDosAnomaly?.(finding, iface, traffic);
    return finding.action;
  }

  private dosVerdict4(iface: string, packet: IPv4Packet): AnomalyAction | 'none' {
    const context = this.vdoms.contextOfInterface(iface);
    const traffic = dosTrafficOfIpv4(packet);
    const finding = dosFinding({
      policies: context.dos,
      evaluator: context.evaluator,
      sensor: context.dosSensor,
      zoneOf: (name) => context.zones.zoneOf(name) ?? '',
    }, iface, traffic);
    if (!finding) return 'none';
    this.raiseAnomalyTrap(finding, traffic);
    if (finding.log) this.trafficLogger?.onDosAnomaly?.(finding, iface, traffic);
    return finding.action;
  }

  dosAnomalyDefaults(): ReadonlyMap<string, number> { return anomalyDefaultThresholds(); }

  protected forward(
    egressPort: string, packet: IPv4Packet, gateway?: string, bridged?: BridgedFrame,
  ): void {
    if (this.greAgentInstance?.getTunnel(egressPort) !== undefined) {
      this.greAgentInstance.encapsulateAndSend(egressPort, packet);
      return;
    }
    if (isSslVpnInterface(egressPort)) {
      this.forwardToClient(egressPort, packet, { mtu: SSL_VPN_TUNNEL_MTU, transmit: (piece) => { this.sslVpn.tunnelTable().transmit(piece); } });
      return;
    }
    const clientTunnel = this.clientTunnelTowards(egressPort, packet);
    if (clientTunnel !== undefined) { this.forwardToClient(egressPort, packet, clientTunnel); return; }
    if (this.vdoms.contextOfInterface(egressPort).tunnels.isTunnelInterface(egressPort)) {
      this.forwardThroughTunnel(egressPort, packet);
      return;
    }

    const sealed = sealByCryptoMap(this.ipsec, this.vdoms.contextOfInterface(egressPort).routes,
      (address) => this.interfaces.owningInterface(address) !== undefined, egressPort, packet);
    if (sealed !== null) {
      this.transmitSealed(egressPort, packet, sealed);
      return;
    }

    for (const piece of this.fittingPieces(egressPort, packet)) {
      const frame = buildEgressFrame(
        this.egressDeps(), egressPort, piece, gateway, bridged);
      if (!frame) return;

      this.load.recordBytes('out', frameBytes(frame));
      this.capture.record({
        at: this.services.now(), iface: egressPort, direction: 'out', frame,
      });
      this.sendFrame(egressPort, frame);
    }
  }

  protected clientTunnelTowards(_egressPort: string, _packet: IPv4Packet): ClientTunnel | undefined { return undefined; }

  private forwardToClient(iface: string, packet: IPv4Packet, { mtu, transmit }: ClientTunnel): void {
    const fits = packet.totalLength <= mtu;
    if (!fits && (packet.flags & IPV4_FLAG_DF) !== 0) {
      const back = this.vdoms.contextOfInterface(iface).routes.resolveNextHop(packet.sourceIP.toString())?.iface;
      if (back !== undefined) this.sendFragmentationNeeded(back, packet, mtu);
      return;
    }
    for (const piece of fits ? [packet] : fragmentIPv4(packet, mtu)) {
      if (isSslVpnInterface(iface)) this.captureOnVirtualInterface(iface, 'out', piece);
      transmit(piece);
    }
  }

  private fittingPieces(egressPort: string, packet: IPv4Packet): readonly IPv4Packet[] {
    const mtu = this.interfaces.get(egressPort)?.mtu;
    const ceiling = this.fragmentCeiling(packet);
    if (ceiling !== undefined && ceiling < packet.totalLength) return fragmentIPv4(packet, Math.min(ceiling, mtu ?? ceiling));
    if (mtu === undefined || packet.totalLength <= mtu) return [packet];
    if ((packet.flags & IPV4_FLAG_DF) !== 0) return [packet];
    return fragmentIPv4(packet, mtu);
  }

  private forwardThroughTunnel(tunnelName: string, packet: IPv4Packet): void {
    const vdom = this.vdoms.contextOfInterface(tunnelName);
    this.transmitSealed(tunnelName, packet,
      sealedLegs(this.ipsec, vdom.tunnels, vdom.routes, tunnelName, packet, (tunnel, address) => this.modeCfg.peerHolding(tunnel, address)));
  }

  private transmitSealed(egressPort: string, packet: IPv4Packet, legs: readonly SealedLeg[]): void {
    const vdom = this.vdoms.contextOfInterface(egressPort);
    const tooBig = this.ipsec.lastEncapICMP;
    if (legs.length === 0 && tooBig !== null) {
      this.ipsec.lastEncapICMP = null;
      const back = vdom.routes.resolveNextHop(packet.sourceIP.toString())?.iface;
      if (back !== undefined) this.sendFragmentationNeeded(back, tooBig.originalPkt, tooBig.mtu);
      return;
    }
    for (const leg of legs) {
      this.forward(leg.iface, leg.packet, leg.gateway);
    }
  }

  private emitArp(packet: ARPPacket, iface: string): void {
    this.sendFrame(iface, arpFrame(this.portMac(iface), packet));
  }

  protected probeAddressOnLink(iface: string, address: string): boolean {
    this.arp.forget(address, iface);
    this.askWhoHas(address, iface);
    return this.arp.resolved(address, iface) !== undefined;
  }

  private portMac(iface: string) {
    return (this.getPort(this.interfaces.addressHolderOf(iface)) ?? this.getPort(iface))!.getMAC();
  }

  private egressDeps(): EgressDeps {
    return egressDepsOf({
      nextHopFor: (i, to) => this.vdoms.contextOfInterface(i).routes.resolveNextHop(to)?.nextHop,
      resolvedMac: (ip, iface) => this.arp.resolved(ip, iface),
      buildRequest: (ip, i) => this.arp.buildRequest(ip, i),
      portMac: (i) => this.portMac(i),
      sendFrame: (i, frame) => { this.sendFrame(i, frame); },
      awaited: (resolved) => { this.neighbourAwaited(resolved); },
    });
  }

  private ingressHost(): Ipv4IngressHost {
    return ingressHostOf({
      l3: this.l3,
      captivePortal: this.captivePortal,
      interfaces: this.interfaces,
      servicePortOf: (iface) => this.servicePortOf(iface),
      vdomOf: (iface) => this.vdoms.contextOfInterface(iface),
      decapsulate: (vdom, p) => p.protocol === IP_PROTO_GRE
        ? this.decapsulateGre(p)
        : decryptFromTunnel(this.ipsec, vdom.tunnels, p) ?? null,
    });
  }
}

function isRoutableEtherType(etherType: number): boolean {
  return etherType === ETHERTYPE_IPV4 || etherType === ETHERTYPE_IPV6;
}

function bridgedFrameOf(
  frame: EthernetFrame | undefined, bridged: boolean,
): BridgedFrame | undefined {
  return frame !== undefined && bridged
    ? { srcMAC: frame.srcMAC, dstMAC: frame.dstMAC }
    : undefined;
}

function vdomServices(context: VdomContext): VdomServices {
  return {
    ...context,
    centralNat: context.settings.centralNat,
    opmode: context.settings.opmode,
    tcpSessionWithoutSyn: context.settings.tcpSessionWithoutSyn,
    recordsDeniedSessions: context.settings.recordsDeniedSessions,
    strictSourceCheck: context.settings.strictSourceCheck,
    asymmetricRouting: context.settings.asymmetricRouting,
  };
}

export { proxyOwnerKey };
export type { ProxyArpEntry };

registerDeviceFamily('Firewall', Firewall);
