import type { SteeredMark } from '../l3/PolicyRouteTable';
import type { IPv4Packet, IPv6Address, IPv6Packet, MACAddress } from '../../../core/types';
import type { FirewallSession } from '../session/SessionTable';
import type { InspectionFault, LimitExceeded } from '../session/FlowTreatment';
import type { FlowDirection } from '../session/TcpStateMachine';
import type { SecurityRule } from '../model/SecurityRule';
import type { TunnelArrival } from '../vpn/IpsecDataPlane';
import type { UtmVerdict } from '../inspection/ContentInspector';

export type FirewallPacket = IPv4Packet | IPv6Packet;

export type VerdictReason =
  | 'policy-deny'
  | 'implicit-deny'
  | 'management-only-interface'
  | 'security-level'
  | 'no-route'
  | 'no-session-non-syn'
  | 'invalid-tcp-flags'
  | 'tcp-state-violation'
  | 'session-table-full'
  | 'connection-limit'
  | 'inspection-failed'
  | 'memory-conserve-extreme'
  | 'av-failopen-off'
  | 'ips-fail-closed'
  | 'oversize-blocked'
  | 'nat-port-exhausted'
  | 'nat-no-rule'
  | 'nat-reverse-path'
  | 'profile-block'
  | 'utm-virus'
  | 'utm-url'
  | 'utm-category'
  | 'utm-application'
  | 'utm-dns'
  | 'utm-file-type'
  | 'utm-ips'
  | 'auth-required'
  | 'ha-subordinate'
  | 'zone-mismatch'
  | 'same-security-intra-interface'
  | 'vpn-filter-deny'
  | 'interface-down'
  | 'ttl-expired'
  | 'blackhole-route'
  | 'mtu-exceeded-df'
  | 'mac-unknown'
  | 'bridge-same-port'
  | 'frame-type-denied'
  | 'bridge-without-address'
  | 'dos-anomaly'
  | 'banned-source'
  | 'reverse-path-failed'
  | 'shaper-exceeded'
  | 'rate-exceeded';

export type VerdictAction = 'accept' | 'deny' | 'drop' | 'reset' | 'reject';

export interface FirewallVerdict {
  readonly action: VerdictAction;
  readonly reason: VerdictReason;
  readonly stage: string;
  readonly ruleId?: string;
  readonly sendResetTo?: 'client' | 'server' | 'both';
  readonly icmpCode?: number;
}

export interface PipelineTraceEntry {
  readonly stage: string;
  readonly verdict: string;
  readonly detail?: string;
  readonly matchedRuleId?: string;
}

export interface PacketContext {
  readonly id: number;
  readonly arrivedAt: number;

  ingressPort: string;
  egressPort?: string;
  egressMtu?: number;
  ingressZone?: string;
  egressZone?: string;
  vdom?: string;
  bridged?: boolean;
  readonly groupAddressed: boolean;
  readonly ingressFrameDestination?: MACAddress;
  readonly ingressFrameSource?: MACAddress;

  packet: FirewallPacket;
  readonly originalPacket: FirewallPacket;

  session?: FirewallSession;
  sessionDirection?: FlowDirection;
  isFirstPacket: boolean;

  matchedPolicy?: SecurityRule;
  destinationTranslated?: boolean;
  destinationNatRuleId?: string;
  natEgressPort?: string;
  translatedToIpv6?: { readonly address: IPv6Address; readonly port: number };
  policyRouteId?: string;
  policyRouteGateway?: string;
  steeredMark?: SteeredMark;

  utmVerdict?: UtmVerdict;
  inspectedSni?: string;
  authenticatedUser?: string;

  identifiedApplication?: string;
  identifiedUser?: string;

  verdict?: FirewallVerdict;
  inspectionFault?: InspectionFault;
  limitExceeded?: LimitExceeded;
  installOnHandshake?: () => FirewallSession;
  interceptMss?: number;

  readonly arrival?: TunnelArrival;
  readonly simulated: boolean;
  readonly trace: PipelineTraceEntry[];
}

export interface PacketContextInit {
  ingressPort: string;
  packet: FirewallPacket;
  arrivedAt: number;
  ingressZone?: string;
  isFirstPacket?: boolean;
  simulated?: boolean;
  arrival?: TunnelArrival;
  ingressFrameDestination?: MACAddress;
  ingressFrameSource?: MACAddress;
  floodedTo?: string;
}

let nextContextId = 1;

export function makePacketContext(init: PacketContextInit): PacketContext {
  return {
    id: nextContextId++,
    arrivedAt: init.arrivedAt,
    ingressPort: init.ingressPort,
    egressPort: init.floodedTo,
    ingressZone: init.ingressZone,
    bridged: init.floodedTo === undefined ? undefined : true,
    groupAddressed: init.floodedTo !== undefined,
    packet: init.packet,
    originalPacket: init.packet,
    isFirstPacket: init.isFirstPacket ?? true,
    simulated: init.simulated ?? false,
    arrival: init.arrival,
    ingressFrameDestination: init.ingressFrameDestination,
    ingressFrameSource: init.ingressFrameSource,
    trace: [],
  };
}

export function resetPacketContextIds(): void {
  nextContextId = 1;
}
