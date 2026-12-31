import { IPAddress, type IPv4Packet } from '@/network/core/types';
import type { PacketContext } from '../../../pipeline/PacketContext';
import type { FirewallSession, SessionCloseReason } from '../../../session/SessionTable';
import type { AsaFirewall } from '../AsaFirewall';
import { transportPorts } from '../../../policy/probeFields';
import { EventRate, type RateLimit } from './EventRates';
import type { TcpInterceptStatistics } from './TcpInterceptStatistics';
import { TrafficStatistics } from './TrafficStatistics';

export const THREATS = ['acl-drop', 'bad-packet-drop', 'conn-limit-drop', 'dos-drop', 'fw-drop', 'icmp-drop', 'inspect-drop', 'interface-drop', 'scanning-threat', 'syn-attack'] as const;
export type AsaThreat = typeof THREATS[number];

const TEN_MINUTES = 600;
const ONE_HOUR = 3600;
const pair = (average: number, burst: number): readonly RateLimit[] => [{ intervalSec: TEN_MINUTES, average, burst }, { intervalSec: ONE_HOUR, average, burst }];

export const DEFAULT_LIMITS: Readonly<Record<AsaThreat, readonly RateLimit[]>> = Object.freeze({
  'acl-drop': pair(400, 800), 'bad-packet-drop': pair(100, 400), 'conn-limit-drop': pair(100, 400), 'dos-drop': pair(100, 400), 'fw-drop': pair(400, 1600), 'icmp-drop': pair(100, 400),
  'inspect-drop': pair(400, 1600), 'interface-drop': pair(2000, 8000), 'scanning-threat': pair(5, 10), 'syn-attack': pair(100, 200),
});

const BY_CODE: Readonly<Record<string, AsaThreat>> = Object.freeze({
  'acl-drop': 'acl-drop', 'bad-tcp-flags': 'bad-packet-drop', 'conn-limit': 'conn-limit-drop', 'unable-to-create-flow': 'conn-limit-drop', 'rpf-violated': 'dos-drop',
  'inspect-icmp-seq-num-not-matched': 'icmp-drop', 'inspect-fail': 'inspect-drop', 'inspect-dns-invalid-pak': 'inspect-drop', 'inspect-dns-pak-too-long': 'inspect-drop', 'inspect-dns-id-not-matched': 'inspect-drop',
  'interface-down': 'interface-drop', 'tcp-not-syn': 'scanning-threat', 'tcp-3whs-failed': 'scanning-threat',
});
const COMBINED: ReadonlySet<AsaThreat> = new Set(['acl-drop', 'bad-packet-drop', 'conn-limit-drop', 'dos-drop', 'icmp-drop']);
const HANDSHAKE = ['syn-sent', 'syn-received'];
const UDP = 17;
const DEFAULT_SHUN_SEC = 3600;
const EXPIRY_CHECK_MS = 10_000;

export interface AsaShun {
  readonly source: string;
  readonly iface: string;
  readonly destination?: string;
  readonly sourcePort?: number;
  readonly destinationPort?: number;
  readonly protocol?: number;
  readonly untilMs?: number;
  readonly automatic: boolean;
  dropped: number;
}

export type AsaShunExemption = { readonly network: string; readonly mask: string } | { readonly group: string };

interface HostRecord { readonly rates: readonly EventRate[]; readonly iface: string }

export class AsaThreatDetection {
  basic = true;
  scanning: { shuns: boolean; durationSec: number; readonly exemptions: AsaShunExemption[] } | undefined;
  readonly limits = new Map<AsaThreat, RateLimit[]>();
  readonly statistics: TrafficStatistics;
  interceptions: TcpInterceptStatistics | undefined;
  readonly shuns: AsaShun[] = [];
  readonly attackers = new Map<string, string>();
  readonly targets = new Map<string, string>();
  private readonly rates = new Map<AsaThreat, readonly EventRate[]>();
  private readonly sources = new Map<string, HostRecord>();
  private readonly destinations = new Map<string, HostRecord>();
  private stopWatching?: () => void;

  constructor(private readonly fw: AsaFirewall) {
    this.statistics = new TrafficStatistics(() => fw.now(), () => this.limitsOf('scanning-threat')[0], (host) => this.sessionsOf(host) > 0);
  }

  sessionsOf(host: string): number { return this.fw.getSessionTable().view().find(({ c2s, s2c }) => c2s.sourceIP === host || s2c.sourceIP === host).length; }

  limitsOf(threat: AsaThreat): readonly RateLimit[] { return this.limits.get(threat) ?? DEFAULT_LIMITS[threat]; }

  setLimits(threat: AsaThreat, limits: readonly RateLimit[] | undefined): void {
    if (limits === undefined) this.limits.delete(threat);
    else this.limits.set(threat, [...limits]);
    this.rates.delete(threat);
    if (threat === 'scanning-threat') { this.sources.clear(); this.destinations.clear(); }
  }

  ratesOf(threat: AsaThreat): readonly EventRate[] {
    const held = this.rates.get(threat);
    if (held !== undefined) return held;
    const fresh = this.limitsOf(threat).map((limit) => new EventRate(limit));
    this.rates.set(threat, fresh);
    return fresh;
  }

  clearRates(): void { this.rates.clear(); }

  clearScanning(): void {
    for (const held of [this.sources, this.destinations, this.attackers, this.targets]) held.clear();
  }

