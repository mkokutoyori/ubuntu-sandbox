import type { AsaThreatHost } from '@/cli/vendors/asa/asaThreatFamily';
import { isValidIPv4, isValidSubnetMask } from '@/network/core/ip';
import type { AsaFirewall } from '../AsaFirewall';
import { ASA_INVALID_INPUT } from '../AsaMessages';
import { IPAddress } from '@/network/core/types';
import { asaPortName, asaProtocol, asaProtocolName, asaProtocolNumber } from '../acl/AsaLiterals';
import { WordCursor } from '../acl/WordCursor';
import { DEFAULT_INTERCEPT, TcpInterceptStatistics, type InterceptSettings } from '../threat/TcpInterceptStatistics';
import type { EventRate } from '../threat/EventRates';
import { COUNTED, DEFAULT_RATES, FIRST_POOLED_PORT, MEASURES, MOST_RATES, servicePort, type MeasuredKind, type TrafficRecord } from '../threat/TrafficStatistics';
import { DEFAULT_SHUN_DURATION_SEC, type AsaShun, type AsaThreat } from '../threat/AsaThreatDetection';

const TITLES: Readonly<Record<AsaThreat, string>> = {
  'acl-drop': 'ACL drop', 'syn-attack': 'SYN attck', 'scanning-threat': 'Scanning', 'bad-packet-drop': 'Bad pkts', 'fw-drop': 'Firewall', 'dos-drop': 'DoS attck', 'conn-limit-drop': 'Conn limit',
  'icmp-drop': 'ICMP attck', 'inspect-drop': 'Inspect', 'interface-drop': 'Interface',
};
const SHOWN_ORDER: readonly AsaThreat[] = ['acl-drop', 'syn-attack', 'scanning-threat', 'bad-packet-drop', 'fw-drop', 'dos-drop', 'conn-limit-drop', 'icmp-drop', 'inspect-drop', 'interface-drop'];
const HOST_MASK = '255.255.255.255';
const MOST_LIMITS = 3;

const PORT_NAMES: Readonly<Record<number, string>> = { 68: 'btp-clnt/dhcp', 69: 'gopher', 70: 'gopher', 80: 'HTTP', 6969: 'BitTorrent/trc', [FIRST_POOLED_PORT]: `Port-${FIRST_POOLED_PORT}-65535` };
const PROTOCOL_NAMES: Readonly<Record<number, string>> = { 4: 'IPinIP' };
const PORTED = ['6', '17'];
const MOST_TOP = 10;
const PROTOCOL_NOTE = 'Note: Id preceded by * denotes the Id is an IP protocol type';

const INTERCEPT_LINE = 'threat-detection statistics tcp-intercept';
const interceptLine = ({ minutes, burst, average }: InterceptSettings): string => (minutes === DEFAULT_INTERCEPT.minutes && burst === DEFAULT_INTERCEPT.burst && average === DEFAULT_INTERCEPT.average
  ? INTERCEPT_LINE : `${INTERCEPT_LINE} rate-interval ${minutes} burst-rate ${burst} average-rate ${average}`);

const HEADER = ['Average(eps)', 'Current(eps)', 'Trigger', 'Total events'] as const;
const tableRow = (name: string, [average, current, triggers, total]: readonly (string | number)[]): string =>
  `${name.padEnd(22)}${String(average).padStart(16)}${String(current).padStart(16)}${String(triggers).padStart(8)}${String(total).padStart(21)}`;
const spanTitle = (rate: EventRate): string => spanOf(rate.limit.intervalSec).padStart(8);

const portName = (port: number): string => {
  if (PORT_NAMES[port] !== undefined) return PORT_NAMES[port];
  const known = asaPortName(port, 'tcp');
  const name = known === String(port) ? asaPortName(port, 'udp') : known;
  return name === String(port) ? `Port-${port}` : name.toUpperCase();
};
const protocolName = (protocol: number): string => {
  const known = asaProtocolName(protocol);
  return PROTOCOL_NAMES[protocol] ?? (known === String(protocol) ? `Protocol-${protocol}` : known.toUpperCase());
};

