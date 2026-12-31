import { padToWidth } from '@/network/devices/shells/cli/TextTable';
import type { ForwardingCounters } from '@/network/pim/ForwardingCounters';
import type { PimMroutEntry } from '@/network/pim/types';
import type { AsaFirewall } from '../AsaFirewall';

export const NO_ROUTER = '0.0.0.0';
export const DEFAULT_ACTIVE_KBPS = 4;
const ENTRY_LIFETIME_MS = 210_000;
const REGISTER_TUNNEL = 'Tunnel0';
const ADDRESS_WIDTH = 19;

export interface RouteQuery {
  readonly group?: string;
  readonly source?: string;
  readonly reserved: boolean;
  readonly view?: 'active' | 'count' | 'pruned' | 'summary';
  readonly kbps: number;
}

export function clock(milliseconds: number): string {
  const seconds = Math.max(0, Math.floor(milliseconds / 1000));
  return [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60].map((part) => String(part).padStart(2, '0')).join(':');
}

export interface MulticastSource { readonly address: string | null; readonly traffic: ForwardingCounters | undefined }

export interface MulticastGroup { readonly group: string; readonly shared: ForwardingCounters | undefined; readonly sources: readonly MulticastSource[] }

export function forwardingFigures(traffic: ForwardingCounters | undefined): string {
  const [rates, refused] = [traffic?.rates(), traffic?.refused ?? { 'wrong-interface': 0, 'nowhere-to-go': 0 }];
  return `   Forwarding: ${traffic?.packets ?? 0}/${Math.max(0, rates?.packetsPerSecond ?? 0)}/${traffic?.averageSize ?? 0}/${rates?.kbps ?? 0}, `
    + `Other: ${refused['wrong-interface'] + refused['nowhere-to-go']}/${refused['wrong-interface']}/${refused['nowhere-to-go']}`;
}

export function groupStatistics(shown: readonly MulticastGroup[], routes: number, groups: number, sources: number): string {
  return ['IP Multicast Statistics', `${routes} routes, ${groups} groups, ${(groups === 0 ? 0 : sources / groups).toFixed(2)} average sources per group`,
    'Forwarding Counts: Pkt Count/Pkts per second/Avg Pkt Size/Kilobits per second', 'Other counts: Total/RPF failed/Other drops(OIF-null, rate-limit etc)',
    ...shown.flatMap((each) => [`Group: ${each.group}`, '  RP-tree:', forwardingFigures(each.shared), ...each.sources.flatMap(({ address, traffic }) => [`  Source: ${address},`, forwardingFigures(traffic)]),
      ...(each.sources.length === 0 ? [] : [`  Tot. shown: Source count: ${each.sources.length}, pkt count: ${each.shared?.packets ?? 0}`])])].join('\n');
}

export function activeSources(entries: readonly PimMroutEntry[], kbps: number, nameOf: (address: string) => string): string {
  const groups = new Map<string, string[]>();
  for (const { groupAddress, sourceAddress, traffic } of entries) {
    const rates = traffic.rates();
    if (sourceAddress === null || Math.max(rates.kbps, rates.recentKbps) < kbps) continue;
    groups.set(groupAddress, [...groups.get(groupAddress) ?? [], `   Source: ${sourceAddress} (${nameOf(sourceAddress)})`,
      `     Rate: ${rates.packetsPerSecond} pps/${rates.kbps} kbps(1sec), ${rates.recentKbps} kbps(last ${rates.recentSec} secs), ${rates.lifeKbps} kbps(life avg)`]);
  }
  return [`Active IP Multicast Sources - sending >= ${kbps} kbps`, ...[...groups].flatMap(([group, sources]) => [`Group: ${group}, (${nameOf(group)})`, ...sources])].join('\n');
}

const LEGEND = [
  'Multicast Routing Table', 'Flags: D - Dense, S - Sparse, B - Bidir Group, s - SSM Group,', '       C - Connected, L - Local, I - Received Source Specific Host Report,',
  '       P - Pruned, R - RP-bit set, F - Register flag, T - SPT-bit set,', '       J - Join SPT', 'Timers: Uptime/Expires', 'Interface state: Interface, State', '',
];

export class AsaMrouteViews {
  constructor(private readonly fw: AsaFirewall) {}

  private get state() { return this.fw.multicast(); }

  private nameOf(port: string): string { return this.fw.getZoneTable().zoneOf(port) ?? port; }

  render(entries: readonly PimMroutEntry[], summary: boolean): string {
    if (entries.length === 0) return 'No mroute entries found.';
    return [...LEGEND, ...entries.flatMap((entry) => (entry.sourceAddress === null ? this.shared(entry, summary) : this.fromSource(entry, summary)))].join('\n').trimEnd();
  }

  private until(milliseconds: number | undefined): string { return milliseconds === undefined ? 'never' : clock(milliseconds - this.state.clock()); }

  private connected(entry: PimMroutEntry): boolean { return [...entry.members].some((port) => this.state.running!.igmp.hasMember(port, entry.groupAddress)); }

