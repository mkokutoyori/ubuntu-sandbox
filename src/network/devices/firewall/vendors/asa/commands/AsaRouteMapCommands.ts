import type { AsaRouteMapHost, AsaRouteMapWhich } from '@/cli/vendors/asa/asaRouteMapFamily';
import { cidrPrefixLength, isValidIPv4, networkAddress } from '@/network/core/ip';
import { DSCP_CODEPOINTS } from '@/network/core/IpHeaderFields';
import { SubnetMask } from '@/network/core/types';
import { padToWidth } from '@/network/devices/shells/cli/TextTable';
import type { IpPrefixEntry, IpPrefixList } from '../../../../router/policy/IpPrefixList';
import type { AsaFirewall } from '../AsaFirewall';
import { ASA_INCOMPLETE, ASA_INVALID_INPUT } from '../AsaMessages';
import { WordCursor } from '../acl/WordCursor';
import { communityTyped } from '../routing/AsaBgpLists';
import type { AsaRouteMapAction, AsaRouteMapClause } from '../routing/AsaRouteMaps';

const FIRST_SEQUENCE = 5;
const LARGEST = 4294967295;
const NULL_INTERFACE = 'null0';
const EIGRP_WORDS = 5;

const whole = (least: number, most: number) => (word: string): number | undefined => (/^\d{1,10}$/.test(word) && Number(word) >= least && Number(word) <= most ? Number(word) : undefined);
const oneOf = <T extends string>(...words: readonly T[]) => (word: string): T | undefined => words.find((each) => each === word);
const ipv4 = (word: string): string | undefined => (isValidIPv4(word) ? word : undefined);

function change<T>(held: T[], values: readonly T[], present: boolean): boolean {
  const known = values.filter((value) => held.includes(value));
  if (!present && known.length === 0) return false;
  for (const value of values) {
    const at = held.indexOf(value);
    if (present && at < 0) held.push(value);
    if (!present && at >= 0) held.splice(at, 1);
  }
  return true;
}

const prefixWords = (entry: IpPrefixEntry): string => [
  entry.action, `${entry.network}/${entry.prefixLength}`, ...(entry.greaterEqual === undefined ? [] : [`ge ${entry.greaterEqual}`]), ...(entry.lessEqual === undefined ? [] : [`le ${entry.lessEqual}`]),
].join(' ');

export class AsaRouteMapCommands implements AsaRouteMapHost {
  private clause?: AsaRouteMapClause;
  private lastList?: string;

  constructor(private readonly fw: AsaFirewall, private readonly shell: { readonly enter: (mode: string) => void; readonly selectedPort: () => string }) {}

  private get maps() { return this.fw.dynamicRouting().routeMaps; }

  private get lists() { return this.fw.getRouting().getPrefixLists(); }

  private get descriptions(): Map<string, string> { return this.fw.dynamicRouting().prefixDescriptions; }

  forgetSelection(): void { this.clause = undefined; }

  private settle(): string {
    this.fw.dynamicRouting().policiesChanged();
    return '';
  }

  routeMap(text: string, present: boolean): string {
    const words = WordCursor.of(text);
    const name = words.take();
    const action = words.done() ? undefined : words.require(oneOf<AsaRouteMapAction>('permit', 'deny'));
    const sequence = words.done() ? undefined : words.require(whole(0, 65535));
    words.finish();
    if (!present) return this.maps.remove(name, sequence) ? this.settle() : ASA_INVALID_INPUT;
    this.clause = this.maps.ensure(name, action ?? 'permit', sequence ?? 10);
    this.shell.enter('config-route-map');
    return this.settle();
  }

  match(which: AsaRouteMapWhich, text: string | undefined, present: boolean): string {
    if (this.clause === undefined) return ASA_INVALID_INPUT;
    const { match } = this.clause;
    const words = WordCursor.of(text);
    if (which === 'metric') {
      if (present && words.done()) return ASA_INCOMPLETE;
      match.metric = present ? words.require(whole(0, LARGEST)) : undefined;
      return this.settle();
    }
    if (which === 'route-type') {
      const kind = words.require(oneOf('local', 'internal', 'external', 'nssa-external'));
      const type = words.done() || !kind.includes('external') ? undefined : words.require(oneOf('type-1', 'type-2'));
      words.finish();
      return change(match.routeTypes, [type === undefined ? kind : `${kind} ${type}`], present) ? this.settle() : ASA_INVALID_INPUT;
    }
    if (which === 'interface') return this.changePorts(match.ports, words, present);
    if (which === 'as-path' || which === 'community') {
      const names = [words.take(), ...words.rest().split(' ').filter(Boolean)];
      const exact = which === 'community' && names.length > 1 && names.at(-1) === 'exact';
      if (exact) names.pop();
      if (!change(which === 'as-path' ? match.asPathLists : match.communityLists, names, present)) return ASA_INVALID_INPUT;
      if (which === 'community') match.exactCommunities = present && exact;
      return this.settle();
    }
    const byPrefix = words.accept('prefix-list');
    const held = which === 'ip address' ? (byPrefix ? match.prefixLists : match.accessLists) : byPrefix ? match.nextHopPrefixLists : match.nextHopLists;
    const names = [words.take(), ...words.rest().split(' ').filter(Boolean)];
    if (present && !byPrefix && names.some((name) => this.fw.accessPolicy().lists.get(name) === undefined)) return ASA_INVALID_INPUT;
    return change(held, names, present) ? this.settle() : ASA_INVALID_INPUT;
  }

