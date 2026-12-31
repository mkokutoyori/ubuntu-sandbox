import type { AsaMulticastHost, AsaMulticastList, AsaMulticastNumber, AsaMulticastView } from '@/cli/vendors/asa/asaMulticastFamily';
import { padToWidth } from '@/network/devices/shells/cli/TextTable';
import { isMulticastIpv4, isValidIPv4 } from '@/network/core/ip';
import { SubnetMask } from '@/network/core/types';
import { groupMembershipIntervalSec, isConfiguredGroup, isReservedMulticast } from '@/network/igmp/types';
import { matchesGroupRange, type PimMroutEntry } from '@/network/pim/types';
import type { AsaFirewall } from '../AsaFirewall';
import { ASA_INVALID_INPUT, ASA_STUB_WITH_PIM } from '../AsaMessages';
import { WordCursor } from '../acl/WordCursor';
import { AsaMfibViews } from './AsaMfibViews';
import { AsaMrouteViews, DEFAULT_ACTIVE_KBPS, NO_ROUTER, activeSources, clock, groupStatistics, type RouteQuery } from './AsaMulticastViews';
import { IGMP_DEFAULTS, PIM_DEFAULTS, SOURCE_SPECIFIC, type AsaMulticastInterface, type AsaStaticMroute } from '../multicast/AsaMulticast';

const DEFAULTS = { ...IGMP_DEFAULTS, ...PIM_DEFAULTS };
const NUMBER_WORDS: readonly (readonly [AsaMulticastNumber, string])[] = [
  ['version', 'igmp version'], ['limit', 'igmp limit'], ['queryIntervalSec', 'igmp query-interval'], ['maxResponseSec', 'igmp query-max-response-time'], ['queryTimeoutSec', 'igmp query-timeout'],
  ['drPriority', 'pim dr-priority'], ['helloIntervalSec', 'pim hello-interval'], ['joinPruneIntervalSec', 'pim join-prune-interval'],
];

const EVERY_GROUP = '224.0.0.0';
const EVERY_GROUP_BITS = 4;
const TOPOLOGY_LEGEND = [
  'IP PIM Multicast Topology Table', 'Entry state: (*/S,G)[RPT/SPT] Protocol Uptime Info', 'Entry flags: KAT - Keep Alive Timer, AA - Assume Alive, PA - Probe Alive,',
  '    RA - Really Alive, LH - Last Hop, DSS - Don\'t Signal Sources,', '    RR - Register Received, SR', '',
];

export class AsaMulticastCommands implements AsaMulticastHost {
  private readonly routes: AsaMrouteViews;
  private readonly forwarding: AsaMfibViews;

  constructor(private readonly fw: AsaFirewall, private readonly selectedPort: () => string) {
    this.routes = new AsaMrouteViews(fw);
    this.forwarding = new AsaMfibViews(fw);
  }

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

  forwardTo(nameif: string, present: boolean): string {
    const { selected } = this;
    if (!present) { if (selected.forwardTo !== nameif) return ASA_INVALID_INPUT; selected.forwardTo = undefined; return ''; }
    const upstream = this.portOf(nameif);
    if (upstream === undefined || upstream === this.selectedPort()) return ASA_INVALID_INPUT;
    if (this.state.rendezvousPoints.length > 0 || this.state.bsr !== undefined) return ASA_STUB_WITH_PIM;
    selected.forwardTo = nameif;
    return '';
  }

  boundary(acl: string, filtersAutoRp: boolean, present: boolean): string {
    const { selected } = this;
    if (!this.isStandard(acl) || (!present && selected.boundary !== acl)) return ASA_INVALID_INPUT;
    selected.boundary = present ? acl : undefined;
    selected.boundaryFiltersAutoRp = present && filtersAutoRp;
    return this.settled();
  }

  oldRegisterChecksum(on: boolean): string { this.state.oldRegisterChecksum = on; return this.settled(); }

  bsrBorder(on: boolean): string { this.selected.bsrBorder = on; return this.settled(); }

  rendezvousPoint(address: string, acl: string | undefined, present: boolean): string {
    const held = this.state.rendezvousPoints;
    const at = held.findIndex((each) => each.address === address);
    if (!present && at < 0) return ASA_INVALID_INPUT;
    if (present && this.state.isStub()) return ASA_STUB_WITH_PIM;
    if (present && acl !== undefined && !this.isStandard(acl)) return ASA_INVALID_INPUT;
    if (at >= 0) held.splice(at, 1);
    if (present) held.push({ address, acl });
    return this.settled();
  }

