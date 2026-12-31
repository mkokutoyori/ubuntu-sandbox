import type { AsaArgs } from '@/cli/vendors/asa/asaCommandSpec';
import type { AsaOspfHost, AsaOspfNumber } from '@/cli/vendors/asa/asaOspfFamily';
import { networkAddress } from '@/network/core/ip';
import { isAreaId } from '../../../../../ospf/types';
import { correctedThrottle } from '../../../../../ospf/LsaPacing';
import { CliInvalidInput, CliIncomplete } from '../../../../shells/cli/CliDiagnostic';
import type { AsaFirewall } from '../AsaFirewall';
import { ASA_INCOMPLETE, ASA_INVALID_INPUT, asaRouterIdInUse } from '../AsaMessages';
import { WordCursor } from '../acl/WordCursor';
import {
  ASA_OSPF_DEFAULT_SPF, AsaOspfProcess, type AsaMetricType, type AsaOspfInterface, type AsaOspfTuning, type AsaOspfRouteMatch,
} from '../routing/AsaOspfState';
import { AsaOspfAreas, LONGEST_DIGEST_KEY, LONGEST_SIMPLE_KEY } from './AsaOspfAreas';
import { AsaOspfViews } from './AsaOspfViews';

const MAX_PROCESSES = 2;
export const NUMBERED_SOURCES: readonly string[] = ['ospf', 'eigrp', 'bgp'];
const DISTANCES = ['intra-area', 'inter-area', 'external'] as const;

export interface AsaRoutingShell {
  enter(mode: string): void;
  selectedPort(): string;
}

export function clearKey(words: string | undefined, longest: number): string {
  const cursor = WordCursor.of(words);
  if (cursor.after(1) !== undefined) cursor.expect('0');
  const key = cursor.take();
  cursor.finish();
  if (key.length > longest) throw new CliInvalidInput({ token: key });
  return key;
}

export function matchesTyped(args: AsaArgs): readonly AsaOspfRouteMatch[] | undefined {
  const typed = [
    ...(args.internal === undefined ? [] : ['internal' as const]),
    ...(['external', 'nssa-external'] as const).flatMap((kind) => {
      const listed = [args[`${kind}-type`], args[`other-${kind}-type`]].filter((each): each is string => each !== undefined);
      const wanted = listed.length === 0 && args[kind] !== undefined ? ['1', '2'] : [...new Set(listed)].sort();
      return wanted.map((type) => `${kind} ${type}` as AsaOspfRouteMatch);
    }),
  ];
  if (args.match === undefined) {
    if (typed.length > 0) throw new CliInvalidInput({ token: typed[0] });
    return undefined;
  }
  if (typed.length === 0) throw new CliIncomplete();
  return typed;
}

export class AsaOspfCommands implements AsaOspfHost {
  private selected?: number;
  private readonly views: AsaOspfViews;
  readonly areas = new AsaOspfAreas(() => this.process(), () => this.settle());

  constructor(private readonly fw: AsaFirewall, private readonly shell: AsaRoutingShell) {
    this.views = new AsaOspfViews(fw);
  }

  forgetSelection(): void { this.selected = undefined; }

  private process(): AsaOspfProcess {
    const process = this.selected === undefined ? undefined : this.fw.dynamicRouting().state.ospf.get(this.selected);
    if (process === undefined) throw new Error('no ospf process selected');
    return process;
  }

  private settle(): string { return this.fw.dynamicRouting().applyOspf(this.process()); }

  routerOspf(pid: number, present: boolean): string {
    if (Number.isNaN(pid)) return ASA_INCOMPLETE;
    const { state } = this.fw.dynamicRouting();
    if (!present) {
      if (!state.ospf.has(pid)) return ASA_INVALID_INPUT;
      this.fw.dynamicRouting().removeOspf(pid);
      return '';
    }
    if (!state.ospf.has(pid)) {
      if (state.ospf.size >= MAX_PROCESSES) return ASA_INVALID_INPUT;
      state.ospf.set(pid, new AsaOspfProcess(pid));
    }
    this.selected = pid;
    this.shell.enter('config-router-ospf');
    return this.settle();
  }

