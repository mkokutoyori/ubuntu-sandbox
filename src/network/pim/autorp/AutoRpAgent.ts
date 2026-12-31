import type { IScheduler } from '@/events/Scheduler';
import { TimerSet } from '@/events/TimerSet';
import { ipToUint32 } from '@/network/core/ip';
import { IPAddress, type IPv4Packet } from '@/network/core/types';
import { buildUdpOverIpv4 } from '@/network/layers/transport/UdpEgress';
import type { PimAgent, PimHost } from '../PimAgent';
import { matchesGroupRange } from '../types';
import {
  AUTO_RP_ANNOUNCE_GROUP, AUTO_RP_DISCOVERY_GROUP, AUTO_RP_PORT, autoRpMessageOf, encodeAutoRp, isAutoRpGroup, type AutoRpCandidate, type AutoRpMessage, type AutoRpRange,
} from './AutoRpMessage';

export const AUTO_RP_INTERVAL_SEC = 60;
const HOLDTIME_INTERVALS = 3;
const LONGEST_HOLDTIME_SEC = 0xffff;

export interface AutoRpCandidacy {
  readonly iface: string;
  readonly scope: number;
  readonly intervalSec: number;
  readonly groupList?: string;
}

export interface AutoRpAgency { readonly iface?: string; readonly scope: number; readonly intervalSec: number }

export interface AutoRpMapping {
  readonly rpAddress: string;
  readonly range: AutoRpRange;
  readonly infoSource: string;
  readonly sinceMs: number;
  readonly expiresMs: number;
  readonly elected: boolean;
}

export interface AutoRpHost extends PimHost {
  rangesOf(groupList: string | undefined): readonly AutoRpRange[];
  hasMember(iface: string, group: string): boolean;
}

const keyOf = ({ address, maskBits, denied }: AutoRpRange): string => `${denied ? '-' : ''}${address}/${maskBits}`;

export class AutoRpAgent {
  enabled = true;
  listener = false;
  readonly statistics = { announce: { sent: 0, received: 0 }, discovery: { sent: 0, received: 0 } };
  private readonly candidacies = new Map<string, AutoRpCandidacy>();
  private readonly announced = new Map<string, AutoRpMapping>();
  private readonly learned = new Map<string, AutoRpMapping>();
  private readonly due = new Map<string, number>();
  private agency?: AutoRpAgency;
  private readonly timers: TimerSet;
  private running = false;

  constructor(private readonly host: AutoRpHost, private readonly pim: PimAgent, scheduler: () => IScheduler) { this.timers = new TimerSet(scheduler); }

  start(): void { this.running = true; this.arm(); }

  stop(): void { this.running = false; this.timers.clearAll(); }

  setEnabled(on: boolean): void {
    this.enabled = on;
    if (!on) { this.announced.clear(); this.learned.clear(); this.due.clear(); this.publish(); }
    this.attend();
  }

  get mappingAgency(): AutoRpAgency | undefined { return this.agency; }

  listCandidacies(): readonly AutoRpCandidacy[] { return [...this.candidacies.values()]; }

  announce(candidacy: AutoRpCandidacy): void { this.candidacies.set(candidacy.iface, candidacy); this.due.delete(candidacy.iface); this.attend(); }

  withdraw(iface: string): boolean { const held = this.candidacies.delete(iface); this.due.delete(iface); this.attend(); return held; }

  serveMappings(agency: AutoRpAgency | undefined): void {
    this.agency = agency;
    this.due.delete('');
    if (agency === undefined) { this.announced.clear(); this.publish(); }
    this.attend();
  }

  mappings(): readonly AutoRpMapping[] {
    const inUse = this.inUse();
    const inOrder = (left: AutoRpMapping, right: AutoRpMapping): number => ipToUint32(left.range.address) - ipToUint32(right.range.address) || left.range.maskBits - right.range.maskBits || Number(right.elected) - Number(left.elected) || ipToUint32(right.rpAddress) - ipToUint32(left.rpAddress);
    return [...inUse.values(), ...[...this.announced.values()].filter(({ rpAddress, range }) => inUse.get(keyOf(range))?.rpAddress !== rpAddress)].sort(inOrder);
  }

