import type { AsaArgs } from '@/cli/vendors/asa/asaCommandSpec';
import type { AsaEigrpHost, AsaEigrpNumber, AsaEigrpTopologySelection } from '@/cli/vendors/asa/asaEigrpFamily';
import { classfulMask, inSameSubnet, isValidIPv4, networkAddress } from '@/network/core/ip';
import type { AsaFirewall } from '../AsaFirewall';
import { ASA_INCOMPLETE, ASA_INVALID_INPUT } from '../AsaMessages';
import { AsaEigrpProcess, type AsaEigrpStubOption, type AsaRouteDistribution, type AsaEigrpInterface, type AsaEigrpMetric, type AsaRoutedNetwork } from '../routing/AsaEigrpState';
import type { AsaOspfRouteMatch } from '../routing/AsaOspfState';
import { AsaEigrpViews } from './AsaEigrpViews';
import { matchesTyped, NUMBERED_SOURCES, setPassive, type AsaRoutingShell } from './AsaOspfCommands';

const LONGEST_KEY = 16;
const NOT_A_ROUTER_ID = ['0.0.0.0', '255.255.255.255'];

function metricTyped(args: AsaArgs): AsaEigrpMetric | undefined {
  if (args.bandwidth === undefined) return undefined;
  return { bandwidth: Number(args.bandwidth), delay: Number(args.delay), reliability: Number(args.reliability), load: Number(args.load), mtu: Number(args.mtu) };
}

export function changeRoutedNetwork(networks: AsaRoutedNetwork[], network: string, typedMask: string | undefined, present: boolean): boolean {
  const mask = typedMask ?? classfulMask(network);
  const entry: AsaRoutedNetwork = { network: networkAddress(network, mask), mask, maskTyped: typedMask !== undefined };
  const at = networks.findIndex((held) => held.network === entry.network && held.mask === entry.mask);
  if (at < 0 && !present) return false;
  if (at >= 0) networks.splice(at, 1);
  if (present) networks.push(entry);
  return true;
}

export function changeDistribution(
  fw: AsaFirewall, distributions: AsaRouteDistribution[], args: AsaArgs, direction: 'in' | 'out', present: boolean,
): boolean {
  const { acl, interface: typed, source, instance } = args;
  const port = typed === undefined ? undefined : fw.nameifHolder(typed);
  if (acl === undefined || (typed !== undefined && port === undefined)) return false;
  if (source !== undefined && NUMBERED_SOURCES.includes(source) !== (instance !== undefined)) return false;
  const nameif = port === undefined ? undefined : fw.getZoneTable().zoneOf(port);
  const from = source === undefined ? undefined : [source, ...(instance === undefined ? [] : [instance])].join(' ');
  const at = distributions.findIndex((held) => held.direction === direction && held.nameif === nameif && held.source === from);
  if (!present && (at < 0 || distributions[at].acl !== acl)) return false;
  if (at >= 0) distributions.splice(at, 1);
  if (present) distributions.push({ acl, direction, nameif, source: from });
  return true;
}

export function changeRedistribution<Metric>(
  held: Map<string, { match?: readonly AsaOspfRouteMatch[]; metric?: Metric; routeMap?: string }>, key: string, present: boolean,
  { match, metric, routeMap }: { readonly match: readonly AsaOspfRouteMatch[] | undefined; readonly metric: Metric | undefined; readonly routeMap: string | undefined },
): boolean {
  const known = held.get(key);
  if (!present && known === undefined) return false;
  if (!present && match === undefined && metric === undefined && routeMap === undefined) {
    held.delete(key);
    return true;
  }
  held.set(key, {
    match: match === undefined ? known?.match : present ? match : undefined,
    metric: metric === undefined ? known?.metric : present ? metric : undefined,
    routeMap: routeMap === undefined ? known?.routeMap : present ? routeMap : undefined,
  });
  return true;
}

export class AsaEigrpCommands implements AsaEigrpHost {
  private readonly views: AsaEigrpViews;

  constructor(private readonly fw: AsaFirewall, private readonly shell: AsaRoutingShell) {
    this.views = new AsaEigrpViews(fw);
  }

  private process(): AsaEigrpProcess {
    const process = this.fw.dynamicRouting().state.eigrp;
    if (process === undefined) throw new Error('no eigrp process');
    return process;
  }

  private settle(): string {
    this.fw.dynamicRouting().applyEigrp();
    return '';
  }