  bsrCandidate(nameif: string | undefined, hashLength: string | undefined, priority: string | undefined): string {
    if (nameif !== undefined && this.portOf(nameif) === undefined) return ASA_INVALID_INPUT;
    if (nameif !== undefined && this.state.isStub()) return ASA_STUB_WITH_PIM;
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
      ...(held.bsrBorder ? ['pim bsr-border'] : []), ...(held.boundary === undefined ? [] : [`multicast boundary ${held.boundary}${held.boundaryFiltersAutoRp ? ' filter-autorp' : ''}`]),
      ...(held.forwardTo === undefined ? [] : [`igmp forward interface ${held.forwardTo}`]),
    ].map((line) => ` ${line}`);
  }

  routingLines(): string[] { return this.state.running === undefined ? [] : ['multicast-routing']; }

  pimLines(): string[] {
    const { rendezvousPoints, bsr, sharedTreeOnly, registerFilter, oldRegisterChecksum } = this.state;
    return [
      ...(oldRegisterChecksum ? ['pim old-register-checksum'] : []),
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
    if (section === undefined || section === 'pim') { state.rendezvousPoints.length = 0; state.bsr = state.sharedTreeOnly = state.registerFilter = undefined; state.oldRegisterChecksum = false; }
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
      const agent = this.state.running?.igmp;
      const runtime = agent?.getInterfaceRuntime(port);
      const title = [`${this.nameOf(port)} is ${state}, line protocol is ${state}`, ...(ip === undefined || mask === undefined ? [] : [`  Internet address is ${ip}/${new SubnetMask(mask).toCIDR()}`])];
      if (runtime?.enabled !== true) return [...title, '  IGMP is disabled on interface'];
      const settings = this.state.settingsOf(port);
      const { joins, leaves } = this.state.changesOn(port);
      const querier = runtime.state === 'non-querier' ? runtime.querierIp ?? NO_ROUTER : `${ip} (this system)`;
      return [
        ...title, '  IGMP is enabled on interface', `  Current IGMP version is ${settings.version}`, `  IGMP query interval is ${settings.queryIntervalSec} seconds`, `  IGMP querier timeout is ${settings.queryTimeoutSec} seconds`,
        `  IGMP max query response time is ${settings.maxResponseSec} seconds`, `  Last member query response interval is ${runtime.lastMemberQueryIntervalDs / 10} seconds`,
        `  Inbound IGMP access group is:${settings.accessGroup === undefined ? '' : ` ${settings.accessGroup}`}`,
        `  IGMP limit is ${settings.limit}, currently active joins: ${agent!.groupsFor(port).filter((held) => !isConfiguredGroup(held)).length}`, `  Cumulative IGMP activity: ${joins} joins, ${leaves} leaves`,
        ...(settings.forwardTo === undefined ? [] : [`  IGMP forwarding on interface ${settings.forwardTo}`]), `  IGMP querying router is ${querier}`,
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

  private entries(group: string | undefined, source?: string): readonly PimMroutEntry[] {
    return (this.state.running?.pim.listMroutes() ?? []).filter((entry) => (group === undefined || entry.groupAddress === group) && (source === undefined || entry.sourceAddress === source));
  }

  private askedBy({ group, source, reserved }: RouteQuery): readonly PimMroutEntry[] { return this.entries(group, source).filter(({ groupAddress }) => !reserved || isReservedMulticast(groupAddress)); }

  private query(asked: AsaMulticastView): RouteQuery | undefined {
    const views = (['active', 'count', 'pruned', 'summary', 'verbose'] as const).filter((view) => asked[view]);
    if (views.length > 1 || (asked.group !== undefined && !isMulticastIpv4(asked.group)) || (asked.source !== undefined && isMulticastIpv4(asked.source)) || (asked.kbps !== undefined && !asked.active)) return undefined;
    return { group: asked.group, source: asked.source, reserved: asked.reserved === true, view: views[0] === 'verbose' ? undefined : views[0], kbps: Number(asked.kbps ?? DEFAULT_ACTIVE_KBPS) };
  }

  private hostName(address: string): string { return [...this.fw.runningState().names].find(([, held]) => held === address)?.[0] ?? '?'; }

  showRoutes(asked: AsaMulticastView): string {
    const query = this.query(asked);
    if (query === undefined) return ASA_INVALID_INPUT;
    if (this.state.running === undefined) return '';
    const entries = this.askedBy(query).filter(({ outgoingInterfaces }) => query.view !== 'pruned' || outgoingInterfaces.size === 0);
    if (query.view === 'active') return activeSources(entries, query.kbps, (address) => this.hostName(address));
    if (query.view !== 'count') return this.routes.render(entries, query.view === 'summary');
    const groups = [...new Set(entries.map(({ groupAddress }) => groupAddress))];
    const sources = entries.filter(({ sourceAddress }) => sourceAddress !== null);
    return groupStatistics(groups.map((group) => ({
      group, shared: this.entries(group).find(({ sourceAddress }) => sourceAddress === null)?.traffic,
      sources: sources.filter(({ groupAddress }) => groupAddress === group).map(({ sourceAddress, traffic }) => ({ address: sourceAddress, traffic })),
    })), entries.length, groups.length, sources.length);
  }

  showForwarding(asked: AsaMulticastView): string {
    const query = this.query(asked);
    if (query === undefined || (asked.active && asked.source !== undefined)) return ASA_INVALID_INPUT;
    if (this.state.running === undefined) return '';
    const entries = this.askedBy(query);
    if (query.view === 'active') return activeSources(entries, query.kbps, (address) => this.hostName(address));
    return query.view === 'count' ? this.forwarding.count(entries, query) : this.forwarding.entries(entries, query);
  }

  showForwardingState(what: 'status' | 'summary'): string { return this.state.running === undefined ? '' : this.forwarding[what](); }

  showForwardingInterfaces(nameif: string | undefined): string {
    const ports = this.servedPorts(nameif);
    if (ports === undefined) return ASA_INVALID_INPUT;
    return this.state.running === undefined ? '' : this.forwarding.onInterfaces(ports);
  }

  clearForwarding(group: string | undefined, source: string | undefined): string {
    if ((group !== undefined && !isMulticastIpv4(group)) || (source !== undefined && isMulticastIpv4(source))) return ASA_INVALID_INPUT;
    this.state.clearForwarding(group, source);
    return '';
  }

  showPimTraffic(): string {
    if (this.state.running === undefined) return '';
    const { received, sent } = this.state.pimTraffic;
    const row = (title: string, left: number, right: number): string => `${padToWidth(title, 41)}${left}${String(right).padStart(28 - String(left).length + 1)}`;
    const total = (counts: typeof received): number => Object.values(counts).reduce((sum, count) => sum + count, 0);
    const errors: readonly (readonly [string, number])[] = [['Malformed Packets', 0], ['Bad Checksums', this.state.badChecksums], ['Send Errors', 0], ['Packet Sent on Loopback Errors', 0], ['Packets Received on PIM-disabled Interface', 0], ['Packets Received with Unknown PIM Version', 0], ['Packets Received with Incorrect Addressing', 0]];
    return ['PIM Traffic Counters', `Elapsed time since counters cleared: ${clock(this.state.clock() - this.state.pimSinceMs)}`, '', `${' '.repeat(30)}Received     Sent`,
      row('Valid PIM Packets', total(received), total(sent)), row('Hello', received.hello, sent.hello), row('Join-Prune', received['join-prune'], sent['join-prune']), row('Register', received.register, sent.register),
      row('Register Stop', received['register-stop'], sent['register-stop']), row('Assert', received.assert, sent.assert), row('Bidir DF Election', 0, 0), '', 'Errors:', ...errors.map(([title, count]) => `${padToWidth(title, 70 - String(count).length)}${count}`)].join('\n');
  }

  clearPimTraffic(): string { this.state.clearPimTraffic(); return ''; }

  showPimTunnel(): string { return this.routes.tunnels(); }

  showRangeList(address: string | undefined): string {
    const agent = this.state.running?.pim;
    if (agent === undefined) return '';
    const up = clock(this.state.clock() - this.state.startedMs);
    const range = (entry: { readonly groupRangeAddress: string; readonly groupRangeMaskBits: number }): string => ` ${entry.groupRangeAddress}/${entry.groupRangeMaskBits} Up: ${up}`;
    return [...(address === undefined ? ['config SSM Exp: never Src: 0.0.0.0', range({ groupRangeAddress: SOURCE_SPECIFIC.address, groupRangeMaskBits: SOURCE_SPECIFIC.bits })] : []),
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
    const row = (address: string, name: string, uptime: string, expires: string): string => `${padToWidth(address, 18)}${padToWidth(name, 19)}${padToWidth(uptime, 10)}${expires} `;
    const neighbors = ports.flatMap((port) => agent.listNeighbors(port).map((each) => `${row(each.neighborIp, this.nameOf(port), clock(now - each.upSinceMs), clock(each.helloHoldSec * 1000 - (now - each.lastHeardMs)))}${each.drPriority}`
      + (agent.getInterfaceRuntime(port)?.designatedRouterIp === each.neighborIp ? ' (DR)' : '')));
    return neighbors.length === 0 ? 'No neighbors found.' : [`${row('Neighbor Address', 'Interface', 'Uptime', 'Expires')}DR pri Bidir`, ...neighbors].join('\n');
  }

  showGroupMap(group: string | undefined): string {
    const agent = this.state.running?.pim;
    if (agent === undefined) return '';
    const row = (range: string, protocol: string, client: string, groups: string, rp: string, info = ''): string =>
      `${padToWidth(range, 20)}${padToWidth(protocol, 8)}${padToWidth(client, 9)}${padToWidth(groups, 7)}${padToWidth(rp, 16)}${info}`.trimEnd();
    const groups = agent.listMroutes().filter(({ sourceAddress }) => sourceAddress === null).map(({ groupAddress }) => groupAddress);
    const fixed = [['224.0.1.39', 32, 'DM', 'static'], ['224.0.1.40', 32, 'DM', 'static'], ['224.0.0.0', 24, 'L-Local', 'static'], [SOURCE_SPECIFIC.address, SOURCE_SPECIFIC.bits, 'SSM', 'config']] as const;
    const learnedFirst = [...agent.listRps()].sort((left, right) => right.groupRangeMaskBits - left.groupRangeMaskBits || Number(left.isStatic) - Number(right.isStatic));
    const rows = [
      ...fixed.map(([range, bits, protocol, client]) => ({ range, bits, protocol, client, rp: NO_ROUTER, info: '', serves: (address: string) => matchesGroupRange(address, range, bits) })),
      ...learnedFirst.map((rp) => {
        const [upstream, own] = [this.fw.nextHopTowards(rp.rpAddress), this.fw.getInterfaceTable().owningInterface(rp.rpAddress) !== undefined];
        return { range: rp.groupRangeAddress, bits: rp.groupRangeMaskBits, protocol: 'SM', client: rp.isStatic ? 'config' : 'BSR', rp: rp.rpAddress,
          info: own ? `RPF: Tunnel0,${rp.rpAddress} (us)` : upstream === undefined ? 'RPF: ,0.0.0.0' : `RPF: ${this.nameOf(upstream.iface)},${upstream.nextHop ?? rp.rpAddress}`,
          serves: (address: string) => matchesGroupRange(address, rp.groupRangeAddress, rp.groupRangeMaskBits) && rp.admitsGroup?.(address) !== false };
      }),
      { range: EVERY_GROUP, bits: EVERY_GROUP_BITS, protocol: 'SM', client: 'static', rp: NO_ROUTER, info: 'RPF: ,0.0.0.0', serves: () => true },
    ];
    const mapped = (address: string): number => rows.findIndex(({ serves }) => serves(address));
    const inUse = rows.filter((each, at) => rows.findIndex(({ range, bits }) => range === each.range && bits === each.bits) === at);
    const shown = group === undefined ? rows : rows.slice(mapped(group), mapped(group) + 1);
    return [row('Group Range', 'Proto', 'Client', 'Groups', 'RP address', 'Info'), ...shown.map((each) => row(`${each.range}/${each.bits}${inUse.includes(each) ? '*' : ''}`, each.protocol, each.client,
      each.protocol === 'L-Local' ? '1' : String(groups.filter((address) => rows[mapped(address)] === each).length), each.rp, each.info))].join('\n');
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
