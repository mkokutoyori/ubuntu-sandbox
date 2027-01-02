import { computeIPv4Checksum } from '../../../../core/types';
import { clampSynMss } from '../../../../ipsec/TcpMssClamper';
import { Continue, Drop, type FilterVerdict } from '../../../../core/FilterChain';
import { decrementForForwarding } from '../../../../layers/internet/InternetLayer';
import { getPacketDstPort, getPacketSrcPort, replaceL4Payload, rewriteDestIP, rewriteSrcIP } from '../../../../nat/rewrite';
import {
  IP_PROTO_ICMP, IP_PROTO_ICMPV6, IP_PROTO_TCP, IP_PROTO_UDP,
  type ICMPPacket, type IPv4Packet, type MACAddress, type UDPPacket,
} from '../../../../core/types';
import { IPV4_FLAG_DF } from '../../../../core/Ipv4Fragmentation';
import type { Nat46Destination } from '../../nat/FirewallNat46';
import type { InterfaceTable } from '../../l3/InterfaceTable';
import type { RouteTable } from '../../l3/RouteTable';
import type { IntraSwitchPolicy } from '../../l3/SwitchGroupTable';
import type { SdwanSteeringProbe } from '../../sdwan/SdwanTable';
import type { ObjectStore } from '../../model/ObjectStore';
import type { ScheduleStore } from '../../model/ScheduleObject';
import type { ShaperStore } from '../../model/TrafficShaper';
import type { PolicyStore } from '../../model/PolicyStore';
import type { SessionTimeoutProfile } from '../../FirewallProfile';
import type { SessionTtlTable } from '../../session/SessionTtlTable';
import { isDenyAction, type SecurityRule } from '../../model/SecurityRule';
import type { ServiceObject } from '../../model/ServiceObject';
import {
  inspectTls, protocolOfFlow, scanAntivirus, scanApplicationControl,
  EXEMPT, scanDnsFilter, scanFileFilter, scanIps,
  scanWebFilter, scanWebFilterHost,
  type InspectedFlow, type UtmVerdict, type UtmVerdictKind,
} from '../../inspection/ContentInspector';
import type { ProtocolOptions, UtmProfileStore } from '../../inspection/UtmProfiles';
import type { IdentityTable } from '../../identity/IdentityTable';
import type { ZoneTable } from '../../model/ZoneTable';
import type { PolicyEvaluator } from '../../policy/PolicyEvaluator';
import { transportPorts } from '../../policy/probeFields';
import { dosFinding, dosTrafficOfIpv4, type DosTraffic } from '../../dos/DosGate';
import type { DosPolicyStore } from '../../dos/DosPolicyStore';
import type { DosFinding, DosSensor } from '../../dos/DosSensor';
import { icmpErrorFlowKey, flowKeyFromPacket, reverseFlowKey, type FlowKey } from '../../session/FlowKey';
import type { AssembledStream } from '../../inspection/StreamAssembler';
import { datagramOfIpv4 } from '../../session/FlowProgress';
import type { FirewallSession, SessionLookup, SessionTable, SessionTranslation } from '../../session/SessionTable';
import type { PolicyGateways, PolicyProbe } from '../../policy/PolicyProbe';
import type { FlowDirection } from '../../session/TcpStateMachine';
import { segmentPayloadSize } from '../../../../tcp/TcpStack';
import { dceRpcExpectedFlow } from '../../session/DceRpcSessionHelper';
import { ftpDataAnnouncement } from '../../session/FtpSessionHelper';
import { StreamShift } from '../../../../nat/StreamShift';
import { translateDnsAddresses } from '../../inspection/DnsInspection';
import { tftpExpectedTransfer } from '../../session/TftpSessionHelper';
import type { ExpectedFlow, ExpectedFlowTable } from '../../session/ExpectedFlowTable';
import {
  admitConnection, dnsBytes, examineStream, faultFoundByInspection, inspects, needsReturnPermission, settleExchange, type FlowTreatment, type FlowTreatmentReader, type TreatedFlow,
} from '../../session/FlowTreatment';
import type { TunnelArrival } from '../../vpn/IpsecDataPlane';
import {
  TcpStateMachine,
  type ObservedTcpFlags, type TcpTimeouts,
} from '../../session/TcpStateMachine';
import type { FirewallNatEngine } from '../../nat/FirewallNatEngine';
import type { NatPolicyStore } from '../../nat/NatPolicyStore';
import type { PolicyRouteTable, SteeredMark } from '../../l3/PolicyRouteTable';
import type { IngressInterfaceOptionsReader } from '../../l3/IngressInterfaceOptions';
import type { PacketContext, VerdictReason } from '../PacketContext';
import type { PipelineStage } from '../FirewallPipeline';
import type { TcpSegment } from '../../../../tcp/types';

export interface VdomServices {
  name: string;
  zones: ZoneTable;
  routes: RouteTable;
  objects: ObjectStore;
  policy: PolicyStore;
  egressPolicy?: PolicyStore;
  evaluator: PolicyEvaluator;
  sessions: SessionTable;
  natPolicy?: NatPolicyStore;
  nat?: FirewallNatEngine;
  policyRoutes?: PolicyRouteTable;
  sessionTtl?: SessionTtlTable;
  tcpSessionWithoutSyn?: boolean;
  recordsDeniedSessions?: boolean;
  strictSourceCheck?: boolean;
  asymmetricRouting?: { tcp: boolean; icmp: boolean };
  utm?: UtmProfileStore;
  identities?: IdentityTable;
  centralNat?: boolean;
  opmode?: 'nat' | 'transparent';
  dos?: DosPolicyStore;
  dosSensor?: DosSensor;
  expectedFlows?: ExpectedFlowTable;
  schedules?: ScheduleStore;
  shapers?: ShaperStore;
}

export interface HaStandby {
  forwardsTransit(): boolean;
}

export type BridgeDecision =
  | { readonly kind: 'routed' }
  | { readonly kind: 'bridged'; readonly egress: string }
  | { readonly kind: 'flooded' }
  | { readonly kind: 'refused'; readonly reason: VerdictReason; readonly egress?: string };

export interface SdwanSteering {
  steer(
    probe: SdwanSteeringProbe,
    matchesAddress: (names: readonly string[], candidate: string) => boolean,
  ): { iface: string; gateway: string; ruleId: string } | undefined;
}

export interface FirewallServices {
  interfaces: InterfaceTable;
  sdwan?: () => SdwanSteering | undefined;
  ha?: () => HaStandby | undefined;
  now: () => number;
  vdomOf: (iface: string) => VdomServices;
  natOrder?: NatOrder;
  policyKeyedBy?: 'zone' | 'interface';
  hasEgressPolicy?: (iface: string) => boolean;
  routesInterface?: (iface: string) => boolean;
  isManagementOnly?(iface: string): boolean;
  refusesHairpin?(context: PacketContext): boolean;
  gatewaysBetween?(ingress: string, egress: string): PolicyGateways;
  gatewaysOf?(context: PacketContext): PolicyGateways;
  admitsReturn?(context: PacketContext, packet: IPv4Packet): boolean;
  bypassesInterfaceRules?(arrival: TunnelArrival): boolean;
  tunnelFilterRefuses?(context: PacketContext, flow: TreatedFlow): boolean;
  bridgedWith?: (ingress: string, egress: string) => boolean;
  intraSwitchPolicy?: (ingress: string) => IntraSwitchPolicy | undefined;
  bridgeDecision?: (context: PacketContext) => BridgeDecision;
  staysOnBridge?: (context: PacketContext) => boolean;
  portBehind?: (iface: string, nextHop: string) => string;
  defaultTimeoutSec?: number;
  sessionTimeouts?: SessionTimeoutProfile;
  sessionHelperFor?: (protocol: number, port: number) => string | undefined;
  treatmentFor?: FlowTreatmentReader;
  discardTimeoutSec?: number;
  refusesNewSessions?: () => boolean;
  proxyInspectionPosture?: () => 'normal' | 'bypass' | 'block';
  flowInspectionPosture?: () => 'normal' | 'bypass' | 'block';
  assembleStream?: StreamJoiner;
  onInspection?: () => void;
  onUtmVerdict?: (verdict: UtmVerdict, context: PacketContext) => void;
  settleWebVerdict?: (verdict: UtmVerdict, context: PacketContext) => UtmVerdict;
  onFlowBlocked?: (verdict: UtmVerdict, context: PacketContext) => void;
  onBlockedSessionPacket?: (context: PacketContext) => void;
  onOversize?: (blocked: boolean, context: PacketContext) => void;
  isBannedSource?: (address: string) => boolean;
  onDosAnomaly?: (finding: DosFinding, iface: string, traffic: DosTraffic) => void;
  ingressOptions?: IngressInterfaceOptionsReader;
  nat46?: Nat46Gate;
  mssBounds?: () => MssBounds;
}

export interface MssBounds {
  readonly ceiling: number;
  readonly floor: number;
}

export interface Nat46Gate {
  matchesRealAddresses(): boolean;
  destinationOf(ingress: string, zone: string, packet: IPv4Packet, nat44RuleId?: string): Nat46Destination | undefined;
  egressOf(destination: Nat46Destination): string | undefined;
  nafOf(ingress: string): string;
  poolsFor(rule: SecurityRule, probe: PolicyProbe): readonly string[];
  reserve(ingress: string, packet: IPv4Packet, destination: Nat46Destination, pools: readonly string[], simulated: boolean): boolean;
}

function vdom(services: FirewallServices, context: PacketContext): VdomServices {
  return services.vdomOf(context.ingressPort);
}

export type StreamJoiner = (
  key: FlowKey, chunk: string, limitMb: number,
) => AssembledStream;

export interface NatOrder {
  natIsPolicyField?: boolean;
  policySeesPreNatSource?: boolean;
  policySeesPreNatDestination?: boolean;
}

const DEFAULT_TIMEOUT_SEC = 3600;

