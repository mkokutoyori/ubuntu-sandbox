import type { AsaOspf6Host } from '@/cli/vendors/asa/asaOspf6Family';
import type { AsaArgs } from '@/cli/vendors/asa/asaCommandSpec';
import { isValidIPv4, isValidIPv6 } from '@/network/core/ip';
import { IPv6Address } from '@/network/core/types';
import { isAreaId } from '@/network/ospf/types';
import { ospfv3Database, ospfv3Interfaces, ospfv3Neighbors, ospfv3Process, type Ospfv3Viewed } from '@/network/devices/shells/cisco/CiscoOspfv3Views';
import type { AsaFirewall } from '../AsaFirewall';
import { ASA_INVALID_INPUT } from '../AsaMessages';
import type { Ospf6Prefix, Ospf6Protection } from '../../../routing/DynamicRoutingTypes';
import { prefixTyped } from '../acl/AsaPrefix';
import { WordCursor } from '../acl/WordCursor';
import {
  AsaOspf6Process, OSPF6_LINK_TIMERS, OSPF6_NEIGHBOR_OPTIONS, ospf6InterfaceLines, ospf6RouterLines, type AsaOspf6Neighbor, type AsaOspf6VirtualLink, type AsaOspf6Interface, type AsaOspf6Number, ASA_OSPF6_AES, type AsaOspf6Distance, type AsaOspf6Interval } from '../routing/AsaOspf6State';
import type { Ospfv3Cipher } from '@/network/ospf/Ospfv3Authentication';
import { IPSEC_KEY_DIGITS, ipsecHexKey } from '@/network/devices/shells/cisco/CiscoOspfCommands';
import { matchesTyped, setPassive } from './AsaOspfCommands';
import type { AsaOspfThrottled } from '../routing/AsaOspfState';
import { correctedThrottle } from '@/network/ospf/LsaPacing';

const MOST_PROCESSES = 2;
const LONGEST_LINK_TIMER = 8192;
const MOST_SECURITY_HOPS = 254;
const HIGHEST_PRIORITY = 255;
const AES_BY_KEY_DIGITS: Readonly<Record<number, Ospfv3Cipher>> = { 32: 'aes128', 48: 'aes192', 64: 'aes256' };
const CIPHER_KEY_DIGITS: Readonly<Record<string, readonly number[]>> = { des: [16], '3des': [48], [ASA_OSPF6_AES]: Object.keys(AES_BY_KEY_DIGITS).map(Number) };
const KEY_FORMS: readonly string[] = ['0', '7'];
const HIGHEST_NEIGHBOR_NUMBER = 65535;

const numberUpTo = (highest: number, lowest = 1) => (word: string): number | undefined =>
  (/^\d{1,5}$/.test(word) && Number(word) >= lowest && Number(word) <= highest ? Number(word) : undefined);

const ipv6Prefix = (word: string): Ospf6Prefix | undefined => prefixTyped(word, 'ipv6');

export class AsaOspf6Commands implements AsaOspf6Host {
  private selected = 0;

  constructor(private readonly fw: AsaFirewall, private readonly shell: { readonly enter: (mode: string) => void; readonly selectedPort: () => string }) {}

  private get routing() { return this.fw.dynamicRouting(); }

  private settle(): string {
    this.routing.applyOspf6();
    return '';
  }

  private onProcess(change: (process: AsaOspf6Process) => boolean | void): string {
    const process = this.routing.ospf6.get(this.selected);
    return process === undefined || change(process) === false ? ASA_INVALID_INPUT : this.settle();
  }

  router(pid: string, present: boolean): string {
    const { ospf6 } = this.routing;
    const number = Number(pid);
    if (!present) return ospf6.delete(number) ? this.settle() : ASA_INVALID_INPUT;
    if (!ospf6.has(number) && ospf6.size === MOST_PROCESSES) return ASA_INVALID_INPUT;
    ospf6.set(number, ospf6.get(number) ?? new AsaOspf6Process(number));
    this.selected = number;
    this.shell.enter('config-router-ospf6');
    return this.settle();
  }

  routerId(id: string | undefined): string { return this.onProcess((process) => { process.routerId = id; }); }

  logging(on: boolean): string { return this.onProcess((process) => { process.logsAdjacencies = on; }); }

  passive(nameif: string | undefined, on: boolean): string { return this.onProcess((process) => setPassive(this.fw, process, nameif ?? 'default', on)); }

