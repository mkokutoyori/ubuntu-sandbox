import {
  createIPv6Packet, createRouterSolicitation, IP_PROTO_ICMPV6, IPV6_ALL_ROUTERS_MULTICAST, type IPv6Address, type IPv6Packet, type MACAddress,
} from '../../core/types';

const HOP_LIMIT = 255;
const SOLICITATION_BYTES = 16;

export function routerSolicitationPacket(source: IPv6Address, mac: MACAddress): IPv6Packet {
  return createIPv6Packet(source, IPV6_ALL_ROUTERS_MULTICAST, IP_PROTO_ICMPV6, HOP_LIMIT, createRouterSolicitation(mac), SOLICITATION_BYTES);
}
