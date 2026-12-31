import { IPv6Address, IP_PROTO_SCTP, IP_PROTO_TCP, IP_PROTO_UDP } from '@/network/core/types';
import { isValidIPv4, isValidSubnetMask } from '@/network/core/ip';
import type { AsaConnectionHost } from '@/cli/vendors/asa/asaConnectionFamily';
import { AddressSet } from '../../../nat/AddressSpan';
import type { AsaFirewall } from '../AsaFirewall';
import type { TrafficCount } from '../connections/AsaTrafficWindow';
import { asaPortNumber, asaProtocolNumber } from '../acl/AsaLiterals';
import { WordCursor } from '../acl/WordCursor';
import { ETHERNET_HEADER_BYTES } from './AsaInterfaceViews';
import {
  AsaConnections, CONNECTION_LEGEND, connectionDetail, connectionLine, type AsaConnection, type AsaConnectionEnd,
} from '../connections/AsaConnections';

type EndTest = (end: AsaConnectionEnd) => boolean;
type ConnectionTest = (connection: AsaConnection) => boolean;

const SELECTABLE_PROTOCOLS = ['tcp', 'udp', 'sctp', 'icmp'] as const;

const flagged = (flag: string): ConnectionTest => (connection) => connection.protocol === IP_PROTO_TCP && connection.flags.includes(flag);
const inspectedBy = (...engines: readonly string[]): ConnectionTest => ({ inspections }) => engines.some((engine) => inspections.has(engine));
const never: ConnectionTest = () => false;

const STATES: ReadonlyMap<string, ConnectionTest> = new Map(Object.entries<ConnectionTest>({
  up: flagged('U'), conn_inbound: flagged('B'), data_in: flagged('I'), data_out: flagged('O'), finin: flagged('F'), finout: flagged('f'),
  tcp_embryonic: (connection) => isEmbryonic(connection),
  ctiqbe: inspectedBy('ctiqbe'), h225: inspectedBy('h323 h225'), h323: inspectedBy('h323 h225', 'h323 ras'), http_get: inspectedBy('http'),
  mgcp: inspectedBy('mgcp'), rpc: inspectedBy('sunrpc'), sip: inspectedBy('sip'), skinny: inspectedBy('skinny'), smtp_data: inspectedBy('esmtp'),
  sqlnet_fixup_data: inspectedBy('sqlnet'), nojava: never, service_module: never, vpn_orphan: never,
}));

type CountTest = (flows: readonly AsaConnection[]) => boolean;
const isEmbryonic: ConnectionTest = ({ protocol, flags }) => protocol === IP_PROTO_TCP && /[aA]/.test(flags);
const HOST_COUNTS: ReadonlyMap<string, ConnectionTest> = new Map<string, ConnectionTest>([
  ['sctp', ({ protocol }) => protocol === IP_PROTO_SCTP], ['tcp', ({ protocol }) => protocol === IP_PROTO_TCP], ['udp', ({ protocol }) => protocol === IP_PROTO_UDP], ['embryonic', isEmbryonic],
]);

const matching = (tests: readonly ConnectionTest[]): ConnectionTest => (connection) => tests.every((test) => test(connection));

export class AsaConnectionCommands implements AsaConnectionHost {
  private readonly connections: AsaConnections;

  constructor(private readonly fw: AsaFirewall) { this.connections = new AsaConnections(fw); }

  showConn(text: string | undefined): string {
    const words = WordCursor.of(text);
    const table = this.fw.getSessionTable();
    const through = this.connections.through();
    const header = `${through.length} in use, ${table.mostUsed} most used`;
    if (words.accept('count')) { words.finish(); return header; }
    const all = words.accept('all');
    const detail = words.accept('detail');
    const wanted = this.filter(words, all, false);
    const shown = [...through, ...(all ? this.connections.toTheBox() : [])].filter(wanted);
    return [header, ...(detail ? CONNECTION_LEGEND : []), ...shown.flatMap((each) => (detail ? connectionDetail(each) : [connectionLine(each)]))].join('\n');
  }

  clearConn(text: string | undefined): string {
    const words = WordCursor.of(text);
    const all = words.accept('all');
    const wanted = this.filter(words, all, true);
    for (const each of [...this.connections.through(), ...(all ? this.connections.toTheBox() : [])].filter(wanted)) each.close();
    return '';
  }

