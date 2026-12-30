import type { IPSecEngine } from '../../../ipsec/IPSecEngine';
import type { ReverseRoute } from '../../../ipsec/ReverseRoute';
import { IP_PROTO_UDP, UDP_PORT_IKE, UDP_PORT_IKE_NAT_T, type IPv4Packet, type UDPPacket } from '../../../core/types';
import type { LearnedRouteRecord, RouteTable } from '../l3/RouteTable';
import type { TreatedFlow } from '../session/FlowTreatment';
import type { SealedLeg } from './IpsecDataPlane';

export const REVERSE_ROUTE_SOURCE = 'vpn';

export interface CryptoAccessEntry {
  readonly action: 'permit' | 'deny';
  readonly srcIP: string;
  readonly srcWildcard: string;
  readonly dstIP: string;
  readonly dstWildcard: string;
  readonly protocol: number;
  readonly srcPort: number;
  readonly dstPort: number;
}

export interface CryptoAccessList {
  readonly name: string;
  readonly entries: readonly CryptoAccessEntry[];
}

export interface CryptoMapPolicy {
  protects(accessList: string, packet: IPv4Packet): boolean;
  accessLists(): readonly CryptoAccessList[];
  negotiatesOn(iface: string, version: 1 | 2): boolean;
  bypassesInterfaceRules(): boolean;
  admitsTunnelled(peer: string, flowFromPeer: TreatedFlow): boolean;
}

export interface CryptoMapHostPorts {
  evaluateACLByName(name: string, packet: IPv4Packet): 'permit' | 'deny';
  _getAccessListsInternal(): readonly CryptoAccessList[];
  _ikeServes(iface: string, version: 1 | 2): boolean;
  _installReverseRoutes(routes: readonly ReverseRoute[]): void;
}

export function cryptoMapHostPorts(
  policy: () => CryptoMapPolicy | undefined, install: (routes: readonly ReverseRoute[]) => void,
): CryptoMapHostPorts {
  return {
    evaluateACLByName: (name, packet) => (policy()?.protects(name, packet) === true ? 'permit' : 'deny'),
    _getAccessListsInternal: () => policy()?.accessLists() ?? [],
    _ikeServes: (iface, version) => policy()?.negotiatesOn(iface, version) ?? true,
    _installReverseRoutes: install,
  };
}

export function reverseRouteRecords(
  routes: readonly ReverseRoute[], egressTowards: (peer: string) => string | undefined,
): readonly LearnedRouteRecord[] {
  return routes.flatMap((route) => {
    const nextHop = route.nextHop.toString();
    const iface = egressTowards(nextHop);
    return iface === undefined ? [] : [{
      network: route.network.toString(), mask: route.mask.toString(), nextHop,
      options: { iface, distance: route.distance },
    }];
  });
}

function negotiatesIke(packet: IPv4Packet, owns: (address: string) => boolean): boolean {
  if (packet.protocol !== IP_PROTO_UDP || !owns(packet.sourceIP.toString())) return false;
  const port = (packet.payload as UDPPacket | undefined)?.sourcePort;
  return port === UDP_PORT_IKE || port === UDP_PORT_IKE_NAT_T;
}

export function sealByCryptoMap(
  engine: IPSecEngine, routes: RouteTable, owns: (address: string) => boolean, iface: string, packet: IPv4Packet,
): readonly SealedLeg[] | null {
  if (negotiatesIke(packet, owns)) return null;
  const entry = engine.findMatchingCryptoEntry(packet, iface);
  if (entry === null || !engine.hasSelectors(entry) || engine.awaitsItsPeer(entry, packet)) return null;
  if (entry.peers.length === 0 && entry.peerList === undefined) return [];
  return (engine.processOutbound(packet, iface, entry) ?? []).map((outer) => ({
    iface, packet: outer, gateway: routes.resolveNextHop(outer.destinationIP.toString())?.nextHop,
  }));
}

export function peerProtecting(engine: IPSecEngine, iface: string, packet: IPv4Packet): string | undefined {
  const entry = engine.findMatchingCryptoEntry(packet, iface);
  if (entry === null || !engine.hasSelectors(entry) || engine.awaitsItsPeer(entry, packet)) return undefined;
  return engine.peerCovering(entry, packet) ?? entry.peers.find((peer) => engine.hasIkeSA(peer)) ?? entry.peers[0];
}

export function seenFromPeer(flow: TreatedFlow): TreatedFlow {
  return {
    ...flow, ingressInterface: flow.egressInterface, egressInterface: flow.ingressInterface,
    sourceIP: flow.destIP, destIP: flow.sourceIP, sourcePort: flow.destPort, destPort: flow.sourcePort,
  };
}
