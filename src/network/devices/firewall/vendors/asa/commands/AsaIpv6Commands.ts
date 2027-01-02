import type { AsaIpv6Host, AsaNdNumber } from '@/cli/vendors/asa/asaIpv6Family';
import { cidrPrefixLength, isValidIPv6 } from '@/network/core/ip';
import { IPv6Address, MACAddress } from '@/network/core/types';
import { padToWidth } from '@/network/devices/shells/cli/TextTable';
import type { IPv6RouteEntry } from '@/network/devices/router/IPv6DataPlane';
import { showIpv6Traffic } from '@/network/devices/shells/cisco/CiscoShowCommands';
import type { AsaFirewall } from '../AsaFirewall';
import { ASA_INCOMPLETE, ASA_INVALID_INPUT } from '../AsaMessages';
import { WordCursor } from '../acl/WordCursor';
import { IPV6_ND_DEFAULTS, sameNetwork6, type AsaIcmp6Rule, type AsaIpv6Address, type AsaIpv6Interface, type AsaIpv6Route } from '../ipv6/AsaIpv6';

const LARGEST = 4294967295;
const HOST_LENGTH = 128;
const MINUTE_MS = 60_000;

const ICMP6_TYPES: Readonly<Record<string, number>> = Object.freeze({
  'destination-unreachable': 1, 'packet-too-big': 2, 'time-exceeded': 3, 'parameter-problem': 4, 'echo-request': 128, 'echo-reply': 129, 'membership-query': 130, 'membership-report': 131,
  'membership-reduction': 132, 'router-solicitation': 133, 'router-advertisement': 134, 'neighbor-solicitation': 135, 'neighbor-advertisement': 136, 'neighbor-redirect': 137, 'router-renumbering': 138,
});

const OSPF_CODES: Readonly<Record<string, string>> = {
  'intra-area': 'O', 'inter-area': 'OI', 'external-type1': 'OE1', 'external-type2': 'OE2', 'nssa-external-type1': 'ON1', 'nssa-external-type2': 'ON2',
};
const LEGEND = [
  'Codes: C - Connected, L - Local, S - Static, B - BGP', '       O - OSPF intra, OI - OSPF inter, OE1 - OSPF ext 1, OE2 - OSPF ext 2', '       ON1 - OSPF NSSA ext 1, ON2 - OSPF NSSA ext 2',
];
const NEIGHBOR_STATES: Readonly<Record<string, string>> = { incomplete: 'INCMP', reachable: 'REACH', stale: 'STALE', delay: 'DELAY', probe: 'PROBE' };

const whole = (least: number, most: number) => (word: string): number | undefined => (/^\d{1,10}$/.test(word) && Number(word) >= least && Number(word) <= most ? Number(word) : undefined);
const prefixTyped = (word: string): { readonly prefix: string; readonly length: number } | undefined => {
  const length = cidrPrefixLength(word, true);
  return length === null ? undefined : { prefix: word.slice(0, word.lastIndexOf('/')).toLowerCase(), length };
};
const addressTyped = (word: string): string | undefined => (isValidIPv6(word) ? word.toLowerCase() : undefined);
const bare = (address: IPv6Address): string => address.withScopeId(null).toString();
const networkOf = (prefix: string, length: number): string => bare(new IPv6Address(prefix).getNetworkPrefix(length));

const standbyWords = (standby: string | undefined): string => (standby === undefined ? '' : ` standby ${standby}`);

interface RouteRow { readonly code: string; readonly prefix: string; readonly length: number; readonly distance: number; readonly metric: number; readonly paths: string[] }

export class AsaIpv6Commands implements AsaIpv6Host {
  constructor(private readonly fw: AsaFirewall, private readonly selectedPort: () => string) {}

  private get ipv6() { return this.fw.ipv6Settings(); }

  private nameOf(port: string): string { return this.fw.getZoneTable().zoneOf(port) ?? port; }