const ipv4 = (word: string): string | undefined => (isValidIPv4(word) ? word : undefined);
const whole = (least: number, most: number) => (word: string): number | undefined => (/^\d{1,10}$/.test(word) && Number(word) >= least && Number(word) <= most ? Number(word) : undefined);

export class AsaThreatCommands implements AsaThreatHost {
  constructor(private readonly fw: AsaFirewall) {}

  private get threats() { return this.fw.threats(); }

  private nameOf(port: string): string { return this.fw.getZoneTable().zoneOf(port) ?? port; }

  shun(text: string, present: boolean): string {
    const words = WordCursor.of(text);
    const source = words.require(ipv4);
    const connection = words.peek() !== undefined && isValidIPv4(words.peek()!) ? {
      destination: words.require(ipv4), sourcePort: words.require(whole(0, 65535)), destinationPort: words.require(whole(0, 65535)),
      protocol: words.done() || ['vlan', 'interface'].includes(words.peek()!) ? 0 : words.require((word) => whole(0, 255)(word) ?? asaProtocolNumber(word)),
    } : {};
    const port = words.accept('vlan') ? words.require((word) => this.fw.interfaceNames().find((name) => this.fw.getVlanInterface(name)?.vid === Number(word)))
      : words.accept('interface') ? words.require((word) => this.fw.portNamed(word)) : undefined;
    words.finish();
    if (!present) {
      const gone = this.threats.release((held) => !held.automatic && held.source === source && (port === undefined || held.iface === port));
      for (const each of gone) this.fw.logNumbered('401003', `Shun deleted: ${each.source}`);
      return gone.length === 0 ? ASA_INVALID_INPUT : '';
    }
    const iface = port ?? this.fw.egressInterfaceOf(source);
    if (iface === undefined || this.threats.shuns.some((held) => held.source === source && held.iface === iface)) return ASA_INVALID_INPUT;
    this.threats.shun({ source, iface, ...connection });
    if ('destination' in connection) this.fw.dropConnections((flow) => flow.sourceIP === source && flow.destIP === connection.destination && flow.sourcePort === connection.sourcePort && flow.destPort === connection.destinationPort
      && (connection.protocol === 0 || flow.protocol === connection.protocol));
    this.fw.logNumbered('401002', `Shun added: ${source} ${connection.destination ?? '0.0.0.0'} ${connection.sourcePort ?? 0} ${connection.destinationPort ?? 0}`);
    return `Shun ${source} added in context: single_vf\nShun ${source} successful`;
  }

  showShuns(what: string | undefined): string {
    if (what === 'statistics') {
      return this.fw.interfaceNames().filter((port) => this.fw.getZoneTable().zoneOf(port) !== undefined).map((port) => {
        const here = this.threats.shuns.filter(({ iface }) => iface === port);
        return `${this.nameOf(port)}=${here.length === 0 ? 'OFF' : 'ON'}, cnt=${here.reduce((sum, { dropped }) => sum + dropped, 0)}`;
      }).join('\n');
    }
    if (what !== undefined && !isValidIPv4(what)) return ASA_INVALID_INPUT;
    return this.threats.shuns.filter((held) => what === undefined || held.source === what).map((held) => this.shunLine(held)).join('\n');
  }

  private shunLine({ iface, source, destination, sourcePort, destinationPort, protocol }: AsaShun): string {
    return `shun (${this.nameOf(iface)}) ${source} ${destination ?? '0.0.0.0'} ${sourcePort ?? 0} ${destinationPort ?? 0} ${protocol ?? 0}`;
  }

  clearShuns(statisticsOnly: boolean): string {
    if (statisticsOnly) for (const held of this.threats.shuns) held.dropped = 0;
    else this.threats.release(() => true);
    return '';
  }

  basic(on: boolean): string {
    this.threats.basic = on;
    if (!on) this.threats.clearRates();
    return '';
  }

