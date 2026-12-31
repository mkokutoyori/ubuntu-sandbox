import { IP_PROTO_ICMP, IP_PROTO_TCP, IP_PROTO_UDP } from '@/network/core/types';
import type { FirewallSession } from '../../../session/SessionTable';
import type { FlowDirection } from '../../../session/TcpStateMachine';
import { EventRate, type RateLimit } from './EventRates';

export const COUNTED = ['access-list', 'host', 'port', 'protocol'] as const;
export type StatisticKind = typeof COUNTED[number];
export type MeasuredKind = Exclude<StatisticKind, 'access-list'>;
export const MEASURES = ['Sent byte', 'Sent pkts', 'Sent drop', 'Recv byte', 'Recv pkts', 'Recv drop'] as const;
export type Measure = typeof MEASURES[number];
export const MOST_RATES = 3;
export const DEFAULT_RATES = 1;
export const FIRST_POOLED_PORT = 8191;

const HOUR = 3600;
const TRAFFIC_INTERVALS = [HOUR, 8 * HOUR, 24 * HOUR];
const DROP_INTERVALS = [1200, HOUR];
const HOST_IDLE_MS = 600_000;
const UNLIMITED = Number.POSITIVE_INFINITY;

const rateFor = (intervalSec: number, limit: Omit<RateLimit, 'intervalSec'> = { average: UNLIMITED, burst: UNLIMITED }): EventRate => new EventRate({ ...limit, intervalSec });
const pooled = (port: number): number => Math.min(port, FIRST_POOLED_PORT);
export const servicePort = ({ s2c }: Pick<FirewallSession, 's2c'>): string => String(pooled(s2c.sourcePort));

export class TrafficRecord {
  sessions = 0;
  firewallDrops = 0;
  inspectionDrops = 0;
  nullSessions = 0;
  badAccesses = 0;
  lastSeenMs: number;
  readonly closedPorts = new Set<number>();
  readonly rates: ReadonlyMap<Measure, readonly EventRate[]>;

  constructor(count: number, scanning: Omit<RateLimit, 'intervalSec'>, nowMs: number) {
    this.lastSeenMs = nowMs;
    this.rates = new Map(MEASURES.map((measure) => [measure, (measure.endsWith('drop') ? DROP_INTERVALS.map((sec) => rateFor(sec, scanning)) : TRAFFIC_INTERVALS.map((sec) => rateFor(sec))).slice(0, count)]));
  }

  add(measure: Measure, nowMs: number, amount = 1): void {
    this.lastSeenMs = nowMs;
    for (const rate of this.rates.get(measure)!) rate.count(nowMs, amount);
  }

  carry(way: 'Sent' | 'Recv', nowMs: number, bytes: number): void {
    this.add(`${way} byte`, nowMs, bytes);
    this.add(`${way} pkts`, nowMs);
  }
}

export interface DroppedPacket { readonly source: string; readonly destination: string; readonly protocol: number; readonly destinationPort: number }

export class TrafficStatistics {
  readonly enabled = new Map<StatisticKind, number>([['access-list', MOST_RATES]]);
  readonly entries = new Map<string, readonly EventRate[]>();
  private readonly records: Readonly<Record<MeasuredKind, Map<string, TrafficRecord>>> = { host: new Map(), port: new Map(), protocol: new Map() };

  constructor(private readonly now: () => number, private readonly scanningLimit: () => Omit<RateLimit, 'intervalSec'>, private readonly isBusy: (host: string) => boolean) {}

  enable(kind: StatisticKind, count: number): void {
    if (this.enabled.get(kind) === count) return;
    this.enabled.set(kind, count);
    this.forget(kind);
  }

  disable(kind: StatisticKind): void {
    this.enabled.delete(kind);
    this.forget(kind);
  }

  private forget(kind: StatisticKind): void { (kind === 'access-list' ? this.entries : this.records[kind]).clear(); }