  private change(edit: (settings: AsaIpv6Interface) => boolean | void): string {
    const port = this.selectedPort();
    if (edit(this.ipv6.on(port)) === false) return ASA_INVALID_INPUT;
    this.ipv6.apply(port);
    return '';
  }

  enable(on: boolean): string { return this.fw.isBridgeInterface(this.selectedPort()) ? ASA_INVALID_INPUT : this.change((settings) => { settings.enabled = on; }); }

  enableEverywhere(on: boolean): string {
    this.ipv6.enableEverywhere(on);
    return '';
  }

  private get takesNetwork(): boolean { return this.fw.mayHoldAddress(this.selectedPort()); }

  private get asksNetwork(): boolean { return this.fw.bridging().mode === 'routed' && !this.fw.inBridgeGroup(this.selectedPort()); }

  private advertised(edit: (settings: AsaIpv6Interface) => boolean | void): string { return this.fw.bridgeOver(this.selectedPort()) === undefined ? this.change(edit) : ASA_INVALID_INPUT; }

  address(text: string | undefined, present: boolean): string {
    if (text === undefined) return present ? ASA_INCOMPLETE : this.change((settings) => {
      settings.addresses.length = 0;
      settings.linkLocal = undefined;
      settings.linkLocalStandby = undefined;
      settings.autoconfig = undefined;
      settings.learned.clear();
      this.fw.dhcp6Service().stopClient(this.selectedPort());
    });
    const words = WordCursor.of(text);
    if (words.accept('autoconfig')) return this.asksNetwork ? this.autoconfig(words, present) : ASA_INVALID_INPUT;
    const typed = words.take();
    if (typed === 'dhcp') return !this.asksNetwork ? ASA_INVALID_INPUT : this.addressFromServer(words, present);
    const prefix = prefixTyped(typed);
    if (prefix === undefined && addressTyped(typed) === undefined) return !this.asksNetwork ? ASA_INVALID_INPUT : this.addressFromDelegation(typed, words, present);
    if (prefix === undefined) {
      const local = addressTyped(typed);
      words.expect('link-local');
      const standby = words.accept('standby') ? words.require((word) => (isValidIPv6(word) && new IPv6Address(word).isLinkLocal() && word.toLowerCase() !== local ? word.toLowerCase() : undefined)) : undefined;
      words.finish();
      if (local === undefined || !new IPv6Address(local).isLinkLocal() || this.fw.isBridgeInterface(this.selectedPort())) return ASA_INVALID_INPUT;
      return this.change((settings) => {
        if (!present && settings.linkLocal !== local) return false;
        settings.linkLocal = present ? local : undefined;
        settings.linkLocalStandby = present ? standby : undefined;
        return undefined;
      });
    }
    const eui64 = words.accept('eui-64');
    const standby = !eui64 && words.accept('standby')
      ? words.require((word) => (isValidIPv6(word) && word.toLowerCase() !== prefix.prefix && sameNetwork6(word, prefix.prefix, prefix.length) ? word.toLowerCase() : undefined)) : undefined;
    words.finish();
    const wanted = { address: prefix.prefix, length: prefix.length, eui64, standby };
    const port = this.selectedPort();
    const target = this.ipv6.addressOn(port, wanted)!;
    if (present && (!this.takesNetwork || target.isMulticast() || target.isLinkLocal() || this.takenBy(target, port) !== undefined)) return ASA_INVALID_INPUT;
    return this.hold(wanted, present);
  }

  private hold(wanted: AsaIpv6Address, present: boolean): string {
    return this.change(({ addresses }) => {
      const at = addresses.findIndex((held) => held.address === wanted.address && held.length === wanted.length && held.eui64 === wanted.eui64 && held.prefixName === wanted.prefixName);
      if (!present && at < 0) return false;
      if (!present) addresses.splice(at, 1);
      else addresses.splice(at < 0 ? addresses.length : at, 1, wanted);
      return undefined;
    });
  }

