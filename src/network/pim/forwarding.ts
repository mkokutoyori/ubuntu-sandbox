import type { IPAddress, IPv4Packet } from '../core/types';
import { decrementForForwarding } from '../layers/internet/InternetLayer';
import type { PimAgent } from './PimAgent';

export type MulticastForwarding =
  | { readonly kind: 'none' }
  | { readonly kind: 'wrong-interface'; readonly expected: string }
  | { readonly kind: 'forward'; readonly packet: IPv4Packet; readonly interfaces: readonly string[] };

export function forwardingOf(pim: PimAgent, inPort: string, packet: IPv4Packet, interfaceTowards: (source: IPAddress) => string | undefined): MulticastForwarding {
  const route = pim.getMroute(packet.destinationIP.toString());
  if (route === undefined || route.outgoingInterfaces.size === 0) return { kind: 'none' };
  const expected = route.incomingInterface ?? interfaceTowards(packet.sourceIP);
  if (expected !== undefined && expected !== inPort) return { kind: 'wrong-interface', expected };
  const aged = decrementForForwarding(packet);
  if (aged.kind === 'expired') return { kind: 'none' };
  return { kind: 'forward', packet: aged.packet, interfaces: [...route.outgoingInterfaces].filter((iface) => iface !== inPort) };
}
