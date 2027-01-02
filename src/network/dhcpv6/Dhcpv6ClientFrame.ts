import { createIPv6Packet, ETHERTYPE_IPV6, IP_PROTO_UDP, IPv6Address, type EthernetFrame, type MACAddress, type UDPPacket } from '../core/types';
import { stampUdpChecksum } from '../layers/transport/UdpChecksum';
import { dhcpv6WireLength } from './Dhcpv6Codec';
import type { DHCPv6Packet } from './DHCPv6Packet';

const CLIENT_PORT = 546;
const SERVER_PORT = 547;
const UDP_HEADER_BYTES = 8;
const ALL_DHCP_RELAY_AGENTS_AND_SERVERS = 'ff02::1:2';

export function dhcpv6ClientFrame(message: DHCPv6Packet, source: IPv6Address, mac: MACAddress): EthernetFrame {
  const group = new IPv6Address(ALL_DHCP_RELAY_AGENTS_AND_SERVERS);
  const udp: UDPPacket = {
    type: 'udp', sourcePort: CLIENT_PORT, destinationPort: SERVER_PORT, length: UDP_HEADER_BYTES + dhcpv6WireLength(message), checksum: 0, payload: message,
  };
  const packet = createIPv6Packet(source, group, IP_PROTO_UDP, 1, stampUdpChecksum(udp, source.toString(), group.toString()), udp.length);
  return { srcMAC: mac, dstMAC: group.toMulticastMAC(), etherType: ETHERTYPE_IPV6, payload: packet };
}