export function sessionTimeoutFor(
  services: Pick<FirewallServices, 'sessionTimeouts' | 'defaultTimeoutSec'>, ttl: SessionTtlTable | undefined,
  flow: { readonly protocol: number; readonly destPort: number },
  policy?: SecurityRule, service?: ServiceObject,
): number {
  if (service?.sessionTtlSec !== undefined && service.sessionTtlSec > 0) {
    return service.sessionTtlSec;
  }

  const override = policy?.sessionTimeoutOverrideSec;
  if (override !== undefined && override > 0) return override;

  const configured = ttl?.timeoutFor(flow.protocol, flow.destPort);
  if (configured !== undefined) return configured;

  const profile = services.sessionTimeouts;
  if (!profile) return services.defaultTimeoutSec ?? DEFAULT_TIMEOUT_SEC;

  if (protocolUsesSessionTtlDefault(flow.protocol)) {
    return ttl?.getDefault() ?? profile.tcpEstablished;
  }
  if (flow.protocol === IP_PROTO_UDP) return profile.udp;
  if (flow.protocol === IP_PROTO_ICMP || flow.protocol === IP_PROTO_ICMPV6) return profile.icmp;
  return profile.other;
}

function protocolUsesSessionTtlDefault(protocol: number): boolean {
  return protocol === IP_PROTO_TCP || protocol === IP_PROTO_SCTP;
}

const IP_PROTO_SCTP = 132;
const DISCARD_TIMEOUT_SEC = 5;

const tcpMachines = new WeakMap<object, TcpStateMachine>();
const outOfState = new WeakSet<object>();
const routedWithoutInspection = new WeakSet<object>();

function routesIcmpAsymmetrically(services: FirewallServices, context: PacketContext, packet: IPv4Packet): boolean {
  if (packet.protocol !== IP_PROTO_ICMP) return false;
  const icmp = packet.payload as ICMPPacket | null | undefined;
  if (icmp?.type !== 'icmp' || icmp.icmpType === 'echo-request') return false;
  const routing = vdom(services, context).asymmetricRouting;
  return routing?.tcp === true || routing?.icmp === true;
}
const matchedServices = new WeakMap<object, ServiceObject>();

function acceptsSessionWithoutSyn(context: PacketContext): boolean {
  const policy = context.matchedPolicy?.tcpSessionWithoutSyn;
  return policy === 'all' || policy === 'data-only';
}

const pendingTranslations = new WeakMap<object, SessionTranslation>();
const expectedParents = new WeakMap<object, ExpectedFlow>();
const relatedDeliveries = new WeakSet<object>();
const crossingToIpv6 = new WeakMap<object, Nat46Destination>();

function deny(
  context: PacketContext, stage: string, reason: VerdictReason, ruleId?: string,
): FilterVerdict<PacketContext> {
  context.verdict = Object.freeze({ action: 'deny' as const, reason, stage, ruleId });
  context.trace.push({ stage, verdict: 'drop', detail: reason, matchedRuleId: ruleId });
  return Drop(reason);
}

function proceed(context: PacketContext, stage: string, detail?: string): FilterVerdict<PacketContext> {
  context.trace.push({ stage, verdict: 'continue', detail });
  return Continue();
}

function ipv4(context: PacketContext): IPv4Packet | undefined {
  return context.packet.type === 'ipv4' ? context.packet : undefined;
}

function sessionPolicy(
  services: FirewallServices, context: PacketContext, session: { policyId?: string },
): SecurityRule | undefined {
  if (session.policyId === undefined) return undefined;
  return vdom(services, context).policy.ordered().find(rule => rule.id === session.policyId);
}

function originalIpv4(context: PacketContext): IPv4Packet | undefined {
  return context.originalPacket.type === 'ipv4' ? context.originalPacket : undefined;
}

function tcpFlagsOf(packet: IPv4Packet): ObservedTcpFlags | undefined {
  if (packet.protocol !== IP_PROTO_TCP) return undefined;
  const payload = packet.payload as TcpSegment | null | undefined;
  return payload?.type === 'tcp' ? payload.flags : undefined;
}

export function createCoreStages(services: FirewallServices): PipelineStage[] {
  return [
    haStandbyStage(services),
    vdomBindStage(services),
    switchBridgeStage(services),
    ingressZoneStage(services),
    bannedSourceStage(services),
    dosPolicyStage(services),
    srcCheckStage(services),
    sessionLookupStage(services),
    tcpStateCheckStage(services),
    natDestinationStage(services),
    policyRouteStage(services),
    sdwanRuleStage(services),
    macLookupStage(services),
    routeLookupStage(services),
    ttlDecrementStage(services),
    mtuCheckStage(services),
    egressZoneStage(services),
    policyLookupStage(services),
    managementOnlyStage(services),
    egressPolicyStage(services),
    authCheckStage(services),
    utmInspectStage(services),
    natSourceStage(services),
    tcpMssStage(services),
    diffservStage(),
    shaperStage(services),
    vpnFilterStage(services),
    sessionInstallStage(services),
  ];
}

function authCheckStage(services: FirewallServices): PipelineStage {
  return {
    name: 'auth-check',
    apply(context) {
      return checkIdentity(services, context, context.matchedPolicy);
    },
  };
}

function checkIdentity(
  services: FirewallServices, context: PacketContext, rule: SecurityRule | undefined,
): FilterVerdict<PacketContext> {
  const required = requiredIdentities(rule);
  if (!required) return proceed(context, 'auth-check', 'no-auth');

  const identities = vdom(services, context).identities;
  const packet = ipv4(context);
  if (!identities || !packet) return proceed(context, 'auth-check', 'no-identity-table');

  const source = (originalIpv4(context) ?? packet).sourceIP.toString();
  const identity = identities.lookup(source);
  if (!identity) return deny(context, 'auth-check', 'auth-required', rule?.id);

  if (rule?.disclaimer === true && required.users.length === 0 && required.groups.length === 0) {
    identities.touch(source, 'in', packet.totalLength);
    return proceed(context, 'auth-check', 'disclaimer-accepted');
  }

  if (required.users.length > 0 && required.users.includes(identity.user)) {
    context.authenticatedUser = identity.user;
    identities.touch(source, 'in', packet.totalLength);
    return proceed(context, 'auth-check', identity.user);
  }

  if (required.groups.some(group => identity.groups.includes(group))) {
    context.authenticatedUser = identity.user;
    identities.touch(source, 'in', packet.totalLength);
    return proceed(context, 'auth-check', identity.user);
  }

  return deny(context, 'auth-check', 'auth-required', rule?.id);
}

function requiredIdentities(
  rule: SecurityRule | undefined,
): { groups: readonly string[]; users: readonly string[] } | undefined {
  const groups = rule?.authGroups ?? [];
  const users = rule?.authUsers ?? [];
  if (groups.length === 0 && users.length === 0 && rule?.disclaimer !== true) return undefined;
  return { groups, users };
}

function utmInspectStage(services: FirewallServices): PipelineStage {
  return {
    name: 'utm-inspect',
    apply(context) {
      return inspectUtm(services, context, context.matchedPolicy, 'utm-inspect');
    },
  };
}

function inspectUtm(
  services: FirewallServices, context: PacketContext,
  rule: SecurityRule | undefined, stage: string,
): FilterVerdict<PacketContext> {
  if (rule?.utmEnabled !== true) return proceed(context, stage, 'utm-disabled');

  if (rule.inspectionMode === 'proxy') {
    const posture = services.proxyInspectionPosture?.() ?? 'normal';
    if (posture === 'bypass') return proceed(context, stage, 'av-failopen-pass');
    if (posture === 'block') return deny(context, stage, 'av-failopen-off', rule.id);
  } else {
    const posture = services.flowInspectionPosture?.() ?? 'normal';
    if (posture === 'bypass') return proceed(context, stage, 'ips-fail-open');
    if (posture === 'block') return deny(context, stage, 'ips-fail-closed', rule.id);
  }

  const packet = ipv4(context);
  const profiles = vdom(services, context).utm;
  if (!packet || !profiles) return proceed(context, stage, 'no-profiles');

  const options = profiles.getProtocolOptions(rule.protocolOptions);
  const carried = inspectedFlowOf(packet, options, services.assembleStream);
  const flow = carried !== undefined && context.session?.algName === 'ftp' ? { ...carried, protocol: 'ftp' as const } : carried;
  if (!flow) return proceed(context, stage, 'no-payload');
  if (flow.oversize) services.onOversize?.(options.blockOversize, context);
  if (flow.oversize && options.blockOversize) {
    return deny(context, stage, 'oversize-blocked', rule.id);
  }
  services.onInspection?.();

  const ssl = rule.sslSshProfile === undefined
    ? undefined
    : profiles.getSslSsh(rule.sslSshProfile);
  const sni = ssl ? inspectTls(flow, ssl) : undefined;
  if (sni !== undefined) context.inspectedSni = sni;

  const transport = packet.protocol === IP_PROTO_TCP ? 'tcp' : packet.protocol === IP_PROTO_UDP ? 'udp' : undefined;
  const verdict = firstBlocking(flow, rule, profiles, sni, transport, context.sessionDirection !== 's2c',
    candidate => services.settleWebVerdict?.(candidate, context) ?? candidate);
  if (!verdict) return proceed(context, stage, 'clean');

  context.utmVerdict = verdict;
  services.onUtmVerdict?.(verdict, context);
  if (!verdict.blocked) return proceed(context, stage, `monitor:${verdict.detail}`);
  if (context.session !== undefined) context.session.utmBlockedReason = UTM_REASON[verdict.kind];
  if (rule.inspectionMode !== 'proxy' && flow.protocol === 'http') services.onFlowBlocked?.(verdict, context);
  return deny(context, stage, UTM_REASON[verdict.kind], rule.id);
}

const UTM_REASON: Readonly<Record<UtmVerdictKind, VerdictReason>> = Object.freeze({
  clean: 'profile-block',
  virus: 'utm-virus',
  'url-blocked': 'utm-url',
  'category-blocked': 'utm-category',
  'dns-blocked': 'utm-dns',
  'file-type-blocked': 'utm-file-type',
  'application-blocked': 'utm-application',
  'ips-blocked': 'utm-ips',
});

