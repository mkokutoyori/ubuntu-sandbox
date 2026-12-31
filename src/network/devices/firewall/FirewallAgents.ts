import type { EthernetFrame, IPAddress, IPv4Packet } from '../../core/types';
import type { UdpSendRequest } from '../../layers/transport/UdpEgress';
import { ikePortFor } from '../../ipsec/exchange/IkeWire';
import type { Port } from '../../hardware/Port';
import type { IEventBus } from '../../../events/EventBus';
import type { IScheduler } from '../../../events/Scheduler';
import type { ipv6TcpHost } from '../router/ipv6TcpHost';
import { TcpStack } from '../../tcp/TcpStack';
import { IPSecEngine } from '../../ipsec/IPSecEngine';
import type { CryptoMapHostPorts } from './vpn/CryptoMapDataPlane';
import { RadiusClientAgent } from '../../radius/RadiusClientAgent';
import { RadiusAccountingClient } from '../../radius/RadiusAccountingClient';
import { TacacsClientAgent } from '../../tacacs/TacacsClientAgent';
import type { RouterHostsTable } from '../router/dns/RouterHostsTable';

export interface FirewallAgentDeps {
  readonly id: string;
  readonly name: string;
  readonly hostname: () => string;
  readonly hostsTable: () => RouterHostsTable;
  readonly bus: () => IEventBus;
  readonly port: (name: string) => Port | undefined;
  readonly ports: () => Port[];
  readonly scheduler: () => IScheduler;
  readonly send: (port: string, frame: EthernetFrame) => void;
  readonly sendArpAware: (
    port: string, packet: IPv4Packet, nextHop: IPAddress) => void;
  readonly sendUdpDatagram: (request: UdpSendRequest) => boolean;
  readonly sourceAddressFor: (destination: IPAddress) => IPAddress | null;
  readonly sendUdp: (destIp: string, port: number, payload: unknown, destinationPort?: number) => boolean;
  readonly localIp: (iface: string) => string | null;
  readonly localIps: () => string[];
  readonly interfaceDown: (iface: string) => boolean;
  readonly egressFor: (peerIp: string) => string | undefined;
  readonly resolveRoute?: (targetIp: string, localIp?: string) => { iface: string; nextHopIp: string } | null;
  readonly virtualInterface?: (name: string) => { ip: string; mtu: number; up: boolean } | undefined;
  readonly isLocalAddress?: (ip: IPAddress) => boolean;
  readonly ipv6Tcp?: ReturnType<typeof ipv6TcpHost>;
  readonly cryptoMaps?: CryptoMapHostPorts;
}

export interface FirewallAgents {
  readonly tcp: TcpStack;
  readonly ipsec: IPSecEngine;
  readonly radius: RadiusClientAgent;
  readonly radiusAccounting: RadiusAccountingClient;
  readonly tacacs: TacacsClientAgent;
}

const NAT_T_PORT = 4500;

export function buildFirewallAgents(deps: FirewallAgentDeps): FirewallAgents {
  const host = {
    id: deps.id,
    name: deps.name,
    getHostname: deps.hostname,
    getName: () => deps.name,
    _getHostnameInternal: deps.hostname,
    _getHostsTable: deps.hostsTable,
    _sendIkeUdp: (destIp: string, payload: unknown, destinationPort?: number) =>
      deps.sendUdp(destIp, ikePortFor(payload), payload, destinationPort),
    _sendNatTKeepalive: (destIp: string) =>
      deps.sendUdp(destIp, NAT_T_PORT,
        { type: 'nat-t-keepalive', bytes: new Uint8Array([0xff]) }),
    _ipsecLocalIp: deps.localIp,
    _ipsecLocalIps: deps.localIps,
    _ipsecInterfaceDown: deps.interfaceDown,
    _ipsecEgressInterfaceFor: deps.egressFor,
    _ipsecInterfaceMtu: (iface: string) => deps.port(iface)?.getMTU(),
    _ikeRsaProvider: () => null,
    getPort: deps.port,
    getPorts: deps.ports,
    sendFrame: deps.send,
    sendIpv4FrameArpAware: deps.sendArpAware,
    sendUdpDatagram: deps.sendUdpDatagram,
    sourceAddressFor: deps.sourceAddressFor,
    resolveRoute: deps.resolveRoute,
    virtualInterface: deps.virtualInterface,
    isLocalAddress: deps.isLocalAddress,
    ...deps.ipv6Tcp,
    ...deps.cryptoMaps,
  };

  const tcp = new TcpStack(host, deps.bus, deps.scheduler);
  tcp.start();

  const ipsec = new IPSecEngine(host);
  ipsec.setEventBus(deps.bus());
  ipsec.setScheduler(deps.scheduler());
  ipsec.start();

  const radius = new RadiusClientAgent(host, deps.bus, deps.scheduler);
  radius.start();

  const radiusAccounting = new RadiusAccountingClient(host, deps.bus, deps.scheduler);
  radiusAccounting.start();

  const tacacs = new TacacsClientAgent(host, deps.bus, () => tcp, deps.scheduler);
  tacacs.start();

  return { tcp, ipsec, radius, radiusAccounting, tacacs };
}
