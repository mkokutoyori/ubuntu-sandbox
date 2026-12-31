import type { AsaMulticastHost, AsaMulticastList, AsaMulticastNumber } from '@/cli/vendors/asa/asaMulticastFamily';
import { padToWidth } from '@/network/devices/shells/cli/TextTable';
import { isMulticastIpv4, isValidIPv4 } from '@/network/core/ip';
import { groupMembershipIntervalSec, isConfiguredGroup, isReservedMulticast } from '@/network/igmp/types';
import { matchesGroupRange, type PimMroutEntry } from '@/network/pim/types';
import type { AsaFirewall } from '../AsaFirewall';
import { ASA_INVALID_INPUT } from '../AsaMessages';
import { WordCursor } from '../acl/WordCursor';
import { IGMP_DEFAULTS, PIM_DEFAULTS, type AsaMulticastInterface, type AsaStaticMroute } from '../multicast/AsaMulticast';

const DEFAULTS = { ...IGMP_DEFAULTS, ...PIM_DEFAULTS };
const NO_ROUTER = '0.0.0.0';
const NUMBER_WORDS: readonly (readonly [AsaMulticastNumber, string])[] = [
  ['version', 'igmp version'], ['limit', 'igmp limit'], ['queryIntervalSec', 'igmp query-interval'], ['maxResponseSec', 'igmp query-max-response-time'], ['queryTimeoutSec', 'igmp query-timeout'],
  ['drPriority', 'pim dr-priority'], ['helloIntervalSec', 'pim hello-interval'], ['joinPruneIntervalSec', 'pim join-prune-interval'],
];

const LEGEND = [
  'Multicast Routing Table', 'Flags: D - Dense, S - Sparse, B - Bidir Group, s - SSM Group,', '       C - Connected, L - Local, I - Received Source Specific Host Report,',
  '       P - Pruned, R - RP-bit set, F - Register flag, T - SPT-bit set,', '       J - Join SPT', 'Timers: Uptime/Expires', 'Interface state: Interface, State', '',
];
const TOPOLOGY_LEGEND = [
  'IP PIM Multicast Topology Table', 'Entry state: (*/S,G)[RPT/SPT] Protocol Uptime Info', 'Entry flags: KAT - Keep Alive Timer, AA - Assume Alive, PA - Probe Alive,',
  '    RA - Really Alive, LH - Last Hop, DSS - Don\'t Signal Sources,', '    RR - Register Received, SR', '',
];

const FORWARDING_LEGEND = [
  'Entry Flags: C - Directly Connected, S - Signal, IA - Inherit A flag,', '             AR - Activity Required, D - Drop', 'Forwarding counts: Pkt Count/Pkts per second/Avg Pkt Size/Kbits per second',
  'Other counts: Total/RPF failed/Other drops', 'Interface flags: A - Accept, F - Forward, NS - Negate Signalling', '             IC - Internal Copy, NP - Not platform switched', '             SP - Signal Present',
  'Interface Counts: FS Pkt Count/PS Pkt Count',
];
const ENTRY_LIFETIME_MS = 210_000;

const clock = (milliseconds: number): string => {
  const seconds = Math.max(0, Math.floor(milliseconds / 1000));
  return [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60].map((part) => String(part).padStart(2, '0')).join(':');
};

export class AsaMulticastCommands implements AsaMulticastHost {
  constructor(private readonly fw: AsaFirewall, private readonly selectedPort: () => string) {}

  private get state() { return this.fw.multicast(); }

  private get selected(): AsaMulticastInterface { return this.state.on(this.selectedPort()); }

  private settled(): string { this.fw.accessPolicy().refresh(); this.state.apply(); return ''; }

  private nameOf(port: string): string { return this.fw.getZoneTable().zoneOf(port) ?? port; }

  private portOf(nameif: string | undefined): string | undefined { return nameif === undefined ? undefined : this.fw.portNamed(nameif); }

  routing(on: boolean): string { this.state.enable(on); return ''; }

  protocol(which: 'igmp' | 'pim', on: boolean): string { this.selected[which] = on; return this.settled(); }

