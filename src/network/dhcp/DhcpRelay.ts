import { IP_PROTO_UDP, IPAddress, createIPv4Packet, type IPv4Packet, type UDPPacket } from '../core/types';
import { DHCP_SERVER_PORT } from '../core/WellKnownPorts';
import type { IEventBus } from '../../events/EventBus';
import { DHCP_OPTION, DHCP_WIRE_BYTES, type DHCPPacket } from './DHCPPacket';
import { dhcpDirectRoute, type DhcpDirectRoute } from './DhcpServerExchange';

const MAX_RELAY_HOPS = 16;
const UNRELAYED = '0.0.0.0';

export interface DhcpRelayHost {
  readonly deviceId: string;
  hostname(): string;
  bus(): IEventBus;
  interfaceAddress(iface: string): IPAddress | null;
  interfaceOwning(address: string): string | null;
  sendToServer(server: IPAddress, packet: IPv4Packet): boolean;
  deliverReply(iface: string, reply: DHCPPacket, route: DhcpDirectRoute): void;
  relayInformationOption(): boolean;
  trustsRelayInformation?(iface: string): boolean;
  countForward(): void;
  countReply(): void;
  countDrop(): void;
}

export function relayDhcpRequest(
  host: DhcpRelayHost, inIface: string, request: DHCPPacket, servers: readonly string[],
): void {
  const inIp = host.interfaceAddress(inIface);
  if (!inIp) return;
  const untrusted = request.giaddr === UNRELAYED && request.getOption(DHCP_OPTION.RELAY_AGENT_INFORMATION) !== undefined && host.trustsRelayInformation?.(inIface) === false;
  if (untrusted || request.hops >= MAX_RELAY_HOPS) {
    host.countDrop();
    host.bus().publish({
      topic: 'dhcp.relay.dropped',
      payload: {
        deviceId: host.deviceId, hostname: host.hostname(),
        iface: inIface, reason: untrusted ? 'untrusted-relay-information' : 'hops-exceeded', hops: request.hops,
        clientMac: request.chaddr,
      },
    });
    return;
  }
  request.hops++;
  if (request.giaddr === UNRELAYED) request.giaddr = inIp.toString();
  let option82: { circuitId: string; remoteId: string } | null = null;
  if (host.relayInformationOption()) {
    option82 = { circuitId: inIface, remoteId: host.hostname() };
    request.setOption(82, option82);
  }
  host.countForward();
  host.bus().publish({
    topic: 'dhcp.relay.forwarded',
    payload: {
      deviceId: host.deviceId, hostname: host.hostname(),
      iface: inIface, giaddr: request.giaddr, helpers: [...servers],
      clientMac: request.chaddr, hops: request.hops,
      circuitId: option82?.circuitId ?? null,
      remoteId: option82?.remoteId ?? null,
    },
  });
  for (const server of servers) {
    const udp: UDPPacket = {
      type: 'udp', sourcePort: DHCP_SERVER_PORT, destinationPort: DHCP_SERVER_PORT,
      length: 8 + DHCP_WIRE_BYTES, checksum: 0, payload: request,
    };
    host.sendToServer(new IPAddress(server),
      createIPv4Packet(new IPAddress(request.giaddr), new IPAddress(server), IP_PROTO_UDP, 64, udp, 8 + DHCP_WIRE_BYTES));
  }
}

export function relayDhcpReply(host: DhcpRelayHost, reply: DHCPPacket): boolean {
  const iface = host.interfaceOwning(reply.giaddr);
  if (!iface) return false;
  reply.removeOption(82);
  host.deliverReply(iface, reply, dhcpDirectRoute(reply, reply.ciaddr));
  host.countReply();
  host.bus().publish({
    topic: 'dhcp.relay.reply-forwarded',
    payload: {
      deviceId: host.deviceId, hostname: host.hostname(),
      iface, messageType: reply.getMessageType(), clientMac: reply.chaddr, assignedIp: reply.yiaddr,
    },
  });
  return true;
}