  private hostsOf(text: string | undefined, options: readonly string[]): { asked: Set<string>; address?: string; counted?: CountTest; connections: readonly AsaConnection[] } {
    const words = WordCursor.of(text);
    const asked = new Set<string>();
    let address: string | undefined;
    let counted: CountTest | undefined;
    while (!words.done()) {
      const option = options.find((each) => words.accept(each));
      if (option === 'connection') counted = this.countTyped(words);
      else if (option !== undefined) asked.add(option);
      else address = words.require((word) => (address === undefined ? (isValidIPv4(word) ? word : IPv6Address.tryParse(word)?.toString()) : undefined));
    }
    return { asked, address, counted, connections: [...this.connections.through(), ...(asked.has('all') ? this.connections.toTheBox() : [])] };
  }

  private countTyped(words: WordCursor): CountTest {
    const kind = words.require((word) => HOST_COUNTS.get(word));
    const [least, most] = words.require((word) => { const typed = /^(\d+)(?:-(\d+))?$/.exec(word); return typed === null ? undefined : [Number(typed[1]), Number(typed[2] ?? Infinity)] as const; });
    return (flows) => { const count = flows.filter(kind).length; return count >= least && count <= most; };
  }

  showLocalHosts(text: string | undefined): string {
    const { asked, address, counted, connections } = this.hostsOf(text, ['all', 'brief', 'detail', 'connection']);
    return this.fw.interfaceNames().flatMap((port) => this.fw.getZoneTable().zoneOf(port) ?? []).flatMap((nameif) => {
      const hosts = new Map<string, AsaConnection[]>();
      for (const each of connections) {
        for (const end of new Set([each.inner, each.outer].filter((side) => side.nameif === nameif).map((side) => side.address))) hosts.set(end, [...(hosts.get(end) ?? []), each]);
      }
      const chosen = [...hosts].filter(([host, flows]) => (address === undefined || host === address) && counted?.(flows) !== false);
      return [
        `Interface ${nameif}: ${hosts.size} active, ${this.fw.localHosts.most(nameif, hosts.size)} maximum active`,
        ...(asked.has('brief') ? [] : chosen.flatMap(([host, flows]) => this.hostLines(host, flows, address !== undefined || asked.has('detail'), asked.has('detail')))),
      ];
    }).join('\n');
  }

  private hostLines(host: string, flows: readonly AsaConnection[], listed: boolean, detail: boolean): string[] {
    const count = (protocol: number): number => flows.filter((each) => each.protocol === protocol).length;
    return [
      `local host: <${host}>,`,
      `    SCTP flow count/limit = ${count(IP_PROTO_SCTP)}/unlimited`,
      `    TCP flow count/limit = ${count(IP_PROTO_TCP)}/unlimited`,
      `    TCP embryonic count to host = ${flows.filter((each) => isEmbryonic(each) && each.responder.address === host).length}`,
      '    TCP intercept watermark = unlimited',
      `    UDP flow count/limit = ${count(IP_PROTO_UDP)}/unlimited`,
      ...(listed ? ['  Conn:', ...flows.flatMap((each) => (detail ? connectionDetail(each) : [connectionLine(each)])).map((line) => `    ${line}`)] : []),
    ];
  }

  clearLocalHosts(text: string | undefined): string {
    const { address, connections } = this.hostsOf(text, ['all']);
    for (const each of connections) if (address === undefined || each.inner.address === address || each.outer.address === address) each.close();
    return '';
  }

  private carried(): [string, TrafficCount][] {
    return this.fw.interfaceNames().flatMap((name) => { const port = this.fw.getPort(name); return port === undefined ? [] : [[name, port.getCounters()] as [string, TrafficCount]]; });
  }

  showTraffic(): string {
    const { trafficSince } = this.fw;
    const seconds = Math.max(0, this.fw.now() - (trafficSince.startedAt ?? this.fw.poweredSince())) / 1000;
    const rate = (count: number): number => (seconds === 0 ? 0 : Math.floor(count / seconds));
    const block = (title: string, header: number, count: TrafficCount): string[] => [
      `${title}:`,
      ...([['received', count.framesIn, count.bytesIn], ['transmitted', count.framesOut, count.bytesOut]] as const).flatMap(([way, packets, bytes]) => {
        const carried = Math.max(0, bytes - packets * header);
        return [`\t${way} (in ${seconds.toFixed(3)} secs):`, `\t\t${packets} packets\t${carried} bytes`, `\t\t${rate(packets)} pkts/sec\t${rate(carried)} bytes/sec`];
      }),
    ];
    const ports = this.carried().map(([name, count]) => [name, trafficSince.since(name, count)] as const);
    return [
      ...ports.flatMap(([name, count]) => { const nameif = this.fw.getZoneTable().zoneOf(name); return nameif === undefined ? [] : block(nameif, ETHERNET_HEADER_BYTES, count); }),
      ...ports.flatMap(([name, count]) => block(name, 0, count)),
    ].join('\n');
  }

