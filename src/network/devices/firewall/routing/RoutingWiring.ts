import {
  IP_PROTO_EIGRP, IP_PROTO_OSPF,
  type EthernetFrame, type IPv4Packet, MACAddress, type IPAddress,
} from '../../../core/types';
import type { IEventBus } from '../../../../events/EventBus';
import type { ConnectedRoute, InterfaceTable } from '../l3/InterfaceTable';
import type { Port } from '../../../hardware/Port';
import type { RouteTable } from '../l3/RouteTable';
import { isEigrpPacket } from '../../../eigrp/packets';
import type { TcpSocket, TcpStack } from '../../../tcp/TcpStack';
import { FirewallRouting, ripPacketOf, type FirewallRoutingDeps, type RoutingPortFacts } from './FirewallRouting';

export type { FirewallRouting };

export interface RoutingWiringHost {
  readonly deviceId: string;
  hostname(): string;
  now(): number;
  runsDaemons(): boolean;
  routesInterface(iface: string): boolean;
  interfaceForwards(iface: string): boolean;
  bus(): IEventBus;
  routes(): RouteTable;
  connectedRoutes(): readonly ConnectedRoute[];
  interfaceAddresses(): readonly RoutingPortFacts[];
  resolvedMac(ip: string, iface: string): MACAddress | undefined;
  emitFrame(iface: string, frame: EthernetFrame): void;
  emitArpAware(iface: string, packet: IPv4Packet, nextHop: IPAddress): void;
  tcp(): TcpStack;
  egressToward?(ip: string): { localIp: string; localIface: string } | null;
  listenBgp(accept: (socket: TcpSocket) => void): void;
  ensureBfdSession(iface: string, neighborIp: string): void;
  ipv6: FirewallRoutingDeps['ipv6'];
}

export function createFirewallRouting(host: RoutingWiringHost): FirewallRouting {
  return new FirewallRouting({
    deviceId: host.deviceId,
    hostname: () => host.hostname(),
    now: () => host.now(),
    bus: () => host.bus(),
    ports: () => host.interfaceAddresses(),
    runsDaemons: () => host.runsDaemons(),
    sendFrame: (iface, frame) => { if (host.runsDaemons()) host.emitFrame(iface, frame); },
    sendArpAware: (iface, packet, nextHop) => { if (host.runsDaemons()) host.emitArpAware(iface, packet, nextHop); },
    connectedRoutes: () => host.connectedRoutes(),
    selectedRoutes: () => host.routes().selected()
      .filter((route) => route.kind !== 'connected' || (host.routesInterface(route.iface) && host.interfaceForwards(route.iface))),
    replaceRoutes: (source, routes) => {
      host.routes().replaceSourceRoutes(source, routes.map((route) => ({
        network: route.network,
        mask: route.mask,
        nextHop: route.nextHop,
        options: {
          iface: route.iface || undefined,
          distance: route.distance,
          metric: route.metric,
          routeType: route.routeType,
        },
      })));
    },
    replaceRoute: (route) => {
      host.routes().replaceLearned(route.source, route.network, route.mask, route.nextHop, {
        iface: route.iface || undefined,
        distance: route.distance,
        metric: route.metric,
        routeType: route.routeType,
      });
    },
    withdrawRoute: (source, network, mask) => { host.routes().withdrawLearned(source, network, mask); },
    removeRoutes: (source) => { host.routes().removeStaticsBySource(source); },
    resolvedMac: (ip, iface) => host.resolvedMac(ip, iface),
    nextHopTowards: (ip) => host.routes().resolveNextHop(ip),
    tcp: () => host.tcp(),
    egressToward: host.egressToward === undefined ? undefined : (ip) => host.egressToward!(ip),
    listenBgp: (accept) => { host.listenBgp(accept); },
    ensureBfdSession: (iface, neighborIp) => { host.ensureBfdSession(iface, neighborIp); },
    ipv6: host.ipv6,
  });
}

export function deliverToRoutingProtocol(
  routing: FirewallRouting, portName: string, packet: IPv4Packet,
): boolean {
  if (packet.protocol === IP_PROTO_OSPF) {
    if (!routing.hears(packet)) return false;
    routing.receiveOspf(portName, packet.sourceIP.toString(), packet.payload as never);
    return true;
  }

  if (packet.protocol === IP_PROTO_EIGRP) {
    if (isEigrpPacket(packet.payload)) routing.receiveEigrp(portName, packet.sourceIP, packet.destinationIP, packet.payload);
    return true;
  }

  const rip = ripPacketOf(packet);
  if (!rip) return false;

  routing.receiveRip(portName, packet.sourceIP, rip);
  return true;
}

const LOOPBACK_MAC = new MACAddress('00:00:00:00:00:00');

export function routingPortFacts(
  interfaces: InterfaceTable, portOf: (name: string) => Port | undefined, forwards: (name: string) => boolean,
): readonly RoutingPortFacts[] {
  const facts: RoutingPortFacts[] = [];
  for (const iface of interfaces.all()) {
    const port = portOf(iface.name);
    const loopback = interfaces.isLoopback(iface.name);
    if ((!port && !loopback) || !iface.ip || !iface.mask) continue;
    facts.push({
      name: iface.name, ip: iface.ip, mask: iface.mask, mac: port?.getMAC() ?? LOOPBACK_MAC, loopback,
      bandwidthKbps: port?.getEffectiveBandwidthKbps(), delayUsec: port?.getDelayUs(),
      up: loopback ? interfaces.isUp(iface.name) : forwards(iface.name),
    });
  }
  return Object.freeze(facts);
}
