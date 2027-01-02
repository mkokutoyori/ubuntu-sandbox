import { ICMPV6_ECHO_REQUEST, icmpTypeNumber, IP_PROTO_ICMP, IP_PROTO_ICMPV6, IP_PROTO_TCP, IP_PROTO_UDP, UDP_PORT_IKE, UDP_PORT_IKE_NAT_T } from '@/network/core/types';
import type { LocalInTraffic } from '../../policy/LocalInPolicy';
import type { TunnelArrival } from '../../vpn/IpsecDataPlane';

export interface FarInterfaceDeps {
  ownerOf(address: string): string | undefined;
  addressHolderOf(iface: string): string;
  managementAccessPort(): string | undefined;
  holdsConnection(traffic: LocalInTraffic): boolean;
  snmpPort(): number;
}

const IKE_PORTS: readonly number[] = [UDP_PORT_IKE, UDP_PORT_IKE_NAT_T];

export class AsaFarInterface {
  constructor(private readonly deps: FarInterfaceDeps) {}

  admits(ingress: string, traffic: LocalInTraffic, arrival: TunnelArrival | undefined): boolean {
    const owner = this.deps.ownerOf(traffic.destIP);
    if (owner === undefined || owner === this.deps.addressHolderOf(ingress) || !this.opensAnExchange(traffic)) return true;
    return arrival !== undefined && traffic.protocol !== IP_PROTO_UDP && owner === this.deps.managementAccessPort();
  }

  private opensAnExchange(traffic: LocalInTraffic): boolean {
    const { protocol, destPort = 0, icmpType } = traffic;
    if (protocol === IP_PROTO_TCP) return !this.deps.holdsConnection(traffic);
    if (protocol === IP_PROTO_UDP) return IKE_PORTS.includes(destPort) || destPort === this.deps.snmpPort();
    if (protocol === IP_PROTO_ICMP) return icmpType === icmpTypeNumber('echo-request');
    return protocol === IP_PROTO_ICMPV6 && icmpType === ICMPV6_ECHO_REQUEST;
  }
}