  scanning(text: string | undefined, present: boolean): string {
    const words = WordCursor.of(text);
    if (words.done()) {
      if (!present && this.threats.scanning === undefined) return ASA_INVALID_INPUT;
      if (!present) { this.threats.scanning = undefined; this.threats.clearScanning(); } else this.threats.scanning ??= { shuns: false, durationSec: DEFAULT_SHUN_DURATION_SEC, exemptions: [] };
      return '';
    }
    words.expect('shun');
    const except = words.accept('except');
    const exemption = !except ? undefined : words.accept('ip-address')
      ? { network: words.require(ipv4), mask: words.require((word) => (isValidSubnetMask(word) ? word : undefined)) }
      : (words.expect('object-group'), { group: words.require((word) => (this.fw.accessPolicy().catalog.groups.has(word) ? word : undefined)) });
    const duration = !except && words.accept('duration') ? words.require(whole(10, 2592000)) : undefined;
    words.finish();
    const held = this.threats.scanning ?? { shuns: false, durationSec: DEFAULT_SHUN_DURATION_SEC, exemptions: [] };
    if (exemption !== undefined) {
      const at = held.exemptions.findIndex((each) => JSON.stringify(each) === JSON.stringify(exemption));
      if (!present && at < 0) return ASA_INVALID_INPUT;
      if (present && at < 0) held.exemptions.push(exemption);
      if (!present) held.exemptions.splice(at, 1);
    } else if (duration !== undefined) held.durationSec = present ? duration : DEFAULT_SHUN_DURATION_SEC;
    held.shuns = present || exemption !== undefined || duration !== undefined;
    this.threats.scanning = held;
    return '';
  }

  rate(threat: string, intervalSec: string | undefined, average: string | undefined, burst: string | undefined, present: boolean): string {
    const which = threat as AsaThreat;
    const limit = { intervalSec: Number(intervalSec), average: Number(average), burst: Number(burst) };
    const typed = this.threats.limits.get(which) ?? [];
    const others = typed.filter((held) => held.intervalSec !== limit.intervalSec);
    if (!present && others.length === typed.length) return ASA_INVALID_INPUT;
    if (present && others.length >= MOST_LIMITS) return ASA_INVALID_INPUT;
    const kept = present ? [...others, limit].sort((left, right) => left.intervalSec - right.intervalSec) : others;
    this.threats.setLimits(which, kept.length === 0 ? undefined : kept);
    return '';
  }

  lines(): string[] {
    const { basic, scanning, limits } = this.threats;
    return [
      basic ? 'threat-detection basic-threat' : 'no threat-detection basic-threat',
      ...[...limits].flatMap(([threat, held]) => held.map(({ intervalSec, average, burst }) => `threat-detection rate ${threat} rate-interval ${intervalSec} average-rate ${average} burst-rate ${burst}`)),
      ...this.statisticLines(),
      ...(scanning === undefined ? [] : [
        `threat-detection scanning-threat${scanning.shuns ? ' shun' : ''}`,
        ...scanning.exemptions.map((each) => `threat-detection scanning-threat shun except ${'group' in each ? `object-group ${each.group}` : `ip-address ${each.network} ${each.mask}`}`),
        ...(scanning.durationSec === DEFAULT_SHUN_DURATION_SEC ? [] : [`threat-detection scanning-threat shun duration ${scanning.durationSec}`]),
      ]),
    ];
  }

  private statisticLines(): string[] {
    const { enabled } = this.threats.statistics;
    const { interceptions } = this.threats;
    const intercepting = interceptions === undefined ? [] : [interceptLine(interceptions.settings)];
    if (enabled.size === 0) return ['no threat-detection statistics access-list', ...intercepting];
    const every = enabled.size === COUNTED.length && interceptions !== undefined;
    return [
      ...(every ? ['threat-detection statistics'] : enabled.has('access-list') ? [] : ['no threat-detection statistics access-list']),
      ...COUNTED.filter((kind) => enabled.has(kind)).flatMap((kind) => {
        const several = kind !== 'access-list' && enabled.get(kind) !== DEFAULT_RATES;
        return every && !several ? [] : [`threat-detection statistics ${kind}${several ? ` number-of-rate ${enabled.get(kind)}` : ''}`];
      }),
      ...(every && intercepting[0] === INTERCEPT_LINE ? [] : intercepting),
    ];
  }