  routerEigrp(asn: number, present: boolean): string {
    if (Number.isNaN(asn)) return ASA_INCOMPLETE;
    const { state } = this.fw.dynamicRouting();
    if (state.eigrp !== undefined && state.eigrp.asn !== asn) return ASA_INVALID_INPUT;
    if (!present) {
      if (state.eigrp === undefined) return ASA_INVALID_INPUT;
      this.fw.dynamicRouting().clear('eigrp');
      return '';
    }
    state.eigrp ??= new AsaEigrpProcess(asn);
    this.shell.enter('config-router-eigrp');
    this.fw.dynamicRouting().refresh();
    return '';
  }

  eigrpNetwork(network: string, mask: string | undefined, present: boolean): string {
    if (network === '') return ASA_INCOMPLETE;
    return changeRoutedNetwork(this.process().networks, network, mask, present) ? this.settle() : ASA_INVALID_INPUT;
  }

  eigrpRouterId(id: string | undefined): string {
    if (id !== undefined && NOT_A_ROUTER_ID.includes(id)) return ASA_INVALID_INPUT;
    this.process().routerId = id;
    return this.settle();
  }

  eigrpPassive(nameif: string, passive: boolean): string {
    if (nameif === '') return ASA_INCOMPLETE;
    return setPassive(this.fw, this.process(), nameif, passive) ? this.settle() : ASA_INVALID_INPUT;
  }

  eigrpAutoSummary(on: boolean): string {
    this.process().autoSummary = on;
    return this.settle();
  }

  eigrpLogging(on: boolean): string {
    this.process().logsNeighbors = on;
    return '';
  }

  eigrpDefaultMetric(args: AsaArgs | undefined): string {
    this.process().defaultMetric = args === undefined ? undefined : metricTyped(args);
    return this.settle();
  }

  eigrpDistance(internal: number | undefined, external: number | undefined): string {
    this.process().distance = internal === undefined || external === undefined ? undefined : { internal, external };
    return this.settle();
  }

  eigrpDefaultInformation(direction: 'in' | 'out', acl: string | undefined, allowed: boolean): string {
    const { refusedDefaults, defaultLists } = this.process();
    defaultLists.delete(direction);
    if (allowed) refusedDefaults.delete(direction);
    else refusedDefaults.add(direction);
    if (allowed && acl !== undefined) defaultLists.set(direction, acl);
    return this.settle();
  }

  eigrpStub(options: readonly AsaEigrpStubOption[] | undefined): string {
    if (options !== undefined && options.includes('receive-only') && options.length > 1) return ASA_INVALID_INPUT;
    this.process().stub = options;
    return this.settle();
  }

  eigrpNeighborWarnings(setting: number | boolean): string {
    this.process().neighborWarnings = setting;
    return '';
  }

  eigrpNeighbor(address: string | undefined, nameif: string | undefined, present: boolean): string {
    if (address === undefined || nameif === undefined) return ASA_INCOMPLETE;
    const { neighbors } = this.process();
    const port = this.fw.nameifHolder(nameif);
    const { ip, mask } = this.fw.getInterfaceTable().get(port ?? '') ?? {};
    const name = port === undefined ? undefined : this.fw.getZoneTable().zoneOf(port);
    const at = neighbors.findIndex((held) => held.address === address && held.nameif === name);
    if (name === undefined || (!present && at < 0)) return ASA_INVALID_INPUT;
    if (present && (!ip || !mask || !inSameSubnet(address, ip, mask))) return ASA_INVALID_INPUT;
    if (at >= 0) neighbors.splice(at, 1);
    if (present) neighbors.push({ address, nameif: name });
    return this.settle();
  }

  eigrpDistributeList(args: AsaArgs, direction: 'in' | 'out', present: boolean): string {
    return changeDistribution(this.fw, this.process().distributions, args, direction, present) ? this.settle() : ASA_INVALID_INPUT;
  }

  eigrpSummaryAddress(asn: number, network: string | undefined, mask: string | undefined, distance: number | undefined, present: boolean): string {
    if (network === undefined || mask === undefined) return ASA_INCOMPLETE;
    const prefix = networkAddress(network, mask);
    const held = this.fw.dynamicRouting().state.eigrpInterfaces.get(this.shell.selectedPort())?.get(asn)?.summaries ?? [];
    const others = held.filter((summary) => summary.network !== prefix || summary.mask !== mask);
    if (!present && others.length === held.length) return ASA_INVALID_INPUT;
    return this.changeInterface(asn, (settings) => { settings.summaries = present ? [...others, { network: prefix, mask, distance }] : others; });
  }