  value(which: AsaMulticastNumber, value: string | undefined): string {
    Object.assign(this.selected, { [which]: value === undefined ? DEFAULTS[which] : Number(value) });
    return this.settled();
  }

  list(which: AsaMulticastList, acl: string | undefined): string {
    if (acl !== undefined && which !== 'accessGroup' && !this.isStandard(acl)) return ASA_INVALID_INPUT;
    this.selected[which] = acl;
    return this.settled();
  }

  private isStandard(acl: string): boolean {
    const entries = this.fw.accessPolicy().lists.get(acl)?.entries;
    return entries === undefined || entries.every(({ entry }) => entry.kind !== 'extended');
  }

  group(kind: 'joined' | 'fixed', group: string, present: boolean): string {
    if (!isMulticastIpv4(group) || isReservedMulticast(group)) return ASA_INVALID_INPUT;
    const held = this.selected[kind];
    if (present) held.add(group);
    else if (!held.delete(group)) return ASA_INVALID_INPUT;
    return this.settled();
  }

  bsrBorder(on: boolean): string { this.selected.bsrBorder = on; return this.settled(); }

  rendezvousPoint(address: string, acl: string | undefined, present: boolean): string {
    const held = this.state.rendezvousPoints;
    const at = held.findIndex((each) => each.address === address);
    if (!present && at < 0) return ASA_INVALID_INPUT;
    if (present && acl !== undefined && !this.isStandard(acl)) return ASA_INVALID_INPUT;
    if (at >= 0) held.splice(at, 1);
    if (present) held.push({ address, acl });
    return this.settled();
  }

  bsrCandidate(nameif: string | undefined, hashLength: string | undefined, priority: string | undefined): string {
    if (nameif !== undefined && this.portOf(nameif) === undefined) return ASA_INVALID_INPUT;
    const typed = (value: string | undefined): number | undefined => (value === undefined ? undefined : Number(value));
    this.state.bsr = nameif === undefined ? undefined : { nameif, hashLength: typed(hashLength), priority: typed(priority) };
    return this.settled();
  }

  sharedTree(acl: string | undefined, present: boolean): string {
    if (acl !== undefined && !this.isStandard(acl)) return ASA_INVALID_INPUT;
    this.state.sharedTreeOnly = present ? { acl } : undefined;
    return this.settled();
  }

  acceptRegister(kind: 'list' | 'route-map' | undefined, name: string | undefined): string {
    this.state.registerFilter = kind === undefined || name === undefined ? undefined : { kind, name };
    return this.settled();
  }

  staticRoute(source: string, mask: string, text: string, present: boolean): string {
    const words = WordCursor.of(text);
    const towards = words.take();
    const distance = words.done() ? 0 : words.require((word) => (/^\d{1,3}$/.test(word) && Number(word) <= 255 ? Number(word) : undefined));
    words.finish();
    const rpf = isValidIPv4(towards) ? towards : undefined;
    if (rpf === undefined && this.portOf(towards) === undefined) return ASA_INVALID_INPUT;
    const { routes } = this.state;
    const at = routes.findIndex((held) => held.source === source && held.mask === mask && (held.rpf ?? held.nameif) === towards);
    if (at < 0 && !present) return ASA_INVALID_INPUT;
    if (at >= 0) routes.splice(at, 1);
    if (present) routes.push({ source, mask, distance, ...(rpf === undefined ? { nameif: towards } : { rpf }) });
    return this.settled();
  }

  interfaceLines(port: string): string[] {
    const held = this.state.interfaces.get(port);
    if (held === undefined) return [];
    return [
      ...(held.igmp ? [] : ['no igmp']), ...(held.pim ? [] : ['no pim']),
      ...NUMBER_WORDS.filter(([which]) => held[which] !== DEFAULTS[which]).map(([which, words]) => `${words} ${held[which]}`),
      ...(held.accessGroup === undefined ? [] : [`igmp access-group ${held.accessGroup}`]),
      ...[...held.joined].map((group) => `igmp join-group ${group}`), ...[...held.fixed].map((group) => `igmp static-group ${group}`),
      ...(held.neighborFilter === undefined ? [] : [`pim neighbor-filter ${held.neighborFilter}`]),
      ...(held.bsrBorder ? ['pim bsr-border'] : []), ...(held.boundary === undefined ? [] : [`multicast boundary ${held.boundary}`]),
    ].map((line) => ` ${line}`);
  }

