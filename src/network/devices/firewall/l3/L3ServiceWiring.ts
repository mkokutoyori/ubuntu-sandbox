import { IPv6Address } from '../../../core/types';
import type { EthernetFrame, MACAddress } from '../../../core/types';
import type { IEventBus } from '../../../../events/EventBus';
import type { TcpSocket, TcpStack } from '../../../tcp/TcpStack';
import { BGP_PORT } from '../../../bgp/messages';
import type { InterfaceTable } from './InterfaceTable';
import type { RouteTable } from './RouteTable';
import type { Port } from '../../../hardware/Port';
import type { IPv6DataPlane } from '../../router/IPv6DataPlane';
import {
  createFirewallRouting, routingPortFacts, type FirewallRouting,
} from '../routing/RoutingWiring';
import {
  createFirewallDhcp, dhcpDatagram, dhcpReplyDatagram, type FirewallDhcp,
} from './FirewallDhcp';
import { deliverToRoutingProtocol } from '../routing/RoutingWiring';
import type { FirewallDdns } from './FirewallDdns';
import type { DhcpDebug } from './DhcpDebug';
import { SdwanService } from '../sdwan/SdwanService';
import type { DialResult } from '../sdwan/SdwanHealthProbe';
import { HttpsClientSession } from '../../../http/https/HttpsClientSession';
import { parseRequest } from '../../../http/http1/Http1Wire';
import { CertificateVerifier } from '../../../pki/CertificateVerifier';
import { IPAddress, type IPv4Packet } from '../../../core/types';

export interface L3ServiceHost {
  readonly deviceId: string;
  hostname(): string;
  bus(): IEventBus;
  tcp(): TcpStack;
  vdomRoutes(vdom: string): RouteTable;
  vdomOfInterface(iface: string): string;
  routesOf(iface: string | undefined): RouteTable;
  interfaces(): InterfaceTable;
  port(iface: string): Port | undefined;
  resolvedMac(ip: string, iface: string): MACAddress | undefined;
  runsRoutingDaemons(): boolean;
  routesInterface(iface: string): boolean;
  speaksRoutingOn(iface: string): boolean;
  interfaceForwards(iface: string): boolean;
  emitFrame(iface: string, frame: EthernetFrame): void;
  emitArpAware(iface: string, packet: IPv4Packet, nextHop: IPAddress): void;
  ensureBfdSession(iface: string, neighborIp: string): void;
  ipv6DataPlane(): IPv6DataPlane;
  ports(): readonly Port[];
  interfaceIndex(iface: string): number;
  probeAddress(iface: string, address: string): boolean;
  assignAddress(iface: string, ip: string, mask: string): void;
  forward(iface: string, packet: IPv4Packet, gateway?: string): void;
  systemDnsServers?(): readonly string[];
  resolveName?(name: string): string | undefined;
  systemNtpServers?(): readonly string[];
  ddns?(): FirewallDdns;
  debug?(): DhcpDebug;
  now(): number;
}

export interface L3Services {
  routingOf(vdom: string): FirewallRouting;
  routings(): readonly FirewallRouting[];
  routingForInterface(iface: string): FirewallRouting;
  readonly dhcp: FirewallDhcp;
  readonly sdwan: SdwanService;
}

