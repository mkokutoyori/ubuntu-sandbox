import {
  ETHERTYPE_ARP, ETHERTYPE_IPV4, IP_PROTO_ICMP, IP_PROTO_UDP, IPAddress, MACAddress,
  createIPv4Packet,
  type ARPPacket, type EthernetFrame, type ICMPPacket, type IPv4Packet, type UDPPacket,
} from '../../../core/types';
import { buildEchoReply } from '../../../icmp/IcmpEcho';

export function udpDatagram(
  source: string, destination: string,
  sourcePort: number, destinationPort: number, payload: unknown,
  payloadBytes = payload instanceof Uint8Array ? payload.length : 64,
): IPv4Packet {
  const udp: UDPPacket = {
    type: 'udp', sourcePort, destinationPort,
    length: 8 + payloadBytes, checksum: 0, payload,
  };
  return createIPv4Packet(
    new IPAddress(source), new IPAddress(destination),
    IP_PROTO_UDP, 64, udp, 8 + payloadBytes);
}

export interface BridgedFrame {
  readonly srcMAC: MACAddress;
  readonly dstMAC: MACAddress;
}

export interface EgressDeps {
  readonly nextHopFor: (iface: string, destination: string) => string | undefined;
  readonly resolvedMac: (ip: string, iface: string) => MACAddress | undefined;
  readonly buildRequest: (ip: string, iface: string) => ARPPacket | undefined;
  readonly emitArp: (request: ARPPacket, iface: string) => void;
  readonly awaited?: (resolved: boolean) => void;
  readonly portMac: (iface: string) => MACAddress;
}

export interface EgressHost {
  nextHopFor(iface: string, destination: string): string | undefined;
  resolvedMac(ip: string, iface: string): MACAddress | undefined;
  buildRequest(ip: string, iface: string): ARPPacket | undefined;
  portMac(iface: string): MACAddress;
  sendFrame(iface: string, frame: EthernetFrame): void;
  awaited?(resolved: boolean): void;
}

export function egressDepsOf(host: EgressHost): EgressDeps {
  return {
    nextHopFor: (iface, to) => host.nextHopFor(iface, to),
    resolvedMac: (ip, iface) => host.resolvedMac(ip, iface),
    buildRequest: (ip, iface) => host.buildRequest(ip, iface),
    emitArp: (request, iface) =>
      { host.sendFrame(iface, arpFrame(host.portMac(iface), request)); },
    portMac: (iface) => host.portMac(iface),
    awaited: (resolved) => { host.awaited?.(resolved); },
  };
}

export function buildEgressFrame(
  deps: EgressDeps, egressPort: string, packet: IPv4Packet,
  gateway?: string, bridged?: BridgedFrame,
): EthernetFrame | null {
  const destination = packet.destinationIP.toString();
  const nextHop = gateway ?? deps.nextHopFor(egressPort, destination) ?? destination;
  const mac = bridged?.dstMAC ?? resolveNextHopMac(deps, nextHop, egressPort);
  if (!mac) return null;

  return {
    srcMAC: bridged?.srcMAC ?? deps.portMac(egressPort),
    dstMAC: mac,
    etherType: ETHERTYPE_IPV4,
    payload: packet,
  };
}

export function resolveNextHopMac(
  deps: EgressDeps, nextHop: string, egressPort: string,
): MACAddress | undefined {
  const known = deps.resolvedMac(nextHop, egressPort);
  if (known) return known;

  const request = deps.buildRequest(nextHop, egressPort);
  if (!request) return undefined;

  deps.emitArp(request, egressPort);
  const answered = deps.resolvedMac(nextHop, egressPort);
  deps.awaited?.(answered !== undefined);
  return answered;
}

export function arpFrame(source: MACAddress, packet: ARPPacket): EthernetFrame {
  return {
    srcMAC: source,
    dstMAC: packet.operation === 'request' ? MACAddress.broadcast() : packet.targetMAC,
    etherType: ETHERTYPE_ARP,
    payload: packet,
  };
}

export function icmpEchoReply(packet: IPv4Packet, msOfDay: number): IPv4Packet | null {
  if (packet.protocol !== IP_PROTO_ICMP) return null;

  const icmp = packet.payload as ICMPPacket | undefined;
  if (icmp?.type !== 'icmp' || icmp.icmpType !== 'echo-request') return null;

  return buildEchoReply(packet, icmp, packet.destinationIP, 64, packet.flags, 0, msOfDay);
}