  routingLines(): string[] { return this.state.running === undefined ? [] : ['multicast-routing']; }

  pimLines(): string[] {
    const { rendezvousPoints, bsr, sharedTreeOnly, registerFilter } = this.state;
    return [
      ...(registerFilter === undefined ? [] : [`pim accept-register ${registerFilter.kind} ${registerFilter.name}`]),
      ...rendezvousPoints.map(({ address, acl }) => ['pim rp-address', address, ...(acl === undefined ? [] : [acl])].join(' ')),
      ...(bsr === undefined ? [] : [['pim bsr-candidate', bsr.nameif, ...(bsr.hashLength === undefined ? [] : [bsr.hashLength]), ...(bsr.priority === undefined ? [] : [bsr.priority])].join(' ')]),
      ...(sharedTreeOnly === undefined ? [] : [`pim spt-threshold infinity${sharedTreeOnly.acl === undefined ? '' : ` group-list ${sharedTreeOnly.acl}`}`]),
    ];
  }

  routeLines(): string[] {
    return this.state.routes.map(({ source, mask, nameif, rpf, distance }: AsaStaticMroute) => `mroute ${source} ${mask} ${nameif ?? rpf}${distance === 0 ? '' : ` ${distance}`}`);
  }

  clear(section?: string): void {
    const { state } = this;
    if (section === undefined || section === 'multicast-routing') state.enable(false);
    if (section === undefined || section === 'pim') { state.rendezvousPoints.length = 0; state.bsr = state.sharedTreeOnly = state.registerFilter = undefined; }
    if (section === undefined || section === 'mroute') state.routes.length = 0;
    if (section === undefined) state.interfaces.clear();
    state.apply();
  }

  showGroups(text: string | undefined): string {
    const agent = this.state.running?.igmp;
    if (agent === undefined) return '';
    const words = (text ?? '').split(' ').filter(Boolean);
    if (words[0] === 'summary') {
      const all = agent.listGroups();
      return ['IGMP Route Summary', `  No. of (*,G) routes = ${all.length}`, '  No. of (S,G) routes = 0', `  No. of Group x Interfaces = ${all.length}`].join('\n');
    }
    const wanted = words.find(isMulticastIpv4);
    const named = words.find((word) => word !== wanted);
    const port = this.portOf(named);
    if (words.length > 2 || (named !== undefined && port === undefined)) return ASA_INVALID_INPUT;
    const now = agent.nowMs();
    const line = (group: string, name: string, uptime: string, expires: string, reporter: string): string => `${padToWidth(group, 17)}${padToWidth(name, 34)}${padToWidth(uptime, 13)}${padToWidth(expires, 12)}${reporter}`;
    return ['IGMP Connected Group Membership', line('Group Address', 'Interface', 'Uptime', 'Expires', 'Last Reporter'),
      ...agent.listGroups().filter((held) => (wanted === undefined || held.groupAddress === wanted) && (port === undefined || held.iface === port)).map((held) => line(held.groupAddress, this.nameOf(held.iface), clock(now - held.joinedMs),
        isConfiguredGroup(held) ? 'never' : clock(groupMembershipIntervalSec(agent.getInterfaceRuntime(held.iface)!) * 1000 - (now - held.lastReportMs)), held.lastReporterIp ?? NO_ROUTER))].join('\n');
  }

  private servedPorts(nameif: string | undefined): readonly string[] | undefined {
    if (nameif !== undefined) { const port = this.portOf(nameif); return port === undefined ? undefined : [port]; }
    return this.fw.interfaceNames().filter((port) => this.fw.getZoneTable().zoneOf(port) !== undefined);
  }