  ospfNetwork(network: string, mask: string, area: string, present: boolean): string {
    if (network === '' || mask === '' || area === '') return ASA_INCOMPLETE;
    if (!isAreaId(area)) return ASA_INVALID_INPUT;
    const { networks } = this.process();
    const prefix = networkAddress(network, mask);
    const at = networks.findIndex((entry) => entry.network === prefix && entry.mask === mask);
    if (at < 0 && !present) return ASA_INVALID_INPUT;
    if (at >= 0) networks.splice(at, 1);
    if (present) networks.push({ network: prefix, mask, area });
    return this.settle();
  }

  ospfRouterId(id: string | undefined): string {
    if (id === '0.0.0.0') return ASA_INVALID_INPUT;
    const process = this.process();
    const holder = id === undefined ? undefined : [...this.fw.dynamicRouting().state.ospf.values()]
      .find((other) => other !== process && this.fw.getRouting().ospfProcess(other.pid).getEngine()?.getRouterId() === id);
    if (id !== undefined && holder !== undefined) return asaRouterIdInUse(id, holder.pid);
    process.routerId = id;
    return this.settle();
  }

  ospfPassive(nameif: string, passive: boolean): string {
    if (nameif === '') return ASA_INCOMPLETE;
    return setPassive(this.fw, this.process(), nameif, passive) ? this.settle() : ASA_INVALID_INPUT;
  }

  ospfDefaultInformation(args: AsaArgs, present: boolean): string {
    const process = this.process();
    const { always, metric, 'metric-type': metricType, 'route-map': routeMap } = args;
    if (present) {
      process.defaultRoute = {
        ...(always === undefined ? {} : { always: true }), ...(metric === undefined ? {} : { metric: Number(metric) }),
        ...(metricType === undefined ? {} : { metricType: Number(metricType) as AsaMetricType }),
        ...(routeMap === undefined ? {} : { routeMap }),
      };
    } else if ([always, metric, metricType, routeMap].every((option) => option === undefined)) process.defaultRoute = null;
    else if (process.defaultRoute === null) return ASA_INVALID_INPUT;
    else {
      if (always !== undefined) process.defaultRoute.always = undefined;
      if (metric !== undefined) process.defaultRoute.metric = undefined;
      if (metricType !== undefined) process.defaultRoute.metricType = undefined;
      if (routeMap !== undefined) process.defaultRoute.routeMap = undefined;
    }
    return this.settle();
  }

  ospfRedistribute(source: string, args: AsaArgs, present: boolean): string {
    const process = this.process();
    const instance = args['source-pid'];
    if (NUMBERED_SOURCES.includes(source) && instance === undefined) return ASA_INCOMPLETE;
    if (source === 'ospf' && Number(instance) === process.pid) return ASA_INVALID_INPUT;
    const key = instance === undefined ? source : `${source} ${instance}`;
    const match = matchesTyped(args);
    const { metric, tag, subnets, 'metric-type': metricType, 'route-map': routeMap } = args;
    const held = process.redistribute.get(key);
    if (!present && held === undefined) return ASA_INVALID_INPUT;
    if (!present && [match, metric, tag, subnets, metricType, routeMap].every((option) => option === undefined)) {
      process.redistribute.delete(key);
      return this.settle();
    }
    const entry = held ?? {};
    if (match !== undefined) entry.match = present ? match : undefined;
    if (metric !== undefined) entry.metric = present ? Number(metric) : undefined;
    if (metricType !== undefined) entry.metricType = present ? Number(metricType) as AsaMetricType : undefined;
    if (tag !== undefined) entry.tag = present ? Number(tag) : undefined;
    if (subnets !== undefined) entry.subnets = present;
    if (routeMap !== undefined) entry.routeMap = present ? routeMap : undefined;
    process.redistribute.set(key, entry);
    return this.settle();
  }

  ospfAreaAuthentication(area: string, digest: boolean, present: boolean): string {
    return this.areas.change(area, (settings) => { settings.authentication = present ? (digest ? 'message-digest' : 'simple') : undefined; });
  }

  ospfAreaDefaultCost(area: string, cost: number | undefined): string {
    return this.areas.change(area, (settings) => { settings.defaultCost = cost; });
  }