  private addressFromServer(words: WordCursor, present: boolean): string {
    const setroute = words.accept('setroute');
    const form = setroute ? 'dhcp setroute default' as const : words.peek() === 'default' ? 'dhcp default' as const : 'dhcp' as const;
    if (form !== 'dhcp') words.expect('default');
    words.finish();
    const port = this.selectedPort();
    const service = this.fw.dhcp6Service();
    if (!present && !service.clients.has(port)) return ASA_INVALID_INPUT;
    if (present) service.startClient(port, form);
    else service.stopClient(port);
    return this.change(() => undefined);
  }

  private addressFromDelegation(prefixName: string, words: WordCursor, present: boolean): string {
    const { prefix, length } = words.require(prefixTyped);
    words.finish();
    return this.hold({ address: prefix, length, eui64: false, prefixName }, present);
  }

  private autoconfig(words: WordCursor, present: boolean): string {
    const port = this.selectedPort();
    if (!present) {
      words.rest();
      if (this.ipv6.on(port).autoconfig === undefined) return ASA_INVALID_INPUT;
      this.ipv6.setAutoconfig(port, undefined);
      return '';
    }
    const trusts = words.accept('default') ? (words.expect('trust'), words.require((word) => (word === 'dhcp' || word === 'ignore' ? word : undefined))) : undefined;
    words.finish();
    this.ipv6.setAutoconfig(port, trusts === undefined ? 'addresses' : `default trust ${trusts}`);
    return '';
  }

  private takenBy(address: IPv6Address, except: string): string | undefined {
    return [...this.ipv6.interfaces].find(([port, { addresses }]) => port !== except && addresses.some((held) => this.ipv6.addressOn(port, held)?.equals(address) === true))?.[0];
  }

  ndFlag(which: 'suppress-ra' | 'managed-config-flag' | 'other-config-flag', on: boolean): string {
    const field = { 'suppress-ra': 'suppressesRa', 'managed-config-flag': 'managed', 'other-config-flag': 'other' } as const;
    return this.advertised((settings) => { settings[field[which]] = on; });
  }

  ndNumber(which: AsaNdNumber, value: string | undefined): string {
    const field = { 'dad attempts': 'dadAttempts', 'ns-interval': 'nsIntervalMs', 'reachable-time': 'reachableMs', 'ra-lifetime': 'raLifetimeSec' } as const;
    return (which === 'ra-lifetime' ? this.advertised.bind(this) : this.change.bind(this))((settings) => { settings[field[which]] = value === undefined ? IPV6_ND_DEFAULTS[field[which]] : Number(value); });
  }

  raInterval(text: string | undefined): string {
    if (text === undefined) return this.advertised((settings) => { settings.raIntervalMs = IPV6_ND_DEFAULTS.raIntervalMs; settings.raIntervalInMs = false; });
    const words = WordCursor.of(text);
    const inMs = words.accept('msec');
    const value = words.require(inMs ? whole(500, 1_800_000) : whole(3, 1800));
    words.finish();
    return this.advertised((settings) => { settings.raIntervalMs = inMs ? value : value * 1000; settings.raIntervalInMs = inMs; });
  }

  ndPrefix(text: string, present: boolean): string {
    const words = WordCursor.of(text);
    const { prefix, length } = words.require(prefixTyped);
    const held = { prefix: networkOf(prefix, length), length, validSec: IPV6_ND_DEFAULTS.validSec, preferredSec: IPV6_ND_DEFAULTS.preferredSec, offLink: false, noAutoconfig: false, noAdvertise: false };
    if (words.accept('no-advertise')) held.noAdvertise = true;
    else if (!words.done() && /^(\d+|infinite)$/.test(words.peek()!)) {
      const lifetime = (word: string): number | undefined => (word === 'infinite' ? LARGEST : whole(0, LARGEST)(word));
      held.validSec = words.require(lifetime);
      held.preferredSec = words.require(lifetime);
      if (held.preferredSec > held.validSec) return ASA_INVALID_INPUT;
      if (words.accept('off-link')) held.offLink = true;
      if (words.accept('no-autoconfig')) held.noAutoconfig = true;
    }
    words.finish();
    return this.advertised(({ prefixes }) => {
      const at = prefixes.findIndex((each) => each.prefix === held.prefix && each.length === length);
      if (!present && at < 0) return false;
      if (at >= 0) prefixes.splice(at, 1);
      if (present) prefixes.push(held);
      return undefined;
    });
  }