  clearTraffic(): string { this.fw.trafficSince.mark(this.fw.now(), this.carried()); return ''; }

  private filter(words: WordCursor, all: boolean, clearing: boolean): ConnectionTest {
    const tests: ConnectionTest[] = [];
    const ends: { address?: EndTest; port?: EndTest }[] = [];
    let protocol = 0;
    while (!words.done()) {
      if (!all && words.accept('all')) continue;
      if (words.accept('protocol')) protocol = words.require((word) => this.protocolTyped(word));
      else if (clearing && this.protocolTyped(words.peek() ?? '') !== undefined) protocol = words.require((word) => this.protocolTyped(word));
      else if (!clearing && words.accept('state')) tests.push(words.require((word) => this.statesTyped(word)));
      else if (words.accept('address')) this.nextEnd(ends, 'address', words).address = this.addressTyped(words);
      else if (words.accept('port')) this.nextEnd(ends, 'port', words).port = words.require((word) => this.portsTyped(word));
      else { words.take(); words.refuse(); }
    }
    if (protocol !== 0) tests.push((connection) => connection.protocol === protocol);
    if (ends.length > 0) tests.push(this.endsMatch(ends));
    return matching(tests);
  }

  private nextEnd<K extends 'address' | 'port'>(ends: { address?: EndTest; port?: EndTest }[], field: K, words: WordCursor): { address?: EndTest; port?: EndTest } {
    const last = ends[ends.length - 1];
    if (last !== undefined && last[field] === undefined && !(field === 'address' && last.port !== undefined)) return last;
    if (ends.length === 2) words.refuse();
    const added = {};
    ends.push(added);
    return added;
  }

  private endsMatch(ends: readonly { address?: EndTest; port?: EndTest }[]): ConnectionTest {
    const holds = ({ address, port }: { address?: EndTest; port?: EndTest }, end: AsaConnectionEnd): boolean =>
      (address === undefined || address(end)) && (port === undefined || port(end));
    const [first, second] = ends;
    if (second === undefined) return ({ initiator, responder }) => holds(first, initiator) || holds(first, responder);
    return ({ initiator, responder }) => holds(first, initiator) && holds(second, responder);
  }

  private protocolTyped(word: string): number | undefined {
    return (SELECTABLE_PROTOCOLS as readonly string[]).includes(word) ? asaProtocolNumber(word) : undefined;
  }

  private statesTyped(word: string): ConnectionTest | undefined {
    const tests = word.split(',').map((name) => STATES.get(name));
    return tests.some((test) => test === undefined) ? undefined : (connection) => tests.some((test) => test!(connection));
  }

  private addressTyped(words: WordCursor): EndTest {
    return words.require((word) => {
      if (word.includes(':')) return this.ipv6Typed(word);
      const [first, last = first, ...more] = word.split('-');
      if (more.length > 0 || !isValidIPv4(first) || !isValidIPv4(last)) return undefined;
      const set = words.accept('netmask')
        ? words.require((mask) => (isValidSubnetMask(mask) && first === last ? AddressSet.subnet(first, mask) : undefined))
        : AddressSet.of(first, last);
      return set.size === 0 ? undefined : ({ address, mapped }) => set.has(address) || (mapped !== undefined && set.has(mapped));
    });
  }

  private ipv6Typed(word: string): EndTest | undefined {
    const typed = IPv6Address.tryParse(word);
    return typed === null ? undefined : ({ address }) => IPv6Address.tryParse(address)?.equals(typed) === true;
  }

  private portsTyped(word: string): EndTest | undefined {
    const [first, last = first, ...more] = word.split('-').map((each) => asaPortNumber(each, 'tcp') ?? asaPortNumber(each, 'udp'));
    if (more.length > 0 || first === undefined || last === undefined || last < first) return undefined;
    return ({ port }) => port >= first && port <= last;
  }
}