export function firstBlocking(
  flow: InspectedFlow, rule: SecurityRule, profiles: UtmProfileStore,
  sni: string | undefined, transport: 'tcp' | 'udp' | undefined, fromClient: boolean,
  settle: (verdict: UtmVerdict) => UtmVerdict = verdict => verdict,
): UtmVerdict | undefined {
  const scans: Array<UtmVerdict | undefined> = [];

  const antivirus = rule.antivirusProfile === undefined
    ? undefined
    : profiles.getAntivirus(rule.antivirusProfile);
  if (antivirus) scans.push(scanAntivirus(flow, antivirus));

  const web = rule.webFilterProfile === undefined
    ? undefined
    : profiles.getWebFilter(rule.webFilterProfile);
  if (web && flow.protocol === 'http') {
    scans.push(settle(scanWebFilter(flow, web, profiles.urlFiltersOf(web))));
  }
  if (web && flow.protocol === 'https' && sni !== undefined) {
    scans.push(settle(scanWebFilterHost(sni, web, profiles.urlFiltersOf(web))));
  }

  const dns = rule.dnsFilterProfile === undefined
    ? undefined
    : profiles.getDnsFilter(rule.dnsFilterProfile);
  if (dns && flow.protocol === 'dns') {
    scans.push(scanDnsFilter(flow, dns, profiles.domainFiltersOf(dns)));
  }

  const file = rule.fileFilterProfile === undefined
    ? undefined
    : profiles.getFileFilter(rule.fileFilterProfile);
  if (file) scans.push(scanFileFilter(flow, file, fromClient));

  const applications = rule.applicationList === undefined
    ? undefined
    : profiles.getApplicationList(rule.applicationList);
  if (applications) scans.push(scanApplicationControl(flow, applications));

  const ips = rule.ipsSensor === undefined ? undefined : profiles.getIpsSensor(rule.ipsSensor);
  if (ips && transport !== undefined) {
    scans.push(scanIps(flow, { protocol: transport, fromClient }, ips, profiles.ipsCustomSignatures()));
  }

  if (scans.some(verdict => verdict?.exempt === true)) return EXEMPT;
  const findings = scans.filter(verdict => verdict !== undefined && verdict.kind !== 'clean');
  return findings.find(verdict => verdict?.blocked === true) ?? findings[0];
}

export function inspectedFlowOf(
  packet: IPv4Packet, options: ProtocolOptions, assemble?: StreamJoiner,
): InspectedFlow | undefined {
  const payload = packet.payload as
    { type?: string; sourcePort?: number; destinationPort?: number; payload?: unknown } | null;
  if (payload?.type !== 'tcp' && payload?.type !== 'udp') return undefined;

  const text = payloadText(payload.payload);
  if (text === undefined || text.length === 0) return undefined;

  const stream = assemble?.(flowKeyFromPacket(packet), text, options.oversizeLimitMb);
  const sourcePort = payload.sourcePort ?? 0;
  const destinationPort = payload.destinationPort ?? 0;
  return Object.freeze({
    protocol: protocolOfFlow(sourcePort, destinationPort, options),
    sourcePort,
    destinationPort,
    payload: stream?.payload ?? text,
    oversize: stream?.oversize === true,
    bytes: payload.payload instanceof Uint8Array ? payload.payload : undefined,
  });
}

function payloadText(payload: unknown): string | undefined {
  if (typeof payload === 'string') return payload;
  if (payload instanceof Uint8Array) {
    return Array.from(payload).map(byte => String.fromCharCode(byte)).join('');
  }
  if (payload !== null && typeof payload === 'object') return JSON.stringify(payload);
  return undefined;
}

function haStandbyStage(services: FirewallServices): PipelineStage {
  return {
    name: 'ha-standby',
    apply(context) {
      const ha = services.ha?.();
      if (!ha || ha.forwardsTransit()) return proceed(context, 'ha-standby', 'forwarding');
      return deny(context, 'ha-standby', 'ha-subordinate');
    },
  };
}

function vdomBindStage(services: FirewallServices): PipelineStage {
  return {
    name: 'vdom-bind',
    apply(context) {
      context.vdom = vdom(services, context).name;
      return proceed(context, 'vdom-bind', context.vdom);
    },
  };
}

function switchBridgeStage(services: FirewallServices): PipelineStage {
  return {
    name: 'switch-bridge',
    apply(context) {
      const bridged = services.bridgedWith;
      if (!bridged) return proceed(context, 'switch-bridge', 'no-switch-interface');

      const egress = services.interfaces.names()
        .find(iface => iface !== context.ingressPort && bridged(context.ingressPort, iface));
      if (egress === undefined) return proceed(context, 'switch-bridge', 'not-bridged');

      context.egressPort = egress;
      context.bridged = true;
      if (services.intraSwitchPolicy?.(context.ingressPort) === 'explicit') {
        return proceed(context, 'switch-bridge', 'explicit-policy');
      }
      context.trace.push({ stage: 'switch-bridge', verdict: 'bridged', detail: egress });
      context.verdict = Object.freeze({
        action: 'accept' as const, reason: 'policy-deny' as VerdictReason,
        stage: 'switch-bridge',
      });
      return { kind: 'accept', payload: context };
    },
  };
}

function macLookupStage(services: FirewallServices): PipelineStage {
  return {
    name: 'mac-lookup',
    apply(context) {
      if (context.groupAddressed) return proceed(context, 'mac-lookup', 'group');
      const decision = services.bridgeDecision?.(context) ?? { kind: 'routed' };
      if (decision.kind === 'routed') return proceed(context, 'mac-lookup', 'not-transparent');
      if (decision.kind === 'flooded') return proceed(context, 'mac-lookup', 'flood');

      context.egressPort = decision.egress;
      if (decision.kind === 'refused') return deny(context, 'mac-lookup', decision.reason);
      context.bridged = true;
      return proceed(context, 'mac-lookup', decision.egress);
    },
  };
}

function zoneNameFor(services: FirewallServices, iface: string): string | undefined {
  const zone = services.vdomOf(iface).zones.zoneOf(iface);
  if (zone !== undefined) return zone;
  return services.policyKeyedBy === 'interface' && services.routesInterface?.(iface) !== false ? iface : undefined;
}

function ingressZoneStage(services: FirewallServices): PipelineStage {
  return {
    name: 'ingress-zone',
    apply(context) {
      const zone = zoneNameFor(services, context.ingressPort);
      if (zone === undefined) return deny(context, 'ingress-zone', 'zone-mismatch');

      context.ingressZone = zone;
      return proceed(context, 'ingress-zone', zone);
    },
  };
}

function bannedSourceStage(services: FirewallServices): PipelineStage {
  return {
    name: 'banned-source',
    apply(context) {
      const source = ipv4(context)?.sourceIP.toString();
      if (source === undefined || services.isBannedSource?.(source) !== true) return proceed(context, 'banned-source', 'not-banned');
      return deny(context, 'banned-source', 'banned-source');
    },
  };
}

function dosPolicyStage(services: FirewallServices): PipelineStage {
  return {
    name: 'dos-policy',
    apply(context) {
      const packet = ipv4(context);
      if (!packet) return proceed(context, 'dos-policy', 'not-ipv4');

      const scope = vdom(services, context);
      if (!scope.dos || !scope.dosSensor) {
        return proceed(context, 'dos-policy', 'no-sensor');
      }
      const traffic = dosTrafficOfIpv4(packet);
      const finding = dosFinding({
        policies: scope.dos,
        evaluator: scope.evaluator,
        sensor: scope.dosSensor,
        zoneOf: (iface) => zoneNameFor(services, iface) ?? '',
      }, context.ingressPort, traffic);
      if (!finding) return proceed(context, 'dos-policy', 'no-anomaly');

      services.onDosAnomaly?.(finding, context.ingressPort, traffic);
      if (finding.action === 'pass') {
        return proceed(context, 'dos-policy', `${finding.anomaly}:pass`);
      }
      return deny(context, 'dos-policy', 'dos-anomaly', finding.anomaly);
    },
  };
}

function srcCheckStage(services: FirewallServices): PipelineStage {
  return {
    name: 'src-check',
    apply(context) {
      const packet = ipv4(context);
      if (!packet) return proceed(context, 'src-check', 'not-ipv4');
      if (services.ingressOptions?.(context.ingressPort).srcCheck !== true) {
        return proceed(context, 'src-check', 'disabled');
      }

      const scope = vdom(services, context);
      const source = packet.sourceIP.toString();
      const vrf = services.interfaces.vrfOf(context.ingressPort);
      const legitimate = scope.strictSourceCheck === true
        ? scope.routes.resolveNextHop(source, vrf)?.iface === services.interfaces.addressHolderOf(context.ingressPort)
        : scope.routes.reaches(source, context.ingressPort, vrf);
      if (!legitimate) return deny(context, 'src-check', 'reverse-path-failed');
      return proceed(context, 'src-check', context.ingressPort);
    },
  };
}

function translateForSession(
  services: FirewallServices, context: PacketContext,
  session: FirewallSession, direction: FlowDirection,
): void {
  const packet = ipv4(context);
  const nat = vdom(services, context).nat;
  if (!packet || !session.translation || !nat) return;
  context.packet = nat.reapply(packet, session.translation, direction);
}

function observeSessionHelpers(
  services: FirewallServices, context: PacketContext,
  session: FirewallSession, direction: FlowDirection, packet: IPv4Packet,
): string | undefined {
  if (direction === 'c2s' && inspects(session, 'tftp')) {
    const transfer = tftpExpectedTransfer(session);
    if (transfer) vdom(services, context).expectedFlows?.expect(transfer);
    return undefined;
  }
  if (packet.protocol !== IP_PROTO_TCP) return undefined;
  const tcp = packet.payload as TcpSegment | null | undefined;
  if (tcp?.type !== 'tcp') return undefined;
  const helper = session.treatment === undefined
    ? services.sessionHelperFor?.(session.c2s.protocol, session.c2s.destPort) : inspects(session, 'ftp') ? 'ftp' : undefined;
  const flows = vdom(services, context).expectedFlows;
  if (helper === 'dcerpc' && tcp.payload instanceof Uint8Array) {
    const endpoint = dceRpcExpectedFlow(session, direction, tcp.payload);
    if (endpoint) flows?.expect(endpoint);
    return undefined;
  }
  if (helper !== 'ftp' || typeof tcp.payload !== 'string') return undefined;
  const announced = ftpDataAnnouncement(session, direction, tcp.payload,
    ({ protocol, sourceIP, destIP, destPort }) => flows?.peek(protocol, sourceIP, destIP, destPort) !== undefined);
  if (announced) flows?.expect(announced.flow);
  return announced?.rewritten;
}

