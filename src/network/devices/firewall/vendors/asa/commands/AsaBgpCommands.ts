import type { AsaArgs } from '@/cli/vendors/asa/asaCommandSpec';
import type { AsaBgpHost, AsaBgpNeighborSetting, AsaBgpSwitch } from '@/cli/vendors/asa/asaBgpFamily';
import { classfulMask, isValidIPv4, isValidIPv6, networkAddress } from '@/network/core/ip';
import { IPv6Address } from '@/network/core/types';
import type { BgpClearScope } from '../../../routing/FirewallBgp';
import { prefixTyped } from '../acl/AsaPrefix';
import { WordCursor } from '../acl/WordCursor';
import { showBgpNotActive } from '../../../../shells/cisco/CiscoShowCommands';
import type { BgpAggregationSettings, Ospf6Prefix } from '../../../routing/DynamicRoutingTypes';
import type { AsaBgpFilter } from '../routing/AsaBgpState';
import type { AsaFirewall } from '../AsaFirewall';
import { ASA_INCOMPLETE, ASA_INVALID_INPUT } from '../AsaMessages';
import { AsaBgpIpv6Family, AsaBgpProcess, networkKey, type AsaBgpNeighbor, type AsaBgpSelection, type AsaBgpTimers } from '../routing/AsaBgpState';
import { AsaBgpViews } from './AsaBgpViews';
import { changeRedistribution, changeRoutedNetwork } from './AsaEigrpCommands';
import { matchesTyped, NUMBERED_SOURCES, type AsaRoutingShell } from './AsaOspfCommands';

const LOCAL_AS_ORDER = [['replace-as', 'no-prepend'], ['dual-as', 'replace-as']] as const;
const SHORT_HOLD_SEC = 20;
const LONGEST_DESCRIPTION = 80;
const FLAPPING_WARNING = 'A hold time of less than 20 seconds increases the chances of peer flapping';
const MINIMUM_ABOVE_HOLD = 'Minimum acceptable hold time should be less than or equal to the configured hold time';

function timersTyped(args: AsaArgs): AsaBgpTimers {
  return { keepaliveSec: Number(args.keepalive), holdSec: Number(args.holdtime), ...(args.minimum === undefined ? {} : { minHoldSec: Number(args.minimum) }) };
}

const minimumAboveHold = ({ holdSec, minHoldSec }: AsaBgpTimers): boolean => minHoldSec !== undefined && minHoldSec > holdSec;
const timersNotice = ({ holdSec }: AsaBgpTimers): string => (holdSec > 0 && holdSec < SHORT_HOLD_SEC ? FLAPPING_WARNING : '');

const PASSWORD = /^(?:[0-6] )?(?!\d)[^]{1,25}$/;

const aggregationTyped = (args: AsaArgs): BgpAggregationSettings => ({
  asSet: args['as-set'] !== undefined, summaryOnly: args['summary-only'] !== undefined, suppressMap: args['suppress-map'], advertiseMap: args['advertise-map'], attributeMap: args['attribute-map'],
});

function replaceHeld<T>(held: T[], same: (each: T) => boolean, wanted: T | undefined): boolean {
  const at = held.findIndex(same);
  if (wanted === undefined && at < 0) return false;
  if (at >= 0) held.splice(at, 1);
  if (wanted !== undefined) held.push(wanted);
  return true;
}

const samePrefix = (wanted: Ospf6Prefix) => (held: Ospf6Prefix): boolean => held.network === wanted.network && held.prefixLength === wanted.prefixLength;

function scopeTyped(typed: string): BgpClearScope | undefined {
  if (typed === '*') return { kind: 'all' };
  if (typed === 'external') return { kind: 'external' };
  if (isValidIPv4(typed)) return { kind: 'ip', value: typed };
  if (isValidIPv6(typed)) return { kind: 'ip', value: new IPv6Address(typed).toString() };
  return /^\d+$/.test(typed) ? { kind: 'as', value: typed } : undefined;
}

export class AsaBgpCommands implements AsaBgpHost {
  private readonly views: AsaBgpViews;

  constructor(private readonly fw: AsaFirewall, private readonly shell: AsaRoutingShell) {
    this.views = new AsaBgpViews(fw);
  }

