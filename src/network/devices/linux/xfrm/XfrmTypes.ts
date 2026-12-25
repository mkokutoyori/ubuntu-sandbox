import { IPAddress, IP_PROTO_ICMP, IP_PROTO_TCP, IP_PROTO_UDP, SubnetMask, icmpTypeNumber } from '../../../core/types';
import type { ICMPPacket, IPv4Packet, UDPPacket } from '../../../core/types';

export type XfrmDirection = 'in' | 'out' | 'fwd';
export type XfrmMode = 'transport' | 'tunnel';
export type XfrmAction = 'allow' | 'block';
export type XfrmStateFlag = 'noecn' | 'decap-dscp' | 'nopmtudisc' | 'wildrecv' | 'icmp' | 'af-unspec' | 'align4' | 'esn';

export const XFRM_STATE_FLAGS: readonly XfrmStateFlag[] = Object.freeze([
  'noecn', 'decap-dscp', 'nopmtudisc', 'wildrecv', 'icmp', 'af-unspec', 'align4', 'esn',
]);

export interface XfrmSelector {
  readonly specified: boolean;
  readonly source: IPAddress;
  readonly sourcePrefix: number;
  readonly destination: IPAddress;
  readonly destinationPrefix: number;
  readonly protocol: number;
  readonly sourcePort: number | null;
  readonly destinationPort: number | null;
  readonly device: string | null;
}

export const ANY_ADDRESS = new IPAddress('0.0.0.0');

export const ANY_SELECTOR: XfrmSelector = Object.freeze({
  specified: true, source: ANY_ADDRESS, sourcePrefix: 0, destination: ANY_ADDRESS, destinationPrefix: 0,
  protocol: 0, sourcePort: null, destinationPort: null, device: null,
});

export type XfrmAlgorithm =
  | { readonly kind: 'enc'; readonly name: string; readonly key: string }
  | { readonly kind: 'auth-trunc'; readonly name: string; readonly key: string; readonly truncationBits: number }
  | { readonly kind: 'aead'; readonly name: string; readonly key: string; readonly icvBits: number };

export interface XfrmEncapsulation {
  readonly sourcePort: number;
  readonly destinationPort: number;
  readonly originalAddress: IPAddress;
}

export interface XfrmLimits {
  readonly softBytes: number;
  readonly hardBytes: number;
  readonly softPackets: number;
  readonly hardPackets: number;
  readonly softAddSeconds: number;
  readonly hardAddSeconds: number;
  readonly softUseSeconds: number;
  readonly hardUseSeconds: number;
}

export const NO_LIMITS: XfrmLimits = Object.freeze({
  softBytes: Infinity, hardBytes: Infinity, softPackets: Infinity, hardPackets: Infinity,
  softAddSeconds: 0, hardAddSeconds: 0, softUseSeconds: 0, hardUseSeconds: 0,
});

export interface XfrmCounters {
  readonly bytes: number;
  readonly packets: number;
  readonly usedAtMs: number | null;
  readonly inboundSequence: number;
  readonly outboundSequence: number;
  readonly inboundSequenceHigh: number;
  readonly outboundSequenceHigh: number;
  readonly replayBitmap: readonly number[];
  readonly replayed: number;
  readonly integrityFailures: number;
}

export interface XfrmSealed {
  readonly packets: readonly IPv4Packet[];
  readonly pathMtu: number | null;
}

export interface XfrmCarrier {
  seal(packet: IPv4Packet): XfrmSealed;
  open(outer: IPv4Packet): IPv4Packet | null;
  innerMtu(): number;
  counters(): XfrmCounters;
  release?(): void;
}

export interface XfrmState {
  readonly source: IPAddress;
  readonly destination: IPAddress;
  readonly spi: number;
  readonly mode: XfrmMode;
  readonly reqid: number;
  readonly replayWindow: number;
  readonly flags: ReadonlySet<XfrmStateFlag>;
  readonly algorithms: readonly XfrmAlgorithm[];
  readonly selector: XfrmSelector;
  readonly encapsulation: XfrmEncapsulation | null;
  readonly limits: XfrmLimits;
  readonly sequence: number;
  readonly carrier: XfrmCarrier;
}

export interface XfrmTemplate {
  readonly source: IPAddress;
  readonly destination: IPAddress;
  readonly spi: number;
  readonly reqid: number;
  readonly mode: XfrmMode;
  readonly optional: boolean;
}

export interface XfrmPolicyFlags {
  readonly localOk: boolean;
  readonly icmp: boolean;
}

export interface XfrmPolicy {
  readonly direction: XfrmDirection;
  readonly socket: boolean;
  readonly selector: XfrmSelector;
  readonly selectorFamily: 'inet' | 'inet6';
  readonly action: XfrmAction;
  readonly priority: number;
  readonly flags: XfrmPolicyFlags;
  readonly limits: XfrmLimits;
  readonly templates: readonly XfrmTemplate[];
  readonly index: number;
}

function covers(network: IPAddress, prefix: number, address: IPAddress): boolean {
  if (prefix === 0) return true;
  const mask = SubnetMask.fromCIDR(prefix);
  return address.networkAddress(mask).equals(network.networkAddress(mask));
}

function selectorPorts(packet: IPv4Packet): readonly [number, number] {
  if (packet.protocol === IP_PROTO_ICMP) {
    const icmp = packet.payload as ICMPPacket;
    return [icmpTypeNumber(icmp.icmpType), icmp.code ?? 0];
  }
  if (packet.protocol !== IP_PROTO_TCP && packet.protocol !== IP_PROTO_UDP) return [0, 0];
  const transport = packet.payload as UDPPacket;
  return [transport.sourcePort, transport.destinationPort];
}

export function selectorMatches(selector: XfrmSelector, packet: IPv4Packet, device: string | null): boolean {
  if (!covers(selector.source, selector.sourcePrefix, packet.sourceIP)) return false;
  if (!covers(selector.destination, selector.destinationPrefix, packet.destinationIP)) return false;
  if (selector.device !== null && selector.device !== device) return false;
  if (selector.protocol !== 0 && selector.protocol !== packet.protocol) return false;
  if (selector.sourcePort === null && selector.destinationPort === null) return true;
  const [source, destination] = selectorPorts(packet);
  return (selector.sourcePort === null || selector.sourcePort === source)
    && (selector.destinationPort === null || selector.destinationPort === destination);
}

export function flowSelectorOf(packet: IPv4Packet, device: string): XfrmSelector {
  const [sourcePort, destinationPort] = selectorPorts(packet);
  return {
    specified: true, source: packet.sourceIP, sourcePrefix: 32, destination: packet.destinationIP, destinationPrefix: 32,
    protocol: packet.protocol, sourcePort, destinationPort, device,
  };
}

export function sameSelector(a: XfrmSelector, b: XfrmSelector): boolean {
  return a.source.equals(b.source) && a.sourcePrefix === b.sourcePrefix
    && a.destination.equals(b.destination) && a.destinationPrefix === b.destinationPrefix
    && a.protocol === b.protocol && a.sourcePort === b.sourcePort && a.destinationPort === b.destinationPort
    && a.device === b.device;
}