  statistics(text: string | undefined, present: boolean): string {
    const { statistics } = this.threats;
    const words = WordCursor.of(text);
    if (words.done()) {
      for (const kind of COUNTED) {
        if (!present) statistics.disable(kind);
        else if (!statistics.enabled.has(kind)) statistics.enable(kind, kind === 'access-list' ? MOST_RATES : DEFAULT_RATES);
      }
      this.threats.interceptions = present ? this.threats.interceptions ?? new TcpInterceptStatistics(DEFAULT_INTERCEPT) : undefined;
      return '';
    }
    if (words.accept('tcp-intercept')) return this.interception(words, present);
    const kind = words.require((word) => COUNTED.find((each) => each === word));
    const count = kind !== 'access-list' && words.accept('number-of-rate') ? words.require(whole(1, MOST_RATES)) : undefined;
    words.finish();
    if (!present) statistics.disable(kind);
    else if (count !== undefined || !statistics.enabled.has(kind)) statistics.enable(kind, count ?? (kind === 'access-list' ? MOST_RATES : DEFAULT_RATES));
    return '';
  }

  private interception(words: WordCursor, present: boolean): string {
    const minutes = words.accept('rate-interval') ? words.require(whole(1, 1440)) : DEFAULT_INTERCEPT.minutes;
    const burst = words.accept('burst-rate') ? words.require(whole(25, 2147483647)) : DEFAULT_INTERCEPT.burst;
    const average = words.accept('average-rate') ? words.require(whole(25, 2147483647)) : DEFAULT_INTERCEPT.average;
    words.finish();
    this.threats.interceptions = present ? new TcpInterceptStatistics({ minutes, burst, average }) : undefined;
    return '';
  }

  private showInterceptions(words: WordCursor): string {
    const [all, detail, long] = ['all', 'detail', 'long'].map((word) => words.accept(word));
    words.finish();
    const { interceptions } = this.threats;
    if (interceptions === undefined) return '';
    const { minutes } = interceptions.settings;
    const now = this.fw.now();
    const attacks = interceptions.ranked(now);
    return [
      'Top 10 protected servers under attack (sorted by average rate)',
      `Monitoring window size: ${minutes} mins    Sampling interval: ${minutes * 2} secs`,
      `<Rank> <Server IP:Port${long ? ' (Real IP:Real Port)' : ''}> <Interface> <Ave Rate> <Cur Rate> <Total> <Source IP (Last Attack Time)>`, '-'.repeat(82),
      ...(all ? attacks : attacks.slice(0, MOST_TOP)).flatMap((attack, rank) => {
        const seconds = Math.floor((now - attack.lastMs) / 1000);
        const source = attack.sources.size > 1 ? `<various> Last: ${attack.lastSource}` : attack.lastSource;
        const rows = Array.from({ length: 5 }, (_, row) => `             ${attack.samples.slice(row * 6, row * 6 + 6).map((count) => String(count).padStart(11)).join('')}`);
        return [
          `${String(rank + 1).padEnd(5)}${attack.mapped}${long ? ` (${attack.real})` : ''} ${this.nameOf(attack.iface)} ${attack.average} ${attack.current} ${attack.total} ${source} (${seconds < 60 ? `${seconds} secs` : `${Math.floor(seconds / 60)} mins`} ago)`,
          ...(detail ? ['     Sampling History (30 Samplings):', ...rows] : []),
        ];
      }),
    ].join('\n');
  }

  clearInterceptions(): string { this.threats.interceptions?.clear(); return ''; }

  showStatistics(text: string): string {
    const words = WordCursor.of(text);
    const least = words.accept('min-display-rate') ? words.require(whole(0, 2147483647)) : undefined;
    const what = words.require((word) => (['host', 'port', 'protocol', 'top'] as const).find((each) => each === word));
    if (what === 'top') return this.showTop(words, least);
    const chosen = words.done() ? (): boolean => true : this.selection(what, words);
    words.finish();
    const records = [...this.threats.statistics.recordsOf(what)].filter(([key]) => chosen(key));
    if (records.length === 0) return '';
    return [tableRow('', HEADER), ...records.flatMap(([key, record]) => [this.recordTitle(what, key, record), ...MEASURES.flatMap((measure) => record.rates.get(measure)!.flatMap((rate) => this.measured(`${spanTitle(rate)} ${measure}:`, rate, least)))])].join('\n');
  }

