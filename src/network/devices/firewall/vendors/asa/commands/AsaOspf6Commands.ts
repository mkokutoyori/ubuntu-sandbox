import type { AsaOspf6Host } from '@/cli/vendors/asa/asaOspf6Family';
import type { AsaArgs } from '@/cli/vendors/asa/asaCommandSpec';
import { cidrPrefixLength } from '@/network/core/ip';
import { IPv6Address } from '@/network/core/types';
import { isAreaId } from '@/network/ospf/types';
import { ospfv3Database, ospfv3Interfaces, ospfv3Neighbors, ospfv3Process, type Ospfv3Viewed } from '@/network/devices/shells/cisco/CiscoOspfv3Views';
import type { AsaFirewall } from '../AsaFirewall';
import { ASA_INVALID_INPUT } from '../AsaMessages';
import { WordCursor } from '../acl/WordCursor';
import { AsaOspf6Process, ospf6InterfaceLines, ospf6RouterLines, type AsaOspf6Interface, type AsaOspf6Number, type AsaOspf6Prefix } from '../routing/AsaOspf6State';
import { setPassive } from './AsaOspfCommands';

const prefixTyped = (word: string): AsaOspf6Prefix | undefined => {
  const prefixLength = cidrPrefixLength(word, true);
  return prefixLength === null ? undefined : { network: new IPv6Address(word.slice(0, word.lastIndexOf('/'))).getNetworkPrefix(prefixLength).toString(), prefixLength };
};

export class AsaOspf6Commands implements AsaOspf6Host {
  constructor(private readonly fw: AsaFirewall, private readonly shell: { readonly enter: (mode: string) => void; readonly selectedPort: () => string }) {}

  private get routing() { return this.fw.dynamicRouting(); }

  private settle(): string {
    this.routing.applyOspf6();
    return '';
  }

  private onProcess(change: (process: AsaOspf6Process) => boolean | void): string {
    const process = this.routing.ospf6;
    return process === undefined || change(process) === false ? ASA_INVALID_INPUT : this.settle();
  }

  router(pid: string, present: boolean): string {
    const held = this.routing.ospf6;
    const number = Number(pid);
    if (held !== undefined && held.pid !== number) return ASA_INVALID_INPUT;
    if (!present) {
      if (held === undefined) return ASA_INVALID_INPUT;
      this.routing.ospf6 = undefined;
      return this.settle();
    }
    this.routing.ospf6 = held ?? new AsaOspf6Process(number);
    this.shell.enter('config-router-ospf6');
    return this.settle();
  }

  routerId(id: string | undefined): string { return this.onProcess((process) => { process.routerId = id; }); }

  logging(on: boolean): string { return this.onProcess((process) => { process.logsAdjacencies = on; }); }

  passive(nameif: string | undefined, on: boolean): string { return this.onProcess((process) => setPassive(this.fw, process, nameif ?? 'default', on)); }

  area(id: string, text: string, present: boolean): string {
    if (!isAreaId(id)) return ASA_INVALID_INPUT;
    const words = WordCursor.of(text);
    const what = words.require((word) => (['stub', 'nssa', 'default-cost', 'range'].includes(word) ? word : undefined));
    return this.onProcess((process) => {
      const area = process.area(id);
      if (what === 'default-cost') {
        const cost = words.done() && !present ? undefined : words.require((word) => (/^\d{1,8}$/.test(word) && Number(word) <= 16777214 ? Number(word) : undefined));
        words.finish();
        area.defaultCost = present ? cost : undefined;
        return undefined;
      }
      if (what === 'range') {
        const prefix = words.require(prefixTyped);
        const advertise = !words.accept('not-advertise');
        if (advertise) words.accept('advertise');
        words.finish();
        return change(area.ranges, { ...prefix, advertise }, present);
      }
      const noSummary = words.accept('no-summary');
      words.finish();
      if (!present) {
        if (area.type?.startsWith(what) !== true) return false;
        area.type = noSummary ? what as 'stub' | 'nssa' : undefined;
        return undefined;
      }
      if (id === '0' || id === '0.0.0.0') return false;
      area.type = `${what as 'stub' | 'nssa'}${noSummary ? ' no-summary' : ''}` as const;
      return undefined;
    });
  }

  summary(text: string, present: boolean): string {
    const words = WordCursor.of(text);
    const prefix = words.require(prefixTyped);
    const advertise = !words.accept('not-advertise');
    const tag = words.accept('tag') ? words.require((word) => (/^\d{1,10}$/.test(word) ? Number(word) : undefined)) : 0;
    words.finish();
    return this.onProcess(({ summaries }) => change(summaries, { ...prefix, advertise, tag }, present));
  }

