import { IPAddress, IPv6Address, type ICMPPacket, type ICMPv6Packet, type IPv4Packet, type IPv6Packet, type UDPPacket } from '@/network/core/types';
import type { TcpSegment } from '../../tcp/types';
import {
  fitToIpv6Path, icmpErrorToIpv4, icmpErrorToIpv6, rewriteToIpv4, rewriteToIpv6, translatableProtocol, wrapIpv4Error, wrapIpv6Error,
  type Nat64NexthopMtu, type Nat64Protocol, type TranslatedFlow,
} from '../nat64/PacketTranslation';

export interface Nat46Session {
  readonly protocol: Nat64Protocol;
  readonly ipv4: TranslatedFlow;
  readonly ipv6: TranslatedFlow;
  readonly pool: string;
}

export type Nat46DropReason = 'unsupported-protocol' | 'unsupported-icmp' | 'no-session';

export type Nat46Result<T> = { readonly ok: true; readonly packet: T } | { readonly ok: false; readonly reason: Nat46DropReason };

const flowKey = (protocol: Nat64Protocol, flow: TranslatedFlow): string =>
  `${protocol}|${flow.source.ip}|${flow.source.port}|${flow.destination.ip}|${flow.destination.port}`;

const reversed = (flow: TranslatedFlow): TranslatedFlow => ({ source: flow.destination, destination: flow.source });

const isEcho = (payload: ICMPPacket | ICMPv6Packet): boolean => payload.icmpType === 'echo-request' || payload.icmpType === 'echo-reply';

const isError = (payload: { type: string } & object): payload is ICMPPacket | ICMPv6Packet =>
  (payload.type === 'icmp' || payload.type === 'icmpv6') && !isEcho(payload as ICMPPacket);

function endpointsOf(source: string, destination: string, payload: TcpSegment | UDPPacket | ICMPPacket | ICMPv6Packet): TranslatedFlow {
  const [from, to] = payload.type === 'icmp' || payload.type === 'icmpv6'
    ? [payload.id ?? 0, payload.id ?? 0] : [payload.sourcePort, payload.destinationPort];
  return { source: { ip: source, port: from }, destination: { ip: destination, port: to } };
}

export function ipv4FlowOf(packet: IPv4Packet): TranslatedFlow {
  return endpointsOf(packet.sourceIP.toString(), packet.destinationIP.toString(), packet.payload as TcpSegment | UDPPacket | ICMPPacket);
}

export function ipv6FlowOf(packet: IPv6Packet): TranslatedFlow {
  return endpointsOf(packet.sourceIP.toString(), packet.destinationIP.toString(), packet.payload as TcpSegment | UDPPacket | ICMPv6Packet);
}

export class Nat46Translator {
  private readonly byIpv4 = new Map<string, Nat46Session>();
  private readonly byIpv6 = new Map<string, Nat46Session>();

  constructor(private readonly nexthopMtu?: Nat64NexthopMtu) {}

  getSessions(): readonly Nat46Session[] { return [...this.byIpv4.values()]; }

  sessionOf(packet: IPv4Packet): Nat46Session | undefined {
    const protocol = translatableProtocol(packet.protocol);
    return protocol === null ? undefined : this.byIpv4.get(flowKey(protocol, ipv4FlowOf(packet)));
  }

  isFree(protocol: Nat64Protocol, ipv6: TranslatedFlow): boolean { return !this.byIpv6.has(flowKey(protocol, reversed(ipv6))); }

  open(session: Nat46Session): void {
    this.byIpv4.set(flowKey(session.protocol, session.ipv4), session);
    this.byIpv6.set(flowKey(session.protocol, reversed(session.ipv6)), session);
  }

  close(protocol: Nat64Protocol, ipv4: TranslatedFlow): void {
    const session = this.byIpv4.get(flowKey(protocol, ipv4));
    if (session === undefined) return;
    this.byIpv4.delete(flowKey(protocol, session.ipv4));
    this.byIpv6.delete(flowKey(protocol, reversed(session.ipv6)));
  }

  toIpv6(packet: IPv4Packet): Nat46Result<IPv6Packet[]> {
    const protocol = translatableProtocol(packet.protocol);
    if (protocol === null) return { ok: false, reason: 'unsupported-protocol' };
    if (isError(packet.payload as ICMPPacket)) return this.errorToIpv6(packet, packet.payload as ICMPPacket);
    const session = this.sessionOf(packet);
    if (session === undefined) return { ok: false, reason: 'no-session' };
    const translated = rewriteToIpv6(packet, session.ipv6);
    return { ok: true, packet: fitToIpv6Path(packet, translated, this.nexthopMtu?.ipv6(translated.destinationIP)) };
  }

  toIpv4(packet: IPv6Packet): Nat46Result<IPv4Packet> {
    const protocol = translatableProtocol(packet.nextHeader);
    if (protocol === null) return { ok: false, reason: 'unsupported-protocol' };
    if (isError(packet.payload as ICMPv6Packet)) return this.errorToIpv4(packet, packet.payload as ICMPv6Packet);
    const session = this.byIpv6.get(flowKey(protocol, ipv6FlowOf(packet)));
    if (session === undefined) return { ok: false, reason: 'no-session' };
    return { ok: true, packet: rewriteToIpv4(packet, reversed(session.ipv4)) };
  }

  private errorToIpv4(packet: IPv6Packet, icmp: ICMPv6Packet): Nat46Result<IPv4Packet> {
    const invoking = icmp.invokingPacket;
    const protocol = invoking === undefined ? null : translatableProtocol(invoking.nextHeader);
    if (invoking === undefined || protocol === null) return { ok: false, reason: 'unsupported-icmp' };
    const session = this.byIpv6.get(flowKey(protocol, reversed(ipv6FlowOf(invoking))));
    if (session === undefined) return { ok: false, reason: 'no-session' };
    const client = new IPAddress(session.ipv4.source.ip);
    const kind = icmpErrorToIpv4(this.nexthopMtu, icmp, invoking.destinationIP, client);
    if (kind === null) return { ok: false, reason: 'unsupported-icmp' };
    return {
      ok: true,
      packet: wrapIpv4Error(packet, kind, rewriteToIpv4(invoking, session.ipv4), {
        from: new IPAddress(session.ipv4.destination.ip), to: client,
      }),
    };
  }

  private errorToIpv6(packet: IPv4Packet, icmp: ICMPPacket): Nat46Result<IPv6Packet[]> {
    const original = icmp.originalPacket;
    const protocol = original === undefined ? null : translatableProtocol(original.protocol);
    if (original === undefined || protocol === null) return { ok: false, reason: 'unsupported-icmp' };
    const session = this.byIpv4.get(flowKey(protocol, reversed(ipv4FlowOf(original))));
    if (session === undefined) return { ok: false, reason: 'no-session' };
    const server = new IPv6Address(session.ipv6.destination.ip);
    const kind = icmpErrorToIpv6(this.nexthopMtu, icmp, original.destinationIP, server);
    if (kind === null) return { ok: false, reason: 'unsupported-icmp' };
    return {
      ok: true,
      packet: [wrapIpv6Error(packet, kind, rewriteToIpv6(original, reversed(session.ipv6)), {
        from: new IPv6Address(session.ipv6.source.ip), to: server,
      })],
    };
  }
}

