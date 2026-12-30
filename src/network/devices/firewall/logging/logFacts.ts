import { IP_PROTO_ICMP, type ICMPPacket, type IPv4Packet } from '../../../core/types';
import type { FirewallLogFacts } from './SyslogCatalog';
import { icmpTypeNumber } from '../session/FlowKey';
import type { PacketContext } from '../pipeline/PacketContext';
import type { ZoneTable } from '../model/ZoneTable';

export function logFactsOf(context: PacketContext, zones: ZoneTable): FirewallLogFacts {
  const packet = context.originalPacket as IPv4Packet;
  const payload = packet.payload as {
    type?: string; sourcePort?: number; destinationPort?: number; flags?: Readonly<Record<string, boolean>>;
  } | null;
  const ported = payload?.type === 'tcp' || payload?.type === 'udp';

  return {
    protocol: protocolLabel(packet.protocol),
    ingressZone: zones.zoneOf(context.ingressPort) ?? context.ingressPort,
    egressZone: context.egressPort === undefined
      ? (context.egressZone ?? 'any')
      : zones.zoneOf(context.egressPort) ?? context.egressPort,
    sourceIP: packet.sourceIP.toString(),
    sourcePort: ported ? payload?.sourcePort ?? 0 : 0,
    destinationIP: packet.destinationIP.toString(),
    destinationPort: ported ? payload?.destinationPort ?? 0 : 0,
    ...(payload?.type === 'icmp' ? { icmpType: icmpTypeNumber((payload as ICMPPacket).icmpType), icmpCode: (payload as ICMPPacket).code } : {}),
    ...(payload?.type === 'tcp' && payload.flags !== undefined ? { tcpFlags: raisedFlags(payload.flags) } : {}),
  };
}

const TCP_FLAG_ORDER = ['fin', 'syn', 'rst', 'psh', 'ack', 'urg'];

function raisedFlags(flags: Readonly<Record<string, boolean>>): string {
  return TCP_FLAG_ORDER.filter((flag) => flags[flag]).map((flag) => flag.toUpperCase()).join(' ');
}

function protocolLabel(protocol: number): string {
  if (protocol === 6) return 'TCP';
  if (protocol === 17) return 'UDP';
  if (protocol === IP_PROTO_ICMP) return 'ICMP';
  return String(protocol);
}
