import {
  IP_PROTO_ICMP, IP_PROTO_ICMPV6, IP_PROTO_TCP, IP_PROTO_UDP,
  type ICMPPacket, type ICMPv6Packet, type IPv4Packet, type IPv6Packet, type UDPPacket,
} from '../../../core/types';
import type { StreamShift } from '../../../nat/StreamShift';
import { segmentPayloadSize } from '../../../tcp/TcpStack';
import type { TcpSegment } from '../../../tcp/types';
import type { FlowDirection } from './TcpStateMachine';

const UDP_HEADER_BYTES = 8;
const IPV4_WORD_BYTES = 4;

export interface ObservedDatagram { readonly protocol: number; readonly payload: unknown; readonly bytes: number }

interface Way { carried: number; reset?: boolean; finEnd?: number; finAcknowledged: boolean }

export function acknowledgedBySender(segment: TcpSegment, direction: FlowDirection, shift: StreamShift | undefined): number {
  return shift?.original(direction === 'c2s' ? 's2c' : 'c2s', segment.acknowledgement) ?? segment.acknowledgement;
}

export class FlowProgress {
  private readonly ways: Record<FlowDirection, Way> = {
    c2s: { carried: 0, finAcknowledged: false }, s2c: { carried: 0, finAcknowledged: false },
  };

  observe(direction: FlowDirection, datagram: ObservedDatagram, shift?: StreamShift): void {
    const way = this.ways[direction];
    way.carried += carriedBytes(datagram);
    const segment = datagram.payload as TcpSegment | undefined;
    if (datagram.protocol !== IP_PROTO_TCP || segment?.type !== 'tcp') return;
    if (segment.flags.fin) way.finEnd = (segment.sequence + segmentPayloadSize(segment) + 1) >>> 0;
    if (segment.flags.rst) way.reset = true;
    const opposite = this.ways[direction === 'c2s' ? 's2c' : 'c2s'];
    if (segment.flags.ack && opposite.finEnd !== undefined && ((acknowledgedBySender(segment, direction, shift) - opposite.finEnd) | 0) >= 0) opposite.finAcknowledged = true;
  }

  carried(direction: FlowDirection): number { return this.ways[direction].carried; }

  get total(): number { return this.ways.c2s.carried + this.ways.s2c.carried; }

  get resetBy(): FlowDirection | undefined { return this.ways.c2s.reset ? 'c2s' : this.ways.s2c.reset ? 's2c' : undefined; }

  finished(direction: FlowDirection): boolean { return this.ways[direction].finEnd !== undefined; }

  finAcknowledged(direction: FlowDirection): boolean { return this.ways[direction].finAcknowledged; }
}

export function datagramOfIpv4(packet: IPv4Packet): ObservedDatagram {
  return { protocol: packet.protocol, payload: packet.payload, bytes: packet.totalLength - packet.ihl * IPV4_WORD_BYTES };
}

export function datagramOfIpv6(packet: IPv6Packet): ObservedDatagram {
  return { protocol: packet.nextHeader, payload: packet.payload, bytes: packet.payloadLength };
}

function carriedBytes({ protocol, payload, bytes }: ObservedDatagram): number {
  if (protocol === IP_PROTO_TCP) {
    const segment = payload as TcpSegment | undefined;
    return segment?.type === 'tcp' ? segmentPayloadSize(segment) : 0;
  }
  if (protocol === IP_PROTO_UDP) return Math.max(0, ((payload as UDPPacket | undefined)?.length ?? bytes) - UDP_HEADER_BYTES);
  if (protocol === IP_PROTO_ICMP || protocol === IP_PROTO_ICMPV6) return (payload as ICMPPacket | ICMPv6Packet | undefined)?.dataSize ?? 0;
  return Math.max(0, bytes);
}
