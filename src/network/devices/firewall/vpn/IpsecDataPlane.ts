import type { IPSecEngine } from '../../../ipsec/IPSecEngine';
import { espInUdp } from '../../../ipsec/EspInUdp';
import { IP_PROTO_ESP, type ESPPacket, type IPv4Packet } from '../../../core/types';
import { inSameSubnet } from '../../../core/ip';
import type { RouteTable } from '../l3/RouteTable';
import type { IpsecTunnelTable, Phase2Tunnel } from './IpsecTunnelTable';
import { cryptoEntriesFor, cryptoEntryFor } from './IpsecProgramming';

export interface TunnelEncryption {
  readonly egressInterface: string;
  readonly packets: readonly IPv4Packet[];
}

export interface TunnelArrival {
  readonly peer: string;
  readonly byCryptoMap: boolean;
}

export interface TunnelDecryption {
  readonly arrival: TunnelArrival;
  readonly tunnel: string;
  readonly inner: IPv4Packet;
}

export interface SealedLeg {
  readonly iface: string;
  readonly packet: IPv4Packet;
  readonly gateway?: string;
}

export type DialupPeerResolver = (tunnel: string, address: string) => string | undefined;

export function sealedLegs(
  engine: IPSecEngine, tunnels: IpsecTunnelTable, routes: RouteTable,
  tunnelName: string, packet: IPv4Packet, peerOf?: DialupPeerResolver,
): readonly SealedLeg[] {
  const sealed = encryptForTunnel(engine, tunnels, tunnelName, packet, peerOf);
  if (!sealed) return [];

  return sealed.packets.map(outer => ({
    iface: sealed.egressInterface,
    packet: outer,
    gateway: routes.resolveNextHop(outer.destinationIP.toString())?.nextHop,
  }));
}

export function encryptForTunnel(
  engine: IPSecEngine, tunnels: IpsecTunnelTable,
  tunnelName: string, packet: IPv4Packet, peerOf?: DialupPeerResolver,
): TunnelEncryption | null {
  const tunnel = tunnels.getPhase1(tunnelName);
  if (!tunnel || tunnel.policyBased || tunnel.boundInterface.length === 0) return null;

  const selectors = tunnels.selectorsOf(tunnelName);
  const admitting = selectors.findIndex(selector => selectorAdmits(selector, packet));
  if (selectors.length > 0 && admitting < 0) return null;

  const entry = cryptoEntryFor(engine, tunnelName, Math.max(0, admitting));
  if (!entry) return null;

  const dialupPeer = tunnel.type === 'dynamic' ? peerOf?.(tunnelName, packet.destinationIP.toString()) : undefined;
  const declaredPeers = entry.peers;
  if (dialupPeer !== undefined) entry.peers = [dialupPeer];
  const encapsulated = engine.processOutbound(packet, tunnel.boundInterface, entry);
  entry.peers = declaredPeers;
  if (!encapsulated || encapsulated.length === 0) {
    if (engine.lastEncapICMP === null) tunnels.markDown(tunnelName, 'negotiation failed');
    return null;
  }

  tunnels.markUp(tunnelName, engine.getIPSecSAs(dialupPeer ?? tunnel.remoteGateway)[0]?.natT === true);
  tunnels.recordTraffic(tunnelName, 'out', packet.totalLength);
  return { egressInterface: tunnel.boundInterface, packets: encapsulated };
}

export function decryptFromTunnel(
  engine: IPSecEngine, tunnels: IpsecTunnelTable, packet: IPv4Packet,
): TunnelDecryption | null {
  const sealed = espInUdp(packet) ?? packet;
  if (sealed.protocol !== IP_PROTO_ESP) return null;

  const inner = engine.processInboundESP(sealed);
  if (!inner) return null;

  const peer = engine.peerOfInboundSpi((sealed.payload as ESPPacket).spi) ?? packet.sourceIP.toString();
  const candidates = tunnels.all().filter(entry => !entry.policyBased);
  const negotiated = engine.negotiatedEntryFor(peer);
  const tunnel = candidates.find(entry => entry.remoteGateway === peer)
    ?? (negotiated === undefined ? undefined : candidates.find(entry => cryptoEntriesFor(engine, entry.name).includes(negotiated)))
    ?? candidates.find(entry => entry.type === 'dynamic');
  if (!tunnel) {
    const iface = negotiated === undefined || !engine.hasSelectors(negotiated) ? undefined : engine.interfaceApplying(negotiated);
    return iface === undefined ? null : { tunnel: iface, inner, arrival: { peer, byCryptoMap: true } };
  }

  tunnels.markUp(tunnel.name, engine.getIPSecSAs(peer)[0]?.natT === true);
  tunnels.recordTraffic(tunnel.name, 'in', inner.totalLength);
  return { tunnel: tunnel.name, inner, arrival: { peer, byCryptoMap: false } };
}

function selectorAdmits(selector: Phase2Tunnel, packet: IPv4Packet): boolean {
  return subnetAdmits(selector.sourceSubnet, selector.sourceMask, packet.sourceIP.toString())
    && subnetAdmits(
      selector.destinationSubnet, selector.destinationMask, packet.destinationIP.toString());
}

function subnetAdmits(network: string, mask: string, address: string): boolean {
  if (network === '0.0.0.0' && (mask === '0.0.0.0' || mask === '')) return true;
  return inSameSubnet(network, address, mask);
}