  refused(context: PacketContext, code: string | undefined): void {
    const threat = code === undefined ? undefined : BY_CODE[code];
    if (threat !== undefined && context.packet.sourceIP instanceof IPAddress) {
      if (COMBINED.has(threat)) this.statistics.refused(context.packet.sourceIP.toString(), 'firewall');
      if (threat === 'inspect-drop') this.statistics.refused(context.packet.sourceIP.toString(), 'inspection');
      if (threat === 'scanning-threat') this.droppedAsScan(context.packet as IPv4Packet);
    }
    if (threat === undefined || (!this.basic && this.scanning === undefined)) return;
    this.event(threat);
    if (threat !== 'scanning-threat' || !(context.packet.sourceIP instanceof IPAddress)) return;
    this.scanned(context.packet.sourceIP.toString(), context.ingressPort, context.packet.destinationIP.toString(), context.egressPort);
  }

  closed(session: FirewallSession, reason: SessionCloseReason): void {
    const { c2s, tcpState, counters, ingressInterface, egressInterface } = session;
    if (c2s.sourceIP.includes(':')) return;
    const unfinished = tcpState !== undefined && HANDSHAKE.includes(tcpState);
    const silent = reason === 'timeout' && (unfinished || (c2s.protocol === UDP && counters.packetsS2C === 0));
    if (silent) { this.event('syn-attack'); this.statistics.unanswered(session); }
    if (!silent && !(unfinished && reason === 'tcp-rst')) return;
    this.event('scanning-threat');
    this.scanned(c2s.sourceIP, ingressInterface, c2s.destIP, egressInterface);
  }

  private droppedAsScan(packet: IPv4Packet): void {
    this.statistics.dropped({ source: packet.sourceIP.toString(), destination: packet.destinationIP.toString(), protocol: packet.protocol, destinationPort: transportPorts(packet).destPort ?? 0 });
  }

  intercepted({ packet, egressPort }: PacketContext, arrived: IPv4Packet): void {
    const port = transportPorts(arrived).destPort ?? 0;
    const translated = packet as IPv4Packet;
    this.interceptions?.intercepted({
      mapped: `${arrived.destinationIP}:${port}`, real: `${translated.destinationIP}:${transportPorts(translated).destPort ?? port}`, iface: egressPort ?? '',
    }, arrived.sourceIP.toString(), this.fw.now());
  }

  private event(threat: AsaThreat): void {
    if (!this.basic) return;
    const now = this.fw.now();
    for (const each of COMBINED.has(threat) ? [threat, 'fw-drop' as const] : [threat]) {
      for (const rate of this.ratesOf(each)) rate.count(now);
    }
  }

  private scanned(source: string, ingress: string, destination: string, egress: string | undefined): void {
    if (this.scanning === undefined) return;
    if (this.suspect(this.sources, source, ingress)) {
      this.attackers.set(source, ingress);
      if (this.scanning.shuns && !this.exempted(source)) this.shunAttacker(source, ingress);
    }
    if (this.suspect(this.destinations, destination, egress ?? ingress)) this.targets.set(destination, egress ?? ingress);
  }

  private suspect(hosts: Map<string, HostRecord>, address: string, iface: string): boolean {
    const now = this.fw.now();
    const held = hosts.get(address) ?? { iface, rates: this.limitsOf('scanning-threat').map((limit) => new EventRate(limit)) };
    hosts.set(address, held);
    return held.rates.map((rate) => rate.count(now)).includes(true);
  }

  private exempted(source: string): boolean {
    const address = new IPAddress(source).toUint32();
    return this.scanning!.exemptions.some((each) => {
      if ('group' in each) return this.fw.getObjectStore().matchesAnyAddress([each.group], source);
      const bits = new IPAddress(each.mask).toUint32();
      return ((address & bits) >>> 0) === ((new IPAddress(each.network).toUint32() & bits) >>> 0);
    });
  }

  private shunAttacker(source: string, iface: string): void {
    if (this.shuns.some((held) => held.automatic && held.source === source)) return;
    this.shuns.push({ source, iface, automatic: true, dropped: 0, untilMs: this.fw.now() + (this.scanning?.durationSec ?? DEFAULT_SHUN_SEC) * 1000 });
    this.fw.hostShunned(source, true);
    this.watch();
  }

  shun(shun: Omit<AsaShun, 'dropped' | 'automatic'>): void {
    this.shuns.push({ ...shun, automatic: false, dropped: 0 });
    this.watch();
  }

  release(matches: (shun: AsaShun) => boolean): readonly AsaShun[] {
    const gone = this.shuns.filter(matches);
    for (const shun of gone) {
      this.shuns.splice(this.shuns.indexOf(shun), 1);
      if (shun.automatic) { this.attackers.delete(shun.source); this.sources.delete(shun.source); this.fw.hostShunned(shun.source, false); }
    }
    this.watch();
    return gone;
  }

  private watch(): void {
    if (this.shuns.some(({ untilMs }) => untilMs !== undefined)) {
      this.stopWatching ??= this.fw.every(EXPIRY_CHECK_MS, () => { const now = this.fw.now(); this.release(({ untilMs }) => untilMs !== undefined && untilMs <= now); });
      return;
    }
    this.stopWatching?.();
    this.stopWatching = undefined;
  }

  refuses(iface: string, packet: IPv4Packet): boolean {
    if (this.shuns.length === 0) return false;
    const source = packet.sourceIP.toString();
    const shun = this.shuns.find((held) => held.source === source && held.iface === iface);
    if (shun === undefined) return false;
    shun.dropped++;
    if (shun.automatic) this.droppedAsScan(packet);
    return true;
  }

  reset(): void {
    this.basic = true;
    this.scanning = undefined;
    this.limits.clear();
    this.statistics.reset();
    this.interceptions = undefined;
    this.clearRates();
    this.clearScanning();
  }
}

export const DEFAULT_SHUN_DURATION_SEC = DEFAULT_SHUN_SEC;