  showIgmpInterface(nameif: string | undefined): string {
    const ports = this.servedPorts(nameif);
    if (ports === undefined) return ASA_INVALID_INPUT;
    return ports.flatMap((port) => {
      const { ip, mask } = this.fw.getInterfaceTable().get(port) ?? {};
      const state = this.fw.getInterfaceTable().isUp(port) ? 'up' : 'down';
      const { running } = this.state;
      const settings = this.state.settingsOf(port);
      const groups = running?.igmp.groupsFor(port) ?? [];
      return [
        `${this.nameOf(port)} is ${state}, line protocol is ${state}`, ...(ip === undefined ? [] : [` Internet address is ${ip}, subnet mask is ${mask}`]),
        ` IGMP is ${running?.igmp.getInterfaceRuntime(port)?.enabled === true ? 'enabled' : 'disabled'} on interface`, ` IGMP query interval is ${settings.queryIntervalSec} seconds`,
        ` Inbound IGMP access group is ${settings.accessGroup ?? 'not set'}`, ` Multicast routing is ${running === undefined ? 'disabled' : 'enabled'} on interface`, ' Multicast TTL threshold is 0',
        ` Multicast designated router (DR) is ${running?.pim.getInterfaceRuntime(port)?.designatedRouterIp ?? NO_ROUTER}`,
        ...(groups.length === 0 ? [' No multicast groups joined'] : [' Multicast groups joined:', ...groups.map(({ groupAddress }) => `  ${groupAddress}`)]),
      ];
    }).join('\n');
  }

  showIgmpTraffic(): string {
    const { received, sent } = this.state.traffic;
    const row = (title: string, left: number | string, right: number | string = ''): string => `${padToWidth(title, 32)}${padToWidth(String(left), 12)}${right}`.trimEnd();
    const total = (counts: typeof received): number => counts.queries + counts.reports + counts.leaves;
    return ['IGMP Traffic Counters', `Elapsed time since counters cleared: ${clock(this.state.clock() - this.state.trafficSinceMs)}`, `${' '.repeat(29)}Received     Sent`,
      row('Valid IGMP Packets', total(received), total(sent)), row('Queries', received.queries, sent.queries), row('Reports', received.reports, sent.reports), row('Leaves', received.leaves, sent.leaves),
      row('Mtrace packets', 0, 0), row('DVMRP packets', 0, 0), row('PIM packets', 0, 0), 'Errors:', row('Malformed Packets', 0), row('Martian source', 0), row('Bad Checksums', 0)].join('\n');
  }

  clearIgmp(what: 'group' | 'traffic', subject: string | undefined): string {
    if (what === 'traffic') { this.state.clearTraffic(); return ''; }
    const port = subject === undefined || isValidIPv4(subject) ? undefined : this.portOf(subject);
    if (subject !== undefined && !isValidIPv4(subject) && port === undefined) return ASA_INVALID_INPUT;
    this.state.running?.igmp.forgetLearned((held) => subject === undefined || held.groupAddress === subject || held.iface === port);
    return '';
  }

  private entries(group: string | undefined): readonly PimMroutEntry[] {
    return (this.state.running?.pim.listMroutes() ?? []).filter((entry) => group === undefined || entry.groupAddress === group);
  }

  showRoutes(group: string | undefined): string {
    if (this.state.running === undefined) return '';
    const now = this.state.clock();
    return [...LEGEND, ...this.entries(group).flatMap((entry) => {
      const members = [...entry.outgoingInterfaces];
      if (entry.sourceAddress !== null) return this.sourceRoute(entry, now);
      const settings = members.map((port) => this.state.settingsOf(port));
      const connected = members.some((port) => this.state.running!.igmp.hasMember(port, entry.groupAddress));
      const flags = ['S', connected ? 'C' : '', settings.some(({ joined }) => joined.has(entry.groupAddress)) ? 'L' : '', members.length === 0 ? 'P' : '', connected && !this.keepsSharedTree(entry.groupAddress) ? 'J' : ''].join('');
      const uptime = clock(now - entry.uptimeMs);
      return [`(*, ${entry.groupAddress}), ${uptime}/never, RP ${entry.rpAddress ?? NO_ROUTER}, flags: ${flags}`,
        `  Incoming interface: ${entry.incomingInterface === null ? 'Null' : this.nameOf(entry.incomingInterface)}`, `  RPF nbr: ${entry.upstreamNeighborIp ?? NO_ROUTER}`, '  Outgoing interface list:',
        ...members.map((port) => `    ${this.nameOf(port)}, Forward, ${uptime}/never`), ''];
    })].join('\n').trimEnd();
  }