  private selection(what: MeasuredKind, words: WordCursor): (key: string) => boolean {
    if (what === 'host') {
      const address = words.require(ipv4);
      const bits = words.done() ? 0xffffffff : new IPAddress(words.require((word) => (isValidSubnetMask(word) ? word : undefined))).toUint32();
      return (key) => ((new IPAddress(key).toUint32() ^ new IPAddress(address).toUint32()) & bits) === 0;
    }
    if (what === 'protocol') {
      const protocol = words.require((word) => { const named = asaProtocol(word); return named === undefined ? undefined : asaProtocolNumber(named); });
      return (key) => Number(key) === protocol;
    }
    const [first, last] = words.require((word) => {
      const typed = /^(\d{1,5})(?:-(\d{1,5}))?$/.exec(word);
      const range = typed === null ? undefined : [Number(typed[1]), Number(typed[2] ?? typed[1])] as const;
      return range !== undefined && range[0] <= range[1] && range[1] <= 65535 ? range : undefined;
    });
    return (key) => (Number(key) === FIRST_POOLED_PORT ? last >= FIRST_POOLED_PORT : Number(key) >= first && Number(key) <= last);
  }

  private measured(title: string, rate: EventRate, least: number | undefined): string[] {
    const { average, current, triggers, total } = rate.reading(this.fw.now());
    return total === 0 || (least !== undefined && Math.max(average, current) <= least) ? [] : [tableRow(title, [average, current, triggers, total])];
  }

  private recordTitle(what: MeasuredKind, key: string, record: TrafficRecord): string {
    if (what === 'host') return `Host:${key}: tot-ses:${record.sessions} act-ses:${this.threats.sessionsOf(key)} fw-drop:${record.firewallDrops} insp-drop:${record.inspectionDrops} null-ses:${record.nullSessions} bad-acc:${record.badAccesses}`;
    if (what === 'protocol') return `${protocolName(Number(key))}: tot-ses:0 act-ses:0`;
    const active = this.fw.getSessionTable().view().find((session) => session.c2s.protocol !== 1 && servicePort(session) === key).length;
    return `${Number(key) === FIRST_POOLED_PORT ? '' : `${key}/`}${portName(Number(key))}: tot-ses:${record.sessions} act-ses:${active}`;
  }

  private showTop(words: WordCursor, least: number | undefined): string {
    if (words.accept('tcp-intercept')) return this.showInterceptions(words);
    const what = words.done() ? undefined : words.require((word) => (['access-list', 'host', 'port-protocol'] as const).find((each) => each === word));
    const only = words.done() ? undefined : words.require((word) => ({ 'rate-1': 0, 'rate-2': 1, 'rate-3': 2 } as Readonly<Record<string, number>>)[word]);
    words.finish();
    const spans = only === undefined ? [0, 1, 2] : [only];
    const views = { 'access-list': () => this.topEntries(spans, least), 'port-protocol': () => this.topServices(spans, least), host: () => this.topHosts(spans, least) };
    return (what === undefined ? Object.values(views) : [views[what]]).map((view) => view()).filter((view) => view !== '').join('\n');
  }

  private ranked<T>(rated: readonly (readonly [T, EventRate | undefined])[], title: string, line: (name: T, rank: number) => string, least: number | undefined): string[] {
    const now = this.fw.now();
    const counted = rated.flatMap(([name, rate]) => (rate === undefined ? [] : [{ name, rate, total: rate.reading(now).total }])).sort((left, right) => right.total - left.total).slice(0, MOST_TOP);
    const rows = counted.flatMap(({ name, rate }, rank) => this.measured(line(name, rank), rate, least));
    return rows.length === 0 ? [] : [`${spanTitle(counted[0].rate)} ${title}:`, ...rows];
  }

