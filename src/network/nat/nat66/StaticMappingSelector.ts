export type ForwardedProtocol = 'tcp' | 'udp' | 'sctp';

const PROTOCOL_NUMBER: Readonly<Record<ForwardedProtocol, number>> = Object.freeze({ tcp: 6, udp: 17, sctp: 132 });

export interface Ipv6SourcePrefix {
  readonly network: bigint;
  readonly length: number;
}

export interface MappedPortForward {
  readonly protocol: ForwardedProtocol;
  readonly externalFrom: number;
  readonly externalTo: number;
  readonly mappedFrom: number;
}

export interface StaticMappingSelector {
  readonly externalFrom: bigint;
  readonly externalTo: bigint;
  readonly portForward?: MappedPortForward;
  readonly sources: readonly Ipv6SourcePrefix[];
}

export interface SelectedFlow {
  readonly source: bigint;
  readonly destination: bigint;
  readonly destinationPort: number;
  readonly protocol: number;
}

function inPrefix(address: bigint, prefix: Ipv6SourcePrefix): boolean {
  const shift = BigInt(128 - prefix.length);
  return (address >> shift) === (prefix.network >> shift);
}

export function admitsFlow(selector: StaticMappingSelector, flow: SelectedFlow): boolean {
  if (flow.destination < selector.externalFrom || flow.destination > selector.externalTo) return false;
  if (selector.sources.length > 0 && !selector.sources.some(prefix => inPrefix(flow.source, prefix))) return false;
  const forward = selector.portForward;
  return forward === undefined || (flow.protocol === PROTOCOL_NUMBER[forward.protocol]
    && flow.destinationPort >= forward.externalFrom && flow.destinationPort <= forward.externalTo);
}