  private process(): AsaBgpProcess {
    const process = this.fw.dynamicRouting().state.bgp;
    if (process === undefined) throw new Error('no bgp process');
    return process;
  }

  private inIpv6 = false;

  private family(): Pick<AsaBgpProcess, 'neighbors' | 'redistribute'> { return this.inIpv6 ? this.ipv6Family() : this.process(); }

  private ipv6Family(): AsaBgpIpv6Family {
    const process = this.process();
    process.ipv6 ??= new AsaBgpIpv6Family();
    return process.ipv6;
  }

  bgpIpv6Family(present: boolean): string {
    const process = this.process();
    if (present) {
      this.ipv6Family();
      this.inIpv6 = true;
      this.shell.enter('config-router-bgp-af6');
      return '';
    }
    if (process.ipv6 === undefined) return ASA_INVALID_INPUT;
    process.ipv6 = undefined;
    return this.settle();
  }

  bgpIpv6Network(typed: string, routeMap: string | undefined, present: boolean): string {
    const prefix = prefixTyped(typed, 'ipv6');
    if (prefix === undefined) return ASA_INVALID_INPUT;
    const wanted = present ? { ...prefix, ...(routeMap === undefined ? {} : { routeMap }) } : undefined;
    return replaceHeld(this.ipv6Family().networks, samePrefix(prefix), wanted) ? this.settle() : ASA_INVALID_INPUT;
  }

  bgpIpv6Aggregate(args: AsaArgs, present: boolean): string {
    if (args.prefix === undefined) return ASA_INCOMPLETE;
    const prefix = prefixTyped(args.prefix, 'ipv6');
    if (prefix === undefined) return ASA_INVALID_INPUT;
    return replaceHeld(this.ipv6Family().aggregates, samePrefix(prefix), present ? { ...prefix, ...aggregationTyped(args) } : undefined) ? this.settle() : ASA_INVALID_INPUT;
  }

  private settle(): string {
    this.fw.dynamicRouting().applyBgp();
    return '';
  }

  routerBgp(asn: number, present: boolean): string {
    if (Number.isNaN(asn)) return ASA_INCOMPLETE;
    const { state } = this.fw.dynamicRouting();
    if (state.bgp !== undefined && state.bgp.asn !== asn) return ASA_INVALID_INPUT;
    if (!present) {
      if (state.bgp === undefined) return ASA_INVALID_INPUT;
      this.fw.dynamicRouting().clear('bgp');
      return '';
    }
    state.bgp ??= new AsaBgpProcess(asn);
    this.shell.enter('config-router-bgp');
    this.fw.dynamicRouting().refresh();
    return '';
  }

  bgpRouterId(id: string | undefined): string {
    if (id === '0.0.0.0') return ASA_INVALID_INPUT;
    this.process().routerId = id;
    return this.settle();
  }

  bgpSwitch(setting: AsaBgpSwitch, on: boolean): string {
    this.process()[setting] = on;
    this.fw.dynamicRouting().refresh();
    return '';
  }

  bgpSelection(option: AsaBgpSelection, on: boolean): string {
    const { selection } = this.process();
    if (on) selection.add(option);
    else selection.delete(option);
    return this.settle();
  }

  bgpLongestPath(count: number | undefined): string {
    this.process().longestAsPath = count;
    return this.settle();
  }

  bgpAggregate(args: AsaArgs, present: boolean): string {
    const { network, mask } = args;
    if (network === undefined || mask === undefined) return ASA_INCOMPLETE;
    const prefix = networkAddress(network, mask);
    const wanted = present ? { prefix, mask, ...aggregationTyped(args) } : undefined;
    return replaceHeld(this.process().aggregates, (held) => held.prefix === prefix && held.mask === mask, wanted) ? this.settle() : ASA_INVALID_INPUT;
  }

  bgpDistributeList(filter: { readonly acl?: string; readonly prefixList?: string }, direction: 'in' | 'out', source: string | undefined, instance: string | undefined, present: boolean): string {
    if (source !== undefined && direction === 'in') return ASA_INVALID_INPUT;
    if (source !== undefined && NUMBERED_SOURCES.includes(source) && instance === undefined) return ASA_INCOMPLETE;
    const { distributions } = this.process();
    const from = source === undefined ? undefined : [source, ...(instance === undefined ? [] : [instance])].join(' ');
    const at = distributions.findIndex((held) => held.direction === direction && held.source === from);
    if (!present && (at < 0 || distributions[at].acl !== filter.acl || distributions[at].prefixList !== filter.prefixList)) return ASA_INVALID_INPUT;
    if (at >= 0) distributions.splice(at, 1);
    if (present) distributions.push({ ...filter, direction, source: from });
    return this.settle();
  }

