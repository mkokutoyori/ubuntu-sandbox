import type { AsaArgs } from '@/cli/vendors/asa/asaCommandSpec';
import type { AsaRipDirection, AsaRipHost } from '@/cli/vendors/asa/asaRipFamily';
import { classfulMask } from '@/network/core/ip';
import { IPAddress, RIP_METRIC_INFINITY, SubnetMask } from '@/network/core/types';
import type { RIPVersion } from '@/network/rip/RIPEngine';
import { ripDatabaseText } from '../../../../shells/cisco/CiscoRipDatabaseView';
import type { AsaFirewall } from '../AsaFirewall';
import { ASA_INCOMPLETE, ASA_INVALID_INPUT } from '../AsaMessages';
import { AsaRipProcess, type AsaRipInterface, type AsaRipRedistribution } from '../routing/AsaRipState';
import { changeDistribution, changeRedistribution, changeRoutedNetwork } from './AsaEigrpCommands';
import { matchesTyped, NUMBERED_SOURCES, setPassive, type AsaRoutingShell } from './AsaOspfCommands';

const LONGEST_KEY = 16;

const versionOf = (typed: string): RIPVersion => (typed === '1' ? 1 : 2);

function metricTyped(typed: string): AsaRipRedistribution['metric'] | null {
  if (typed === 'transparent') return typed;
  const metric = Number(typed);
  return /^\d+$/.test(typed) && metric <= RIP_METRIC_INFINITY ? metric : null;
}

export class AsaRipCommands implements AsaRipHost {
  constructor(private readonly fw: AsaFirewall, private readonly shell: AsaRoutingShell) {}

  private process(): AsaRipProcess {
    const process = this.fw.dynamicRouting().state.rip;
    if (process === undefined) throw new Error('no rip process');
    return process;
  }

  private settle(): string {
    this.fw.dynamicRouting().applyRip();
    return '';
  }

  routerRip(present: boolean): string {
    const { state } = this.fw.dynamicRouting();
    if (!present) {
      if (state.rip === undefined) return ASA_INVALID_INPUT;
      this.fw.dynamicRouting().clear('rip');
      return '';
    }
    state.rip ??= new AsaRipProcess();
    this.shell.enter('config-router-rip');
    return this.settle();
  }

  ripNetwork(network: string, present: boolean): string {
    if (network === '') return ASA_INCOMPLETE;
    const address = new IPAddress(network);
    const major = address.networkAddress(new SubnetMask(classfulMask(network)));
    return changeRoutedNetwork(this.process().networks, major.toString(), undefined, present) ? this.settle() : ASA_INVALID_INPUT;
  }

  ripVersion(version: string | undefined): string {
    this.process().version = version === undefined ? undefined : versionOf(version);
    return this.settle();
  }

  ripAutoSummary(on: boolean): string {
    this.process().autoSummary = on;
    return this.settle();
  }

  ripPassive(nameif: string, passive: boolean): string {
    return setPassive(this.fw, this.process(), nameif, passive) ? this.settle() : ASA_INVALID_INPUT;
  }

  ripDefaultInformation(routeMap: string | undefined, present: boolean): string {
    const process = this.process();
    if (!present && routeMap !== undefined && process.defaultRouteMap !== routeMap) return ASA_INVALID_INPUT;
    process.originatesDefault = present;
    process.defaultRouteMap = present ? routeMap : undefined;
    return this.settle();
  }

  ripDistributeList(args: AsaArgs, direction: 'in' | 'out', present: boolean): string {
    return changeDistribution(this.fw, this.process().distributions, args, direction, present) ? this.settle() : ASA_INVALID_INPUT;
  }

  ripRedistribute(source: string, args: AsaArgs, present: boolean): string {
    const { redistribute } = this.process();
    const instance = args['source-pid'];
    if (NUMBERED_SOURCES.includes(source) && instance === undefined) return ASA_INCOMPLETE;
    const metric = args.metric === undefined ? undefined : metricTyped(args.metric);
    if (metric === null) return ASA_INVALID_INPUT;
    return changeRedistribution(redistribute, instance === undefined ? source : `${source} ${instance}`, present, { match: matchesTyped(args), metric, routeMap: args['route-map'] })
      ? this.settle() : ASA_INVALID_INPUT;
  }

  private changeInterface(change: (settings: AsaRipInterface) => void): string {
    const { ripInterfaces } = this.fw.dynamicRouting().state;
    const port = this.shell.selectedPort();
    const settings = ripInterfaces.get(port) ?? {};
    change(settings);
    ripInterfaces.set(port, settings);
    this.fw.dynamicRouting().refresh();
    return '';
  }

  ripInterfaceVersions(direction: AsaRipDirection, versions: readonly string[] | undefined): string {
    const listed = versions?.map(versionOf);
    if (listed !== undefined && new Set(listed).size !== listed.length) return ASA_INVALID_INPUT;
    return this.changeInterface((settings) => { settings[direction] = listed; });
  }

  ripAuthenticationMode(mode: string | undefined): string {
    return this.changeInterface((settings) => { settings.mode = mode === undefined ? undefined : mode === 'md5' ? 'md5' : 'text'; });
  }

  ripAuthenticationKey(key: string | undefined, id: number | undefined): string {
    if (key !== undefined && key.length > LONGEST_KEY) return ASA_INVALID_INPUT;
    return this.changeInterface((settings) => { settings.key = key === undefined || id === undefined ? undefined : { id, key }; });
  }

  showRipDatabase(network: string | undefined, mask: string | undefined): string {
    const engine = this.fw.getRouting().getRip();
    if (engine === null) return '';
    return ripDatabaseText({
      networks: engine.getConfig().networks,
      interfaces: this.fw.dynamicRouting().ports().flatMap(({ port }) => {
        const info = this.fw.getInterfaceTable().get(port);
        return info?.ip && info.mask && this.fw.interfaceForwards(port) ? [{ name: port, ip: new IPAddress(info.ip), mask: new SubnetMask(info.mask) }] : [];
      }),
      learned: engine.getRoutes(),
      summarizes: engine.getConfig().autoSummary,
    }, network === undefined ? undefined : { network, mask: mask ?? classfulMask(network) });
  }
}
