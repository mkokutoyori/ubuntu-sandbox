import {
  IP_PROTO_ICMP,
  IP_PROTO_ICMPV6,
  IP_PROTO_TCP,
  IP_PROTO_UDP,
  icmpTypeNumber,
  icmpv6TypeNumber as wireIcmpv6TypeNumber,
  type ICMPPacket,
  type ICMPv6Packet,
  type ICMPv6Type,
  type IPv4Packet,
  type IPv6Packet,
  type UDPPacket,
} from '../../../core/types';
import type { TcpSegment } from '../../../tcp/types';
import { isICMPErrorMessage } from '../../../core/IcmpErrors';

export { icmpTypeNumber };

export interface FlowKey {
  readonly sourceIP: string;
  readonly sourcePort: number;
  readonly destIP: string;
  readonly destPort: number;
  readonly protocol: number;
}

const RECIPROCAL_TYPES: Readonly<Record<number, Readonly<Record<number, number>>>> = {
  [IP_PROTO_ICMP]: { 0: 8, 8: 0 },
  [IP_PROTO_ICMPV6]: { 128: 129, 129: 128 },
};

const NO_PORTS = { sourcePort: 0, destPort: 0 } as const;

export function icmpv6TypeNumber(icmpType: ICMPv6Type | undefined): number | undefined {
  return icmpType === undefined ? undefined : wireIcmpv6TypeNumber(icmpType);
}

export function makeFlowKey(
  sourceIP: string, sourcePort: number,
  destIP: string, destPort: number,
  protocol: number,
): FlowKey {
  return Object.freeze({ sourceIP, sourcePort, destIP, destPort, protocol });
}

export function flowKeyFromPacket(packet: IPv4Packet): FlowKey {
  const { sourcePort, destPort } = transportEndpoints(packet);
  return makeFlowKey(
    packet.sourceIP.toString(), sourcePort,
    packet.destinationIP.toString(), destPort,
    packet.protocol,
  );
}

function transportEndpoints(packet: IPv4Packet): { sourcePort: number; destPort: number } {
  const payload = packet.payload as { type?: string } | null | undefined;
  if (!payload) return NO_PORTS;

  if (packet.protocol === IP_PROTO_TCP && payload.type === 'tcp') {
    const segment = payload as TcpSegment;
    return { sourcePort: segment.sourcePort, destPort: segment.destinationPort };
  }
  if (packet.protocol === IP_PROTO_UDP && payload.type === 'udp') {
    const datagram = payload as UDPPacket;
    return { sourcePort: datagram.sourcePort, destPort: datagram.destinationPort };
  }
  if (packet.protocol === IP_PROTO_ICMP && payload.type === 'icmp') {
    const message = payload as ICMPPacket;
    return { sourcePort: message.id, destPort: icmpTypeNumber(message.icmpType) };
  }
  return NO_PORTS;
}

export function protocolOfIpv6(packet: IPv6Packet): number {
  const payload = packet.payload as { type?: string } | undefined;
  return payload?.type === 'icmpv6' ? IP_PROTO_ICMPV6 : packet.nextHeader;
}

export function flowKeyFromIpv6Packet(packet: IPv6Packet): FlowKey {
  const payload = packet.payload as { type?: string; sourcePort?: number; destinationPort?: number } | undefined;
  const echo = payload?.type === 'icmpv6' ? payload as ICMPv6Packet : undefined;
  return makeFlowKey(
    packet.sourceIP.toString(), echo === undefined ? payload?.sourcePort ?? 0 : echo.id ?? 0,
    packet.destinationIP.toString(), echo === undefined ? payload?.destinationPort ?? 0 : wireIcmpv6TypeNumber(echo.icmpType),
    protocolOfIpv6(packet),
  );
}

export function icmpv6ErrorFlowKey(packet: IPv6Packet): FlowKey | undefined {
  const payload = packet.payload as ICMPv6Packet | undefined;
  return payload?.type === 'icmpv6' && payload.invokingPacket !== undefined
    ? reverseFlowKey(flowKeyFromIpv6Packet(payload.invokingPacket)) : undefined;
}

export function icmpErrorFlowKey(packet: IPv4Packet): FlowKey | undefined {
  if (!isICMPErrorMessage(packet)) return undefined;
  const embedded = (packet.payload as ICMPPacket).originalPacket;
  return embedded ? reverseFlowKey(flowKeyFromPacket(embedded)) : undefined;
}

export function reverseFlowKey(key: FlowKey): FlowKey {
  const reciprocal = RECIPROCAL_TYPES[key.protocol];
  if (reciprocal !== undefined) {
    return makeFlowKey(
      key.destIP, key.sourcePort,
      key.sourceIP, reciprocal[key.destPort] ?? key.destPort,
      key.protocol,
    );
  }
  return makeFlowKey(key.destIP, key.destPort, key.sourceIP, key.sourcePort, key.protocol);
}

export function flowKeyToString(key: FlowKey): string {
  return `${key.protocol}|${key.sourceIP}:${key.sourcePort}>${key.destIP}:${key.destPort}`;
}

export function flowKeyEquals(a: FlowKey, b: FlowKey): boolean {
  return a.protocol === b.protocol
    && a.sourcePort === b.sourcePort
    && a.destPort === b.destPort
    && a.sourceIP === b.sourceIP
    && a.destIP === b.destIP;
}