  private sourceRoute(entry: PimMroutEntry, now: number): string[] {
    const flags = ['S', entry.registering === true && entry.registerSuppressedUntilMs === undefined ? 'F' : '', entry.outgoingInterfaces.size === 0 ? 'P' : '', entry.onSourceTree ? 'T' : '', entry.switched ? 'J' : ''].join('');
    const uptime = clock(now - entry.uptimeMs);
    return [`(${entry.sourceAddress}, ${entry.groupAddress}), ${uptime}/${clock(ENTRY_LIFETIME_MS - (now - entry.lastDataMs))}, flags: ${flags}`,
      `  Incoming interface: ${this.nameOf(entry.incomingInterface ?? '')}`, `  RPF nbr: ${entry.upstreamNeighborIp ?? entry.sourceAddress}`, '  Outgoing interface list:',
      ...[...entry.outgoingInterfaces].map((port) => `    ${this.nameOf(port)}, Forward, ${uptime}/${entry.downstream.has(port) ? clock(entry.downstream.get(port)! - now) : 'never'}`), ''];
  }

  private keepsSharedTree(group: string): boolean { return this.state.running!.pim.sourceTrees.keepsSharedTree(group); }

  showForwarding(group: string | undefined): string {
    if (this.state.running === undefined) return '';
    return [...FORWARDING_LEGEND, ...this.entries(group).flatMap((entry) => {
      const seconds = Math.max(1, (this.state.clock() - entry.uptimeMs) / 1000);
      const average = entry.packets === 0 ? 0 : Math.round(entry.bytes / entry.packets);
      const line = (port: string, flags: string): string => `   ${this.nameOf(port)} Flags: ${flags}`;
      return [`(${entry.sourceAddress ?? '*'},${entry.groupAddress}) Flags: ${entry.sourceAddress === null ? 'C' : 'K'}`,
        `  Forwarding: ${entry.packets}/${Math.floor(entry.packets / seconds)}/${average}/${Math.floor(entry.bytes * 8 / seconds / 1000)}, Other: 0/0/0`,
        ...(entry.incomingInterface === null ? [] : [line(entry.incomingInterface, 'A')]), ...[...entry.outgoingInterfaces].map((port) => line(port, 'F NS'))];
    })].join('\n');
  }

  showPimTraffic(): string {
    if (this.state.running === undefined) return '';
    const { received, sent } = this.state.pimTraffic;
    const row = (title: string, left: number, right: number): string => `${padToWidth(title, 41)}${left}${String(right).padStart(28 - String(left).length + 1)}`;
    const total = (counts: typeof received): number => Object.values(counts).reduce((sum, count) => sum + count, 0);
    const errors = ['Malformed Packets', 'Bad Checksums', 'Send Errors', 'Packet Sent on Loopback Errors', 'Packets Received on PIM-disabled Interface', 'Packets Received with Unknown PIM Version'];
    return ['PIM Traffic Counters', `Elapsed time since counters cleared: ${clock(this.state.clock() - this.state.pimSinceMs)}`, '', `${' '.repeat(30)}Received     Sent`,
      row('Valid PIM Packets', total(received), total(sent)), row('Hello', received.hello, sent.hello), row('Join-Prune', received['join-prune'], sent['join-prune']), row('Register', received.register, sent.register),
      row('Register Stop', received['register-stop'], sent['register-stop']), row('Assert', 0, 0), row('Bidir DF Election', 0, 0), '', 'Errors:', ...errors.map((title) => `${padToWidth(title, 69)}0`)].join('\n');
  }

  clearPimTraffic(): string { this.state.clearPimTraffic(); return ''; }