  reset(): void {
    for (const kind of COUNTED) this.disable(kind);
    this.enabled.set('access-list', MOST_RATES);
  }

  recordsOf(kind: MeasuredKind): ReadonlyMap<string, TrafficRecord> {
    if (kind === 'host') this.expireHosts();
    return this.records[kind];
  }

  private expireHosts(): void {
    for (const [host, { lastSeenMs }] of this.records.host) if (this.now() - lastSeenMs >= HOST_IDLE_MS && !this.isBusy(host)) this.records.host.delete(host);
  }

  private record(kind: MeasuredKind, key: string): TrafficRecord | undefined {
    const count = this.enabled.get(kind);
    if (count === undefined) return undefined;
    const held = this.records[kind].get(key) ?? new TrafficRecord(count, this.scanningLimit(), this.now());
    this.records[kind].set(key, held);
    return held;
  }

  private get measuring(): boolean { return this.enabled.size > (this.enabled.has('access-list') ? 1 : 0); }

  matched(entry: string): void {
    if (!this.enabled.has('access-list')) return;
    const rates = this.entries.get(entry) ?? TRAFFIC_INTERVALS.map((sec) => rateFor(sec));
    this.entries.set(entry, rates);
    for (const rate of rates) rate.count(this.now());
  }

  private ported({ c2s }: FirewallSession): boolean { return c2s.protocol === IP_PROTO_TCP || c2s.protocol === IP_PROTO_UDP; }

  opened(session: FirewallSession): void {
    if (!this.measuring) return;
    const { c2s, s2c } = session;
    const [client, server] = [this.record('host', c2s.sourceIP), this.record('host', s2c.sourceIP)];
    for (const each of [client, server]) if (each !== undefined) each.sessions++;
    if (!this.ported(session)) return;
    const port = this.record('port', servicePort(session));
    if (port !== undefined) port.sessions++;
    if (server?.closedPorts.has(s2c.sourcePort) === true) server.badAccesses++;
  }

  carried(session: FirewallSession, direction: FlowDirection, bytes: number): void {
    if (!this.measuring) return;
    const now = this.now();
    const { c2s, s2c } = session;
    const fromClient = direction === 'c2s';
    this.record('host', c2s.sourceIP)?.carry(fromClient ? 'Sent' : 'Recv', now, bytes);
    const server = this.record('host', s2c.sourceIP);
    server?.carry(fromClient ? 'Recv' : 'Sent', now, bytes);
    if (!fromClient) server?.closedPorts.delete(s2c.sourcePort);
    if (this.ported(session)) this.record('port', servicePort(session))?.carry(fromClient ? 'Recv' : 'Sent', now, bytes);
    this.record('protocol', String(c2s.protocol))?.carry(fromClient ? 'Sent' : 'Recv', now, bytes);
  }

  unanswered(session: FirewallSession): void {
    if (!this.enabled.has('host')) return;
    const server = this.record('host', session.s2c.sourceIP)!;
    for (const each of [this.record('host', session.c2s.sourceIP)!, server]) each.nullSessions++;
    server.closedPorts.add(session.s2c.sourcePort);
  }

  refused(source: string, by: 'firewall' | 'inspection'): void {
    const host = this.record('host', source);
    if (host === undefined) return;
    host.lastSeenMs = this.now();
    if (by === 'firewall') host.firewallDrops++;
    else host.inspectionDrops++;
  }

  dropped({ source, destination, protocol, destinationPort }: DroppedPacket): void {
    if (!this.measuring) return;
    const now = this.now();
    this.record('host', source)?.add('Sent drop', now);
    this.record('host', destination)?.add('Recv drop', now);
    if (protocol !== IP_PROTO_ICMP && destinationPort > 0) this.record('port', String(pooled(destinationPort)))?.add('Recv drop', now);
    this.record('protocol', String(protocol))?.add('Sent drop', now);
  }
}