  area(id: string, text: string, present: boolean): string {
    if (!isAreaId(id)) return ASA_INVALID_INPUT;
    const words = WordCursor.of(text);
    const what = words.require((word) => (['stub', 'nssa', 'default-cost', 'range', 'virtual-link'].includes(word) ? word : undefined));
    return this.onProcess((process) => {
      const area = process.area(id);
      if (what === 'default-cost') {
        const cost = words.done() && !present ? undefined : words.require((word) => (/^\d{1,8}$/.test(word) && Number(word) <= 16777214 ? Number(word) : undefined));
        words.finish();
        area.defaultCost = present ? cost : undefined;
        return undefined;
      }
      if (what === 'range') {
        const prefix = words.require(ipv6Prefix);
        const advertise = !words.accept('not-advertise');
        if (advertise) words.accept('advertise');
        words.finish();
        return change(area.ranges, { ...prefix, advertise }, present);
      }
      if (what === 'virtual-link') {
        const peer = words.require((word) => (isValidIPv4(word) ? word : undefined));
        const typed: AsaOspf6VirtualLink = {};
        while (!words.done()) {
          if (words.accept('ttl-security')) {
            words.expect('hops');
            typed.securityHops = words.require(numberUpTo(MOST_SECURITY_HOPS));
            continue;
          }
          const [field] = words.require((word) => OSPF6_LINK_TIMERS.find(([, keyword]) => keyword === word));
          typed[field] = words.require(numberUpTo(LONGEST_LINK_TIMER));
        }
        const { virtualLinks } = area;
        const held = virtualLinks.get(peer);
        if (present) return void virtualLinks.set(peer, { ...held, ...typed });
        if (held === undefined) return false;
        if (Object.keys(typed).length === 0) virtualLinks.delete(peer);
        else virtualLinks.set(peer, Object.fromEntries(Object.entries(held).filter(([field]) => !(field in typed))));
        return undefined;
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
    const prefix = words.require(ipv6Prefix);
    const advertise = !words.accept('not-advertise');
    const tag = words.accept('tag') ? words.require((word) => (/^\d{1,10}$/.test(word) ? Number(word) : undefined)) : 0;
    words.finish();
    return this.onProcess(({ summaries }) => change(summaries, { ...prefix, advertise, tag }, present));
  }

  redistribute(source: string, args: AsaArgs, present: boolean): string {
    return this.onProcess(({ redistribute }) => {
      const held = redistribute.get(source);
      if (!present && held === undefined) return false;
      const match = matchesTyped(args);
      const { metric, tag, 'include-connected': attached, 'metric-type': metricType, 'route-map': routeMap } = args;
      const named = [metric, tag, metricType, routeMap, match, attached].some((option) => option !== undefined);
      if (!present && !named) { redistribute.delete(source); return undefined; }
      const entry = held ?? {};
      if (match !== undefined) entry.match = present ? match : undefined;
      if (attached !== undefined) entry.includesConnected = present ? true : undefined;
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

  distance(kind: AsaOspf6Distance, distance: string | undefined): string {
    return this.onProcess(({ distances }) => (distance === undefined ? distances.delete(kind) : void distances.set(kind, Number(distance))));
  }

  forgetDistances(): string { return this.onProcess(({ distances }) => { distances.clear(); }); }

  interval(which: AsaOspf6Interval, value: string | undefined): string {
    return this.onProcess(({ intervals }) => { if (value === undefined) intervals.delete(which); else intervals.set(which, Number(value)); });
  }

  throttle(what: AsaOspfThrottled, typed: readonly [number, number, number] | undefined): string {
    if (typed === undefined) return this.onProcess(({ throttles }) => { throttles.delete(what); });
    const [initial, hold, max] = typed;
    const corrected = correctedThrottle({ initial, hold, max });
    const refusal = this.onProcess(({ throttles }) => { throttles.set(what, corrected); });
    if (refusal !== '' || (corrected.hold === hold && corrected.max === max)) return refusal;
    return `% OSPFv3: Throttle timers corrected to: ${corrected.initial} ${corrected.hold} ${corrected.max}`;
  }

  encryption(spi: string | undefined, text: string | undefined, present: boolean): string {
    if (!present) return this.onInterface((settings) => { settings.protection = undefined; });
    const protection = spi === undefined ? 'null' : this.protectionTyped(Number(spi), WordCursor.of(text));
    return this.onInterface((settings) => { settings.protection = protection; });
  }

  private protectionTyped(spi: number, words: WordCursor): Ospf6Protection {
    const keyOf = (digits: readonly number[]): string => {
      const form = KEY_FORMS.includes(words.peek() ?? '') ? `${words.take()} ` : '';
      return ipsecHexKey(`${form}${words.take()}`, digits);
    };
    const cipher = words.require((word) => (word === 'null' || word in CIPHER_KEY_DIGITS ? word : undefined));
    const cipherKey = cipher === 'null' ? '' : keyOf(CIPHER_KEY_DIGITS[cipher]);
    const algorithm = words.require((word) => (word === 'md5' || word === 'sha1' ? word : undefined));
    const key = keyOf([IPSEC_KEY_DIGITS[algorithm]]);
    words.finish();
    return { spi, algorithm, key, encryption: { algorithm: cipher === ASA_OSPF6_AES ? AES_BY_KEY_DIGITS[cipherKey.length] : cipher as Ospfv3Cipher, key: cipherKey } };
  }

  databaseFilter(on: boolean): string { return this.onInterface((settings) => { settings.withholdsLsas = on ? true : undefined; }); }

  clearRouters(): string {
    this.routing.ospf6.clear();
    return this.settle();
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

  neighbor(address: string, text: string | undefined, present: boolean): string {
    if (!isValidIPv6(address) || !new IPv6Address(address).isLinkLocal()) return ASA_INVALID_INPUT;
    const words = WordCursor.of(text);
    const typed: { -readonly [Field in keyof AsaOspf6Neighbor]: AsaOspf6Neighbor[Field] } = { address: new IPv6Address(address).toString() };
    while (!words.done()) {
      const [field] = words.require((word) => OSPF6_NEIGHBOR_OPTIONS.find(([, keyword]) => keyword === word));
      typed[field] = words.require(numberUpTo(field === 'priority' ? HIGHEST_PRIORITY : HIGHEST_NEIGHBOR_NUMBER, field === 'priority' ? 0 : 1));
    }
    const held = this.routing.ospf6Interfaces.get(this.shell.selectedPort())?.neighbors ?? [];
    const others = held.filter((each) => each.address !== typed.address);
    if (!present && others.length === held.length) return ASA_INVALID_INPUT;
    return this.onInterface((settings) => { settings.neighbors = present ? [...others, typed] : others; });
  }

  mtuIgnore(on: boolean): string { return this.onInterface((settings) => { settings.mtuIgnore = on ? true : undefined; }); }

  pointToPoint(on: boolean): string { return this.onInterface((settings) => { settings.pointToPoint = on ? true : undefined; }); }

  interfaceLines(port: string): string[] { return ospf6InterfaceLines(this.routing.ospf6Interfaces.get(port)); }

  routerLines(): string[] { return [...this.routing.ospf6.values()].flatMap(ospf6RouterLines); }

  private view(typed: string | undefined, show: (view: Ospfv3Viewed, pid: number) => string): string {
    return [...this.routing.ospf6.keys()].filter((pid) => typed === undefined || pid === Number(typed)).map((pid) => this.viewOf(pid, show)).filter((text) => text !== '').join('\n');
  }

  private viewOf(pid: number, show: (view: Ospfv3Viewed, pid: number) => string): string {
    const engine = this.fw.getRouting().getOspf6(pid).getEngine();
    if (engine === null) return '';
    const nameOf = (port: string): string => this.fw.getZoneTable().zoneOf(port) ?? port;
    const isUp = (port: string): boolean => this.fw.interfaceForwards(port);
    return show({
      engine, nameOf, isUp, bfd: false, redistributed: [...(this.routing.ospf6.get(pid)?.redistribute.keys() ?? [])], authenticationLine: (port) => protectionLine(this.routing.ospf6Interfaces.get(port)?.protection),
      statusLine: (port) => `${nameOf(port)} is ${this.fw.getInterfaceTable().isUp(port) ? 'up' : 'administratively down'}, line protocol is ${isUp(port) ? 'up' : 'down'}`,
    }, pid);
  }

  showProcess(process: string | undefined): string { return this.view(process, (view, pid) => ospfv3Process(view, pid)); }

  showNeighbors(process: string | undefined, text: string | undefined): string {
    if (text !== undefined && text.trim() !== 'detail') return ASA_INVALID_INPUT;
    return this.view(process, (view) => ospfv3Neighbors(view, text !== undefined));
  }

  showInterfaces(process: string | undefined, nameif: string | undefined): string {
    const port = nameif === undefined ? undefined : this.fw.portNamed(nameif);
    if (nameif !== undefined && port === undefined) return ASA_INVALID_INPUT;
    return this.view(process, (view) => (port !== undefined && view.engine.getInterface(port) === undefined ? '' : ospfv3Interfaces(view, port)));
  }

  showDatabase(process: string | undefined): string { return this.view(process, (view) => ospfv3Database(view)); }

  clearProcess(process: string | undefined): string {
    for (const pid of this.routing.ospf6.keys()) if (process === undefined || pid === Number(process)) this.fw.getRouting().getOspf6(pid).clearProcess();
    return '';
  }
}

function protectionLine(protection: AsaOspf6Interface['protection']): string | undefined {
  if (protection === undefined || protection === 'null') return undefined;
  const { spi, algorithm, encryption } = protection;
  return `  ${(encryption?.algorithm ?? 'null').toUpperCase()} Encryption ${algorithm === 'md5' ? 'MD5' : 'SHA-1'} Auth, SPI ${spi}`;
}

function change<Entry extends Ospf6Prefix>(held: Entry[], entry: Entry, present: boolean): boolean {
  const at = held.findIndex((each) => each.network === entry.network && each.prefixLength === entry.prefixLength);
  if (!present && at < 0) return false;
  if (at >= 0) held.splice(at, 1);
  if (present) held.push(entry);
  return true;
}