function carryRewrittenPayload(
  context: PacketContext, session: FirewallSession, direction: FlowDirection, rewritten: unknown,
): void {
  const packet = ipv4(context);
  if (!packet) return;
  if (packet.protocol === IP_PROTO_TCP) {
    const segment = packet.payload as TcpSegment;
    const chooses = segment.flags.syn ? session.treatment?.initialSequence : undefined;
    if (rewritten === undefined && session.streamShift === undefined && chooses === undefined) return;
    const before = segmentPayloadSize(segment);
    const carried = rewritten === undefined ? segment : { ...segment, payload: rewritten };
    const growth = segmentPayloadSize(carried) - before;
    session.streamShift ??= new StreamShift();
    if (chooses !== undefined) session.streamShift.renumbered(direction, segment.sequence, () => chooses(packet, segment));
    const shifted = session.streamShift.carry(carried, direction);
    if (rewritten !== undefined) session.streamShift.resized(direction, segment.sequence, before, before + growth);
    if (rewritten !== undefined) context.packet = replaceL4Payload(packet, shifted, growth);
    else if (shifted !== segment) context.packet = { ...packet, payload: shifted };
  }
}

function translateDnsReply(services: FirewallServices, context: PacketContext, session: FirewallSession, direction: FlowDirection): void {
  const packet = ipv4(context);
  const message = direction === 's2c' && session.treatment?.dns?.rewritesNat === true && packet ? dnsBytes(packet) : undefined;
  if (!packet || message === undefined) return;
  const nat = vdom(services, context).nat;
  const rewritten = translateDnsAddresses(message, (address) => nat?.dnsAnswer(address, session.ingressZone));
  if (rewritten === undefined) return;
  const growth = rewritten.length - message.length;
  const udp = packet.payload as UDPPacket;
  context.packet = replaceL4Payload(packet, { ...udp, payload: rewritten, length: udp.length + growth }, growth);
}

function takeExpectedFlow(
  services: FirewallServices, context: PacketContext, packet: IPv4Packet,
): { rule: SecurityRule; expected: ExpectedFlow } | undefined {
  if (!context.isFirstPacket || (packet.protocol !== IP_PROTO_TCP && packet.protocol !== IP_PROTO_UDP)) return undefined;
  const key = expectationKey(originalIpv4(context) ?? packet);
  const flows = vdom(services, context).expectedFlows;
  const expected = context.simulated ? flows?.peek(...key) : flows?.take(...key);
  const parent = expected && vdom(services, context).sessions.byId(expected.parentSessionId);
  if (!expected || parent === undefined) return undefined;
  const rule = sessionPolicy(services, context, parent) ?? vdom(services, context).evaluator.implicitRule();
  return { rule, expected };
}

function expectationKey(packet: IPv4Packet): [number, string, string, number] {
  return [packet.protocol, packet.sourceIP.toString(), packet.destinationIP.toString(), getPacketDstPort(packet)];
}

function returnRefusal(
  services: FirewallServices, context: PacketContext, session: FirewallSession, packet: IPv4Packet,
): FilterVerdict<PacketContext> | undefined {
  const domain = vdom(services, context);
  const gateways = services.gatewaysBetween?.(session.egressInterface, session.ingressInterface);
  const probe: PolicyProbe = {
    ingressZone: session.egressZone, egressZone: session.ingressZone,
    ingressInterface: session.egressInterface, egressInterface: session.ingressInterface,
    sourceIP: session.c2s.destIP, destIP: session.c2s.sourceIP,
    protocol: packet.protocol, tos: packet.tos, ...transportPorts(packet),
    ...gateways,
  };
  const arriving = domain.evaluator.evaluate(domain.policy.ordered(), probe, packet.totalLength);
  const leaving = domain.egressPolicy !== undefined && leavesUnderPolicy(services, session.ingressInterface, gateways)
    ? domain.evaluator.evaluateExplicit(domain.egressPolicy.ordered(), probe, packet.totalLength) : arriving;
  const refused = [arriving, leaving].find((decision) => decision === null || isDenyAction(decision.action));
  if (refused === undefined) return undefined;
  const implicit = refused === null || refused.implicit;
  if (refused !== null) context.matchedPolicy = refused.rule;
  return deny(context, 'session-lookup', implicit ? 'implicit-deny' : 'policy-deny', implicit ? undefined : refused.rule.id);
}

function leavesUnderPolicy(services: FirewallServices, egress: string, gateways: PolicyGateways | undefined): boolean {
  return [egress, gateways?.egressGateway?.iface]
    .some((iface) => iface !== undefined && services.hasEgressPolicy?.(iface) === true);
}

function bypassesRules(services: FirewallServices, context: PacketContext): boolean {
  return context.arrival !== undefined && services.bypassesInterfaceRules?.(context.arrival) === true;
}

function treatedFlowOf(context: PacketContext, services: FirewallServices, packet: IPv4Packet) {
  const source = policySource(context, packet, services);
  const destination = policyDestination(context, packet, services);
  return {
    ingressInterface: context.ingressPort, egressInterface: context.egressPort ?? '',
    protocol: packet.protocol, tos: packet.tos,
    sourceIP: source.sourceIP.toString(), destIP: destination.destinationIP.toString(),
    sourcePort: getPacketSrcPort(source), destPort: getPacketDstPort(destination),
    ...(packet.protocol === IP_PROTO_ICMP ? transportPorts(packet) : {}),
  };
}

function intermediateHopAddress(
  services: FirewallServices, context: PacketContext, session: FirewallSession, packet: IPv4Packet,
): string | undefined {
  if (session.treatment === undefined) return context.egressPort === undefined ? undefined : services.interfaces.get(context.egressPort)?.ip;
  if (!inspects(session, 'icmp error')) return undefined;
  return vdom(services, context).nat?.translateOutbound(packet, { ...natContextOf(context), simulated: true }).packet.sourceIP.toString();
}

function quotingOriginalNumbers(error: IPv4Packet, { session, direction }: SessionLookup): IPv4Packet {
  const icmp = error.payload as ICMPPacket;
  const quoted = icmp.originalPacket;
  const segment = quoted?.payload as TcpSegment | undefined;
  if (session.streamShift === undefined || quoted === undefined || segment?.type !== 'tcp') return error;
  const payload = session.streamShift.restored(segment, direction === 'c2s' ? 's2c' : 'c2s');
  return { ...error, payload: { ...icmp, originalPacket: { ...quoted, payload } } };
}

function relatedIcmpError(
  services: FirewallServices, context: PacketContext, packet: IPv4Packet,
): FilterVerdict<PacketContext> | undefined {
  const key = icmpErrorFlowKey(packet);
  if (!key) return undefined;
  const found = vdom(services, context).sessions.lookup(key);
  if (!found || found.session.state === 'discard') return undefined;

  context.session = found.session;
  context.sessionDirection = found.direction;
  context.isFirstPacket = false;
  context.egressPort = found.direction === 'c2s' ? found.session.egressInterface : found.session.ingressInterface;
  context.egressZone = found.direction === 'c2s' ? found.session.egressZone : found.session.ingressZone;

  const nat = vdom(services, context).nat;
  if (found.session.translation && nat) {
    const embeddedDirection = found.direction === 'c2s' ? 's2c' : 'c2s';
    const hop = intermediateHopAddress(services, context, found.session, packet);
    context.packet = nat.reapplyToIcmpError(packet, found.session.translation, embeddedDirection, hop);
  }
  context.packet = quotingOriginalNumbers(context.packet as IPv4Packet, found);
  const expired = transitTtl(services, context, 'session-lookup');
  if (expired) return expired;

  context.trace.push({ stage: 'session-lookup', verdict: 'related' });
  context.verdict = Object.freeze({
    action: 'accept' as const, reason: 'policy-deny' as VerdictReason, stage: 'session-lookup',
  });
  return { kind: 'accept', payload: context };
}