export function buildL3Services(host: L3ServiceHost): L3Services {
  const bgpAcceptors = new Map<string, (socket: TcpSocket) => void>();
  let bgpListening = false;
  const listenBgp = (vdom: string, accept: (socket: TcpSocket) => void): void => {
    bgpAcceptors.set(vdom, accept);
    if (bgpListening) return;
    bgpListening = true;
    host.tcp().listen(BGP_PORT, {
      onAccept: (socket) => {
        const ipv6 = IPv6Address.tryParse(socket.localIp);
        const owner = ipv6 === null ? host.interfaces().owningInterface(socket.localIp) : host.ipv6DataPlane().findInterfaceForIPv6(ipv6) ?? undefined;
        const accept = owner === undefined ? undefined : bgpAcceptors.get(host.vdomOfInterface(owner));
        if (accept) accept(socket); else socket.close();
      },
    });
  };

  const instances = new Map<string, FirewallRouting>();
  const routingOf = (vdom: string): FirewallRouting => {
    const known = instances.get(vdom);
    if (known) return known;
    const inVdom = (iface: string) => host.vdomOfInterface(iface) === vdom;
    const created = createFirewallRouting({
      deviceId: host.deviceId,
      hostname: () => host.hostname(),
      now: () => host.now(),
      bus: () => host.bus(),
      routes: () => host.vdomRoutes(vdom),
      connectedRoutes: () => host.interfaces().connectedRoutes().filter((route) => inVdom(route.iface)),
      interfaceAddresses: () => routingPortFacts(host.interfaces(), (n) => host.port(n), (n) => host.interfaceForwards(n))
        .filter((port) => inVdom(port.name) && host.speaksRoutingOn(port.name)),
      routesInterface: (iface) => host.routesInterface(iface),
      interfaceForwards: (iface) => host.interfaceForwards(iface),
      resolvedMac: (ip, iface) => host.resolvedMac(ip, iface),
      tcp: () => host.tcp(),
      egressToward: (ip) => {
        const route = host.vdomRoutes(vdom).lookup(ip);
        const local = route === undefined ? undefined : host.interfaces().get(route.iface)?.ip;
        return route === undefined || local === undefined ? null : { localIp: local, localIface: route.iface };
      },
      listenBgp: (accept) => { listenBgp(vdom, accept); },
      runsDaemons: () => host.runsRoutingDaemons(),
      emitFrame: (iface, frame) => { if (host.port(iface)) host.emitFrame(iface, frame); },
      emitArpAware: (iface, packet, nextHop) => { host.emitArpAware(iface, packet, nextHop); },
      ensureBfdSession: (iface, neighborIp) => { host.ensureBfdSession(iface, neighborIp); },
      ipv6: {
        dataPlane: () => host.ipv6DataPlane(),
        ports: () => host.ports().filter((port) => inVdom(port.getName())),
        interfaceIndex: (iface) => host.interfaceIndex(iface),
      },
    });
    instances.set(vdom, created);
    return created;
  };

  const dhcp = createFirewallDhcp({
    deviceId: host.deviceId,
    now: () => host.now(),
    hostname: () => host.hostname(),
    bus: () => host.bus(),
    interfaceAddress: (iface) => {
      const entry = host.interfaces().get(iface);
      return entry?.ip && entry.mask ? { ip: entry.ip, mask: entry.mask } : undefined;
    },
    portMac: (iface) => host.port(iface)?.getMAC(),
    emitFrame: (iface, frame) => { host.emitFrame(iface, frame); },
    addressInUse: (iface, address) => host.probeAddress(iface, address),
    leaseGranted: (iface, ip, mask) => { host.assignAddress(iface, ip, mask); },
    leaseRoute: (iface, gateway, distance) => {
      const routes = host.routesOf(iface);
      routes.removeStaticById(`dhcp:${iface}`);
      if (gateway) routes.addDefault(gateway, { id: `dhcp:${iface}`, distance });
    },
    leaseLost: (iface) => { host.routesOf(iface).removeStaticById(`dhcp:${iface}`); },
    systemDnsServers: () => host.systemDnsServers?.() ?? [],
    systemNtpServers: () => host.systemNtpServers?.() ?? [],
    ddns: () => host.ddns?.(),
    tcp: () => host.tcp(),
    debug: () => host.debug?.(),
    ownAddresses: () => host.interfaces().all()
      .map(entry => entry.ip)
      .filter((ip): ip is string => typeof ip === 'string' && ip.length > 0),
    sendToServer: (server, packet) => {
      const relaying = host.interfaces().owningInterface(packet.sourceIP.toString());
      const hop = host.routesOf(relaying).resolveNextHop(server.toString());
      if (!hop) return false;
      host.emitArpAware(hop.iface, packet, new IPAddress(hop.nextHop));
      return true;
    },
    interfaceOwning: (address) => host.interfaces().owningInterface(address) ?? null,
  });

  const sdwan = new SdwanService({
    send: (iface, packet, gateway) => { host.forward(iface, packet, gateway); },
    localIp: (iface) => host.interfaces().get(iface)?.ip,
    settle: () => Promise.resolve(),
    systemDnsServers: () => host.systemDnsServers?.() ?? [],
    resolveServer: name => host.resolveName?.(name),
    dial: (iface, server, port, request, secure) => {
      let response = '';
      const socket = host.tcp().connect(server, port, {
        iface,
        onData: (chunk) => { response += typeof chunk === 'string' ? chunk : new TextDecoder().decode(chunk); },
      });
      if (socket === null || socket.state !== 'established') {
        socket?.close();
        return Promise.resolve({ connected: false });
      }
      if (secure === true) return Promise.resolve(requestOverTls(host.tcp(), socket, server, port, request));
      if (request !== undefined) socket.write(request);
      socket.close();
      return Promise.resolve({ connected: true, response });
    },
  });

  return Object.freeze({
    routingOf,
    routings: () => [...instances.values()],
    routingForInterface: (iface: string) => routingOf(host.vdomOfInterface(iface)),
    dhcp,
    sdwan,
  });
}

function requestOverTls(tcp: TcpStack, socket: TcpSocket, server: string, port: number, request: string | undefined): DialResult {
  const session = new HttpsClientSession(tcp, server, port, { allowUntrustedPeer: true, verifier: new CertificateVerifier({ trustAnchors: [], clock: () => tcp.nowMs() }) });
  session.adopt(socket);
  const parsed = parseRequest(request ?? '');
  const answer = parsed.ok ? session.send(parsed.message) : undefined;
  socket.close();
  return answer?.ok === true ? { connected: true, response: `HTTP/1.1 ${answer.response?.statusCode} ` } : { connected: false };
}

export function claimedByControlPlane(
  services: L3Services, iface: string, packet: IPv4Packet, sourceMac: string,
): boolean {
  if (deliverToRoutingProtocol(services.routingForInterface(iface), iface, packet)) return true;

  const request = dhcpDatagram(packet);
  if (request) return services.dhcp.handleUdp(iface, packet, request);

  const reply = dhcpReplyDatagram(packet);
  if (reply) return services.dhcp.deliverToClient(iface, reply, sourceMac);

  return false;
}
