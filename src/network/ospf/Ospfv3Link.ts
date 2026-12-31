import type { IPv6DataPlane, IPv6RouteEntry } from '../devices/router/IPv6DataPlane';
import type { Port } from '../hardware/Port';
import {
  ETHERTYPE_IPV6, IP_PROTO_OSPF, IPv6Address, createIPv6Packet, type EthernetFrame, type IPv6Packet,
} from '../core/types';
import { ospfv3WireLength } from './Ospf3Wire';
import { protectOspfv3, type Ospfv3Authentication } from './Ospfv3Authentication';
import type { OSPFPacketHeader, OSPFRouteEntry, OSPFv3InterfaceAddress } from './types';

const LINK_HOP_LIMIT = 1;
export const VIRTUAL_LINK_HOP_LIMIT = 255;

export const OSPFV3_DISTANCE = 110;

export interface Ospfv3LinkHost {
  port(iface: string): Port | undefined;
  dataPlane(): IPv6DataPlane;
  sendFrame(iface: string, frame: EthernetFrame): void;
}

export interface Ospfv3Emission {
  readonly iface: string;
  readonly packet: OSPFPacketHeader;
  readonly destination: string;
  readonly virtualSource?: string;
  readonly association?: Ospfv3Authentication;
  readonly sequenceNumber: number;
}

export function sendOspfv3(host: Ospfv3LinkHost, emission: Ospfv3Emission): void {
  const { iface, packet, virtualSource, association } = emission;
  const port = host.port(iface);
  if (!port) return;
  const dataPlane = host.dataPlane();
  const destination = new IPv6Address(emission.destination);
  const egress = virtualSource === undefined ? null : dataPlane.resolveEgress(destination, virtualSource);
  const source = virtualSource === undefined ? port.getLinkLocalIPv6()?.withScopeId(null) : egress?.sourceIP;
  if (!source) return;

  const hopLimit = virtualSource === undefined ? LINK_HOP_LIMIT : VIRTUAL_LINK_HOP_LIMIT;
  const plain = createIPv6Packet(source, destination, IP_PROTO_OSPF, hopLimit, packet, ospfv3WireLength(packet));
  const payload: IPv6Packet = association ? protectOspfv3(association, plain, emission.sequenceNumber) : plain;

  if (egress) {
    host.sendFrame(egress.iface, { srcMAC: egress.port.getMAC(), dstMAC: egress.nextHopMAC, etherType: ETHERTYPE_IPV6, payload });
    return;
  }
  if (!destination.isMulticast()) {
    dataPlane.sendFrameNdpAware(iface, payload, destination);
    return;
  }
  host.sendFrame(iface, { srcMAC: port.getMAC(), dstMAC: destination.toMulticastMAC(), etherType: ETHERTYPE_IPV6, payload });
}

export function crossesVirtualLink(packet: IPv6Packet): boolean {
  return !packet.destinationIP.isMulticast() && !packet.destinationIP.isLinkLocal();
}

export function ospfv3AddressesOf(port: Port): OSPFv3InterfaceAddress[] {
  return port.getIPv6Addresses()
    .filter((entry) => !entry.address.isLinkLocal())
    .map((entry) => ({ address: entry.address.toString(), prefixLen: entry.prefixLength }));
}

export interface Ospfv3RouteInstallation {
  readonly permits: (network: string, prefixLength: number) => boolean;
  readonly owns?: (iface: string) => boolean;
  readonly replaces?: (iface: string) => boolean;
  readonly maximumPaths?: number;
  readonly distanceOf?: (routeType: string) => number;
}

export function installOspfv3Routes(
  dataPlane: IPv6DataPlane, routes: ReadonlyArray<OSPFRouteEntry>, installation: Ospfv3RouteInstallation,
): void {
  const { permits, owns = () => true, replaces = owns, maximumPaths = Infinity, distanceOf = () => OSPFV3_DISTANCE } = installation;
  const held = dataPlane.getRoutingTableInternal();
  const replaced = (route: IPv6RouteEntry) => route.type === 'ospf' && replaces(route.iface);
  const others = held.filter((route) => !replaced(route));
  const taken = new Map(others.filter((route) => (route.type === 'connected' || route.type === 'ospf') && owns(route.iface))
    .map((route) => [`${route.prefix}/${route.prefixLength}`, route.ad]));
  const kept = new Map(held.filter(replaced)
    .map((route) => [`${route.prefix}/${route.prefixLength}|${route.nextHop}|${route.iface}`, route.installedAtMs]));
  const installed: IPv6RouteEntry[] = [];
  for (const route of routes) {
    const prefixLength = Number(route.mask);
    const ad = distanceOf(route.routeType);
    if ((taken.get(`${route.network}/${prefixLength}`) ?? Infinity) <= ad || !permits(route.network, prefixLength)) continue;
    const nextHops = route.nextHops?.length ? route.nextHops : [route.nextHop];
    nextHops.slice(0, maximumPaths).forEach((nextHop, index) => {
      const iface = route.ifaces?.[index] ?? route.iface;
      installed.push({
        prefix: new IPv6Address(route.network),
        prefixLength,
        nextHop: nextHop ? new IPv6Address(nextHop) : null,
        iface,
        type: 'ospf',
        ad,
        metric: route.cost,
        routeType: route.routeType,
        installedAtMs: kept.get(`${route.network}/${prefixLength}|${nextHop || null}|${iface}`) ?? dataPlane.routeClockMs(),
      });
    });
  }
  dataPlane.setRoutingTable([...others, ...installed]);
}