  route(text: string, present: boolean): string {
    const words = WordCursor.of(text);
    const nameif = words.require((word) => (this.fw.leadsOut(word) ? word : undefined));
    const { prefix, length } = words.require(prefixTyped);
    const gateway = words.require(addressTyped);
    const distance = words.done() ? 1 : words.require(whole(1, 254));
    words.finish();
    const route: AsaIpv6Route = { nameif, prefix: networkOf(prefix, length), length, gateway, distance };
    return (present ? this.ipv6.addRoute(route) : this.ipv6.dropRoute(route)) ? '' : ASA_INVALID_INPUT;
  }

  neighbor(text: string, present: boolean): string {
    const words = WordCursor.of(text);
    const address = words.require(addressTyped);
    const nameif = words.require((word) => (this.fw.portNamed(word) === undefined ? undefined : word));
    const mac = present || !words.done() ? words.require((word) => MACAddress.tryParse(word)?.toCiscoString()) : undefined;
    words.finish();
    const { neighbors } = this.ipv6;
    const at = neighbors.findIndex((held) => held.address === address && held.nameif === nameif);
    if (!present && at < 0) return ASA_INVALID_INPUT;
    if (at >= 0) neighbors.splice(at, 1);
    const cache = this.fw.getIpv6().dataPlane().getNeighborCacheInternal();
    if (present) {
      neighbors.push({ address, nameif, mac: mac! });
      cache.set(address, { mac: MACAddress.tryParse(mac!)!, iface: this.fw.getInterfaceTable().addressHolderOf(this.fw.portNamed(nameif)!), state: 'permanent', isRouter: false, timestamp: this.fw.getIpv6().dataPlane().neighborCacheNow() });
    } else cache.delete(address);
    return '';
  }

  icmp(text: string, present: boolean): string {
    const words = WordCursor.of(text);
    const permits = words.require((word) => (word === 'permit' ? true : word === 'deny' ? false : undefined));
    const source = words.accept('any') ? { prefix: '::', length: 0 } : words.accept('host') ? { prefix: words.require(addressTyped), length: HOST_LENGTH } : words.require(prefixTyped);
    const type = words.peek() !== undefined && words.after(1) !== undefined ? words.require((word) => ICMP6_TYPES[word] ?? whole(0, 255)(word)) : undefined;
    const nameif = words.require((word) => (this.fw.portNamed(word) === undefined ? undefined : word));
    words.finish();
    const rule: AsaIcmp6Rule = { permits, network: networkOf(source.prefix, source.length), length: source.length, type, nameif };
    const at = this.ipv6.icmp.findIndex((held) => icmpWords(held) === icmpWords(rule));
    if (!present) {
      if (at < 0) return ASA_INVALID_INPUT;
      this.ipv6.icmp.splice(at, 1);
    } else if (at < 0) this.ipv6.icmp.push(rule);
    return '';
  }

