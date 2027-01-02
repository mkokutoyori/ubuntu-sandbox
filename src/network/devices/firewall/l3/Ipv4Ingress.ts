import { IP_PROTO_GRE } from '../../../gre/types';
import { espInUdp } from '../../../ipsec/EspInUdp';
import { IP_PROTO_ESP, type EthernetFrame, type IPv4Packet } from '../../../core/types';
import type { TunnelArrival } from '../vpn/IpsecDataPlane';
import { getPacketDstPort } from '../../../nat/rewrite';
import type { VdomContext } from '../vdom/VdomRegistry';
import type { CaptivePortalRedirect } from '../auth/CaptivePortalRedirect';
import { claimedByControlPlane, type L3Services } from './L3ServiceWiring';
import { icmpErrorFlowKey, flowKeyFromPacket } from '../session/FlowKey';

export interface Decapsulation {
  readonly tunnel: string;
  readonly inner: IPv4Packet;
  readonly arrival?: TunnelArrival;
}

export type IngressDecision =
  | { kind: 'consumed' }
  | { kind: 'decapsulated'; tunnel: string; inner: IPv4Packet; arrival?: TunnelArrival }
  | { kind: 'local' }
  | { kind: 'transit' };

export interface Ipv4IngressHost {
  readonly l3: L3Services;
  readonly captivePortal: CaptivePortalRedirect;
  servicePortOf(iface: string): string;
  ownsAddress(vdom: VdomContext, address: string): boolean;
  decapsulate(vdom: VdomContext, packet: IPv4Packet): Decapsulation | null;
  hasSession(vdom: VdomContext, packet: IPv4Packet): boolean;
  destinedToSelf(vdom: VdomContext, packet: IPv4Packet): boolean;
  destinationIsTranslated(iface: string, packet: IPv4Packet): boolean;
}

export interface IngressWiring {
  readonly l3: L3Services;
  readonly captivePortal: CaptivePortalRedirect;
  readonly interfaces: { owningInterface(address: string, among?: (iface: string) => boolean): string | undefined };
  servicePortOf(iface: string): string;
  vdomOf(iface: string): VdomContext;
  decapsulate(vdom: VdomContext, packet: IPv4Packet): Decapsulation | null;
}

export function ingressHostOf(wiring: IngressWiring): Ipv4IngressHost {
  return {
    l3: wiring.l3,
    captivePortal: wiring.captivePortal,
    servicePortOf: (iface) => wiring.servicePortOf(iface),
    ownsAddress: (vdom, a) => ownedIn(wiring, vdom, a),
    decapsulate: (vdom, p) => wiring.decapsulate(vdom, p),
    hasSession: (vdom, p) => {
      if (vdom.sessions.lookup(flowKeyFromPacket(p)) !== undefined) return true;
      const related = icmpErrorFlowKey(p);
      return related !== undefined && vdom.sessions.lookup(related) !== undefined;
    },
    destinedToSelf: (vdom, p) => destinedToSelf(wiring, vdom, p),
    destinationIsTranslated: (iface, p) =>
      destinationIsTranslated(wiring.vdomOf(iface), iface, p),
  };
}

function destinedToSelf(
  wiring: IngressWiring, vdom: VdomContext, packet: IPv4Packet,
): boolean {
  const destination = packet.destinationIP.toString();
  if (vdom.settings.opmode === 'transparent') return vdom.settings.manageIP === destination;
  return ownedIn(wiring, vdom, destination);
}

function ownedIn(wiring: IngressWiring, vdom: VdomContext, address: string): boolean {
  return wiring.interfaces.owningInterface(address, (iface) => wiring.vdomOf(iface).name === vdom.name) !== undefined;
}

function destinationIsTranslated(
  vdom: VdomContext, portName: string, packet: IPv4Packet,
): boolean {
  const { sourceIP, destinationIP } = packet;
  if (vdom.expectedFlows.peek(packet.protocol, sourceIP.toString(), destinationIP.toString(), getPacketDstPort(packet))?.deliverTo !== undefined) return true;
  return vdom.nat.hasInboundRule(packet, {
    ingressZone: vdom.zones.zoneOf(portName) ?? portName, egressZone: '',
    ingressInterface: portName, egressInterface: '',
  });
}

export function classifyIpv4(
  host: Ipv4IngressHost, iface: string, vdom: VdomContext,
  packet: IPv4Packet, frame?: EthernetFrame,
): IngressDecision {
  if (claimedByControlPlane(host.l3, host.servicePortOf(iface), packet, frame?.srcMAC.toString() ?? '')) {
    return { kind: 'consumed' };
  }

  if (host.captivePortal.claims(iface, packet)) {
    host.captivePortal.capture(iface, packet);
    return { kind: 'consumed' };
  }

  if ((packet.protocol === IP_PROTO_ESP || packet.protocol === IP_PROTO_GRE || espInUdp(packet) !== null)
    && host.ownsAddress(vdom, packet.destinationIP.toString())) {
    const opened = host.decapsulate(vdom, packet);
    return opened === null
      ? { kind: 'consumed' }
      : { kind: 'decapsulated', ...opened };
  }

  if (!host.hasSession(vdom, packet)
    && host.destinedToSelf(vdom, packet)
    && !host.destinationIsTranslated(iface, packet)) {
    return { kind: 'local' };
  }
  return { kind: 'transit' };
}