function sessionLookupStage(services: FirewallServices): PipelineStage {
  return {
    name: 'session-lookup',
    apply(context) {
      const packet = ipv4(context);
      if (!packet) return proceed(context, 'session-lookup', 'not-ipv4');
      if (context.groupAddressed) return proceed(context, 'session-lookup', 'group');

      const related = relatedIcmpError(services, context, packet);
      if (related) return related;

      const found = vdom(services, context).sessions.lookup(flowKeyFromPacket(packet));
      if (!found) return proceed(context, 'session-lookup', 'miss');

      context.session = found.session;
      context.sessionDirection = found.direction;
      context.isFirstPacket = false;
      context.egressPort = found.direction === 'c2s'
        ? found.session.egressInterface
        : found.session.ingressInterface;
      context.policyRouteGateway = found.direction === 'c2s' ? found.session.steeredGateway : undefined;
      context.egressZone = found.direction === 'c2s'
        ? found.session.egressZone
        : found.session.ingressZone;

      if (found.session.state === 'discard') {
        const ruling = sessionPolicy(services, context, found.session) ?? vdom(services, context).evaluator.implicitRule();
        context.matchedPolicy = ruling;
        return deny(context, 'session-lookup', ruling.implicit === true ? 'implicit-deny' : 'policy-deny',
          ruling.implicit === true ? undefined : ruling.id);
      }

      if (context.simulated) {
        translateForSession(services, context, found.session, found.direction);
        context.trace.push({ stage: 'session-lookup', verdict: 'fastpath', detail: String(found.session.id) });
        context.verdict = Object.freeze({ action: 'accept' as const, reason: 'policy-deny' as VerdictReason, stage: 'session-lookup' });
        return { kind: 'accept', payload: context };
      }

      if (needsReturnPermission(found.session, found.direction) && !bypassesRules(services, context)) {
        const refused = returnRefusal(services, context, found.session, packet);
        if (refused) return refused;
      }
      context.inspectionFault = faultFoundByInspection(found.session, found.direction, packet);
      if (context.inspectionFault !== undefined) return deny(context, 'session-lookup', 'inspection-failed');

      const flags = tcpFlagsOf(packet);
      const machine = found.session.tcpMachine;
      if (flags && machine) {
        const verdict = machine.onPacket(flags, found.direction);
        if (!verdict.accepted) {
          return deny(context, 'session-lookup', verdict.reason as VerdictReason);
        }
        found.session.tcpState = machine.state;
        if (machine.released) {
          translateForSession(services, context, found.session, found.direction);
          carryRewrittenPayload(context, found.session, found.direction, undefined);
          const expiredOnClose = transitTtl(services, context, 'session-lookup');
          if (expiredOnClose) return expiredOnClose;
          found.session.progress.observe(found.direction, datagramOfIpv4(packet), found.session.streamShift);
          vdom(services, context).sessions.close(found.session, flags.rst ? 'tcp-rst' : 'tcp-fin');
          context.trace.push({ stage: 'session-lookup', verdict: 'closed' });
          context.verdict = Object.freeze({
            action: 'accept' as const, reason: 'policy-deny' as VerdictReason, stage: 'session-lookup',
          });
          return { kind: 'accept', payload: context };
        }
        vdom(services, context).sessions.setTimeout(found.session, machine.timeoutSec);
      }

      const ruling = examineStream(found.session, found.direction, packet);
      if (ruling !== undefined && ruling.kind !== 'pass') {
        if (ruling.kind === 'close') vdom(services, context).sessions.close(found.session, ruling.resets ? 'appliance-reset' : 'policy-change');
        return deny(context, 'session-lookup', 'inspection-failed');
      }
      const replaced = ruling?.kind === 'pass' && ruling.rewritten ? ruling.payload : undefined;
      const examined = replaced === undefined ? packet : { ...packet, payload: { ...packet.payload as TcpSegment, payload: replaced } };

      vdom(services, context).sessions.recordTraffic(found.session, found.direction, packet.totalLength);
      trackProgress(vdom(services, context).sessions, found.session, found.direction, packet);

      if (found.session.utmBlockedReason !== undefined) {
        services.onBlockedSessionPacket?.(context);
        return deny(context, 'session-lookup', found.session.utmBlockedReason, found.session.policyId);
      }
      const carried = sessionPolicy(services, context, found.session);
      if (carried !== undefined) context.matchedPolicy = carried;
      if (carried?.utmEnabled === true) {
        const inspected = inspectUtm(services, context, carried, 'utm-inspect');
        if (inspected.kind === 'drop') return inspected;
      }

      const rewritten = observeSessionHelpers(services, context, found.session, found.direction, examined) ?? replaced;
      translateForSession(services, context, found.session, found.direction);
      carryRewrittenPayload(context, found.session, found.direction, rewritten);
      translateDnsReply(services, context, found.session, found.direction);

      const expired = transitTtl(services, context, 'session-lookup');
      if (expired) return expired;

      clampMss(context, carried, services.mssBounds?.());
      rewriteDiffserv(context, carried, found.direction, found.session.originalTos);
      if (found.direction === 'c2s') markSteered(context, found.session.steeredMark);
      if (!context.simulated && found.session.treatment?.admits?.(found.direction, packet.totalLength) === false) return deny(context, 'session-lookup', 'rate-exceeded', found.session.policyId);
      const shaped = shapeTraffic(services, context, withShapingPolicy(services, context, carried, sessionProbe(found.session)), found.direction);
      if (shaped) return shaped;
      const perIp = shapePerIp(services, context, carried, found.direction, found.session.c2s.sourceIP, false);
      if (perIp) return perIp;
      settleExchange(vdom(services, context).sessions, found.session, found.direction, packet);
      context.trace.push({ stage: 'session-lookup', verdict: 'fastpath' });
      context.verdict = Object.freeze({
        action: 'accept' as const, reason: 'policy-deny' as VerdictReason, stage: 'session-lookup',
      });
      return { kind: 'accept', payload: context };
    },
  };
}

export function tcpTimeoutsFor(
  profile: FirewallServices['sessionTimeouts'], ttl: SessionTtlTable | undefined,
): TcpTimeouts | undefined {
  if (!profile) return undefined;

  return {
    established: ttl?.getDefault() ?? profile.tcpEstablished,
    handshake: profile.tcpHandshake,
    timeWait: profile.tcpTimeWait,
    closing: profile.tcpHalfClose,
    reset: profile.tcpReset,
    resetLingers: profile.tcpResetLingers,
  };
}

function tcpStateCheckStage(services: FirewallServices): PipelineStage {
  return {
    name: 'tcp-state-check',
    apply(context) {
      const packet = ipv4(context);
      if (packet && routesIcmpAsymmetrically(services, context, packet)) {
        routedWithoutInspection.add(context);
        return proceed(context, 'tcp-state-check', 'asymroute');
      }
      const flags = packet ? tcpFlagsOf(packet) : undefined;
      if (!packet || !flags) return proceed(context, 'tcp-state-check', 'not-tcp');

      if (services.treatmentFor?.(treatedFlowOf(context, services, packet)).ignoresTcpState === true) {
        return proceed(context, 'tcp-state-check', 'bypass');
      }

      const machine = new TcpStateMachine({
        timeouts: tcpTimeoutsFor(services.sessionTimeouts, vdom(services, context).sessionTtl),
        synCheck: vdom(services, context).tcpSessionWithoutSyn !== true,
      });
      const verdict = machine.onFirstPacket(flags);
      if (verdict.reason === 'no-session-non-syn'
        && vdom(services, context).asymmetricRouting?.tcp === true) {
        routedWithoutInspection.add(context);
        return proceed(context, 'tcp-state-check', 'asymroute');
      }
      if (!verdict.accepted) {
        return deny(context, 'tcp-state-check', verdict.reason as VerdictReason);
      }

      tcpMachines.set(context, machine);
      if (!flags.syn || flags.ack) outOfState.add(context);
      return proceed(context, 'tcp-state-check', machine.state);
    },
  };
}

function applyPolicyNat(
  services: FirewallServices, context: PacketContext, packet: IPv4Packet,
): FilterVerdict<PacketContext> {
  if (context.matchedPolicy?.natEnabled !== true) {
    return proceed(context, 'nat-source', 'policy-no-nat');
  }

  const pool = context.matchedPolicy.natPool;
  if (pool !== undefined && vdom(services, context).nat) {
    const outcome = vdom(services, context).nat.allocateFromPool(packet, {
      pool,
      fixedPort: context.matchedPolicy.fixedPort === true,
      simulated: context.simulated,
    });
    if (outcome.failure === 'nat-port-exhausted') {
      return deny(context, 'nat-source', 'nat-port-exhausted', context.matchedPolicy.id);
    }
    if (outcome.failure) {
      return deny(context, 'nat-source', 'nat-no-rule', context.matchedPolicy.id);
    }

    context.packet = outcome.packet;
    pendingTranslations.set(context,
      mergeTranslations(pendingTranslations.get(context), outcome.translation!));
    return proceed(context, 'nat-source', `${context.matchedPolicy.id}:${pool}`);
  }

  const egress = context.egressPort;
  const address = egress === undefined ? undefined : services.interfaces.get(egress)?.ip;
  if (address === undefined) return proceed(context, 'nat-source', 'no-egress-address');

  const originalPort = getPacketSrcPort(packet);
  context.packet = rewriteSrcIP(packet, address, originalPort);
  pendingTranslations.set(context, mergeTranslations(pendingTranslations.get(context), {
    natRuleId: context.matchedPolicy.id,
    originalSource: packet.sourceIP.toString(),
    originalSourcePort: originalPort,
    translatedSource: address,
    translatedSourcePort: originalPort,
    originalDest: packet.destinationIP.toString(),
    originalDestPort: getPacketDstPort(packet),
    translatedDest: packet.destinationIP.toString(),
    translatedDestPort: getPacketDstPort(packet),
  }));
  return proceed(context, 'nat-source', context.matchedPolicy.id);
}

function natContextOf(context: PacketContext) {
  return {
    ingressZone: context.ingressZone ?? '',
    egressZone: context.egressZone ?? '',
    ingressInterface: context.ingressPort,
    egressInterface: context.egressPort ?? '',
    simulated: context.simulated,
    arrived: originalIpv4(context) ?? undefined,
    destinationRuleId: context.destinationNatRuleId,
  };
}

function natDestinationStage(services: FirewallServices): PipelineStage {
  return {
    name: 'nat-destination',
    apply(context) {
      const packet = ipv4(context);
      if (routedWithoutInspection.has(context)) return proceed(context, 'nat-destination', 'asymroute');
      if (!packet || context.groupAddressed || !vdom(services, context).nat) return proceed(context, 'nat-destination', 'no-nat');

      const expected = context.isFirstPacket ? vdom(services, context).expectedFlows?.peek(...expectationKey(packet)) : undefined;
      const awaited = expected?.deliverTo;
      if (awaited !== undefined) {
        const endpoints = {
          originalSource: packet.sourceIP.toString(), originalSourcePort: getPacketSrcPort(packet),
          translatedSource: expected?.seenAs ?? packet.sourceIP.toString(), translatedSourcePort: getPacketSrcPort(packet),
          originalDest: packet.destinationIP.toString(), originalDestPort: getPacketDstPort(packet),
          translatedDest: awaited.address, translatedDestPort: awaited.port,
        };
        context.packet = rewriteDestIP(packet, awaited.address, awaited.port);
        context.destinationTranslated = true;
        relatedDeliveries.add(context);
        pendingTranslations.set(context, { natRuleId: '', ...endpoints });
        return proceed(context, 'nat-destination', 'related');
      }

      const outcome = vdom(services, context).nat.translateInbound(packet, natContextOf(context));
      const nat44RuleId = outcome.translation === undefined ? undefined : outcome.matchedRuleId;
      const crossing = services.nat46?.destinationOf(context.ingressPort, context.ingressZone ?? '', outcome.packet, nat44RuleId);
      if (crossing !== undefined) {
        crossingToIpv6.set(context, crossing);
        context.translatedToIpv6 = crossing;
      }
      if (!outcome.translation && crossing === undefined) return proceed(context, 'nat-destination', 'no-match');

      context.packet = outcome.packet;
      context.destinationTranslated = true;
      context.natEgressPort = outcome.egressInterface;
      context.destinationNatRuleId = crossing?.ruleId ?? outcome.matchedRuleId;
      if (outcome.translation) pendingTranslations.set(context, outcome.translation);
      return proceed(context, 'nat-destination', context.destinationNatRuleId);
    },
  };
}

