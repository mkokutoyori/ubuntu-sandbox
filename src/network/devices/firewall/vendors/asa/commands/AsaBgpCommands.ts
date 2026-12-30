import type { AsaArgs } from '@/cli/vendors/asa/asaCommandSpec';
import type { AsaBgpHost, AsaBgpNeighborSetting, AsaBgpSwitch } from '@/cli/vendors/asa/asaBgpFamily';
import { isValidIPv4 } from '@/network/core/ip';
import { showBgpNotActive } from '../../../../shells/cisco/CiscoShowCommands';
import type { AsaBgpFilter } from '../routing/AsaBgpState';
import type { AsaFirewall } from '../AsaFirewall';
import { ASA_INCOMPLETE, ASA_INVALID_INPUT } from '../AsaMessages';
import { AsaBgpProcess, type AsaBgpNeighbor, type AsaBgpTimers } from '../routing/AsaBgpState';
import { AsaBgpViews } from './AsaBgpViews';
import { changeRedistribution, changeRoutedNetwork } from './AsaEigrpCommands';
import { matchesTyped, NUMBERED_SOURCES, type AsaRoutingShell } from './AsaOspfCommands';

const SHORT_HOLD_SEC = 20;
const LONGEST_DESCRIPTION = 80;
const FLAPPING_WARNING = 'A hold time of less than 20 seconds increases the chances of peer flapping';
const MINIMUM_ABOVE_HOLD = 'Minimum acceptable hold time should be less than or equal to the configured hold time';

function timersTyped(args: AsaArgs): AsaBgpTimers {
  return { keepaliveSec: Number(args.keepalive), holdSec: Number(args.holdtime), ...(args.minimum === undefined ? {} : { minHoldSec: Number(args.minimum) }) };
}

const minimumAboveHold = ({ holdSec, minHoldSec }: AsaBgpTimers): boolean => minHoldSec !== undefined && minHoldSec > holdSec;
const timersNotice = ({ holdSec }: AsaBgpTimers): string => (holdSec > 0 && holdSec < SHORT_HOLD_SEC ? FLAPPING_WARNING : '');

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
      this.shell.enter('config-router-bgp-af');
      return '';
    }
    process.servesIpv4 = false;
    process.neighbors.clear();
    process.networks.length = 0;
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

  bgpNeighbor(ip: string, remoteAs: number, present: boolean): string {
    if (ip === '') return ASA_INCOMPLETE;
    const { neighbors } = this.process();
    const held = neighbors.get(ip);
    if (!present) {
      if (held === undefined || (!Number.isNaN(remoteAs) && held.remoteAs !== remoteAs)) return ASA_INVALID_INPUT;
      neighbors.delete(ip);
      return this.settle();
    }
    neighbors.set(ip, held === undefined ? { remoteAs, activated: true, filters: {} } : { ...held, remoteAs });
    return this.settle();
  }

  bgpNeighborSetting(ip: string, setting: AsaBgpNeighborSetting, args: AsaArgs, present: boolean): string {
    if (ip === '') return ASA_INCOMPLETE;
    const neighbor = this.process().neighbors.get(ip);
    if (neighbor === undefined) return ASA_INVALID_INPUT;
    const timers = setting === 'timers' && present ? timersTyped(args) : undefined;
    if (timers !== undefined && minimumAboveHold(timers)) return MINIMUM_ABOVE_HOLD;
    if (setting === 'description' && present && (args.text ?? '').length > LONGEST_DESCRIPTION) return ASA_INVALID_INPUT;
    this.change(neighbor, setting, args, present, timers);
    this.settle();
    return timers === undefined ? '' : timersNotice(timers);
  }

  private change(neighbor: AsaBgpNeighbor, setting: AsaBgpNeighborSetting, args: AsaArgs, present: boolean, timers: AsaBgpTimers | undefined): void {
    switch (setting) {
      case 'activate': neighbor.activated = present; return;
      case 'fall-over': neighbor.fallsOver = present ? true : undefined; return;
      case 'shutdown': neighbor.shutdown = present ? true : undefined; return;
      case 'description': neighbor.description = present ? args.text : undefined; return;
      case 'weight': neighbor.weight = present ? Number(args.weight) : undefined; return;
      case 'timers': neighbor.timers = timers; return;
      default: {
        const key = `${setting} ${args.direction}` as const as `${AsaBgpFilter} ${'in' | 'out'}`;
        if (present) neighbor.filters[key] = args.name;
        else delete neighbor.filters[key];
      }
    }
  }

  bgpNetwork(network: string, mask: string | undefined, present: boolean): string {
    if (network === '') return ASA_INCOMPLETE;
    return changeRoutedNetwork(this.process().networks, network, mask, present) ? this.settle() : ASA_INVALID_INPUT;
  }

  bgpRedistribute(source: string, args: AsaArgs, present: boolean): string {
    const { redistribute } = this.process();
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

  showBgp(): string {
    return this.fw.dynamicRouting().state.bgp === undefined ? showBgpNotActive() : this.views.table();
  }

  showBgpSummary(): string {
    const process = this.fw.dynamicRouting().state.bgp;
    return process === undefined ? showBgpNotActive() : this.views.summary(process);
  }

  clearBgp(scope: string): string {
    const bgp = this.fw.getRouting().getBgp();
    if (scope === '*') bgp.clearSessions({ kind: 'all' });
    else if (scope === 'external') bgp.clearSessions({ kind: 'external' });
    else if (isValidIPv4(scope)) bgp.clearSessions({ kind: 'ip', value: scope });
    else if (/^\d+$/.test(scope)) bgp.clearSessions({ kind: 'as', value: scope });
    else return ASA_INVALID_INPUT;
    return '';
  }
}