  interfaceLines(port: string): string[] {
    const settings = this.ipv6.interfaces.get(port);
    if (settings === undefined) return [];
    const client = this.fw.dhcp6Service().clients.get(port);
    const numbers: ReadonlyArray<readonly [AsaNdNumber, 'dadAttempts' | 'nsIntervalMs' | 'reachableMs' | 'raLifetimeSec']> = [['dad attempts', 'dadAttempts'], ['ns-interval', 'nsIntervalMs'], ['reachable-time', 'reachableMs'], ['ra-lifetime', 'raLifetimeSec']];
    return [
      ...(settings.linkLocal === undefined ? [] : [` ipv6 address ${settings.linkLocal} link-local${standbyWords(settings.linkLocalStandby)}`]),
      ...(settings.autoconfig === undefined ? [] : [` ipv6 address autoconfig${settings.autoconfig === 'addresses' ? '' : ` ${settings.autoconfig}`}`]),
      ...settings.addresses.map(({ address, length, eui64, standby, prefixName }) => ` ipv6 address ${prefixName === undefined ? '' : `${prefixName} `}${address}/${length}${eui64 ? ' eui-64' : standbyWords(standby)}`),
      ...(client === undefined ? [] : [` ipv6 address ${client}`]),
      ...(settings.enabled ? [' ipv6 enable'] : []),
      ...numbers.flatMap(([words, field]) => (settings[field] === IPV6_ND_DEFAULTS[field] ? [] : [` ipv6 nd ${words} ${settings[field]}`])),
      ...(settings.raIntervalMs === IPV6_ND_DEFAULTS.raIntervalMs ? [] : [` ipv6 nd ra-interval ${settings.raIntervalInMs ? `msec ${settings.raIntervalMs}` : settings.raIntervalMs / 1000}`]),
      ...(settings.managed ? [' ipv6 nd managed-config-flag'] : []), ...(settings.other ? [' ipv6 nd other-config-flag'] : []),
      ...settings.prefixes.map((held) => ` ipv6 nd prefix ${held.prefix}/${held.length}${held.noAdvertise ? ' no-advertise' : lifetimeWords(held)}`),
      ...(settings.suppressesRa ? [' ipv6 nd suppress-ra'] : []),
    ];
  }

  lines(): string[] {
    return [
      ...(this.ipv6.enabledEverywhere ? ['ipv6 enable'] : []),
      ...this.ipv6.icmp.map((rule) => `ipv6 icmp ${icmpWords(rule)}`),
      ...this.ipv6.routes.map(({ nameif, prefix, length, gateway, distance }) => `ipv6 route ${nameif} ${prefix}/${length} ${gateway}${distance === 1 ? '' : ` ${distance}`}`),
      ...this.ipv6.neighbors.map(({ address, nameif, mac }) => `ipv6 neighbor ${address} ${nameif} ${mac}`),
    ];
  }

  showInterfaces(text: string | undefined): string {
    const words = WordCursor.of(text);
    const brief = words.accept('brief');
    const nameif = words.done() ? undefined : words.take();
    words.finish();
    if (nameif !== undefined && this.fw.portNamed(nameif) === undefined) return ASA_INVALID_INPUT;
    const ports = this.fw.interfaceNames().filter((port) => { const zone = this.fw.getZoneTable().zoneOf(port); return zone !== undefined && (nameif === undefined || zone === nameif); });
    return ports.flatMap((port) => (brief ? this.briefly(port) : this.inFull(port))).join('\n');
  }

  private states(port: string): readonly [string, string] {
    const admin = this.fw.getInterfaceTable().isUp(port);
    return [admin ? 'up' : 'administratively down', this.fw.interfaceForwards(port) ? 'up' : 'down'];
  }

  private briefly(port: string): string[] {
    const [admin, line] = this.states(port);
    const held = this.fw.getPort(port)?.getIPv6Addresses() ?? [];
    const rows = [...held.map(({ address }) => bare(address)), ...this.ipv6.withheldOn(port).map(({ address, state }) => `${bare(address)} [${state}]`)];
    return [`${this.nameOf(port)} [${admin}/${line}]`, ...(rows.length === 0 ? ['    unassigned'] : rows.map((row) => `    ${row}`))];
  }