  showPimTunnel(): string {
    const agent = this.state.running?.pim;
    if (agent === undefined) return '';
    const row = (name: string, rp: string, source: string): string => `${padToWidth(name, 14)}${padToWidth(rp, 11)}${source}`;
    const points = [...new Set(agent.listRps().map(({ rpAddress }) => rpAddress))];
    return [row('Interface', 'RP Address', 'Source Address'), ...points.flatMap((rp, at) => [
      row(`Encapstunnel${at}`, rp, this.fw.localAddressToward(rp) ?? NO_ROUTER), ...(this.fw.getInterfaceTable().owningInterface(rp) !== undefined ? [row(`Decapstunnel${at}`, rp, '-')] : []),
    ])].join('\n');
  }

  showRangeList(address: string | undefined): string {
    const agent = this.state.running?.pim;
    if (agent === undefined) return '';
    const up = clock(this.state.clock() - this.state.startedMs);
    const range = (entry: { readonly groupRangeAddress: string; readonly groupRangeMaskBits: number }): string => ` ${entry.groupRangeAddress}/${entry.groupRangeMaskBits} Up: ${up}`;
    return [...(address === undefined ? ['config SSM Exp: never Src: 0.0.0.0', range({ groupRangeAddress: '232.0.0.0', groupRangeMaskBits: 8 })] : []),
      ...agent.listRps().filter(({ rpAddress }) => address === undefined || rpAddress === address).flatMap((rp) => [
        `${rp.isStatic ? 'config' : 'BSR'} SM RP: ${rp.rpAddress} Exp: ${rp.expiresMs === undefined ? 'never' : clock(rp.expiresMs - this.state.clock())} Src: ${rp.isStatic ? NO_ROUTER : agent.getConfig().currentBsr?.address ?? NO_ROUTER}`, range(rp)])].join('\n');
  }

  showPimInterface(nameif: string | undefined): string {
    const ports = this.servedPorts(nameif);
    if (ports === undefined) return ASA_INVALID_INPUT;
    const agent = this.state.running?.pim;
    if (agent === undefined) return '';
    const row = (...cells: readonly [string, string, string, string, string, string, string]): string => cells.map((cell, at) => padToWidth(cell, [17, 16, 8, 8, 8, 8, 0][at])).join('').trimEnd();
    return [row('Address', 'Interface', 'Ver/', 'Nbr', 'Query', 'DR', 'DR'), row('', '', 'Mode', 'Count', 'Intvl', 'Prior', ''), ...ports.flatMap((port) => {
      const runtime = agent.getInterfaceRuntime(port);
      return runtime?.enabled === true ? [row(this.fw.getInterfaceTable().get(port)?.ip ?? '', this.nameOf(port), 'v2/S', String(agent.listNeighbors(port).length + 1), String(runtime.helloIntervalSec), String(runtime.drPriority), runtime.designatedRouterIp ?? NO_ROUTER)] : [];
    })].join('\n');
  }

  showPimNeighbors(nameif: string | undefined): string {
    const ports = this.servedPorts(nameif);
    if (ports === undefined) return ASA_INVALID_INPUT;
    const agent = this.state.running?.pim;
    if (agent === undefined) return '';
    const now = agent.nowMs();
    const row = (address: string, name: string, uptime: string, expires: string, priority: string, designated: string): string =>
      `${padToWidth(address, 20)}${padToWidth(name, 13)}${padToWidth(uptime, 10)}${padToWidth(expires, 10)}${padToWidth(priority, 5)}${designated}`.trimEnd();
    return [row('Neighbor Address', 'Interface', 'Uptime', 'Expires', 'DR', 'pri  Bidir'), ...ports.flatMap((port) => {
      const runtime = agent.getInterfaceRuntime(port);
      const own = this.fw.getInterfaceTable().get(port)?.ip;
      if (runtime?.enabled !== true || own === undefined) return [];
      const designated = (address: string): string => (runtime.designatedRouterIp === address ? '(DR)' : '');
      return [
        ...agent.listNeighbors(port).map((each) => row(each.neighborIp, this.nameOf(port), clock(now - each.upSinceMs), clock(each.helloHoldSec * 1000 - (now - each.lastHeardMs)), String(each.drPriority), designated(each.neighborIp))),
        row(`${own}*`, this.nameOf(port), clock(now - this.state.startedMs), clock(runtime.helloHoldSec * 1000 - (now - runtime.lastHelloSentMs)), String(runtime.drPriority), designated(own)),
      ];
    })].join('\n');
  }

