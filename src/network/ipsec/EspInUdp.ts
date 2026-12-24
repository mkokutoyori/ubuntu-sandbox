import { IP_PROTO_ESP, IP_PROTO_UDP, UDP_PORT_IKE_NAT_T, type ESPPacket, type IPv4Packet, type UDPPacket } from '../core/types';

export function espInUdp(packet: IPv4Packet): IPv4Packet | null {
  if (packet.protocol !== IP_PROTO_UDP) return null;
  const udp = packet.payload as UDPPacket | undefined;
  if (udp?.type !== 'udp' || udp.destinationPort !== UDP_PORT_IKE_NAT_T) return null;
  const esp = udp.payload as ESPPacket | undefined;
  return esp?.type === 'esp' ? { ...packet, protocol: IP_PROTO_ESP, payload: esp } : null;
}
