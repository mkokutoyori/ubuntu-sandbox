import type { Port } from '../../../hardware/Port';
import { DEFAULT_NEIGHBOR_PARAMETERS, type NeighborParameters } from '../../host/NeighborCache';
import { datagramOfIpv6 } from '../session/FlowProgress';
import {
  IP_PROTO_ICMPV6,
  type EthernetFrame, type ICMPv6Type, IPv6Address, type IPv6Packet, type MACAddress, type UDPPacket,
  type NDPRouterAdvertisement,
} from '../../../core/types';
import type { PolicyProbe } from '../policy/PolicyProbe';
import type { LocalInTraffic, LocalInVerdict } from '../policy/LocalInPolicy';
import type { DosTraffic } from '../dos/DosGate';
import type { AnomalyAction } from '../dos/DosSensor';
import { flowKeyFromIpv6Packet, icmpv6ErrorFlowKey, icmpv6TypeNumber, protocolOfIpv6 } from '../session/FlowKey';
import type { FirewallSession, SessionLookup, SessionTable } from '../session/SessionTable';
import { TcpStateMachine, type ObservedTcpFlags, type TcpTimeouts } from '../session/TcpStateMachine';
import type { PolicyDecision } from '../policy/PolicyEvaluator';
import { isDenyAction, type SecurityRule } from '../model/SecurityRule';
import type { TcpSegment } from '../../../tcp/types';

const IPV6_HEADER_LENGTH = 40;
import type { IEventBus } from '@/events/EventBus';
import type { IScheduler } from '@/events/Scheduler';
import type { DHCPv6Server } from '../../../dhcpv6/DHCPv6Server';
import type { Dhcpv6RelayBindings, Dhcpv6RelayDestination } from '../../../dhcpv6/Dhcpv6RelayBindings';
import {
  IPv6DataPlane, NAT64_RETURN_INGRESS, type IPv6RouterContext, type Ipv6Counters, type Ipv6ClientTunnel,
} from '../../router/IPv6DataPlane';
import type { RouterCounters } from '../../Router';

export interface AdmittedFlow {
  readonly session: FirewallSession;
  readonly rule?: SecurityRule;
}

export interface FirewallIpv6Deps {
  readonly id: string;
  readonly name: string;
  ports(): Map<string, Port>;
  sendFrame(iface: string, frame: EthernetFrame): void;
  bus(): IEventBus;
  scheduler(): IScheduler;
  managementAllows(iface: string, service: string): boolean;
  onEchoReply(payload: {
    fromIp: string; toIp: string; id: number; seq: number; hopLimit: number; dataSize?: number; data?: readonly number[];
  }): void;
  onEchoFailed?(payload: { fromIp: string; reason: string }): void;
  clientTunnel?(packet: IPv6Packet): Ipv6ClientTunnel | undefined;
  transitDecision(probe: PolicyProbe, packet: IPv6Packet): PolicyDecision;
  forwardsTransit?(): boolean;
  routesInterface?(iface: string): boolean;
  egressBehind?(iface: string, packet: IPv6Packet): string;
  addressHolderOf?(iface: string): string;
  neighborParameters?(iface: string): NeighborParameters | undefined;
  testsAddress?(iface: string, address: IPv6Address): boolean;
  onAddressContested?(iface: string, address: IPv6Address, holder: MACAddress): void;
  acceptsWithoutSyn(iface: string): boolean;
  idleTimeout(iface: string, flow: { readonly protocol: number; readonly destPort: number }, rule: SecurityRule): number;
  tcpTimeouts(iface: string): TcpTimeouts | undefined;
  onSessionOpened?(session: FirewallSession, rule: SecurityRule): void;
  onTransitDenied?(probe: PolicyProbe, decision: PolicyDecision): void;
  localInVerdict?(iface: string, traffic: LocalInTraffic): LocalInVerdict;
  dosVerdict?(iface: string, traffic: DosTraffic): AnomalyAction | 'none';
  sessions(iface: string): SessionTable;
  dhcpv6Server(): DHCPv6Server;
  dhcpv6PoolFor(iface: string): string | undefined;
  dhcpv6RelayTo?(iface: string): readonly Dhcpv6RelayDestination[];
  dhcpv6RelayBindings?(): Dhcpv6RelayBindings | undefined;
  deliverUdp?(iface: string, packet: IPv6Packet, udp: UDPPacket): boolean;
  deliverTcp?(iface: string, packet: IPv6Packet): void;
  deliverOspfv3?(iface: string, packet: IPv6Packet): void;
  nat64Forward?(ingress: string, packet: IPv6Packet): boolean;
  nat66Ingress?(packet: IPv6Packet, ingress: string): IPv6Packet;
  proxiesNeighbor?(iface: string, target: IPv6Address): boolean;
  onRouterAdvertisement?(iface: string, router: IPv6Address, advertisement: NDPRouterAdvertisement): void;
  nat66Egress?(probe: PolicyProbe, packet: IPv6Packet): IPv6Packet;
  observeForwarded?(packet: IPv6Packet): void;
}