  isCandidate(): boolean { return this.enabled && this.candidacies.size > 0; }

  receive(inPort: string, packet: IPv4Packet): boolean {
    const group = packet.destinationIP.toString();
    if (!this.running || !this.enabled || !isAutoRpGroup(group) || this.pim.getInterfaceRuntime(inPort)?.enabled !== true) return false;
    if (this.pim.reversePathOf(packet.sourceIP.toString()) !== inPort) return true;
    const message = autoRpMessageOf(packet);
    if (message !== null) {
      if (message.kind === 'discovery' || this.agency !== undefined) this.statistics[message.kind].received++;
      this.hear(message, packet.sourceIP.toString(), group);
    }
    const served = (iface: string): boolean => this.host.hasMember(iface, group);
    if (!this.floodsOn(inPort, group)) return false;
    this.pim.floodDense(inPort, packet, served, (iface) => this.floodsOn(iface, group));
    return true;
  }

  private floodsOn(iface: string, group: string): boolean { return this.listener || (this.pim.resolveRpForGroup(group) === null && this.pim.getInterfaceRuntime(iface)?.mode !== 'sparse'); }

  private hear(message: AutoRpMessage, infoSource: string, group: string): void {
    if (group === AUTO_RP_ANNOUNCE_GROUP && message.kind === 'announce' && this.agency !== undefined) {
      if (this.keep(this.announced, message, infoSource, (candidate, range) => `${candidate.address} ${keyOf(range)}`)) this.announcementsChanged();
    }
    if (group === AUTO_RP_DISCOVERY_GROUP && message.kind === 'discovery') {
      if (this.keep(this.learned, message, infoSource, (_candidate, range) => keyOf(range))) this.publish();
    }
    this.attend();
  }

  private keep(table: Map<string, AutoRpMapping>, { holdtimeSec, candidates }: AutoRpMessage, infoSource: string, name: (candidate: AutoRpCandidate, range: AutoRpRange) => string): boolean {
    const now = this.pim.nowMs();
    let changed = false;
    for (const candidate of candidates) {
      for (const range of candidate.ranges) {
        const key = name(candidate, range);
        const held = table.get(key);
        if (held !== undefined && held.infoSource !== infoSource && ipToUint32(held.infoSource) > ipToUint32(infoSource)) continue;
        const same = held?.rpAddress === candidate.address;
        if (!same) changed = true;
        table.set(key, { rpAddress: candidate.address, range, infoSource, sinceMs: same ? held.sinceMs : now, expiresMs: now + holdtimeSec * 1000, elected: table === this.learned });
      }
    }
    return changed;
  }

  private announcementsChanged(): void { this.due.delete(''); this.publish(); }

  private elected(): ReadonlyMap<string, AutoRpMapping> {
    const winners = new Map<string, AutoRpMapping>();
    for (const mapping of this.announced.values()) {
      const held = winners.get(keyOf(mapping.range));
      if (held === undefined || ipToUint32(mapping.rpAddress) > ipToUint32(held.rpAddress)) winners.set(keyOf(mapping.range), { ...mapping, elected: true });
    }
    return winners;
  }

  private inUse(): ReadonlyMap<string, AutoRpMapping> { return new Map([...this.learned, ...this.elected()]); }

  private electedCandidates(): readonly AutoRpCandidate[] {
    const byAddress = new Map<string, AutoRpRange[]>();
    for (const { rpAddress, range } of this.elected().values()) byAddress.set(rpAddress, [...byAddress.get(rpAddress) ?? [], range]);
    return [...byAddress].map(([address, ranges]) => ({ address, ranges }));
  }

