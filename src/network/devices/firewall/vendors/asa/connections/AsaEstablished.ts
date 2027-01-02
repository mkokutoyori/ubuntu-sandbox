import { IP_PROTO_TCP, IP_PROTO_UDP, type IPv4Packet, type UDPPacket } from '@/network/core/types';
import type { TcpSegment } from '@/network/tcp/types';
import { asaPortNumber, asaProtocolNumber } from '../acl/AsaLiterals';
import type { WordCursor } from '../acl/WordCursor';
import type { AsaConnection } from './AsaConnections';

const LAST_PORT = 65535;

interface PortSpan { readonly first: number; readonly last: number; readonly text: string }
interface ReturnEnd { readonly protocol: number; readonly name: string; readonly ports: PortSpan }

interface EstablishedRule {
  readonly text: string;
  readonly protocol: number;
  readonly destination: PortSpan;
  readonly source: PortSpan;
  readonly to?: ReturnEnd;
  readonly from?: ReturnEnd;
}

const ANY_PORT: PortSpan = { first: 0, last: LAST_PORT, text: '0' };
const covers = ({ first, last }: PortSpan, port: number): boolean => port >= first && port <= last;

function protocolTyped(words: WordCursor): { readonly protocol: number; readonly name: string } {
  return words.require((name) => (name === 'tcp' || name === 'udp' ? { protocol: asaProtocolNumber(name), name } : undefined));
}

function portsTyped(words: WordCursor, protocol: string, spans: boolean): PortSpan {
  return words.require((word) => {
    const [low, high = low, ...more] = word.split('-');
    const [first, last] = [low, high].map((each) => (each === '0' ? 0 : asaPortNumber(each, protocol)));
    if (first === undefined || last === undefined || more.length > 0 || last < first || (!spans && word.includes('-'))) return undefined;
    return first === 0 && last === 0 ? ANY_PORT : { first, last, text: word };
  });
}

function parsed(words: WordCursor): EstablishedRule {
  const { protocol, name } = protocolTyped(words);
  const destination = portsTyped(words, name, false);
  const typesSource = !words.done() && words.peek() !== 'permitto' && words.peek() !== 'permitfrom';
  const source = typesSource ? portsTyped(words, name, false) : ANY_PORT;
  const end = (keyword: string): ReturnEnd | undefined => {
    if (!words.accept(keyword)) return undefined;
    const back = protocolTyped(words);
    return { ...back, ports: portsTyped(words, back.name, true) };
  };
  const to = end('permitto');
  const from = end('permitfrom');
  words.finish();
  const shown = (keyword: string, side: ReturnEnd | undefined): string[] => (side === undefined ? [] : [keyword, side.name, side.ports.text]);
  return { protocol, destination, source, to, from, text: [name, destination.text, source.text, ...shown('permitto', to), ...shown('permitfrom', from)].join(' ') };
}

export class AsaEstablished {
  private readonly rules: EstablishedRule[] = [];

  set(words: WordCursor, present: boolean): boolean {
    const rule = parsed(words);
    const at = this.rules.findIndex(({ text }) => text === rule.text);
    if (present && at < 0) this.rules.push(rule);
    if (!present && at >= 0) this.rules.splice(at, 1);
    return present || at >= 0;
  }

  get isEmpty(): boolean { return this.rules.length === 0; }

  clear(): void { this.rules.length = 0; }

  lines(): string[] { return this.rules.map(({ text }) => `established ${text}`); }

  admits(packet: IPv4Packet, ingress: string, egress: string, connections: readonly AsaConnection[]): boolean {
    const ported = packet.protocol === IP_PROTO_TCP || packet.protocol === IP_PROTO_UDP ? packet.payload as TcpSegment | UDPPacket : undefined;
    const fits = (end: ReturnEnd | undefined, port: number | undefined): boolean => end === undefined || (end.protocol === packet.protocol && port !== undefined && covers(end.ports, port));
    const outside = packet.sourceIP.toString();
    const inside = packet.destinationIP.toString();
    return this.rules.some((rule) => fits(rule.to, ported?.destinationPort) && fits(rule.from, ported?.sourcePort) && connections.some(({ protocol, inbound, initiator, responder }) => !inbound
      && protocol === rule.protocol && initiator.nameif === egress && responder.nameif === ingress && initiator.address === inside && responder.address === outside
      && covers(rule.destination, responder.port) && covers(rule.source, initiator.port)));
  }
}