function idleCounters(): RouterCounters {
  return {
    ifInOctets: 0, ifOutOctets: 0, ipInHdrErrors: 0, ipInAddrErrors: 0,
    ipForwDatagrams: 0, icmpOutMsgs: 0, icmpOutDestUnreachs: 0,
    icmpOutTimeExcds: 0, icmpInMsgs: 0, icmpInEchos: 0, icmpOutEchoReps: 0,
  } as RouterCounters;
}

export interface AdvertisedPrefix {
  readonly address: string;
  readonly prefixLength: number;
  readonly onLink: boolean;
  readonly autonomous: boolean;
  readonly validLifetimeSec: number;
  readonly preferredLifetimeSec: number;
}

export class FirewallIpv6 {
  private readonly engine: IPv6DataPlane;
  private readonly counters = idleCounters();
  private readonly allowAccess = new Map<string, ReadonlySet<string>>();

  constructor(private readonly deps: FirewallIpv6Deps) {
    this.engine = new IPv6DataPlane(this.context());
    this.engine.enableRouting();
  }

  dataPlane(): IPv6DataPlane { return this.engine; }

  counterView(): Ipv6Counters { return this.engine.getIpv6Counters(); }

  setAllowAccess(iface: string, services: readonly string[]): void {
    this.allowAccess.set(iface, new Set(services.map(s => s.toLowerCase())));
  }

  allowedAccessOn(iface: string): readonly string[] {
    return [...(this.allowAccess.get(iface) ?? [])];
  }

  setRouterAdvertisement(iface: string, options: {
    send: boolean; managed: boolean; other: boolean; prefixes: readonly AdvertisedPrefix[];
  }): void {
    this.engine.configureRA(iface, {
      declaredPrefixesOnly: true,
      prefixes: options.prefixes.map(entry => ({
        prefix: new IPv6Address(entry.address), prefixLength: entry.prefixLength, onLink: entry.onLink, autonomous: entry.autonomous,
        validLifetime: entry.validLifetimeSec, preferredLifetime: entry.preferredLifetimeSec,
      })),
      enabled: options.send,
      suppressAll: !options.send,
      managedFlag: options.managed,
      otherConfigFlag: options.other,
    });
    if (options.send) this.engine.advertiseOnInterface(iface);
  }

  allowsAccess(iface: string, service: string): boolean {
    const declared = this.allowAccess.get(iface);
    if (declared === undefined) return false;
    return declared.has(service.toLowerCase());
  }

  private context(): IPv6RouterContext {
    return {
      id: this.deps.id,
      name: this.deps.name,
      getPorts: () => this.deps.ports(),
      sendFrame: (iface, frame) => { this.deps.sendFrame(iface, frame); },
      addressHolderOf: (iface) => this.deps.addressHolderOf?.(iface) ?? iface,
      neighborParameters: (iface) => this.deps.neighborParameters?.(iface) ?? DEFAULT_NEIGHBOR_PARAMETERS,
      testsAddress: (iface, address) => this.deps.testsAddress?.(iface, address) === true,
      onAddressContested: (iface, address, holder) => { this.deps.onAddressContested?.(iface, address, holder); },
      getCounters: () => this.counters,
      getBus: () => this.deps.bus(),
      getScheduler: () => this.deps.scheduler(),
      admitIcmpv6Error: () => true,
      advertisesWithoutConfig: () => false,
      getDhcpv6Server: () => this.deps.dhcpv6Server(),
      getDhcpv6ServerPool: (iface) => this.deps.dhcpv6PoolFor(iface),
      getDhcpv6RelayDestinations: (iface) => this.deps.dhcpv6RelayTo?.(iface) ?? [],
      dhcpv6RelayBindings: () => this.deps.dhcpv6RelayBindings?.(),
      onIcmpv6EchoReply: (payload) => { this.deps.onEchoReply(payload); },
      onIcmpv6EchoFailed: (payload) => { this.deps.onEchoFailed?.(payload); },
      ipv6FilterPermits: (iface, direction, packet, ingress) =>
        this.permits(iface, direction, packet, ingress),
      deliverUdp6: (iface, packet, udp) => this.deps.deliverUdp?.(iface, packet, udp) ?? false,
      deliverTcp6: (iface, packet) => { this.deps.deliverTcp?.(iface, packet); },
      deliverOspfv3: (iface, packet) => { this.deps.deliverOspfv3?.(iface, packet); },
      clientTunnel: (packet) => this.deps.clientTunnel?.(packet),
      nat64Forward: (ingress, packet) => this.deps.nat64Forward?.(ingress, packet) ?? false,
      translateIngress6: (inPort, packet) => this.deps.nat66Ingress?.(packet, inPort) ?? packet,
      onRouterAdvertisement: (iface, router, advertisement) => { this.deps.onRouterAdvertisement?.(iface, router, advertisement); },
      proxiesNeighbor: (iface, target) => this.deps.proxiesNeighbor?.(iface, target) === true,
      translateEgress6: (egress, inPort, packet) => (inPort === NAT64_RETURN_INGRESS
        ? packet : this.deps.nat66Egress?.(probeOf(egress, packet, inPort), packet) ?? packet),
    };
  }