  private sharedFlags(entry: PimMroutEntry): string {
    const connected = this.connected(entry);
    return [entry.rpAddress === null ? 'D' : 'S', connected ? 'C' : '', [...entry.members].some((port) => this.state.settingsOf(port).joined.has(entry.groupAddress)) ? 'L' : '', entry.outgoingInterfaces.size === 0 ? 'P' : '',
      connected && entry.rpAddress !== null && !this.state.running!.pim.sourceTrees.keepsSharedTree(entry.groupAddress) ? 'J' : ''].join('');
  }

  private interfaceLines(entry: PimMroutEntry, ports: Iterable<string>, expires: (port: string) => string): string[] {
    const now = this.state.clock();
    return [...ports].map((port) => `    ${this.nameOf(port)}, ${entry.outgoingInterfaces.has(port) ? 'Forward' : 'Null'}, ${clock(now - (entry.outgoingSinceMs.get(port) ?? entry.uptimeMs))}/${expires(port)}`);
  }

  private sharedInterfaces(entry: PimMroutEntry): string[] {
    return this.interfaceLines(entry, new Set([...entry.members, ...entry.downstream.keys()]), (port) => (entry.members.has(port) ? 'never' : this.until(entry.downstream.get(port))));
  }

  private shared(entry: PimMroutEntry, summary: boolean): string[] {
    const own = entry.rpAddress !== null && this.fw.getInterfaceTable().owningInterface(entry.rpAddress) !== undefined;
    const expires = entry.members.size > 0 || entry.downstream.size === 0 ? 'never' : this.until(Math.max(...entry.downstream.values()));
    const title = `(*, ${entry.groupAddress}), ${clock(this.state.clock() - entry.uptimeMs)}/${expires}, RP ${entry.rpAddress ?? NO_ROUTER}, flags: ${this.sharedFlags(entry)}`;
    if (summary) return [title];
    const incoming = own ? REGISTER_TUNNEL : entry.incomingInterface === null ? 'Null' : this.nameOf(entry.incomingInterface);
    return [title, `  Incoming interface: ${incoming}`, `  RPF nbr: ${own ? entry.rpAddress : entry.upstreamNeighborIp ?? NO_ROUTER}`, '  Immediate Outgoing interface list:', ...this.sharedInterfaces(entry), ''];
  }

  private fromSource(entry: PimMroutEntry, summary: boolean): string[] {
    const uptime = clock(this.state.clock() - entry.uptimeMs);
    const tunnelled = entry.registering === true && entry.registerSuppressedUntilMs === undefined;
    const flags = [entry.rpAddress === null ? 'D' : 'S', entry.switched ? 'J' : '', entry.outgoingInterfaces.size === 0 && !tunnelled ? 'P' : '', entry.registering === true ? 'F' : '', entry.onSourceTree ? 'T' : ''].join('');
    const title = `(${entry.sourceAddress}, ${entry.groupAddress}), ${uptime}/${this.until(entry.lastDataMs + ENTRY_LIFETIME_MS)}, flags: ${flags}`;
    if (summary) return [`  ${title}`];
    const immediate = [...entry.downstream.keys()].filter((port) => port !== entry.incomingInterface);
    const inherited = [...entry.outgoingInterfaces].filter((port) => !immediate.includes(port));
    const star = this.state.running!.pim.getMroute(entry.groupAddress);
    return [title, `  Incoming interface: ${this.nameOf(entry.incomingInterface ?? '')}`, `  RPF nbr: ${entry.upstreamNeighborIp ?? entry.sourceAddress}${tunnelled ? ', Registering' : ''}`,
      ...(immediate.length > 0 || tunnelled || inherited.length === 0 ? ['  Immediate Outgoing interface list:', ...this.interfaceLines(entry, immediate, (port) => this.until(entry.downstream.get(port)))] : []),
      ...(tunnelled ? [`    ${REGISTER_TUNNEL}, Forward, ${uptime}/never`] : []),
      ...(star === undefined || inherited.length === 0 ? [] : ['  Inherited Outgoing interface list:', ...this.interfaceLines(star, inherited, (port) => (star.members.has(port) ? 'never' : this.until(star.downstream.get(port))))]), ''];
  }

  tunnels(): string {
    const agent = this.state.running?.pim;
    if (agent === undefined) return '';
    const row = (name: string, rp: string, source: string): string => `${padToWidth(name, ADDRESS_WIDTH)}${padToWidth(rp, ADDRESS_WIDTH - 1)}${source}`;
    return [row('Interface', 'RP Address', 'Source Address'), ...[...new Set(agent.listRps().map(({ rpAddress }) => rpAddress))].flatMap((rp) => [
      row(REGISTER_TUNNEL, rp, this.fw.localAddressToward(rp) ?? NO_ROUTER), ...(this.fw.getInterfaceTable().owningInterface(rp) === undefined ? [] : [row(REGISTER_TUNNEL, rp, ' -')]),
    ])].join('\n');
  }
}