  private inFull(port: string): string[] {
    const hardware = this.fw.getPort(port);
    const withheld = this.ipv6.withheldOn(port);
    if (hardware === undefined || (!hardware.isIPv6Enabled() && withheld.length === 0)) return [];
    const settings = this.ipv6.speakerFor(port);
    const [admin, line] = this.states(port);
    const all = hardware.getIPv6Addresses();
    const own = withheld.find(({ address }) => address.isLinkLocal());
    const linkLocal = own === undefined ? hardware.getLinkLocalIPv6() : own.address;
    const globals = [
      ...all.filter(({ origin }) => origin !== 'link-local').map(({ address, prefixLength }) => ({ address, length: prefixLength, mark: '' })),
      ...withheld.filter(({ address }) => !address.isLinkLocal()).map(({ address, length, state }) => ({ address, length, mark: ` [${state}]` })),
    ];
    const groups = [...new Set(['ff02::1', 'ff02::2', ...all.map(({ address }) => solicitedNode(address))])];
    return [
      `${this.nameOf(port)} is ${admin}, line protocol is ${line}`,
      `  IPv6 is enabled, link-local address is ${linkLocal === null ? 'unassigned' : bare(linkLocal)}${own === undefined ? '' : ` [${own.state}]`}`,
      ...(globals.length === 0 ? ['  No global unicast address is configured'] : ['  Global unicast address(es):', ...globals.map(({ address, length, mark }) => `    ${bare(address)}, subnet is ${bare(address.getNetworkPrefix(length))}/${length}${mark}`)]),
      '  Joined group address(es):', ...groups.map((group) => `    ${group}`),
      `  MTU is ${hardware.getIPv6MTU()} bytes`,
      settings.dadAttempts === 0 ? '  ND DAD is disabled' : `  ND DAD is enabled, number of DAD attempts: ${settings.dadAttempts}`,
      `  ND reachable time is ${this.ipv6.neighborParameters(port).reachableTimeMs} milliseconds`,
      ...(settings.suppressesRa ? [] : [
        `  ND advertised reachable time is ${settings.reachableMs} milliseconds`, `  ND advertised retransmit interval is ${settings.advertisedIntervalMs} milliseconds`,
        `  ND router advertisements are sent every ${settings.raIntervalMs / 1000} seconds`, `  ND router advertisements live for ${settings.raLifetimeSec} seconds`,
      ]),
      `  Hosts use ${settings.managed ? 'DHCP to obtain routable addresses' : 'stateless autoconfig for addresses'}.`,
    ];
  }

  showRoutes(text: string | undefined): string {
    const kind = text?.trim();
    const wanted: Readonly<Record<string, readonly string[]>> = { connected: ['C'], local: ['L'], static: ['S'], ospf: Object.values(OSPF_CODES), bgp: ['B'] };
    if (kind !== undefined && wanted[kind] === undefined) return ASA_INVALID_INPUT;
    const all = this.routeRows();
    const rows = kind === undefined ? all : all.filter(({ code }) => wanted[kind].includes(code));
    return [
      `IPv6 Routing Table - ${all.length} entries`, ...LEGEND,
      ...rows.flatMap(({ code, prefix, length, distance, metric, paths }) => [`${padToWidth(code, 4)}${prefix}/${length} [${distance}/${metric}]`, ...paths.map((path) => `     via ${path}`)]),
    ].join('\n');
  }

  private routeRows(): RouteRow[] {
    const rows = new Map<string, RouteRow>();
    const add = (code: string, prefix: string, length: number, distance: number, metric: number, path: string): void => {
      const key = `${code}${prefix}/${length}`;
      const held = rows.get(key);
      if (held === undefined) rows.set(key, { code, prefix, length, distance, metric, paths: [path] });
      else if (!held.paths.includes(path)) held.paths.push(path);
    };
    const active = this.fw.interfaceNames().filter((port) => this.fw.getPort(port)?.isIPv6Enabled() === true && this.fw.interfaceForwards(port) && this.fw.getZoneTable().zoneOf(port) !== undefined);
    for (const port of active.filter((each) => this.fw.getPort(each)!.getLinkLocalIPv6() !== null)) add('L', 'fe80::', 10, 0, 0, `::, ${this.nameOf(port)}`);
    for (const port of active) for (const { address, origin } of this.fw.getPort(port)!.getIPv6Addresses()) if (origin !== 'link-local') add('L', bare(address), HOST_LENGTH, 0, 0, `::, ${this.nameOf(port)}`);
    const best = this.fw.getIpv6().dataPlane().getRoutingTable().filter(({ iface, type }) => type === 'vpn' || active.includes(iface));
    const beaten = (route: IPv6RouteEntry): boolean => best.some((other) => other !== route && other.prefixLength === route.prefixLength && other.prefix.equals(route.prefix) && other.ad < route.ad);
    for (const route of best.filter((each) => !beaten(each))) {
      const code = route.type === 'connected' ? 'C' : route.type === 'ospf' ? OSPF_CODES[String(route.routeType)] ?? 'O' : route.type === 'bgp' ? 'B' : route.type === 'vpn' ? 'V' : 'S';
      add(code, bare(route.prefix), route.prefixLength, route.ad, route.metric, `${route.nextHop === null ? '::' : bare(route.nextHop)}, ${this.nameOf(route.iface)}`);
    }
    for (const port of active) add('L', 'ff00::', 8, 0, 0, `::, ${this.nameOf(port)}`);
    return [...rows.values()];
  }