  redistribute(source: string, args: AsaArgs, present: boolean): string {
    return this.onProcess(({ redistribute }) => {
      const held = redistribute.get(source);
      if (!present && held === undefined) return false;
      const { metric, tag, 'metric-type': metricType, 'route-map': routeMap } = args;
      const named = [metric, tag, metricType, routeMap].some((option) => option !== undefined);
      if (!present && !named) { redistribute.delete(source); return undefined; }
      const entry = held ?? {};
      if (metric !== undefined) entry.metric = present ? Number(metric) : undefined;
      if (tag !== undefined) entry.tag = present ? Number(tag) : undefined;
      if (metricType !== undefined) entry.metricType = present ? Number(metricType) as 1 | 2 : undefined;
      if (routeMap !== undefined) entry.routeMap = present ? routeMap : undefined;
      redistribute.set(source, entry);
      return undefined;
    });
  }

  defaultInformation(args: AsaArgs, present: boolean): string {
    return this.onProcess((process) => {
      if (!present) { process.defaultRoute = undefined; return; }
      process.defaultRoute = {
        always: args.always !== undefined, metric: args.metric === undefined ? undefined : Number(args.metric), metricType: args['metric-type'] === undefined ? undefined : Number(args['metric-type']) as 1 | 2, routeMap: args['route-map'],
      };
    });
  }

  private onInterface(change: (settings: AsaOspf6Interface) => void): string {
    const { ospf6Interfaces } = this.routing;
    const port = this.shell.selectedPort();
    const settings = ospf6Interfaces.get(port) ?? {};
    change(settings);
    ospf6Interfaces.set(port, settings);
    if (settings.area !== undefined) {
      const own = this.fw.ipv6Settings().on(port);
      if (!own.active()) { own.enabled = true; this.fw.ipv6Settings().apply(port); }
    }
    return this.settle();
  }

  interfaceArea(pid: string, id: string, present: boolean): string {
    if (present && !isAreaId(id)) return ASA_INVALID_INPUT;
    const held = this.routing.ospf6Interfaces.get(this.shell.selectedPort())?.area;
    if (!present && held === undefined) return ASA_INVALID_INPUT;
    return this.onInterface((settings) => { settings.area = present ? { pid: Number(pid), id } : undefined; });
  }

  interfaceNumber(which: AsaOspf6Number, value: string | undefined): string { return this.onInterface((settings) => { settings[which] = value === undefined ? undefined : Number(value); }); }

  mtuIgnore(on: boolean): string { return this.onInterface((settings) => { settings.mtuIgnore = on ? true : undefined; }); }

  pointToPoint(on: boolean): string { return this.onInterface((settings) => { settings.pointToPoint = on ? true : undefined; }); }

  interfaceLines(port: string): string[] { return ospf6InterfaceLines(this.routing.ospf6Interfaces.get(port)); }

  routerLines(): string[] { return this.routing.ospf6 === undefined ? [] : ospf6RouterLines(this.routing.ospf6); }

  private view(show: (view: Ospfv3Viewed) => string): string {
    const engine = this.fw.getRouting().getOspf6().getEngine();
    if (engine === null) return '';
    const nameOf = (port: string): string => this.fw.getZoneTable().zoneOf(port) ?? port;
    const isUp = (port: string): boolean => this.fw.interfaceForwards(port);
    return show({
      engine, nameOf, isUp, bfd: false, redistributed: [...(this.routing.ospf6?.redistribute.keys() ?? [])], authenticationLine: () => undefined,
      statusLine: (port) => `${nameOf(port)} is ${this.fw.getInterfaceTable().isUp(port) ? 'up' : 'administratively down'}, line protocol is ${isUp(port) ? 'up' : 'down'}`,
    });
  }

  showProcess(): string { return this.view((view) => ospfv3Process(view, this.routing.ospf6?.pid)); }

  showNeighbors(text: string | undefined): string {
    if (text !== undefined && text.trim() !== 'detail') return ASA_INVALID_INPUT;
    return this.view((view) => ospfv3Neighbors(view, text !== undefined));
  }

  showInterfaces(nameif: string | undefined): string {
    const port = nameif === undefined ? undefined : this.fw.portNamed(nameif);
    if (nameif !== undefined && port === undefined) return ASA_INVALID_INPUT;
    return this.view((view) => ospfv3Interfaces(view, port));
  }

  showDatabase(): string { return this.view((view) => ospfv3Database(view)); }

  clearProcess(): string {
    this.fw.getRouting().getOspf6().clearProcess();
    return '';
  }
}

function change<Entry extends AsaOspf6Prefix>(held: Entry[], entry: Entry, present: boolean): boolean {
  const at = held.findIndex((each) => each.network === entry.network && each.prefixLength === entry.prefixLength);
  if (!present && at < 0) return false;
  if (at >= 0) held.splice(at, 1);
  if (present) held.push(entry);
  return true;
}