function crossToIpv6(
  services: FirewallServices, context: PacketContext, packet: IPv4Packet, crossing: Nat46Destination,
): FilterVerdict<PacketContext> {
  const rule = context.matchedPolicy;
  const pools = rule === undefined ? [] : services.nat46?.poolsFor(rule, policyProbe(services, context, packet)) ?? [];
  if (pools.length === 0) return deny(context, 'nat-source', 'nat-no-rule', rule?.id);
  if (services.nat46?.reserve(context.ingressPort, packet, crossing, pools, context.simulated) !== true) {
    return deny(context, 'nat-source', 'nat-port-exhausted', rule?.id);
  }
  context.egressPort = services.nat46.nafOf(context.ingressPort);
  return proceed(context, 'nat-source', pools.join(','));
}

function natSourceStage(services: FirewallServices): PipelineStage {
  return {
    name: 'nat-source',
    apply(context) {
      if (context.groupAddressed) return proceed(context, 'nat-source', 'group');
      const packet = ipv4(context);
      if (!packet || !vdom(services, context).nat) return proceed(context, 'nat-source', 'no-nat');
      if (relatedDeliveries.has(context)) {
        const seenAs = pendingTranslations.get(context)?.translatedSource ?? packet.sourceIP.toString();
        if (seenAs !== packet.sourceIP.toString()) context.packet = rewriteSrcIP(packet, seenAs);
        return proceed(context, 'nat-source', 'related');
      }
      const crossing = crossingToIpv6.get(context);
      if (crossing !== undefined) return crossToIpv6(services, context, packet, crossing);

      if (services.natOrder?.natIsPolicyField && vdom(services, context).centralNat !== true) {
        return applyPolicyNat(services, context, packet);
      }

      const outcome = vdom(services, context).nat.translateOutbound(packet, natContextOf(context));
      if (outcome.failure === 'nat-port-exhausted' || outcome.failure === 'nat-reverse-path') {
        return deny(context, 'nat-source', outcome.failure);
      }
      if (!outcome.translation) return proceed(context, 'nat-source', 'no-match');

      context.packet = outcome.packet;
      pendingTranslations.set(context, mergeTranslations(pendingTranslations.get(context), outcome.translation));
      return proceed(context, 'nat-source', outcome.matchedRuleId);
    },
  };
}

function mergeTranslations(
  existing: SessionTranslation | undefined, added: SessionTranslation,
): SessionTranslation {
  if (!existing) return added;
  return Object.freeze({
    natRuleId: existing.natRuleId,
    slotKey: added.slotKey ?? existing.slotKey,
    pool: added.pool ?? existing.pool,
    originalSource: added.originalSource,
    originalSourcePort: added.originalSourcePort,
    translatedSource: added.translatedSource,
    translatedSourcePort: added.translatedSourcePort,
    originalDest: existing.originalDest,
    originalDestPort: existing.originalDestPort,
    translatedDest: existing.translatedDest,
    translatedDestPort: existing.translatedDestPort,
  });
}

function policyRouteStage(services: FirewallServices): PipelineStage {
  return {
    name: 'policy-route',
    apply(context) {
      const packet = ipv4(context);
      const table = vdom(services, context).policyRoutes;
      if (context.bridged) return proceed(context, 'policy-route', 'bridged');
      if (!packet || !table || table.size() === 0 || crossingToIpv6.has(context)) {
        return proceed(context, 'policy-route', 'no-policy-route');
      }

      const ports = transportPorts(packet);
      const decision = table.evaluate({
        ingressInterface: context.ingressPort,
        sourceIP: packet.sourceIP.toString(),
        destinationIP: packet.destinationIP.toString(),
        protocol: packet.protocol,
        sourcePort: ports.sourcePort ?? 0,
        destinationPort: ports.destPort ?? 0,
        tos: packet.tos,
        icmpType: ports.icmpType,
        icmpCode: ports.icmpCode,
      });
      if (!decision) return proceed(context, 'policy-route', 'no-match');
      if (decision.action === 'discard') return deny(context, 'policy-route', 'no-route', decision.route.id);
      context.steeredMark = decision.mark;
      markSteered(context, decision.mark);

      context.policyRouteId = decision.route.id;
      if (decision.action === 'deny') {
        return proceed(context, 'policy-route', `${decision.route.id}:routing-table`);
      }
      if (decision.outputDevice === undefined) {
        return proceed(context, 'policy-route', `${decision.route.id}:no-device`);
      }
      if (!services.interfaces.isUp(decision.outputDevice)) {
        return deny(context, 'policy-route', 'interface-down', decision.route.id);
      }

      context.egressPort = decision.outputDevice;
      context.policyRouteGateway = decision.gateway;
      return proceed(context, 'policy-route', decision.route.id);
    },
  };
}

function sdwanRuleStage(services: FirewallServices): PipelineStage {
  return {
    name: 'sdwan',
    apply(context) {
      const packet = ipv4(context);
      const steering = services.sdwan?.();
      if (!packet || !steering || context.egressPort !== undefined || crossingToIpv6.has(context)) {
        return proceed(context, 'sdwan', 'no-sdwan-rule');
      }

      const objects = vdom(services, context).objects;
      const chosen = steering.steer({
        sourceIP: packet.sourceIP.toString(),
        destinationIP: packet.destinationIP.toString(),
        ingressPort: context.ingressPort,
      }, (names, candidate) => objects.matchesAnyAddress(names, candidate));
      if (!chosen) return proceed(context, 'sdwan', 'no-match');
      if (!services.interfaces.isUp(chosen.iface)) {
        return proceed(context, 'sdwan', `${chosen.ruleId}:interface-down`);
      }

      context.egressPort = chosen.iface;
      context.policyRouteId = `sdwan-${chosen.ruleId}`;
      context.policyRouteGateway = chosen.gateway;
      return proceed(context, 'sdwan', chosen.ruleId);
    },
  };
}

function routeLookupStage(services: FirewallServices): PipelineStage {
  return {
    name: 'route-lookup',
    apply(context) {
      const packet = ipv4(context);
      if (!packet) return proceed(context, 'route-lookup', 'not-ipv4');
      if (context.bridged) return proceed(context, 'route-lookup', 'bridged');
      if (context.egressPort !== undefined && context.policyRouteId !== undefined) {
        return proceed(context, 'route-lookup', 'policy-routed');
      }
      const crossing = crossingToIpv6.get(context);
      if (crossing !== undefined) {
        context.egressPort = services.nat46?.egressOf(crossing);
        return context.egressPort === undefined
          ? deny(context, 'route-lookup', 'no-route') : proceed(context, 'route-lookup', context.egressPort);
      }

      if (context.natEgressPort !== undefined) {
        context.egressPort = context.natEgressPort;
        return proceed(context, 'route-lookup', 'nat');
      }

      const resolved = vdom(services, context).routes.resolveNextHop(
        packet.destinationIP.toString(), services.interfaces.vrfOf(context.ingressPort));
      if (!resolved) return deny(context, 'route-lookup', 'no-route');
      if (resolved.route.blackhole) return deny(context, 'route-lookup', 'blackhole-route');

      context.egressPort = services.portBehind?.(resolved.iface, resolved.nextHop) ?? resolved.iface;
      return proceed(context, 'route-lookup', context.egressPort);
    },
  };
}

function transitTtl(
  services: FirewallServices, context: PacketContext, stage: string,
): FilterVerdict<PacketContext> | null {
  const packet = ipv4(context);
  if (!packet) return null;
  if (context.egressPort === undefined) return null;
  if (services.staysOnBridge?.(context) === true) return null;
  const treatment = context.session?.treatment ?? services.treatmentFor?.(treatedFlowOf(context, services, packet));
  if (treatment?.decrementsTtl === false) return null;
  const decision = decrementForForwarding(packet);
  if (decision.kind === 'expired') return deny(context, stage, 'ttl-expired');

  context.packet = decision.packet;
  return null;
}

function ttlDecrementStage(services: FirewallServices): PipelineStage {
  return {
    name: 'ttl-decrement',
    apply(context) {
      const expired = transitTtl(services, context, 'ttl-decrement');
      if (expired) return expired;
      const packet = ipv4(context);
      return proceed(context, 'ttl-decrement', packet ? String(packet.ttl) : 'not-ipv4');
    },
  };
}

function mtuCheckStage(services: FirewallServices): PipelineStage {
  return {
    name: 'mtu-check',
    apply(context) {
      const packet = ipv4(context);
      if (!packet) return proceed(context, 'mtu-check', 'not-ipv4');
      if (crossingToIpv6.has(context)) return proceed(context, 'mtu-check', 'ipv6-path');
      if (context.egressPort === undefined) return proceed(context, 'mtu-check', 'no-egress');

      const mtu = services.interfaces.get(context.egressPort)?.mtu;
      if (mtu === undefined || packet.totalLength <= mtu) {
        return proceed(context, 'mtu-check', String(mtu ?? 'unknown'));
      }
      if ((packet.flags & IPV4_FLAG_DF) === 0) {
        return proceed(context, 'mtu-check', `fragment-${mtu}`);
      }
      context.egressMtu = mtu;
      return deny(context, 'mtu-check', 'mtu-exceeded-df');
    },
  };
}