  private publish(): void {
    const held = [...this.inUse().values()];
    const denied = held.filter(({ range }) => range.denied);
    this.pim.learnAutoRps(held.filter(({ range }) => !range.denied).map(({ rpAddress, range, expiresMs }) => ({
      rpAddress, groupRangeAddress: range.address, groupRangeMaskBits: range.maskBits, isStatic: false, isAutoRp: true, expiresMs,
      ...(denied.length === 0 ? {} : { admitsGroup: (group: string) => !denied.some((refused) => refused.range.maskBits >= range.maskBits && matchesGroupRange(group, refused.range.address, refused.range.maskBits)) }),
    })));
  }

  private attend(): void {
    if (!this.running) return;
    const now = this.pim.nowMs();
    if (this.enabled) {
      for (const candidacy of [...this.candidacies.values()]) if ((this.due.get(candidacy.iface) ?? 0) <= now) this.sendAnnouncement(candidacy, now);
      if (this.agency !== undefined && this.announced.size > 0 && (this.due.get('') ?? 0) <= now) this.sendMappings(this.agency, now);
    }
    this.arm();
  }

  private sendAnnouncement({ iface, scope, intervalSec, groupList }: AutoRpCandidacy, now: number): void {
    this.due.set(iface, now + intervalSec * 1000);
    const address = this.host.getPort(iface)?.getIPAddress();
    const ranges = this.host.rangesOf(groupList);
    if (address == null || ranges.length === 0) return;
    this.send(AUTO_RP_ANNOUNCE_GROUP, address, scope, { kind: 'announce', holdtimeSec: Math.min(intervalSec * HOLDTIME_INTERVALS, LONGEST_HOLDTIME_SEC), candidates: [{ address: address.toString(), ranges }] });
  }

  private sendMappings({ iface, scope, intervalSec }: AutoRpAgency, now: number): void {
    this.due.set('', now + intervalSec * 1000);
    const chosen = iface ?? this.host.getPorts().filter((port) => port.getIPAddress() !== null && this.pim.getInterfaceRuntime(port.getName())?.enabled).map((port) => port.getName())[0];
    const address = chosen === undefined ? null : this.host.getPort(chosen)?.getIPAddress();
    if (address != null) this.send(AUTO_RP_DISCOVERY_GROUP, address, scope, { kind: 'discovery', holdtimeSec: Math.min(intervalSec * HOLDTIME_INTERVALS, LONGEST_HOLDTIME_SEC), candidates: this.electedCandidates() });
  }

  private send(group: string, source: IPAddress, scope: number, message: AutoRpMessage): void {
    const payload = encodeAutoRp(message);
    this.statistics[message.kind].sent++;
    for (const { iface } of this.pim.servedInterfaces()) {
      this.host.emitMulticast?.(iface, buildUdpOverIpv4(source, { destination: new IPAddress(group), destinationPort: AUTO_RP_PORT, sourcePort: AUTO_RP_PORT, payload, payloadBytes: payload.length, ttl: scope }), iface);
    }
    if (message.kind === 'announce') this.hear(message, source.toString(), group);
  }

  private expire(): void {
    const now = this.pim.nowMs();
    for (const table of [this.announced, this.learned]) {
      const before = table.size;
      for (const [key, { expiresMs }] of table) if (expiresMs <= now) table.delete(key);
      if (table.size === before) continue;
      if (table === this.learned) this.publish(); else this.announcementsChanged();
    }
  }

  private arm(): void {
    this.timers.clearAll();
    if (!this.running || !this.enabled) return;
    const awaited = [...this.candidacies.keys(), ...(this.agency !== undefined && this.announced.size > 0 ? [''] : [])];
    const moments = [...[...this.announced.values(), ...this.learned.values()].map(({ expiresMs }) => expiresMs), ...awaited.flatMap((name) => this.due.get(name) ?? [])];
    if (moments.length === 0) return;
    this.timers.setTimeout(() => { this.expire(); this.attend(); }, Math.max(0, Math.min(...moments) - this.pim.nowMs()));
  }
}