  private changePorts(held: string[], words: WordCursor, present: boolean): string {
    const ports: string[] = [];
    do ports.push(words.require((word) => this.fw.portNamed(word))); while (!words.done());
    return change(held, ports, present) ? this.settle() : ASA_INVALID_INPUT;
  }

  set(which: AsaRouteMapWhich, text: string | undefined, present: boolean): string {
    if (this.clause === undefined) return ASA_INVALID_INPUT;
    const { set } = this.clause;
    const words = WordCursor.of(text);
    if (present && words.done()) return ASA_INCOMPLETE;
    const single = <T>(read: (word: string) => T | undefined): T | undefined => {
      if (!present) return undefined;
      const value = words.require(read);
      words.finish();
      return value;
    };
    switch (which) {
      case 'metric': {
        if (!present) { set.metric = undefined; break; }
        const values = [words.require(whole(0, LARGEST))];
        while (!words.done()) values.push(words.require(whole(0, values.length === 2 || values.length === 3 ? 255 : LARGEST)));
        if (values.length !== 1 && values.length !== EIGRP_WORDS) return ASA_INCOMPLETE;
        set.metric = values;
        break;
      }
      case 'metric-type': set.metricType = single(oneOf('type-1', 'type-2')); break;
      case 'local-preference': set.localPreference = single(whole(0, LARGEST)); break;
      case 'weight': set.weight = single(whole(0, 65535)); break;
      case 'as-path prepend': {
        const asns: number[] = [];
        while (!words.done()) asns.push(words.require(whole(1, LARGEST)));
        set.prepend = present ? asns : [];
        break;
      }
      case 'origin': {
        if (!present) { set.origin = undefined; break; }
        const code = words.require(oneOf('igp', 'egp', 'incomplete'));
        set.origin = { code, ...(code === 'egp' ? { asn: words.require(whole(1, 65535)) } : {}) };
        words.finish();
        break;
      }
      case 'community': {
        if (!present) { set.communities = undefined; break; }
        const typed = words.rest().split(' ');
        const additive = typed.length > 1 && typed.at(-1) === 'additive';
        if (additive) typed.pop();
        const removes = typed.length === 1 && typed[0] === 'none' && !additive;
        if (!removes && typed.some((word) => communityTyped(word) === undefined)) return ASA_INVALID_INPUT;
        set.communities = { typed: removes ? [] : typed, additive };
        break;
      }
      case 'ip df': set.dontFragment = single(oneOf('0', '1')) === undefined ? undefined : text?.trim() === '1'; break;
      case 'ip dscp': set.dscp = single((word) => (word in DSCP_CODEPOINTS || whole(0, 63)(word) !== undefined ? word : undefined)); break;
      case 'ip default next-hop': return this.changeHops(set.defaultHops, words, present);
      case 'default interface':
        if (words.take().toLowerCase() !== NULL_INTERFACE) return ASA_INVALID_INPUT;
        set.discardsUnrouted = present;
        break;
      case 'adaptive-interface cost': return this.changePorts(set.adaptive, words, present);
      case 'interface': {
        const names = words.rest().split(' ');
        if (names.at(-1)?.toLowerCase() === NULL_INTERFACE) { set.discards = present; names.pop(); }
        return names.length === 0 ? this.settle() : this.changePorts(set.ports, WordCursor.of(names.join(' ')), present);
      }
      case 'ip next-hop': return this.nextHop(words, present);
      default: return ASA_INVALID_INPUT;
    }
    return this.settle();
  }

  private changeHops(held: string[], words: WordCursor, present: boolean): string {
    const hops: string[] = [];
    do hops.push(words.require(ipv4)); while (!words.done());
    return change(held, hops, present) ? this.settle() : ASA_INVALID_INPUT;
  }