  ospfNeighbor(address: string | undefined, nameif: string | undefined, present: boolean): string {
    if (address === undefined) return ASA_INCOMPLETE;
    const { neighbors } = this.process();
    const at = neighbors.findIndex((held) => held.address === address);
    if (!present) {
      if (at < 0) return ASA_INVALID_INPUT;
      neighbors.splice(at, 1);
      return this.settle();
    }
    const port = nameif === undefined ? undefined : this.fw.nameifHolder(nameif);
    if (nameif !== undefined && port === undefined) return ASA_INVALID_INPUT;
    if (at >= 0) neighbors.splice(at, 1);
    neighbors.push({ address, nameif: port === undefined ? undefined : this.fw.getZoneTable().zoneOf(port) });
    return this.settle();
  }

  ospfSummaryAddress(args: AsaArgs, present: boolean): string {
    const { network, mask, tag } = args;
    if (network === undefined || mask === undefined) return ASA_INCOMPLETE;
    const { summaries } = this.process();
    const prefix = networkAddress(network, mask);
    const at = summaries.findIndex((held) => held.prefix === prefix && held.mask === mask);
    const hidden = args['not-advertise'] !== undefined;
    if (!present && at < 0) return ASA_INVALID_INPUT;
    const held = summaries[at];
    if (at >= 0) summaries.splice(at, 1);
    if (present) summaries.push({ prefix, mask, advertise: !hidden, tag: tag === undefined ? undefined : Number(tag) });
    else if (hidden || tag !== undefined) summaries.push({ prefix, mask, advertise: hidden || held.advertise, tag: tag === undefined ? held.tag : undefined });
    return this.settle();
  }

  ospfDistance(args: AsaArgs, present: boolean): string {
    const { distance } = this.process();
    const named = DISTANCES.filter((kind) => args[kind] !== undefined);
    for (const kind of present || named.length > 0 ? named : DISTANCES) distance[kind] = present ? Number(args[kind]) : undefined;
    return this.settle();
  }

  ospfTimers(delaySec: number | undefined, holdSec: number | undefined): string {
    this.process().spf = delaySec === undefined || holdSec === undefined ? ASA_OSPF_DEFAULT_SPF : { delaySec, holdSec };
    this.process().throttles.delete('spf');
    return this.settle();
  }

  ospfThrottle(what: 'lsa' | 'spf', typed: readonly [number, number, number] | undefined): string {
    const process = this.process();
    if (typed === undefined) process.throttles.delete(what);
    else process.throttles.set(what, correctedThrottle({ initial: typed[0], hold: typed[1], max: typed[2] }));
    if (what === 'spf') process.spf = ASA_OSPF_DEFAULT_SPF;
    return this.settle();
  }

  ospfLsaGroup(seconds: number | undefined): string {
    this.process().lsaGroupSec = seconds;
    return this.settle();
  }

  ospfLogging(kind: 'changes' | 'detail' | null): string {
    this.process().logsAdjacencies = kind;
    return '';
  }

  private changeInterface(change: (settings: AsaOspfInterface) => void): string {
    const { state } = this.fw.dynamicRouting();
    const port = this.shell.selectedPort();
    const settings = state.ospfInterfaces.get(port) ?? { digestKeys: new Map<number, string>() };
    change(settings);
    state.ospfInterfaces.set(port, settings);
    this.fw.dynamicRouting().refresh();
    return '';
  }

  ospfInterfaceNumber(setting: AsaOspfNumber, value: number | undefined): string {
    return this.changeInterface((settings) => {
      settings[setting] = value;
      if (setting === 'deadSec') settings.helloMultiplier = undefined;
    });
  }

  ospfFastHello(multiplier: number): string {
    return this.changeInterface((settings) => {
      settings.deadSec = undefined;
      settings.helloMultiplier = multiplier;
    });
  }

  ospfInterfaceTuning(setting: AsaOspfTuning, on: boolean): string {
    return this.changeInterface((settings) => { settings[setting] = on ? true : undefined; });
  }

  ospfAuthenticationKeyChain(name: string): string {
    return this.changeInterface((settings) => {
      settings.authentication = 'key-chain';
      settings.keyChain = name;
    });
  }

  ospfInterfaceAuthentication(kind: string | undefined, present: boolean): string {
    return this.changeInterface((settings) => {
      settings.authentication = present ? (kind as AsaOspfInterface['authentication'] | undefined) ?? 'simple' : undefined;
      settings.keyChain = undefined;
    });
  }