  private permits(
    iface: string, direction: 'in' | 'out', packet: IPv6Packet, ingress?: string,
  ): boolean {
    if (direction === 'out') {
      return ingress === NAT64_RETURN_INGRESS ? this.returnPermitted(iface, packet) : this.transitPermitted(iface, packet, ingress);
    }
    if (this.deps.dosVerdict?.(iface, dosTrafficOf(packet)) === 'block') return false;
    if (!this.addressedToUs(packet.destinationIP)) return true;
    if (this.deps.localInVerdict?.(iface, localInTrafficOf(packet)) === 'deny') return false;
    if (!this.isEchoRequest(packet)) return true;
    return this.allowsAccessTo(iface, packet.destinationIP, 'ping');
  }

  allowsAccessTo(ingress: string, destination: IPv6Address, service: string): boolean {
    return this.allowsAccess(this.servingInterface(ingress, destination), service);
  }

  admitTranslated(
    ingress: string, packet: IPv6Packet, leg: { readonly policyEgress: string; readonly sessionEgress: string; readonly natRuleId: string; readonly policyDestination?: string },
  ): AdmittedFlow | null {
    const crossing = probeOf(leg.policyEgress, packet, ingress);
    const probe = leg.policyDestination === undefined ? { ...crossing, nat64: true, destinationNatRuleId: leg.natRuleId } : { ...crossing, destIP: leg.policyDestination };
    return this.admit(packet, probe, leg.sessionEgress);
  }

  private returnPermitted(egress: string, packet: IPv6Packet): boolean {
    const sessions = this.deps.sessions(egress);
    const found = sessions.lookup(flowKeyFromIpv6Packet(packet));
    return found === undefined || this.carry(sessions, found, packet);
  }

  private transitPermitted(
    egress: string, packet: IPv6Packet, ingress: string | undefined,
  ): boolean {
    if (this.deps.forwardsTransit?.() === false || this.deps.routesInterface?.(egress) === false) return false;
    return this.admitBridged(ingress, this.deps.egressBehind?.(egress, packet) ?? egress, packet);
  }

  admitBridged(ingress: string | undefined, egress: string, packet: IPv6Packet): boolean { return this.admit(packet, probeOf(egress, packet, ingress), egress) !== null; }

  private admit(packet: IPv6Packet, probe: PolicyProbe, egress: string): AdmittedFlow | null {
    this.deps.observeForwarded?.(packet);
    const sessions = this.deps.sessions(probe.ingressInterface || egress);
    const reported = icmpv6ErrorFlowKey(packet);
    const concerned = reported === undefined ? undefined : sessions.lookup(reported);
    if (concerned !== undefined) return { session: concerned.session };

    const key = flowKeyFromIpv6Packet(packet);
    const flags = tcpFlagsOf(packet);
    const bytes = IPV6_HEADER_LENGTH + packet.payloadLength;

    const found = sessions.lookup(key);
    if (found) return this.carry(sessions, found, packet) ? { session: found.session } : null;

    const decision = this.deps.transitDecision(probe, packet);
    if (isDenyAction(decision.action)) {
      this.deps.onTransitDenied?.(probe, decision);
      return null;
    }
    const machine = flags === undefined ? undefined
      : new TcpStateMachine({ timeouts: this.deps.tcpTimeouts(probe.ingressInterface), synCheck: !this.deps.acceptsWithoutSyn(probe.ingressInterface) });
    if (flags !== undefined && machine?.onFirstPacket(flags).accepted === false) return null;

    const session = sessions.install(key, {
      ingressZone: '', egressZone: '', ingressInterface: probe.ingressInterface, egressInterface: egress,
      timeoutSec: machine?.timeoutSec
        ?? this.deps.idleTimeout(probe.ingressInterface, { protocol: probe.protocol, destPort: probe.destPort ?? 0 }, decision.rule), policyId: decision.rule.id, tcpState: machine?.state,
    });
    session.tcpMachine = machine;
    sessions.recordTraffic(session, 'c2s', bytes);
    session.progress.observe('c2s', datagramOfIpv6(packet));
    this.deps.onSessionOpened?.(session, decision.rule);
    return { session, rule: decision.rule };
  }