  bgpLocalPreference(preference: number | undefined): string {
    this.process().localPreference = preference;
    return this.settle();
  }

  bgpTimers(args: AsaArgs | undefined): string {
    const timers = args === undefined ? undefined : timersTyped(args);
    if (timers !== undefined && minimumAboveHold(timers)) return MINIMUM_ABOVE_HOLD;
    this.process().timers = timers;
    this.settle();
    return timers === undefined ? '' : timersNotice(timers);
  }

  bgpAddressFamily(present: boolean): string {
    const process = this.process();
    if (present) {
      process.servesIpv4 = true;
      this.inIpv6 = false;
      this.shell.enter('config-router-bgp-af');
      return '';
    }
    process.servesIpv4 = false;
    process.neighbors.clear();
    process.networks.length = 0;
    process.networkMaps.clear();
    process.aggregates.length = 0;
    process.distributions.length = 0;
    process.redistribute.clear();
    process.originatesDefault = false;
    process.redistributesInternal = true;
    process.distance = undefined;
    this.fw.dynamicRouting().refresh();
    return '';
  }

  leaveAddressFamily(): string {
    this.shell.enter('config-router-bgp');
    return '';
  }

  bgpNeighbor(typed: string, remoteAs: number, present: boolean): string {
    if (typed === '') return ASA_INCOMPLETE;
    const ip = this.peerTyped(typed);
    if (ip === undefined) return ASA_INVALID_INPUT;
    const { neighbors } = this.family();
    const held = neighbors.get(ip);
    if (!present) {
      if (held === undefined || (!Number.isNaN(remoteAs) && held.remoteAs !== remoteAs)) return ASA_INVALID_INPUT;
      neighbors.delete(ip);
      return this.settle();
    }
    neighbors.set(ip, held === undefined ? { remoteAs, activated: true, filters: {} } : { ...held, remoteAs });
    return this.settle();
  }

  private peerTyped(typed: string): string | undefined {
    if (!this.inIpv6) return typed;
    const address = isValidIPv6(typed) ? new IPv6Address(typed) : undefined;
    return address === undefined || address.isLinkLocal() ? undefined : address.toString();
  }

  bgpNeighborSetting(ip: string, setting: AsaBgpNeighborSetting, args: AsaArgs, present: boolean): string {
    if (ip === '') return ASA_INCOMPLETE;
    const neighbor = this.family().neighbors.get(this.peerTyped(ip) ?? '');
    if (neighbor === undefined) return ASA_INVALID_INPUT;
    const timers = setting === 'timers' && present ? timersTyped(args) : undefined;
    if (timers !== undefined && minimumAboveHold(timers)) return MINIMUM_ABOVE_HOLD;
    if (setting === 'description' && present && (args.text ?? '').length > LONGEST_DESCRIPTION) return ASA_INVALID_INPUT;
    if (present && this.excludes(neighbor, setting, args.direction)) return ASA_INVALID_INPUT;
    if (present && this.contradicts(neighbor, setting, args)) return ASA_INVALID_INPUT;
    if (setting === 'password' && present && !PASSWORD.test(args.text ?? '')) return ASA_INVALID_INPUT;
    this.change(neighbor, setting, args, present, timers);
    this.settle();
    return timers === undefined ? '' : timersNotice(timers);
  }

  private excludes(neighbor: AsaBgpNeighbor, setting: AsaBgpNeighborSetting, direction: string | undefined): boolean {
    const other = setting === 'prefix-list' ? 'distribute-list' : setting === 'distribute-list' ? 'prefix-list' : undefined;
    return other !== undefined && neighbor.filters[`${other} ${direction as 'in' | 'out'}`] !== undefined;
  }