function egressZoneStage(services: FirewallServices): PipelineStage {
  return {
    name: 'egress-zone',
    apply(context) {
      if (context.egressPort === undefined) return proceed(context, 'egress-zone', 'no-egress');

      const zone = zoneNameFor(services, context.egressPort);
      if (zone === undefined) return deny(context, 'egress-zone', 'zone-mismatch');

      context.egressZone = zone;
      return proceed(context, 'egress-zone', zone);
    },
  };
}

function policyLookupStage(services: FirewallServices): PipelineStage {
  return {
    name: 'policy-lookup',
    apply(context) {
      const packet = ipv4(context);
      if (!packet) return proceed(context, 'policy-lookup', 'not-ipv4');
      if (routedWithoutInspection.has(context)) {
        context.trace.push({ stage: 'policy-lookup', verdict: 'asymroute' });
        context.verdict = Object.freeze({
          action: 'accept' as const, reason: 'policy-deny' as VerdictReason, stage: 'policy-lookup',
        });
        return { kind: 'accept', payload: context };
      }

      const expected = takeExpectedFlow(services, context, packet);
      if (expected) {
        context.matchedPolicy = expected.rule;
        expectedParents.set(context, expected.expected);
        context.trace.push({
          stage: 'policy-lookup', verdict: 'match', matchedRuleId: expected.rule.id,
        });
        return Continue();
      }

      if (services.refusesHairpin?.(context) === true) {
        return deny(context, 'policy-lookup', 'same-security-intra-interface');
      }
      if (bypassesRules(services, context)) {
        context.matchedPolicy = vdom(services, context).evaluator.implicitRule();
        return proceed(context, 'policy-lookup', 'vpn-bypass');
      }

      const decision = vdom(services, context).evaluator.evaluate(
        vdom(services, context).policy.ordered(),
        policyProbe(services, context, packet),
        packet.totalLength,
      );

      context.matchedPolicy = decision.rule;
      if (decision.service) matchedServices.set(context, decision.service);

      if (isDenyAction(decision.action)) {
        if (decision.implicit && services.admitsReturn?.(context, packet) === true) return proceed(context, 'policy-lookup', 'established');
        if (decision.implicit && decision.sawIdentityGate) {
          return deny(context, 'policy-lookup', 'auth-required');
        }
        installDiscard(services, context, packet);
        return deny(context, 'policy-lookup',
          decision.implicit ? 'implicit-deny' : 'policy-deny',
          decision.implicit ? undefined : decision.rule.id);
      }

      if (outOfState.has(context) && !acceptsSessionWithoutSyn(context)) {
        return deny(context, 'policy-lookup', 'no-session-non-syn', decision.rule.id);
      }

      context.trace.push({
        stage: 'policy-lookup', verdict: 'match', matchedRuleId: decision.rule.id,
      });
      return Continue();
    },
  };
}

function managementOnlyStage(services: FirewallServices): PipelineStage {
  return {
    name: 'management-only',
    apply(context) {
      const reserved = [context.ingressPort, context.egressPort].some((iface) => iface !== undefined && services.isManagementOnly?.(iface) === true);
      return reserved ? deny(context, 'management-only', 'management-only-interface') : proceed(context, 'management-only', 'through');
    },
  };
}

function egressPolicyStage(services: FirewallServices): PipelineStage {
  return {
    name: 'egress-policy',
    apply(context) {
      const packet = ipv4(context);
      const store = vdom(services, context).egressPolicy;
      if (!packet || !store || context.egressPort === undefined || !leavesUnderPolicy(services, context.egressPort, services.gatewaysOf?.(context))) {
        return proceed(context, 'egress-policy', 'unbound');
      }
      if (bypassesRules(services, context)) return proceed(context, 'egress-policy', 'vpn-bypass');
      const decision = vdom(services, context).evaluator.evaluateExplicit(
        store.ordered(), policyProbe(services, context, packet), packet.totalLength);
      if (decision === null) return deny(context, 'egress-policy', 'implicit-deny');
      if (isDenyAction(decision.action)) {
        context.matchedPolicy = decision.rule;
        return deny(context, 'egress-policy', 'policy-deny', decision.rule.id);
      }
      context.trace.push({ stage: 'egress-policy', verdict: 'match', matchedRuleId: decision.rule.id });
      return Continue();
    },
  };
}

function trackProgress(
  sessions: SessionTable, session: FirewallSession, direction: FlowDirection, packet: IPv4Packet,
): void {
  session.progress.observe(direction, datagramOfIpv4(packet), session.streamShift);
  const segment = packet.payload as TcpSegment | undefined;
  if (packet.protocol !== IP_PROTO_TCP || segment?.type !== 'tcp') return;
  const consumed = segmentPayloadSize(segment) + (segment.flags.syn ? 1 : 0) + (segment.flags.fin ? 1 : 0);
  sessions.trackSequence(session, direction, segment.sequence + consumed);
}

function clampMss(context: PacketContext, rule: SecurityRule | undefined, bounds?: MssBounds): string {
  const packet = ipv4(context);
  const segment = packet?.payload as TcpSegment | undefined;
  if (!packet || packet.protocol !== IP_PROTO_TCP || segment?.type !== 'tcp' || !segment.flags.syn) {
    return 'not-syn';
  }
  const ceilings = [segment.flags.ack ? rule?.tcpMssReceiver : rule?.tcpMssSender, bounds?.ceiling].filter((each): each is number => each !== undefined && each > 0);
  const floor = bounds?.floor ?? 0;
  if (ceilings.length === 0 && floor === 0) return 'unset';
  const ceiling = Math.min(...ceilings);
  const clamped = clampSynMss(packet, ceiling, floor);
  if (clamped === packet) return 'within';
  context.packet = clamped;
  return `clamped-${ceiling}`;
}

function markDscp(context: PacketContext, code: number): string {
  const packet = ipv4(context);
  if (!packet) return 'unset';
  const tos = (code << 2) | (packet.tos & 0x03);
  if (tos === packet.tos) return 'within';
  const rewritten: IPv4Packet = { ...packet, tos, headerChecksum: 0 };
  rewritten.headerChecksum = computeIPv4Checksum(rewritten);
  context.packet = rewritten;
  return `dscp-${code}`;
}

function markSteered(context: PacketContext, mark: SteeredMark | undefined): void {
  if (mark?.dscp !== undefined) markDscp(context, mark.dscp);
  const packet = ipv4(context);
  if (mark?.dontFragment === undefined || !packet) return;
  const flags = mark.dontFragment ? packet.flags | IPV4_FLAG_DF : packet.flags & ~IPV4_FLAG_DF;
  const rewritten: IPv4Packet = { ...packet, flags, headerChecksum: 0 };
  rewritten.headerChecksum = computeIPv4Checksum(rewritten);
  context.packet = rewritten;
}

function shapeTraffic(
  services: FirewallServices, context: PacketContext, rule: SecurityRule | undefined,
  direction: 'c2s' | 's2c',
): FilterVerdict<PacketContext> | undefined {
  const name = direction === 'c2s' ? rule?.trafficShaper : rule?.trafficShaperReverse;
  const packet = ipv4(context);
  const store = vdom(services, context).shapers;
  const shaper = name === undefined ? undefined : store?.get(name);
  const meter = name === undefined ? undefined : store?.meterOf(name);
  if (!rule || !packet || !shaper || !meter) return undefined;

  const band = meter.measure(rule.id, packet.totalLength, services.now());
  if (band === 'dropped') return deny(context, 'shaper', 'shaper-exceeded', rule.id);
  const code = shaper.multiStageDscp === undefined
    ? shaper.diffserv
    : band === 'exceed' ? shaper.multiStageDscp.guaranteedExceed
      : band === 'maximum' ? shaper.multiStageDscp.exceedMaximum : undefined;
  if (code !== undefined) markDscp(context, code);
  context.trace.push({ stage: 'shaper', verdict: 'continue', detail: band });
  return undefined;
}

function shapePerIp(
  services: FirewallServices, context: PacketContext, rule: SecurityRule | undefined,
  direction: 'c2s' | 's2c', clientIp: string, opensSession: boolean,
): FilterVerdict<PacketContext> | undefined {
  const packet = ipv4(context);
  const name = rule?.perIpShaper;
  const entry = name === undefined ? undefined : vdom(services, context).shapers?.perIpShaper(name);
  if (!rule || !packet || !entry || name === undefined) return undefined;

  const { shaper, meter } = entry;
  if (opensSession) {
    const sessions = vdom(services, context).sessions;
    const policies = vdom(services, context).policy.ordered();
    const mine = sessions.view().find(session => session.c2s.sourceIP === clientIp
      && policies.find(r => r.id === session.policyId)?.perIpShaper === name);
    const overall = shaper.maxSessions > 0 && mine.length >= shaper.maxSessions;
    const ofProtocol = (protocol: number, limit: number): boolean => limit > 0
      && packet.protocol === protocol
      && mine.filter(session => session.c2s.protocol === protocol).length >= limit;
    if (overall || ofProtocol(IP_PROTO_TCP, shaper.maxTcpSessions)
      || ofProtocol(IP_PROTO_UDP, shaper.maxUdpSessions)) {
      return deny(context, 'shaper', 'shaper-exceeded', rule.id);
    }
  }
  if (shaper.maximum > 0
    && meter.measure(clientIp, packet.totalLength, services.now()) === 'dropped') {
    return deny(context, 'shaper', 'shaper-exceeded', rule.id);
  }
  const code = direction === 'c2s' ? shaper.forwardDscp : shaper.reverseDscp;
  if (code !== undefined) markDscp(context, code);
  return undefined;
}

function rewriteDiffserv(
  context: PacketContext, rule: SecurityRule | undefined,
  direction: 'c2s' | 's2c', originalTos: number | undefined,
): string {
  const packet = ipv4(context);
  const marking = rule?.diffserv;
  if (!packet || marking === undefined) return 'unset';
  const code = direction === 'c2s'
    ? marking.forward
    : marking.reverse ?? (marking.copy && originalTos !== undefined ? originalTos >> 2 : undefined);
  if (code === undefined) return 'unset';
  return markDscp(context, code);
}

