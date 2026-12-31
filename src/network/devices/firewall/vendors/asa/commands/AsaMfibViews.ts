import type { ForwardingCounters } from '@/network/pim/ForwardingCounters';
import { ipToUint32 } from '@/network/core/ip';
import type { PimMroutEntry } from '@/network/pim/types';
import type { AsaFirewall } from '../AsaFirewall';
import { forwardingFigures, groupStatistics, type MulticastGroup, type RouteQuery } from './AsaMulticastViews';

const LEGEND = [
  'Entry Flags: C - Directly Connected, S - Signal, IA - Inherit A flag,', '             AR - Activity Required, K - Keepalive', 'Forwarding Counts: Pkt Count/Pkts per second/Avg Pkt Size/Kbits per second',
  'Other counts: Total/RPF failed/Other drops', 'Interface Flags: A - Accept, F - Forward, NS - Negate Signalling', '             IC - Internal Copy, NP - Not platform switched', '             SP - Signal Present',
  'Interface Counts: FS Pkt Count/PS Pkt Count',
];
const STATUS = ['IP Multicast Forwarding (MFIB) status:', '    Configuration Status: enabled', '    Operational Status: running'];
const ALL_SYSTEMS = '224.0.0.1';
const RESERVED: readonly (readonly [string, string])[] = [['224.0.0.0/4', 'C K'], ['224.0.0.0/24', 'K'], [ALL_SYSTEMS, '']];
const PERMANENT: readonly (readonly [string, string])[] = [['224.0.1.39', 'S K'], ['224.0.1.40', 'S K'], ['232.0.0.0/8', 'K']];
const INTERFACE_NAME_WIDTH = 20;
const TOTAL_WIDTH = 7;

const firstAddress = (group: string): number => ipToUint32(group.split('/')[0]);

export class AsaMfibViews {
  constructor(private readonly fw: AsaFirewall) {}

  private get state() { return this.fw.multicast(); }

  private nameOf(port: string): string { return this.fw.getZoneTable().zoneOf(port) ?? port; }

  private title(group: string, source: string | null, flags: string): string { return `(${source ?? '*'},${group}) Flags: ${flags}`.trimEnd(); }

  private permanent([group, flags]: readonly [string, string]): string[] {
    const traffic = this.state.permanentTraffic.get(group);
    return [this.title(group, null, flags), forwardingFigures(traffic), ...this.sentLines(traffic, [...traffic?.sentOn.keys() ?? []], 'F', false),
      ...(group === ALL_SYSTEMS ? this.interfaces().map((port) => `   ${this.nameOf(port)} Flags: IC`) : [])];
  }

  private sentLines(traffic: ForwardingCounters | undefined, ports: readonly string[], flags: string, fastSwitched: boolean): string[] {
    return ports.flatMap((port) => {
      const sent = traffic?.sentOn.get(port) ?? 0;
      return [`   ${this.nameOf(port)} Flags: ${flags}`, `     Pkts: ${fastSwitched ? `${sent}/0` : `0/${sent}`}`];
    });
  }

  private entry({ groupAddress, sourceAddress, rpAddress, incomingInterface, outgoingInterfaces, traffic }: PimMroutEntry): string[] {
    const fromSource = sourceAddress !== null;
    return [this.title(groupAddress, sourceAddress, fromSource ? 'K' : rpAddress === null ? 'S K' : 'C K'), forwardingFigures(traffic),
      ...(incomingInterface === null ? [] : [`   ${this.nameOf(incomingInterface)} Flags: A`]), ...this.sentLines(traffic, [...outgoingInterfaces], rpAddress === null ? 'F' : 'F NS', fromSource)];
  }

  private interfaces(): readonly string[] { return this.fw.interfaceNames().filter((port) => this.fw.getZoneTable().zoneOf(port) !== undefined); }

  entries(shown: readonly PimMroutEntry[], { group, source, reserved }: RouteQuery): string {
    if (reserved) return [...LEGEND, ...RESERVED.flatMap((each) => this.permanent(each))].join('\n');
    const permanent = source !== undefined ? [] : PERMANENT.filter(([range]) => group === undefined || range === group);
    const lines = [...permanent.map((each) => ({ at: firstAddress(each[0]), lines: this.permanent(each) })), ...shown.map((each) => ({ at: firstAddress(each.groupAddress), lines: this.entry(each) }))];
    return [...LEGEND, ...lines.sort((left, right) => left.at - right.at).flatMap((each) => each.lines)].join('\n');
  }

  count(shown: readonly PimMroutEntry[], { group, source, reserved }: RouteQuery): string {
    const all = this.state.running!.pim.listMroutes();
    const groups = new Set(all.map(({ groupAddress }) => groupAddress));
    const sources = all.filter(({ sourceAddress }) => sourceAddress !== null).length;
    const permanent = reserved ? RESERVED : source !== undefined ? [] : PERMANENT.filter(([range]) => group === undefined || range === group);
    const listed: MulticastGroup[] = [
      ...permanent.map(([range]) => ({ group: range, shared: this.state.permanentTraffic.get(range), sources: [] })),
      ...(reserved ? [] : [...new Set(shown.map(({ groupAddress }) => groupAddress))].map((each) => ({
        group: each, shared: all.find(({ groupAddress, sourceAddress }) => groupAddress === each && sourceAddress === null)?.traffic,
        sources: shown.filter(({ groupAddress, sourceAddress }) => groupAddress === each && sourceAddress !== null).map(({ sourceAddress, traffic }) => ({ address: sourceAddress, traffic })),
      }))),
    ].sort((left, right) => firstAddress(left.group) - firstAddress(right.group));
    return groupStatistics(listed, all.length + RESERVED.length + PERMANENT.length, groups.size + PERMANENT.length, sources);
  }

  status(): string { return STATUS.join('\n'); }

  onInterfaces(ports: readonly string[]): string {
    return [...STATUS, 'MFIB interface       status    CEF-based output', `${' '.repeat(28)}[configured,available]`,
      ...ports.map((port) => `${this.nameOf(port).padStart(INTERFACE_NAME_WIDTH)}   ${this.fw.getInterfaceTable().isUp(port) ? 'up' : 'down'}   [        no,       no]`)].join('\n');
  }

  summary(): string {
    const all = this.state.running!.pim.listMroutes();
    const permanent = [...RESERVED, ...PERMANENT];
    const ranges = permanent.filter(([range]) => range.includes('/')).length;
    const [sources, shared] = [all.filter(({ sourceAddress }) => sourceAddress !== null).length, all.filter(({ sourceAddress }) => sourceAddress === null).length + permanent.length - ranges];
    const line = (total: number, text: string): string => `  ${String(total).padEnd(TOTAL_WIDTH)}${text}`;
    return ['IPv6 MFIB summary:', line(sources + shared + ranges, `total entries [${sources} (S,G), ${shared} (*,G), ${ranges} (*,G/m)]`), line(this.interfaces().length, 'total MFIB interfaces')].join('\n');
  }
}