  private contradicts({ remoteAs, multihop, securityHops }: AsaBgpNeighbor, setting: AsaBgpNeighborSetting, args: AsaArgs): boolean {
    const { asn } = this.process();
    switch (setting) {
      case 'local-as': return remoteAs === asn || LOCAL_AS_ORDER.some(([word, needed]) => args[word] !== undefined && args[needed] === undefined) || [asn, remoteAs].includes(Number(args['local-as']));
      case 'ttl-security': return remoteAs === asn || multihop !== undefined;
      case 'ebgp-multihop': return securityHops !== undefined;
      default: return false;
    }
  }

  bgpGracefulRestart(which: 'restartSec' | 'stalePathSec' | undefined, seconds: string | undefined, present: boolean): string {
    const process = this.process();
    if (which === undefined) process.gracefulRestart = present ? process.gracefulRestart ?? {} : undefined;
    else process.gracefulRestart = { ...process.gracefulRestart, [which]: present ? Number(seconds) : undefined };
    return this.settle();
  }

  private change(neighbor: AsaBgpNeighbor, setting: AsaBgpNeighborSetting, args: AsaArgs, present: boolean, timers: AsaBgpTimers | undefined): void {
    switch (setting) {
      case 'activate': neighbor.activated = present; return;
      case 'fall-over': neighbor.fallsOver = present ? true : undefined; return;
      case 'shutdown': neighbor.shutdown = present ? true : undefined; return;
      case 'description': neighbor.description = present ? args.text : undefined; return;
      case 'weight': neighbor.weight = present ? Number(args.weight) : undefined; return;
      case 'timers': neighbor.timers = timers; return;
      case 'password': neighbor.password = present ? args.text!.replace(/^[0-6] /, '') : undefined; return;
      case 'next-hop-self': neighbor.nextHopSelf = present ? true : undefined; return;
      case 'send-community': neighbor.sendsCommunities = present ? true : undefined; return;
      case 'ebgp-multihop': neighbor.multihop = !present ? undefined : args.ttl === undefined ? true : Number(args.ttl); return;
      case 'default-originate': neighbor.originatesDefault = present ? { routeMap: args['route-map'] } : undefined; return;
      case 'remove-private-as': neighbor.hidesPrivateAs = !present ? undefined : args['replace-as'] !== undefined ? 'all replace-as' : args.all !== undefined ? 'all' : ''; return;
      case 'local-as':
        neighbor.localAs = !present ? undefined : { asn: Number(args['local-as']), how: ([['dual-as', 'no-prepend replace-as dual-as'], ['replace-as', 'no-prepend replace-as'], ['no-prepend', 'no-prepend']] as const).find(([word]) => args[word] !== undefined)?.[1] ?? '' };
        return;
      case 'advertise-map': neighbor.conditional = !present ? undefined : {
        advertiseMap: args.advertised!, kind: args.kind as 'exist-map' | 'non-exist-map', watchedMap: args.watched!, checksAllPaths: args['check-all-paths'] !== undefined,
      }; return;
      case 'advertisement-interval': neighbor.advertisementInterval = present ? Number(args.seconds) : undefined; return;
      case 'disable-connected-check': neighbor.ignoresAttachment = present ? true : undefined; return;
      case 'ttl-security': neighbor.securityHops = present ? Number(args.hops) : undefined; return;
      case 'connection-mode': neighbor.connectionMode = present ? args.mode as 'active' | 'passive' : undefined; return;
      case 'path-mtu-discovery': neighbor.ignoresPathMtu = present === (args.disable !== undefined) ? true : undefined; return;
      case 'version': neighbor.version = present ? 4 : undefined; return;
      case 'ha-mode': neighbor.gracefulRestart = !present ? undefined : args.disable === undefined ? 'enabled' : 'disabled'; return;
      case 'maximum-prefix': neighbor.prefixLimit = !present ? undefined : {
        maximum: Number(args.maximum), warningOnly: args['warning-only'] !== undefined,
        ...(args.threshold === undefined ? {} : { threshold: Number(args.threshold) }), ...(args.restart === undefined ? {} : { restartMin: Number(args.restart) }),
      }; return;
      default: {
        const key = `${setting} ${args.direction}` as const as `${AsaBgpFilter} ${'in' | 'out'}`;
        if (present) neighbor.filters[key] = args.name;
        else delete neighbor.filters[key];
      }
    }
  }