function shaperStage(services: FirewallServices): PipelineStage {
  return {
    name: 'shaper',
    apply(context) {
      const packet = ipv4(context);
      return shapeTraffic(services, context,
        packet === undefined ? context.matchedPolicy : withShapingPolicy(services, context, context.matchedPolicy, policyProbe(services, context, packet)), 'c2s')
        ?? (packet === undefined ? undefined : shapePerIp(services, context, context.matchedPolicy,
          'c2s', packet.sourceIP.toString(), context.isFirstPacket))
        ?? proceed(context, 'shaper', 'unset');
    },
  };
}

function diffservStage(): PipelineStage {
  return {
    name: 'diffserv',
    apply(context) {
      return proceed(context, 'diffserv', rewriteDiffserv(context, context.matchedPolicy, 'c2s', undefined));
    },
  };
}

function tcpMssStage(services: FirewallServices): PipelineStage {
  return {
    name: 'tcp-mss',
    apply(context) {
      return proceed(context, 'tcp-mss', clampMss(context, context.matchedPolicy, services.mssBounds?.()));
    },
  };
}

function vpnFilterStage(services: FirewallServices): PipelineStage {
  return {
    name: 'vpn-filter',
    apply(context) {
      const packet = ipv4(context);
      if (!packet || !context.isFirstPacket) return proceed(context, 'vpn-filter', 'unfiltered');
      return services.tunnelFilterRefuses?.(context, treatedFlowOf(context, services, packet)) === true
        ? deny(context, 'vpn-filter', 'vpn-filter-deny') : proceed(context, 'vpn-filter', 'through');
    },
  };
}

function sessionInstallStage(services: FirewallServices): PipelineStage {
  return {
    name: 'session-install',
    apply(context) {
      const packet = ipv4(context);
      if (!packet) return proceed(context, 'session-install', 'not-ipv4');
      if (!context.isFirstPacket) return proceed(context, 'session-install', 'already');
      if (context.simulated) return proceed(context, 'session-install', 'simulated');
      if (context.groupAddressed) return proceed(context, 'session-install', 'group');

      if (services.refusesNewSessions?.() === true) {
        return deny(context, 'session-install', 'memory-conserve-extreme');
      }
      if (!vdom(services, context).sessions.hasRoom()) {
        return deny(context, 'session-install', 'session-table-full');
      }

      const treatment = services.treatmentFor?.(treatedFlowOf(context, services, packet));
      const admission = admitConnection(vdom(services, context).sessions, treatment?.limits, flowKeyFromPacket(originalIpv4(context) ?? packet));
      if (admission === 'intercept') {
        context.interceptMss = treatment?.limits?.interceptMss;
        context.installOnHandshake = () => {
          const completed = installSession(services, context, packet, treatment);
          completed.tcpMachine = undefined;
          completed.tcpState = 'established';
          vdom(services, context).sessions.setTimeout(completed, treatment!.idleSec);
          return completed;
        };
        return proceed(context, 'session-install', 'intercept');
      }
      if (admission !== 'admit') {
        context.limitExceeded = admission;
        return deny(context, 'session-install', 'connection-limit');
      }
      if (!context.simulated && treatment?.admits?.('c2s', packet.totalLength) === false) return deny(context, 'session-install', 'rate-exceeded');
      const session = installSession(services, context, packet, treatment);
      context.inspectionFault = faultFoundByInspection(session, 'c2s', packet);
      if (context.inspectionFault !== undefined) {
        vdom(services, context).sessions.close(session, 'policy-change');
        return deny(context, 'session-install', 'inspection-failed');
      }
      if (!context.simulated) examineStream(session, 'c2s', originalIpv4(context) ?? packet);
      carryRewrittenPayload(context, session, 'c2s', undefined);
      settleExchange(vdom(services, context).sessions, session, 'c2s', packet);
      return proceed(context, 'session-install', String(session.id));
    },
  };
}

function installSession(
  services: FirewallServices, context: PacketContext, packet: IPv4Packet, treatment: FlowTreatment | undefined,
): FirewallSession {
  const arrived = originalIpv4(context) ?? packet;
  const parentSessionId = expectedParents.get(context)?.parentSessionId;
  const installOptions = {
    ingressZone: context.ingressZone ?? '',
    egressZone: context.egressZone ?? '',
    ingressInterface: context.ingressPort,
    egressInterface: context.egressPort ?? '',
    steeredGateway: context.policyRouteGateway,
    steeredMark: context.steeredMark,
    timeoutSec: sessionTimeoutFor(
      services, vdom(services, context).sessionTtl,
      { protocol: arrived.protocol, destPort: getPacketDstPort(arrived) },
      context.matchedPolicy, matchedServices.get(context)),
    policyId: context.matchedPolicy?.id,
    tcpState: tcpMachines.get(context)?.state,
    replyKey: reverseFlowKey(flowKeyFromPacket(packet)),
  };
  const sessions = vdom(services, context).sessions;
  const key = flowKeyFromPacket(arrived);
  const session = parentSessionId === undefined
    ? sessions.install(key, installOptions)
    : sessions.installPinhole(key, installOptions, parentSessionId, expectedParents.get(context)!.helper);
  if (parentSessionId !== undefined) sessions.consumePinhole(session);
  session.tcpMachine = tcpMachines.get(context);
  session.originalTos = arrived.tos;
  if (treatment !== undefined) {
    session.treatment = treatment;
    session.tcpMachine?.adoptTimeouts({
      handshake: treatment.handshakeSec, established: treatment.idleSec, closing: treatment.halfClosedSec,
    });
    sessions.setTimeout(session, session.tcpMachine?.timeoutSec ?? treatment.idleSec);
  }

  const translation = pendingTranslations.get(context);
  if (translation) {
    session.translation = translation;
    session.natRuleId = translation.natRuleId;
    vdom(services, context).nat?.sessionOpened(translation);
  }

  const rule = context.matchedPolicy;
  if (rule?.scheduleTimeout === true && rule.schedule !== undefined) {
    const ends = vdom(services, context).schedules?.endOfActivity(rule.schedule, services.now());
    if (ends !== undefined) sessions.endAt(session, ends);
  }

  vdom(services, context).sessions.recordTraffic(session, 'c2s', packet.totalLength);
  trackProgress(vdom(services, context).sessions, session, 'c2s', arrived);
  context.session = session;
  context.sessionDirection = 'c2s';
  observeSessionHelpers(services, context, session, 'c2s', arrived);
  return session;
}

function installDiscard(
  services: FirewallServices, context: PacketContext, packet: IPv4Packet,
): void {
  if (context.simulated || vdom(services, context).recordsDeniedSessions === false) return;
  if (!context.isFirstPacket || !vdom(services, context).sessions.hasRoom()) return;

  vdom(services, context).sessions.installDiscard(flowKeyFromPacket(packet), {
    ingressZone: context.ingressZone ?? '',
    egressZone: context.egressZone ?? '',
    ingressInterface: context.ingressPort,
    egressInterface: context.egressPort ?? '',
    timeoutSec: services.discardTimeoutSec ?? DISCARD_TIMEOUT_SEC,
    policyId: context.matchedPolicy?.id,
  });
}

function policyProbe(services: FirewallServices, context: PacketContext, packet: IPv4Packet): PolicyProbe {
  const crossing = crossingToIpv6.get(context);
  const real = crossing !== undefined && services.nat46?.matchesRealAddresses() === true ? crossing : undefined;
  return {
    ingressZone: context.ingressZone ?? '',
    egressZone: context.egressZone ?? '',
    ingressInterface: context.ingressPort,
    egressInterface: context.egressPort ?? '',
    sourceIP: policySource(context, packet, services).sourceIP.toString(),
    sourceMac: context.ingressFrameSource?.toString(),
    destIP: real?.address.toString() ?? policyDestination(context, packet, services).destinationIP.toString(),
    protocol: packet.protocol,
    tos: packet.tos,
    ...transportPorts(policyDestination(context, packet, services)),
    ...(real === undefined || packet.protocol === IP_PROTO_ICMP ? {} : { destPort: real.port }),
    application: context.identifiedApplication,
    destinationTranslated: context.destinationTranslated === true,
    destinationNatRuleId: context.destinationNatRuleId,
    nat46: crossing !== undefined && real === undefined,
    centralNat: vdom(services, context).centralNat === true,
    groupAddressed: context.groupAddressed,
    ...services.gatewaysOf?.(context),
  };
}

function withShapingPolicy(
  services: FirewallServices, context: PacketContext, rule: SecurityRule | undefined, probe: PolicyProbe,
): SecurityRule | undefined {
  if (rule === undefined || (rule.trafficShaper !== undefined && rule.trafficShaperReverse !== undefined)) return rule;
  const scope = vdom(services, context);
  const classes = scope.shapers?.shapingPolicies?.ordered() ?? [];
  if (classes.length === 0) return rule;
  const found = scope.evaluator.evaluateExplicit(classes, probe)?.rule;
  if (found === undefined) return rule;
  return {
    ...rule,
    trafficShaper: rule.trafficShaper ?? found.trafficShaper,
    trafficShaperReverse: rule.trafficShaperReverse ?? found.trafficShaperReverse,
  };
}

function sessionProbe(session: FirewallSession): PolicyProbe {
  return {
    ingressZone: session.ingressZone,
    egressZone: session.egressZone,
    ingressInterface: session.ingressInterface,
    egressInterface: session.egressInterface,
    sourceIP: session.c2s.sourceIP,
    destIP: session.c2s.destIP,
    protocol: session.c2s.protocol,
    sourcePort: session.c2s.sourcePort,
    destPort: session.c2s.destPort,
  };
}

function policySource(
  context: PacketContext, packet: IPv4Packet, services: FirewallServices,
): IPv4Packet {
  if (services.natOrder?.policySeesPreNatSource === false) return packet;
  const original = context.originalPacket;
  return original.type === 'ipv4' ? original : packet;
}

function policyDestination(
  context: PacketContext, packet: IPv4Packet, services: FirewallServices,
): IPv4Packet {
  if (!services.natOrder?.policySeesPreNatDestination) return packet;
  const original = context.originalPacket;
  return original.type === 'ipv4' ? original : packet;
}