  private nextHop(words: WordCursor, present: boolean): string {
    const { set } = this.clause!;
    if (words.accept('recursive')) {
      const address = words.done() && !present ? undefined : words.require(ipv4);
      words.finish();
      set.recursive = present ? address : undefined;
      return this.settle();
    }
    if (!words.accept('verify-availability')) return this.changeHops(set.nextHops, words, present);
    const address = words.require(ipv4);
    const sequence = words.require(whole(1, 65535));
    words.expect('track');
    const track = words.require(whole(1, 500));
    words.finish();
    const at = set.verified.findIndex((held) => held.sequence === sequence);
    if (!present && at < 0) return ASA_INVALID_INPUT;
    if (at >= 0) set.verified.splice(at, 1);
    if (present) set.verified.push({ address, sequence, track });
    return this.settle();
  }

  policyRoute(name: string | undefined): string {
    const port = this.shell.selectedPort();
    const { bindings } = this.fw.policyRoutes();
    if (name === undefined) return bindings.delete(port) ? '' : ASA_INVALID_INPUT;
    bindings.set(port, name);
    return '';
  }

  policyRouteCost(cost: string | undefined): string {
    const { costs } = this.fw.policyRoutes();
    if (cost === undefined) costs.delete(this.shell.selectedPort());
    else costs.set(this.shell.selectedPort(), Number(cost));
    return '';
  }

  interfaceLines(port: string): string[] {
    const { bindings, costs } = this.fw.policyRoutes();
    return [...(bindings.has(port) ? [` policy-route route-map ${bindings.get(port)}`] : []), ...(costs.has(port) ? [` policy-route cost ${costs.get(port)}`] : [])];
  }

  prefixList(text: string, present: boolean): string {
    const words = WordCursor.of(text);
    const name = words.take();
    if (words.accept('description')) {
      if (present) this.descriptions.set(name, words.take() + (words.done() ? '' : ` ${words.rest()}`));
      else this.descriptions.delete(name);
      return '';
    }
    if (words.done()) {
      if (present) return ASA_INCOMPLETE;
      this.descriptions.delete(name);
      return this.lists.remove(name) ? this.settle() : ASA_INVALID_INPUT;
    }
    const typed = words.accept('seq') ? words.require(whole(1, LARGEST - 1)) : undefined;
    const action = words.require(oneOf<AsaRouteMapAction>('permit', 'deny'));
    const prefix = words.require((word) => (cidrPrefixLength(word) === null ? undefined : word));
    const length = cidrPrefixLength(prefix)!;
    const greaterEqual = words.accept('ge') ? words.require(whole(length + 1, 32)) : undefined;
    const lessEqual = words.accept('le') ? words.require(whole(greaterEqual ?? length + 1, 32)) : undefined;
    words.finish();
    const network = networkAddress(prefix.split('/')[0], SubnetMask.fromCIDR(length).toString());
    const wanted = prefixWords({ index: 0, action, network, prefixLength: length, greaterEqual, lessEqual });
    const list = this.lists.get(name);
    const same = list?.list().find((entry) => prefixWords(entry) === wanted && (typed === undefined || entry.index === typed));
    if (!present) {
      if (same === undefined) return ASA_INVALID_INPUT;
      list!.remove(same.index);
      if (list!.list().length === 0) this.lists.remove(name);
      return this.settle();
    }
    this.lastList = name;
    if (same !== undefined) return '';
    const index = typed ?? (list?.list().at(-1)?.index ?? 0) + FIRST_SEQUENCE;
    this.lists.upsert(name).upsert({ index, action, network, prefixLength: length, greaterEqual, lessEqual });
    return this.settle();
  }

  prefixLines(): string[] {
    return this.lists.listV4().flatMap((list) => [
      ...(this.descriptions.has(list.name) ? [`prefix-list ${list.name} description ${this.descriptions.get(list.name)}`] : []),
      ...list.list().map((entry) => `prefix-list ${list.name} seq ${entry.index} ${prefixWords(entry)}`),
    ]);
  }

  routeMapLines(): string[] { return this.maps.lines(); }

  clear(section: 'prefix-list' | 'route-map', name: string | undefined): string {
    const names = section === 'route-map' ? this.maps.names() : this.lists.listV4().map((list) => list.name);
    for (const known of names.filter((each) => name === undefined || each === name)) {
      if (section === 'route-map') this.maps.remove(known, undefined);
      else { this.lists.remove(known); this.descriptions.delete(known); }
    }
    return this.settle();
  }