  showGroupMap(group: string | undefined): string {
    const agent = this.state.running?.pim;
    if (agent === undefined) return '';
    const row = (range: string, protocol: string, client: string, groups: string, rp: string, info = ''): string =>
      `${padToWidth(range, 17)}${padToWidth(protocol, 8)}${padToWidth(client, 7)}${padToWidth(groups, 19)}${padToWidth(rp, 17)}${info}`.trimEnd();
    const groups = agent.listMroutes().map(({ groupAddress }) => groupAddress);
    const fixed = [['224.0.1.39', 32, 'DM', 'static'], ['224.0.1.40', 32, 'DM', 'static'], ['224.0.0.0', 24, 'NO', 'static'], ['232.0.0.0', 8, 'SSM', 'config']] as const;
    const rows = [
      ...fixed.map(([range, bits, protocol, client]) => ({ range, bits, protocol, client, rp: NO_ROUTER, info: '', serves: (address: string) => matchesGroupRange(address, range, bits) })),
      ...agent.listRps().map((rp) => {
        const upstream = this.fw.nextHopTowards(rp.rpAddress);
        return { range: rp.groupRangeAddress, bits: rp.groupRangeMaskBits, protocol: 'SM', client: rp.isStatic ? 'config' : 'BSR', rp: rp.rpAddress,
          info: upstream === undefined ? '' : `RPF: ${this.nameOf(upstream.iface)},${upstream.nextHop}`, serves: (address: string) => matchesGroupRange(address, rp.groupRangeAddress, rp.groupRangeMaskBits) && rp.admitsGroup?.(address) !== false };
      }),
    ];
    const shown = group === undefined ? rows : rows.filter(({ serves }) => serves(group)).slice(0, 1);
    return [row('Group Range', 'Proto', 'Client', 'Groups', 'RP address', 'Info'), ...shown.map((each) => row(`${each.range}/${each.bits}*`, each.protocol, each.client, String(groups.filter((address) => each.serves(address)).length), each.rp, each.info))].join('\n');
  }

  showTopology(group: string | undefined): string {
    if (this.state.running === undefined) return '';
    const now = this.state.clock();
    return [...TOPOLOGY_LEGEND, ...this.entries(group).flatMap((entry) => {
      const interval = entry.incomingInterface === null ? 0 : this.state.settingsOf(entry.incomingInterface).joinPruneIntervalSec * 1000;
      const uptime = clock(now - entry.uptimeMs);
      return [`(${entry.sourceAddress ?? '*'},${entry.groupAddress})${entry.onSourceTree ? 'SPT' : ''} SM Up: ${uptime} RP: ${entry.rpAddress ?? NO_ROUTER}`,
        `JP: ${entry.outgoingInterfaces.size === 0 ? 'Null(never)' : `Join(${entry.incomingInterface === null ? 'never' : clock(interval - (now - entry.lastJoinSentMs))})`} RPF: ${entry.incomingInterface === null ? '' : this.nameOf(entry.incomingInterface)},${entry.upstreamNeighborIp ?? NO_ROUTER} Flags: LH`,
        ...[...entry.outgoingInterfaces].map((port) => `  ${padToWidth(this.nameOf(port), 19)}${uptime} fwd LI LH`), ''];
    })].join('\n').trimEnd();
  }

  showBsr(): string {
    const agent = this.state.running?.pim;
    if (agent === undefined) return '';
    const { currentBsr } = agent.getConfig();
    const { bsr } = this.state;
    return ['PIMv2 Bootstrap information', ...(bsr === undefined ? [] : ['This system is a candidate BSR']),
      ...(currentBsr === null ? [] : [`  BSR address: ${currentBsr.address}`, `  BSR Priority: ${currentBsr.priority}, Hash mask length: ${currentBsr.address === this.fw.getInterfaceTable().get(this.portOf(bsr?.nameif) ?? '')?.ip ? bsr?.hashLength ?? 0 : 0}`])].join('\n');
  }
}
