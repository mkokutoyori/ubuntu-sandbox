import type { PortRange, ServiceEntry } from '../../../model/ServiceObject';
import { asaIcmpName, asaIcmpType, asaPortName, asaPortNumber, asaProtocol, asaProtocolNumber } from './AsaLiterals';
import type { WordCursor } from './WordCursor';

export type PortOperator = 'eq' | 'neq' | 'gt' | 'lt' | 'range';

export interface PortMatch {
  readonly operator: PortOperator;
  readonly port: number;
  readonly end?: number;
}

export interface AsaService {
  readonly protocol: string;
  readonly source?: PortMatch;
  readonly destination?: PortMatch;
  readonly icmpType?: number;
  readonly icmpCode?: number;
}

const OPERATORS: readonly PortOperator[] = Object.freeze(['eq', 'neq', 'gt', 'lt', 'range']);
const PORTED: readonly string[] = Object.freeze(['tcp', 'udp', 'sctp', 'tcp-udp']);
const LAST_PORT = 65535;

export function carriesPorts(protocol: string): boolean { return PORTED.includes(protocol); }

export function carriesIcmpTypes(protocol: string): boolean { return protocol === 'icmp' || protocol === 'icmp6'; }

export function parsePortMatch(words: WordCursor, protocol: string): PortMatch | undefined {
  const operator = OPERATORS.find((known) => known === words.peek());
  if (operator === undefined) return undefined;
  words.take();
  const port = words.require((word) => asaPortNumber(word, protocol));
  if (operator !== 'range') return { operator, port };
  const end = words.require((word) => asaPortNumber(word, protocol));
  return port <= end ? { operator, port, end } : { operator, port: end, end: port };
}

export function renderPortMatch(match: PortMatch, protocol: string): string {
  const first = asaPortName(match.port, protocol);
  return match.operator === 'range'
    ? `range ${first} ${asaPortName(match.end ?? match.port, protocol)}` : `${match.operator} ${first}`;
}

export function portRangesOf(match: PortMatch | undefined): readonly PortRange[] | undefined {
  if (match === undefined) return undefined;
  switch (match.operator) {
    case 'eq': return [{ from: match.port, to: match.port }];
    case 'gt': return [{ from: match.port + 1, to: LAST_PORT }];
    case 'lt': return [{ from: 0, to: match.port - 1 }];
    case 'range': return [{ from: match.port, to: match.end ?? match.port }];
    case 'neq': return [{ from: 0, to: match.port - 1 }, { from: match.port + 1, to: LAST_PORT }];
  }
}

export function parseIcmpArgument(words: WordCursor): Pick<AsaService, 'icmpType' | 'icmpCode'> {
  const word = words.peek();
  const icmpType = word === undefined ? undefined : asaIcmpType(word);
  if (icmpType === undefined) return {};
  words.take();
  const code = words.peek();
  if (code === undefined || !/^\d{1,3}$/.test(code)) return { icmpType };
  return { icmpType, icmpCode: words.require((value) => (Number(value) <= 255 ? Number(value) : undefined)) };
}

export function parseServiceBody(words: WordCursor, combined: boolean): AsaService {
  const protocol = words.require((word) => (combined && word === 'tcp-udp' ? word : asaProtocol(word)));
  if (carriesIcmpTypes(protocol)) return { protocol, ...parseIcmpArgument(words) };
  if (!carriesPorts(protocol)) return { protocol };

  let source: PortMatch | undefined;
  let destination: PortMatch | undefined;
  if (words.accept('source')) source = words.demand(() => parsePortMatch(words, protocol));
  if (words.accept('destination')) destination = words.demand(() => parsePortMatch(words, protocol));
  return { protocol, source, destination };
}

export function renderIcmp(service: AsaService): string {
  if (service.icmpType === undefined) return '';
  return ` ${asaIcmpName(service.icmpType)}${service.icmpCode === undefined ? '' : ` ${service.icmpCode}`}`;
}

export function renderServiceBody(service: AsaService): string {
  const source = service.source ? ` source ${renderPortMatch(service.source, service.protocol)}` : '';
  const destination = service.destination ? ` destination ${renderPortMatch(service.destination, service.protocol)}` : '';
  return `${service.protocol}${source}${destination}${renderIcmp(service)}`;
}

export function separateProtocols(service: AsaService): readonly AsaService[] {
  return service.protocol === 'tcp-udp'
    ? [{ ...service, protocol: 'tcp' }, { ...service, protocol: 'udp' }] : [service];
}

export function serviceEntryOf(service: AsaService): ServiceEntry {
  if (service.protocol === 'ip') return { protocol: 'ip' };
  if (service.protocol === 'icmp' || service.protocol === 'icmp6') {
    return { protocol: service.protocol, icmpType: service.icmpType, icmpCode: service.icmpCode };
  }
  if (service.protocol === 'tcp' || service.protocol === 'udp' || service.protocol === 'sctp') {
    return {
      protocol: service.protocol,
      sourcePorts: portRangesOf(service.source), destinationPorts: portRangesOf(service.destination),
    };
  }
  return { protocol: 'ip', ipProtocolNumber: asaProtocolNumber(service.protocol) };
}

export function numericPortMatch(match: PortMatch): string {
  return match.operator === 'range' ? `range ${match.port} ${match.end ?? match.port}` : `${match.operator} ${match.port}`;
}

export function numericIcmp(service: Pick<AsaService, 'icmpType' | 'icmpCode'>): string {
  if (service.icmpType === undefined) return '';
  return ` ${service.icmpType}${service.icmpCode === undefined ? '' : ` ${service.icmpCode}`}`;
}