  private carry(sessions: SessionTable, found: SessionLookup, packet: IPv6Packet): boolean {
    const { session, direction } = found;
    const flags = tcpFlagsOf(packet);
    const bytes = IPV6_HEADER_LENGTH + packet.payloadLength;
    const machine = session.tcpMachine;
    if (flags === undefined || machine === undefined) {
      sessions.recordTraffic(session, direction, bytes);
      session.progress.observe(direction, datagramOfIpv6(packet));
      return true;
    }
    if (!machine.onPacket(flags, direction).accepted) return false;
    session.tcpState = machine.state;
    sessions.recordTraffic(session, direction, bytes);
    session.progress.observe(direction, datagramOfIpv6(packet));
    if (machine.released) sessions.close(session, flags.rst ? 'tcp-rst' : 'tcp-fin');
    else sessions.setTimeout(session, machine.timeoutSec);
    return true;
  }

  private isEchoRequest(packet: IPv6Packet): boolean {
    const payload = packet.payload as { type?: string; icmpType?: string } | undefined;
    return payload?.type === 'icmpv6' && payload.icmpType === 'echo-request';
  }

  private servingInterface(ingress: string, destination: IPv6Address): string {
    for (const [name, port] of this.deps.ports()) {
      if (port.hasIPv6Address(destination)) return name;
    }
    return ingress;
  }

  private addressedToUs(destination: IPv6Address): boolean {
    for (const port of this.deps.ports().values()) {
      if (port.hasIPv6Address(destination)) return true;
    }
    return false;
  }
}

export function probeOf(egress: string, packet: IPv6Packet, ingress: string | undefined): PolicyProbe {
  return {
    ingressZone: '', egressZone: '',
    ingressInterface: ingress ?? '',
    egressInterface: egress,
    sourceIP: packet.sourceIP.toString(),
    destIP: packet.destinationIP.toString(),
    protocol: protocolOfIpv6(packet),
    tos: packet.trafficClass,
    ...(packet.destinationIP.isMulticast() ? { groupAddressed: true } : {}),
    ...icmpOf(packet),
    ...transportPortsOf(packet),
  };
}

function icmpOf(packet: IPv6Packet): { icmpType?: number; icmpCode?: number } {
  if (protocolOfIpv6(packet) !== IP_PROTO_ICMPV6) return {};
  const payload = packet.payload as { icmpType?: ICMPv6Type; code?: number } | undefined;
  return { icmpType: icmpv6TypeNumber(payload?.icmpType), icmpCode: payload?.code };
}

function tcpFlagsOf(packet: IPv6Packet): ObservedTcpFlags | undefined {
  const payload = packet.payload as TcpSegment | undefined;
  return payload?.type === 'tcp' ? payload.flags : undefined;
}

function dosTrafficOf(packet: IPv6Packet): DosTraffic {
  return { ...localInTrafficOf(packet), version: 6 };
}

function localInTrafficOf(packet: IPv6Packet): LocalInTraffic {
  return {
    sourceIP: packet.sourceIP.toString(),
    destIP: packet.destinationIP.toString(),
    protocol: protocolOfIpv6(packet),
    bytes: packet.payloadLength,
    ...transportPortsOf(packet),
    ...icmpOf(packet),
  };
}

function transportPortsOf(
  packet: IPv6Packet,
): { sourcePort?: number; destPort?: number } {
  const payload = packet.payload as {
    sourcePort?: number; destinationPort?: number;
  } | undefined;
  if (payload?.sourcePort === undefined) return {};
  return { sourcePort: payload.sourcePort, destPort: payload.destinationPort };
}
