import type { AsaRouteMapHost, AsaRouteMapWhich } from '@/cli/vendors/asa/asaRouteMapFamily';
import { isValidIPv4, isValidIPv6 } from '@/network/core/ip';
import { DSCP_CODEPOINTS } from '@/network/core/IpHeaderFields';
import { IPv6Address } from '@/network/core/types';
import { padToWidth } from '@/network/devices/shells/cli/TextTable';
import type { IpPrefixEntry, IpPrefixList } from '../../../../router/policy/IpPrefixList';
import type { AsaFirewall } from '../AsaFirewall';
import { ASA_INCOMPLETE, ASA_INVALID_INPUT } from '../AsaMessages';
import { networkOfLength, PREFIX_BITS, PREFIX_LIST_WORDS, prefixTyped, type AsaPrefixFamily } from '../acl/AsaPrefix';
import { WordCursor } from '../acl/WordCursor';
import { communityTyped } from '../../../../router/policy/CommunityList';
import type { AsaRouteMapAction, AsaRouteMapClause } from '../routing/AsaRouteMaps';

const FIRST_SEQUENCE = 5;
const LARGEST = 4294967295;
const NULL_INTERFACE = 'null0';
const EIGRP_WORDS = 5;

const whole = (least: number, most: number) => (word: string): number | undefined => (/^\d{1,10}$/.test(word) && Number(word) >= least && Number(word) <= most ? Number(word) : undefined);
const oneOf = <T extends string>(...words: readonly T[]) => (word: string): T | undefined => words.find((each) => each === word);
const ipv4 = (word: string): string | undefined => (isValidIPv4(word) ? word : undefined);
const ipv6 = (word: string): string | undefined => (isValidIPv6(word) ? new IPv6Address(word).toString() : undefined);
const LIST_FORMS: readonly string[] = ['detail', 'summary'];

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
  private readonly lastList: Partial<Record<AsaPrefixFamily, string>> = {};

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
    const [accessLists, prefixLists] = which === 'ip address' ? [match.accessLists, match.prefixLists] : which === 'ipv6 address' ? [match.ipv6AccessLists, match.ipv6PrefixLists] : [match.nextHopLists, match.nextHopPrefixLists];
    const held = byPrefix ? prefixLists : accessLists;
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
      case 'ipv6 next-hop': return this.changeHops(set.ipv6NextHops, words, present, ipv6);
      default: return ASA_INVALID_INPUT;
    }
    return this.settle();
  }

  private changeHops(held: string[], words: WordCursor, present: boolean, read = ipv4): string {
    const hops: string[] = [];
    do hops.push(words.require(read)); while (!words.done());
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
    if (!words.accept('verify-availability')) {
      const typed = words.rest().split(' ');
      if (typed.at(-1) !== 'peer-address') return this.changeHops(set.nextHops, WordCursor.of(typed.join(' ')), present);
      typed.pop();
      set.peerNextHop = present;
      return typed.length === 0 ? this.settle() : this.changeHops(set.nextHops, WordCursor.of(typed.join(' ')), present);
    }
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

  prefixList(family: AsaPrefixFamily, text: string, present: boolean): string {
    const words = WordCursor.of(text);
    const name = words.take();
    if (LIST_FORMS.includes(name)) return ASA_INVALID_INPUT;
    const described = `${PREFIX_LIST_WORDS[family]} ${name}`;
    if (words.accept('description')) {
      if (present) this.descriptions.set(described, words.take() + (words.done() ? '' : ` ${words.rest()}`));
      else this.descriptions.delete(described);
      return '';
    }
    if (words.done()) {
      if (present) return ASA_INCOMPLETE;
      this.descriptions.delete(described);
      return this.lists.remove(name, family) ? this.settle() : ASA_INVALID_INPUT;
    }
    const bits = PREFIX_BITS[family];
    const typed = words.accept('seq') ? words.require(whole(1, LARGEST - 1)) : undefined;
    const action = words.require(oneOf<AsaRouteMapAction>('permit', 'deny'));
    const { network, prefixLength } = words.require((word) => prefixTyped(word, family));
    const greaterEqual = words.accept('ge') ? words.require(whole(prefixLength + 1, bits)) : undefined;
    const lessEqual = words.accept('le') ? words.require(whole(greaterEqual ?? prefixLength + 1, bits)) : undefined;
    words.finish();
    const wanted = prefixWords({ index: 0, action, network, prefixLength, greaterEqual, lessEqual });
    const list = this.lists.get(name, family);
    const same = list?.list().find((entry) => prefixWords(entry) === wanted && (typed === undefined || entry.index === typed));
    if (!present) {
      if (same === undefined) return ASA_INVALID_INPUT;
      list!.remove(same.index);
      if (list!.list().length === 0) this.lists.remove(name, family);
      return this.settle();
    }
    this.lastList[family] = name;
    if (same !== undefined) return '';
    const index = typed ?? (list?.list().at(-1)?.index ?? 0) + FIRST_SEQUENCE;
    this.lists.upsert(name, family).upsert({ index, action, network, prefixLength, greaterEqual, lessEqual });
    return this.settle();
  }

  private prefixListsOf(family: AsaPrefixFamily): readonly IpPrefixList[] { return family === 'ipv6' ? this.lists.listV6() : this.lists.listV4(); }

  private titleOf(list: IpPrefixList): string { return `${PREFIX_LIST_WORDS[list.family]} ${list.name}`; }

  prefixLines(): string[] {
    return [...this.lists.listV4(), ...this.lists.listV6()].flatMap((list) => {
      const title = this.titleOf(list);
      return [...(this.descriptions.has(title) ? [`${title} description ${this.descriptions.get(title)}`] : []), ...list.list().map((entry) => `${title} seq ${entry.index} ${prefixWords(entry)}`)];
    });
  }

  routeMapLines(): string[] { return this.maps.lines(); }

  clearPrefixLists(family: AsaPrefixFamily, name: string | undefined): string {
    for (const list of this.prefixListsOf(family).filter((each) => name === undefined || each.name === name)) {
      this.lists.remove(list.name, family);
      this.descriptions.delete(this.titleOf(list));
    }
    return this.settle();
  }

  clearRouteMaps(name: string | undefined): string {
    for (const known of this.maps.names().filter((each) => name === undefined || each === name)) this.maps.remove(known, undefined);
    return this.settle();
  }

  showPrefixLists(family: AsaPrefixFamily, text: string | undefined): string {
    const words = WordCursor.of(text);
    const form = words.accept('detail') ? 'detail' : words.accept('summary') ? 'summary' : 'entries';
    const name = words.done() ? undefined : words.take();
    const held = this.prefixListsOf(family);
    const chosen = held.filter((list) => name === undefined || list.name === name);
    if (name !== undefined && chosen.length === 0) return ASA_INVALID_INPUT;
    const kept = this.entryFilter(words, family);
    const last = this.lastList[family];
    const touched = held.some((list) => list.name === last) ? last : held.at(-1)?.name;
    const lines = chosen.flatMap((list) => {
      const entries = kept(list);
      const title = this.titleOf(list);
      if (form === 'entries') return [`${title}: ${list.list().length} entries`, ...entries.map((entry) => `   seq ${entry.index} ${prefixWords(entry)}`)];
      const all = list.list();
      const ranged = all.filter((entry) => entry.greaterEqual !== undefined || entry.lessEqual !== undefined).length;
      return [
        `${title}:${this.descriptions.has(title) ? `   Description: ${this.descriptions.get(title)}` : ''}`,
        `   count: ${all.length}, range entries: ${ranged}, sequences: ${all[0]?.index ?? 0} - ${all.at(-1)?.index ?? 0}, refcount: ${this.usesOf(list) + 1}`,
        ...(form === 'summary' ? [] : entries.map((entry) => `   seq ${entry.index} ${prefixWords(entry)} (hit count: ${entry.hitCount ?? 0}, refcount: 1)`)),
      ];
    });
    return [...(form === 'entries' || touched === undefined ? [] : [`Prefix-list with the last deletion/insertion: ${touched}`]), ...lines].join('\n');
  }

  private entryFilter(words: WordCursor, family: AsaPrefixFamily): (list: IpPrefixList) => readonly IpPrefixEntry[] {
    if (words.done()) return (list) => list.list();
    if (words.accept('seq')) {
      const index = words.require(whole(1, LARGEST - 1));
      words.finish();
      return (list) => list.list().filter((entry) => entry.index === index);
    }
    const { network, prefixLength } = words.require((word) => prefixTyped(word, family));
    const inside = (entry: IpPrefixEntry): boolean => entry.prefixLength >= prefixLength && networkOfLength(family, entry.network, prefixLength) === network;
    const how = words.done() ? 'exact' : words.require(oneOf('longer', 'first-match'));
    words.finish();
    if (how === 'exact') return (list) => list.list().filter((entry) => entry.prefixLength === prefixLength && inside(entry));
    if (how === 'longer') return (list) => list.list().filter(inside);
    return (list) => list.list().filter((entry) => networkOfLength(family, network, entry.prefixLength) === entry.network
      && (entry.greaterEqual === undefined && entry.lessEqual === undefined ? prefixLength === entry.prefixLength
        : prefixLength >= (entry.greaterEqual ?? entry.prefixLength) && prefixLength <= (entry.lessEqual ?? PREFIX_BITS[family]))).slice(0, 1);
  }

  private usesOf({ name, family }: IpPrefixList): number {
    return this.maps.names().flatMap((map) => this.maps.clauses(map)!)
      .filter(({ match }) => (family === 'ipv6' ? match.ipv6PrefixLists : [...match.prefixLists, ...match.nextHopPrefixLists]).includes(name)).length;
  }

  showRouteMaps(name: string | undefined): string {
    if (name !== undefined && this.maps.clauses(name) === undefined) return ASA_INVALID_INPUT;
    const said = (line: string): string => line.replace(/^((?:ip|ipv6) (?:address|next-hop)) prefix-list /, '$1 prefix-lists: ').replace(/^((?:ip|ipv6) address|ip next-hop) (?!prefix-lists)/, '$1 (access-lists): ');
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
