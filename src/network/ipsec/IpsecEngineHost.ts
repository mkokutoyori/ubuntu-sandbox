import { IPAddress, UDP_PORT_IKE_NAT_T } from '../core/types';
import { ikePortFor } from './exchange/IkeWire';
import { RouterHostsTable } from '../devices/router/dns/RouterHostsTable';
import type { IPSecEngine } from './IPSecEngine';

export interface IpsecClientHostPort {
  readonly id: string;
  readonly name: string;
  hostname(): string;
  localAddresses(): IPAddress[];
  interfaceAddress(iface: string): IPAddress | null;
  interfaceDown(iface: string): boolean;
  interfaceMtu(iface: string): number | undefined;
  egressInterfaceFor(destination: IPAddress): string | undefined;
  sendUdp(destination: IPAddress, port: number, payload: unknown, destinationPort?: number): boolean;
}

export function ipsecEngineHostFor(host: IpsecClientHostPort): ConstructorParameters<typeof IPSecEngine>[0] {
  const hostsTable = new RouterHostsTable();
  return {
    id: host.id,
    name: host.name,
    getName: () => host.name,
    _getHostnameInternal: () => host.hostname(),
    _getHostsTable: () => hostsTable,
    _sendIkeUdp: (destIp: string, payload: unknown, destinationPort?: number) =>
      host.sendUdp(new IPAddress(destIp), ikePortFor(payload), payload, destinationPort),
    _sendNatTKeepalive: (destIp: string) => host.sendUdp(new IPAddress(destIp), UDP_PORT_IKE_NAT_T,
      { type: 'nat-t-keepalive', bytes: new Uint8Array([0xff]) }),
    _ipsecLocalIp: (iface: string) => host.interfaceAddress(iface)?.toString() ?? null,
    _ipsecLocalIps: () => host.localAddresses().map(address => address.toString()),
    _ipsecInterfaceDown: (iface: string) => host.interfaceDown(iface),
    _ipsecEgressInterfaceFor: (peerIp: string) => host.egressInterfaceFor(new IPAddress(peerIp)),
    _ipsecInterfaceMtu: (iface: string) => host.interfaceMtu(iface),
    _ikeRsaProvider: () => null,
  };
}