  bgpNetwork(network: string, mask: string | undefined, routeMap: string | undefined, present: boolean): string {
    if (network === '') return ASA_INCOMPLETE;
    const { networks, networkMaps } = this.process();
    const announced = (): Set<string> => new Set(networks.map(networkKey));
    const before = announced();
    if (!changeRoutedNetwork(networks, network, mask, present)) return ASA_INVALID_INPUT;
    const key = networkKey({ network, mask: mask ?? classfulMask(network) });
    if (present && routeMap !== undefined) networkMaps.set(key, routeMap);
    else networkMaps.delete(key);
    for (const gone of before) if (!announced().has(gone)) networkMaps.delete(gone);
    return this.settle();
  }

  bgpRedistribute(source: string, args: AsaArgs, present: boolean): string {
    const { redistribute } = this.family();
    const instance = args['source-pid'];
    if (NUMBERED_SOURCES.includes(source) && instance === undefined) return ASA_INCOMPLETE;
    return changeRedistribution(redistribute, instance === undefined ? source : `${source} ${instance}`, present, {
      match: matchesTyped(args), metric: args.metric === undefined ? undefined : Number(args.metric), routeMap: args['route-map'],
    }) ? this.settle() : ASA_INVALID_INPUT;
  }

  bgpDistance(args: AsaArgs | undefined): string {
    this.process().distance = args === undefined ? undefined : { external: Number(args.external), internal: Number(args.internal), local: Number(args.local) };
    return this.settle();
  }

  showBgp(destination?: string, mask?: string): string {
    if (this.fw.dynamicRouting().state.bgp === undefined) return showBgpNotActive();
    return destination === undefined ? this.views.table() : this.views.entry(destination, mask);
  }

  showBgpNeighbors(ip: string | undefined, routes: string | undefined): string {
    const process = this.fw.dynamicRouting().state.bgp;
    if (process === undefined) return showBgpNotActive();
    if (ip !== undefined && !process.neighbors.has(ip)) return ASA_INVALID_INPUT;
    return routes === undefined ? this.views.neighbors(process, ip) : this.views.neighborRoutes(ip!, routes);
  }

  showBgpSummary(): string {
    const process = this.fw.dynamicRouting().state.bgp;
    return process === undefined ? showBgpNotActive() : this.views.summary(process);
  }

  showBgpIpv6(typed: string | undefined): string {
    if (this.fw.dynamicRouting().state.bgp === undefined) return showBgpNotActive();
    if (typed === undefined) return this.views.ipv6Table();
    const prefix = prefixTyped(typed, 'ipv6');
    return prefix === undefined ? ASA_INVALID_INPUT : this.views.ipv6Entry(prefix);
  }

  showBgpIpv6Summary(): string {
    const process = this.fw.dynamicRouting().state.bgp;
    return process === undefined ? showBgpNotActive() : this.views.ipv6Summary(process);
  }

  showBgpIpv6Neighbors(typed: string | undefined, routes: string | undefined): string {
    const process = this.fw.dynamicRouting().state.bgp;
    if (process === undefined) return showBgpNotActive();
    const ip = typed === undefined || !isValidIPv6(typed) ? undefined : new IPv6Address(typed).toString();
    if (typed !== undefined && (ip === undefined || process.ipv6?.neighbors.has(ip) !== true)) return ASA_INVALID_INPUT;
    return routes === undefined ? this.views.ipv6Neighbors(process, ip) : this.views.ipv6NeighborRoutes(ip!, routes);
  }

  clearBgp(typed: string, how: string | undefined): string {
    const bgp = this.fw.getRouting().getBgp();
    const named = scopeTyped(typed);
    if (named === undefined) return ASA_INVALID_INPUT;
    const words = WordCursor.of(how);
    const family = named.kind === 'all' || named.kind === 'external' ? (['ipv4', 'ipv6'] as const).find((word) => words.accept(word)) : undefined;
    if (family !== undefined) words.expect('unicast');
    const narrowed = family === undefined || words.done() ? undefined : scopeTyped(words.peek()!);
    if (narrowed !== undefined) words.take();
    const scope = { ...narrowed ?? named, family };
    const soft = words.accept('soft');
    const direction = (['in', 'out'] as const).find((word) => words.accept(word));
    words.finish();
    if (!soft && direction === undefined) bgp.clearSessions(scope);
    else bgp.refreshSessions(scope, { in: direction !== 'out', out: direction !== 'in' });
    return '';
  }
}