  eigrpRedistribute(source: string, args: AsaArgs, present: boolean): string {
    const { redistribute } = this.process();
    const instance = args['source-pid'];
    if (NUMBERED_SOURCES.includes(source) && instance === undefined) return ASA_INCOMPLETE;
    return changeRedistribution(redistribute, instance === undefined ? source : `${source} ${instance}`, present, { match: matchesTyped(args), metric: metricTyped(args), routeMap: args['route-map'] })
      ? this.settle() : ASA_INVALID_INPUT;
  }

  private changeInterface(asn: number, change: (settings: AsaEigrpInterface) => void): string {
    if (Number.isNaN(asn)) return ASA_INCOMPLETE;
    const { eigrpInterfaces } = this.fw.dynamicRouting().state;
    const port = this.shell.selectedPort();
    const processes = eigrpInterfaces.get(port) ?? new Map<number, AsaEigrpInterface>();
    const settings = processes.get(asn) ?? {};
    change(settings);
    processes.set(asn, settings);
    eigrpInterfaces.set(port, processes);
    return this.settle();
  }

  eigrpInterfaceNumber(setting: AsaEigrpNumber, asn: number, seconds: number | undefined): string {
    return this.changeInterface(asn, (settings) => { settings[setting] = seconds; });
  }

  eigrpSplitHorizon(asn: number, on: boolean): string {
    return this.changeInterface(asn, (settings) => { settings.splitHorizon = on ? undefined : false; });
  }

  eigrpAuthenticationMode(asn: number, on: boolean): string {
    return this.changeInterface(asn, (settings) => { settings.digests = on ? true : undefined; });
  }

  eigrpAuthenticationKey(asn: number, key: string | undefined, id: number | undefined): string {
    if (key !== undefined && key.length > LONGEST_KEY) return ASA_INVALID_INPUT;
    return this.changeInterface(asn, (settings) => { settings.key = key === undefined || id === undefined ? undefined : { id, key }; });
  }

  interfaceDelay(tensOfMicroseconds: number | undefined): string {
    this.fw.dynamicRouting().setDelay(this.shell.selectedPort(), tensOfMicroseconds);
    return this.settle();
  }

  private runs(asn: number | undefined): boolean {
    const process = this.fw.dynamicRouting().state.eigrp;
    return process !== undefined && (asn === undefined || asn === process.asn);
  }

  private onInterface(nameif: string | undefined, render: (port: string | undefined) => string): string {
    const port = nameif === undefined ? undefined : this.fw.nameifHolder(nameif);
    return nameif !== undefined && port === undefined ? ASA_INVALID_INPUT : render(port);
  }

  showEigrpNeighbors(asn: number | undefined, nameif: string | undefined): string {
    return this.onInterface(nameif, (port) => (this.runs(asn) ? this.views.neighbors(port) : ''));
  }

  showEigrpInterfaces(asn: number | undefined, nameif: string | undefined): string {
    return this.onInterface(nameif, (port) => (this.runs(asn) ? this.views.interfaces(port) : ''));
  }

  showEigrpNeighborDetails(asn: number | undefined, nameif: string | undefined): string {
    return this.onInterface(nameif, (port) => (this.runs(asn) ? this.views.neighborDetails(port) : ''));
  }

  showEigrpStaticNeighbors(asn: number | undefined, nameif: string | undefined): string {
    return this.onInterface(nameif, () => (this.runs(asn) ? this.views.staticNeighbors(this.process(), nameif) : ''));
  }

  showEigrpTraffic(asn: number | undefined): string { return this.runs(asn) ? this.views.traffic() : ''; }

  clearEigrpTraffic(asn: number | undefined): string {
    if (this.runs(asn)) this.fw.getRouting().getEigrp().getEngine()?.resetTraffic();
    return '';
  }

  showEigrpTopologyEntry(asn: number | undefined, network: string, mask: string | undefined): string {
    return this.runs(asn) ? this.views.topologyEntry(network, mask ?? classfulMask(network)) : '';
  }

  showEigrpTopology(asn: number | undefined, selection: AsaEigrpTopologySelection): string {
    return this.runs(asn) ? this.views.topology(selection) : '';
  }

  clearEigrpNeighbors(asn: number | undefined, selector: string | undefined): string {
    const port = selector === undefined ? undefined : this.fw.nameifHolder(selector);
    if (selector !== undefined && port === undefined && !isValidIPv4(selector)) return ASA_INVALID_INPUT;
    if (this.runs(asn)) this.fw.getRouting().getEigrp().clearNeighbors((neighbor) => selector === undefined || neighbor.ip === selector || neighbor.iface === port);
    return '';
  }
}