  showPrefixLists(text: string | undefined): string {
    const words = WordCursor.of(text);
    const form = words.accept('detail') ? 'detail' : words.accept('summary') ? 'summary' : 'entries';
    const name = words.done() ? undefined : words.take();
    const chosen = this.lists.listV4().filter((list) => name === undefined || list.name === name);
    if (name !== undefined && chosen.length === 0) return ASA_INVALID_INPUT;
    const kept = this.entryFilter(words);
    const touched = this.lastList !== undefined && this.lists.get(this.lastList) !== undefined ? this.lastList : this.lists.listV4().at(-1)?.name;
    const lines = chosen.flatMap((list) => {
      const entries = kept(list);
      if (form === 'entries') return [`prefix-list ${list.name}: ${list.list().length} entries`, ...entries.map((entry) => `   seq ${entry.index} ${prefixWords(entry)}`)];
      const all = list.list();
      const ranged = all.filter((entry) => entry.greaterEqual !== undefined || entry.lessEqual !== undefined).length;
      return [
        `prefix-list ${list.name}:${this.descriptions.has(list.name) ? `   Description: ${this.descriptions.get(list.name)}` : ''}`,
        `   count: ${all.length}, range entries: ${ranged}, sequences: ${all[0]?.index ?? 0} - ${all.at(-1)?.index ?? 0}, refcount: ${this.usesOf(list.name) + 1}`,
        ...(form === 'summary' ? [] : entries.map((entry) => `   seq ${entry.index} ${prefixWords(entry)} (hit count: ${entry.hitCount ?? 0}, refcount: 1)`)),
      ];
    });
    return [...(form === 'entries' || touched === undefined ? [] : [`Prefix-list with the last deletion/insertion: ${touched}`]), ...lines].join('\n');
  }

  private entryFilter(words: WordCursor): (list: IpPrefixList) => readonly IpPrefixEntry[] {
    if (words.done()) return (list) => list.list();
    if (words.accept('seq')) {
      const index = words.require(whole(1, LARGEST - 1));
      words.finish();
      return (list) => list.list().filter((entry) => entry.index === index);
    }
    const prefix = words.require((word) => (cidrPrefixLength(word) === null ? undefined : word));
    const length = cidrPrefixLength(prefix)!;
    const [network] = prefix.split('/');
    const mask = SubnetMask.fromCIDR(length).toString();
    const inside = (entry: IpPrefixEntry): boolean => entry.prefixLength >= length && networkAddress(entry.network, mask) === networkAddress(network, mask);
    const how = words.done() ? 'exact' : words.require(oneOf('longer', 'first-match'));
    words.finish();
    if (how === 'exact') return (list) => list.list().filter((entry) => entry.prefixLength === length && inside(entry));
    if (how === 'longer') return (list) => list.list().filter(inside);
    return (list) => list.list().filter((entry) => networkAddress(network, SubnetMask.fromCIDR(entry.prefixLength).toString()) === entry.network
      && (entry.greaterEqual === undefined && entry.lessEqual === undefined ? length === entry.prefixLength : length >= (entry.greaterEqual ?? entry.prefixLength) && length <= (entry.lessEqual ?? 32))).slice(0, 1);
  }

  private usesOf(name: string): number {
    return this.maps.names().flatMap((map) => this.maps.clauses(map)!).filter(({ match }) => match.prefixLists.includes(name) || match.nextHopPrefixLists.includes(name)).length;
  }

  showRouteMaps(name: string | undefined): string {
    if (name !== undefined && this.maps.clauses(name) === undefined) return ASA_INVALID_INPUT;
    const said = (line: string): string => line.replace(/^(ip (?:address|next-hop)) prefix-list /, '$1 prefix-lists: ').replace(/^(ip address|ip next-hop) (?!prefix-lists)/, '$1 (access-lists): ');
    return this.maps.names().filter((each) => name === undefined || each === name).flatMap((map) => this.maps.clauses(map)!.flatMap((clause) => [
      `route-map ${map}, ${clause.action}, sequence ${clause.sequence}`,
      '  Match clauses:', ...this.maps.matchLines(clause).map((line) => `    ${said(line)}`),
      '  Set clauses:', ...this.maps.setLines(clause).map((line) => `    ${line}`),
    ])).join('\n');
  }

  showPolicyRoutes(): string {
    const rows = [...this.fw.policyRoutes().bindings];
    return [`${padToWidth('Interface', 25)}Route map`, ...rows.map(([port, name]) => `${padToWidth(port, 25)}${name}`)].join('\n');
  }
}