  private topEntries(spans: readonly number[], least: number | undefined): string {
    const { enabled, entries } = this.threats.statistics;
    if (!enabled.has('access-list')) return '';
    return [tableRow('Top'.padStart(22), HEADER), ...spans.flatMap((span) => this.ranked([...entries].map(([name, rates]) => [name, rates[span]] as const), 'ACL hits', (name, rank) => `${name}[${rank}]`.padStart(22), least))].join('\n');
  }

  private topMeasures<T>(records: readonly (readonly [T, TrafficRecord])[], spans: readonly number[], line: (name: T, rank: number) => string, least: number | undefined): string[] {
    return spans.flatMap((span) => MEASURES.flatMap((measure) => this.ranked(records.map(([name, record]) => [name, record.rates.get(measure)![span]] as const), measure, line, least)));
  }

  private topHosts(spans: readonly number[], least: number | undefined): string {
    const { statistics } = this.threats;
    if (!statistics.enabled.has('host')) return '';
    return [tableRow('Top'.padStart(22), HEADER), ...this.topMeasures([...statistics.recordsOf('host')], spans, (name, rank) => `${name}[${rank}]`.padStart(22), least)].join('\n');
  }

  private topServices(spans: readonly number[], least: number | undefined): string {
    const { statistics } = this.threats;
    if (!statistics.enabled.has('port') && !statistics.enabled.has('protocol')) return '';
    const services = [
      ...[...statistics.recordsOf('port')].map(([key, record]) => [{ name: portName(Number(key)), id: Number(key) === FIRST_POOLED_PORT ? '' : key }, record] as const),
      ...[...statistics.recordsOf('protocol')].filter(([key]) => !PORTED.includes(key)).map(([key, record]) => [{ name: protocolName(Number(key)), id: `* ${key}`.padEnd(4) }, record] as const),
    ];
    return [tableRow('Top          Name   Id', HEADER), ...this.topMeasures(services, spans, ({ name, id }, rank) => `${String(rank + 1).padStart(2)}${name.padStart(15)} ${id.padStart(4)}`, least), PROTOCOL_NOTE].join('\n');
  }

  clear(): void { this.threats.reset(); }

  showRates(threat: string | undefined): string {
    if (!this.threats.basic) return '';
    const now = this.fw.now();
    const chosen = SHOWN_ORDER.filter((each) => threat === undefined || each === threat);
    const rows = chosen.flatMap((each) => this.threats.ratesOf(each).map((rate) => ({ each, rate, reading: rate.reading(now) })))
      .filter(({ reading }) => reading.total > 0)
      .map(({ each, rate, reading }) => tableRow(`  ${spanOf(rate.limit.intervalSec)} ${TITLES[each]}:`, [reading.average, reading.current, reading.triggers, reading.total]));
    return [tableRow('', HEADER), ...rows].join('\n');
  }

  showScanning(which: string | undefined): string {
    if (this.threats.scanning === undefined) return '';
    const listed = (title: string, hosts: ReadonlyMap<string, string>): string[] => [`Latest ${title} Host & Subnet List:`, ...[...hosts].map(([address, port]) => `    ${address} (${this.nameOf(port)})`)];
    return [...(which === 'attacker' ? [] : listed('Target', this.threats.targets)), ...(which === 'target' ? [] : listed('Attacker', this.threats.attackers))].join('\n');
  }

  showThreatShuns(): string {
    return ['Shunned Host List:', ...this.threats.shuns.filter(({ automatic }) => automatic).map(({ iface, source }) => `(${this.nameOf(iface)}) src-ip=${source} ${HOST_MASK}`)].join('\n');
  }

  clearRates(): string { this.threats.clearRates(); return ''; }

  clearScanning(): string { this.threats.clearScanning(); return ''; }

  releaseThreatShuns(address: string | undefined): string {
    if (address !== undefined && !isValidIPv4(address)) return ASA_INVALID_INPUT;
    this.threats.release((held) => held.automatic && (address === undefined || held.source === address));
    return '';
  }
}

const spanOf = (seconds: number): string => (seconds % 3600 === 0 ? `${seconds / 3600}-hour` : `${Math.round(seconds / 60)}-min`);