  ospfAuthenticationKey(words: string | undefined): string {
    const key = words === undefined ? undefined : clearKey(words, LONGEST_SIMPLE_KEY);
    return this.changeInterface((settings) => { settings.authenticationKey = key; });
  }

  ospfDigestKey(id: number, words: string | undefined): string {
    if (Number.isNaN(id)) return ASA_INCOMPLETE;
    const key = words === undefined ? undefined : clearKey(words, LONGEST_DIGEST_KEY);
    return this.changeInterface(({ digestKeys }) => {
      if (key === undefined) digestKeys.delete(id);
      else digestKeys.set(id, key);
    });
  }

  showOspf(pid: number | undefined): string { return this.views.processes(pid); }

  showOspfNeighbors(pid: number | undefined, filter: string | undefined): string {
    const words = WordCursor.of(filter);
    if (words.done()) return this.views.neighbors(pid);
    if (words.peek() === 'detail') { words.take(); words.finish(); return this.views.neighborDetails(pid, {}); }
    const iface = words.require((word) => this.fw.nameifHolder(word));
    const routerId = words.done() ? undefined : words.take();
    words.finish();
    return this.views.neighborDetails(pid, { iface, routerId });
  }

  showOspfInterfaces(pid: number | undefined, filter: string | undefined): string {
    const words = WordCursor.of(filter);
    if (words.done()) return this.views.interfaces(pid);
    if (words.peek() === 'brief') { words.take(); words.finish(); return this.views.interfacesBrief(pid); }
    const iface = words.require((word) => this.fw.nameifHolder(word));
    words.finish();
    return this.views.interfaces(pid, iface);
  }

  showOspfDatabase(pid: number | undefined, area: string | undefined, section: string | undefined, words: string | undefined): string {
    if (area !== undefined && !isAreaId(area)) return ASA_INVALID_INPUT;
    return this.views.database(pid, area, section, (words ?? '').split(/\s+/).filter(Boolean));
  }

  showOspfBorderRouters(): string { return this.views.borderRouters(); }

  showOspfVirtualLinks(): string { return this.views.virtualLinks(); }

  showOspfSummaryAddresses(pid: number | undefined): string { return this.views.summaryAddresses(pid); }

  showOspfTraffic(pid: number | undefined): string { return this.views.traffic(pid); }

  showOspfRequestList(neighbor: string, nameif: string): string { return this.pendingList(neighbor, nameif, 'request'); }

  showOspfRetransmissionList(neighbor: string, nameif: string): string { return this.pendingList(neighbor, nameif, 'retransmission'); }

  private pendingList(neighbor: string, nameif: string, kind: 'request' | 'retransmission'): string {
    const iface = this.fw.nameifHolder(nameif);
    return iface === undefined ? ASA_INVALID_INPUT : this.views.pending(neighbor, iface, kind);
  }

  clearOspfCounters(pid: number | undefined): string {
    const { ospf } = this.fw.dynamicRouting().state;
    if (pid !== undefined && !ospf.has(pid)) return ASA_INVALID_INPUT;
    for (const each of pid === undefined ? ospf.keys() : [pid]) this.fw.getRouting().ospfProcess(each).clearCounters();
    return '';
  }

  clearOspf(pid: number | undefined): string {
    const { ospf } = this.fw.dynamicRouting().state;
    if (pid !== undefined && !ospf.has(pid)) return ASA_INVALID_INPUT;
    for (const each of pid === undefined ? ospf.keys() : [pid]) this.fw.getRouting().clearOspfProcess(each);
    return '';
  }
}

export function setPassive(
  fw: AsaFirewall, router: { passiveByDefault: boolean; readonly passive: Set<string>; readonly active: Set<string> }, nameif: string, passive: boolean,
): boolean {
  if (nameif === 'default') {
    router.passiveByDefault = passive;
    router.passive.clear();
    router.active.clear();
    return true;
  }
  const port = fw.nameifHolder(nameif);
  const name = port === undefined ? undefined : fw.getZoneTable().zoneOf(port);
  if (name === undefined) return false;
  const [exceptions, excepting] = router.passiveByDefault ? [router.active, !passive] : [router.passive, passive];
  if (excepting) exceptions.add(name);
  else exceptions.delete(name);
  return true;
}