  showNeighbors(text: string | undefined): string {
    const asked = text?.trim();
    const engine = this.fw.getIpv6().dataPlane();
    const isStatic = (address: string): boolean => this.ipv6.neighbors.some((held) => held.address === address);
    const rows = [...engine.getNeighborCache()].map(([address, entry]) => ({ address: address.split('%')[0], entry }))
      .filter(({ address, entry }) => asked === undefined || address === asked.toLowerCase() || this.nameOf(entry.iface) === asked);
    if (rows.length === 0) return '';
    const cells = (address: string, age: string, mac: string, state: string, iface: string): string => `${padToWidth(address, 42)}${padToWidth(age, 3, 'right')} ${padToWidth(mac, 15)}${padToWidth(state, 6)}${iface}`;
    return [`${padToWidth('IPv6 Address', 42)}Age Link-layer Addr State Interface`, ...rows.map(({ address, entry }) => cells(
      address, isStatic(address) ? '-' : String(Math.floor((engine.neighborCacheNow() - entry.timestamp) / MINUTE_MS)), entry.mac.toCiscoString(), isStatic(address) ? 'REACH' : NEIGHBOR_STATES[entry.state] ?? '????', this.nameOf(entry.iface)))].join('\n');
  }

  clearNeighbors(): string {
    const cache = this.fw.getIpv6().dataPlane().getNeighborCacheInternal();
    for (const address of [...cache.keys()]) if (!this.ipv6.neighbors.some((held) => held.address === address)) cache.delete(address);
    return '';
  }

  showTraffic(): string { return showIpv6Traffic(this.fw); }

  clearTraffic(): string {
    this.fw.getIpv6().dataPlane().clearIpv6Counters();
    return '';
  }

  showIcmp(): string { return this.ipv6.icmp.map((rule) => `ipv6 icmp ${icmpWords(rule)}`).join('\n'); }
}

const lifetimeWords = ({ validSec, preferredSec, offLink, noAutoconfig }: { readonly validSec: number; readonly preferredSec: number; readonly offLink: boolean; readonly noAutoconfig: boolean }): string => {
  if (validSec === IPV6_ND_DEFAULTS.validSec && preferredSec === IPV6_ND_DEFAULTS.preferredSec && !offLink && !noAutoconfig) return '';
  return ` ${[validSec, preferredSec].map((value) => (value === LARGEST ? 'infinite' : value)).join(' ')}${offLink ? ' off-link' : ''}${noAutoconfig ? ' no-autoconfig' : ''}`;
};

function icmpWords({ permits, network, length, type, nameif }: AsaIcmp6Rule): string {
  const source = length === 0 ? 'any' : length === HOST_LENGTH ? `host ${network}` : `${network}/${length}`;
  const named = type === undefined ? undefined : Object.entries(ICMP6_TYPES).find(([, value]) => value === type)?.[0] ?? String(type);
  return [permits ? 'permit' : 'deny', source, ...(named === undefined ? [] : [named]), nameif].join(' ');
}

function solicitedNode(address: IPv6Address): string {
  const hextets = address.getHextets();
  return bare(new IPv6Address([0xff02, 0, 0, 0, 0, 1, 0xff00 | (hextets[6] & 0xff), hextets[7]]));
}

