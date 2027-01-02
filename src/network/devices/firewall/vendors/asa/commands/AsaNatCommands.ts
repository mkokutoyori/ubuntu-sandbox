import type { AsaNatHost } from '@/cli/vendors/asa/asaNatFamily';
import { IP_PROTO_ICMP } from '@/network/core/types';
import { parseIpv6Prefix } from '@/network/core/Ipv6Arithmetic';
import { isValidIPv4, isValidIPv6, isValidSubnetMask } from '@/network/core/ip';
import { bridgeGroupOfInterface } from '../../../l2/BridgeGroups';
import { AddressSet } from '../../../nat/AddressSpan';
import type { AsaFirewall } from '../AsaFirewall';
import { ASA_NAT_SECTIONS } from '../AsaProfile';
import { ASA_INVALID_INPUT, asaObjectMissing } from '../AsaMessages';
import { asaPortNumber } from '../acl/AsaLiterals';
import { WordCursor } from '../acl/WordCursor';
import { AddressSet6 } from '../nat/AsaNat6';
import { ANY_NAME, bodiesOf, configuredNatRule, shownNatRule, spansOf, type AsaNatRule, type AsaPatPool } from '../nat/AsaNatRules';
import { ASA_XLATE_TYPES, AsaXlates, xlateProtocolName, type AsaXlate, type AsaXlateType } from '../nat/AsaXlates';

const SECTION_TITLES: Readonly<Record<number, string>> = {
  [ASA_NAT_SECTIONS.manual]: 'Manual NAT Policies (Section 1)',
  [ASA_NAT_SECTIONS.auto]: 'Auto NAT Policies (Section 2)',
  [ASA_NAT_SECTIONS.autoAfter]: 'Manual NAT Policies (Section 3)',
};

type Interfaces = Pick<AsaNatRule, 'from' | 'to'>;

const portRangeTyped = (word: string): readonly [number, number] | undefined => {
  const typed = /^(\d{1,5})(?:-(\d{1,5}))?$/.exec(word);
  const [first, last] = [Number(typed?.[1]), Number(typed?.[2] ?? typed?.[1])];
  return typed === null || last > 65535 || last < first ? undefined : [first, last];
};

export class AsaNatCommands implements AsaNatHost {
  constructor(private readonly fw: AsaFirewall, private readonly selectedObject: () => string | undefined) {}

  private get catalog() { return this.fw.accessPolicy().catalog; }

  manualNat(text: string, present: boolean): string { return naming(() => this.manualRule(text, present)); }

  objectNat(text: string | undefined, present: boolean): string { return naming(() => this.objectRule(text, present)); }

  private manualRule(text: string, present: boolean): string {
    const words = WordCursor.of(text);
    const pair = this.interfaces(words);
    const afterAuto = words.accept('after-auto');
    const line = /^\d{1,5}$/.test(words.peek() ?? '') ? words.require((word) => (Number(word) >= 1 ? Number(word) : undefined)) : undefined;
    const section = afterAuto ? ASA_NAT_SECTIONS.autoAfter : ASA_NAT_SECTIONS.manual;
    if (!present && line !== undefined && words.done()) return this.removeLine(section, line);
    words.expect('source');
    const rule = this.finishRule(words, { ...pair, section, id: `manual#${this.fw.runningState().manualRuleCounter + 1}`, ...this.source(words, pair, false) });
    if (typeof rule === 'string') return rule;
    const known = [...this.fw.natRules().values()].find((each) => each.section === section && sameTranslation(each, rule));
    if (!present) return known === undefined ? ASA_INVALID_INPUT : this.remove(known.id);
    if (known !== undefined) { this.fw.installNat({ ...rule, id: known.id }, line ?? this.lineOf(known)); return ''; }
    this.fw.runningState().manualRuleCounter++;
    this.fw.installNat(rule, line);
    return '';
  }

  private objectRule(text: string | undefined, present: boolean): string {
    const real = this.selectedObject();
    if (real === undefined) return ASA_INVALID_INPUT;
    const held = [...this.fw.natRules().values()].find((rule) => rule.section === ASA_NAT_SECTIONS.auto && rule.real === real);
    if (!present) return held === undefined ? ASA_INVALID_INPUT : this.remove(held.id);
    const words = WordCursor.of(text);
    const pair = this.interfaces(words);
    const rule = this.finishRule(words, { ...pair, section: ASA_NAT_SECTIONS.auto, id: real, ...this.source(words, pair, true, real) });
    if (typeof rule === 'string') return rule;
    if (bodiesOf(this.catalog, real).length === 0) return ASA_INVALID_INPUT;
    this.fw.installNat(rule);
    return '';
  }

  private removeLine(section: number, line: number): string {
    const rule = this.sectionRules(section)[line - 1];
    return rule === undefined ? ASA_INVALID_INPUT : this.remove(rule.id);
  }

  private remove(id: string): string { this.fw.removeNat(id); return ''; }

  private sectionRules(section: number): readonly AsaNatRule[] {
    return this.fw.getNatPolicy().ordered().filter((rule) => rule.section === section).flatMap((rule) => this.fw.natRules().get(rule.id) ?? []);
  }

  private lineOf(rule: AsaNatRule): number { return this.sectionRules(rule.section).indexOf(rule) + 1; }

  private interfaces(words: WordCursor): Interfaces {
    const anywhere = this.fw.bridging().mode === 'routed';
    if (words.peek()?.startsWith('(') !== true) return anywhere ? { from: ANY_NAME, to: ANY_NAME } : words.require(() => undefined);
    let typed = words.take();
    while (!typed.endsWith(')')) typed += words.take();
    const [from, to, ...extra] = typed.slice(1, -1).split(',');
    const known = (name: string | undefined): boolean => {
      const port = name === undefined || name === ANY_NAME ? undefined : this.fw.portNamed(name);
      return name === ANY_NAME ? anywhere : port !== undefined && bridgeGroupOfInterface(port) === undefined;
    };
    if (extra.length > 0 || !known(from) || !known(to)) words.refuse();
    return { from, to };
  }

  private source(words: WordCursor, pair: Interfaces, inline: boolean, selected?: string): Pick<AsaNatRule, 'isStatic' | 'real' | 'mapped' | 'inlineMapped' | 'usesInterface' | 'interfaceIpv6' | 'netToNet' | 'pool'> {
    const isStatic = words.require((word) => (word === 'static' ? true : word === 'dynamic' ? false : undefined));
    const real = selected ?? this.objectName(words);
    let mapped: string | undefined;
    let inlineMapped: boolean | undefined;
    let pool: AsaPatPool | undefined;
    if (words.peek() !== 'interface' && words.peek() !== 'pat-pool') {
      inlineMapped = inline && (isValidIPv4(words.peek() ?? '') || isValidIPv6(words.peek() ?? '') || (isStatic && parseIpv6Prefix(words.peek() ?? '') !== null));
      mapped = inlineMapped ? words.take() : this.objectName(words, isStatic);
    }
    const netToNet = isStatic && mapped !== undefined && words.accept('net-to-net');
    if (!isStatic && words.accept('pat-pool')) pool = { name: this.objectName(words, false), ...this.poolOptions(words) };
    const ownAddress = (!isStatic || mapped === undefined) && this.interfaceKeyword(words, pair.to, true);
    const interfaceIpv6 = ownAddress && words.accept('ipv6');
    const usesInterface = ownAddress && !interfaceIpv6;
    return { isStatic, real, mapped, ...(inlineMapped ? { inlineMapped } : {}), usesInterface, ...(interfaceIpv6 ? { interfaceIpv6 } : {}), ...(netToNet ? { netToNet } : {}), pool };
  }

  private poolOptions(words: WordCursor): Pick<AsaPatPool, 'roundRobin' | 'extended' | 'includeReserve'> {
    const chosen = { roundRobin: false, extended: false, includeReserve: false };
    for (;;) {
      if (words.accept('round-robin')) chosen.roundRobin = true;
      else if (words.accept('extended')) chosen.extended = true;
      else if (words.accept('include-reserve')) chosen.includeReserve = true;
      else return chosen;
    }
  }

  private interfaceKeyword(words: WordCursor, nameif: string, admitsIpv6 = false): boolean {
    if (!words.accept('interface')) return false;
    if (nameif === ANY_NAME || this.fw.bridgesNamed(nameif) || (words.peek() === 'ipv6' && !admitsIpv6)) { words.accept('ipv6'); words.refuse(); }
    return true;
  }

  private objectName(words: WordCursor, allowsAny = true): string {
    const name = words.take();
    if (name === ANY_NAME) return allowsAny ? name : words.refuse();
    if (!this.catalog.networks.has(name) && this.catalog.groupKind(name) !== 'network') throw new MissingObject(name);
    return name;
  }

  private finishRule(words: WordCursor, start: Omit<AsaNatRule, 'dns' | 'unidirectional' | 'noProxyArp' | 'routeLookup' | 'inactive'>): AsaNatRule | string {
    const manual = start.section !== ASA_NAT_SECTIONS.auto;
    let destination: AsaNatRule['destination'];
    let service: AsaNatRule['service'];
    let portMap: AsaNatRule['portMap'];
    if (manual && words.accept('destination')) {
      words.expect('static');
      const mapped = this.interfaceKeyword(words, start.from) ? undefined : this.objectName(words);
      destination = { mapped, real: this.objectName(words) };
    }
    if (words.accept('service')) {
      if (manual) service = { first: this.serviceName(words), second: this.serviceName(words) };
      else if (!start.isStatic) words.refuse();
      else {
        const protocol = words.require((word) => (word === 'tcp' || word === 'udp' || word === 'sctp' ? word : undefined));
        const port = (): number => words.require((word) => asaPortNumber(word, protocol));
        portMap = { protocol, real: port(), mapped: port() };
      }
    }
    const has = (keyword: string): boolean => words.accept(keyword);
    const dns = has('dns');
    const unidirectional = manual && has('unidirectional');
    const noProxyArp = start.isStatic && !unidirectional && has('no-proxy-arp');
    const routeLookup = start.isStatic && !unidirectional && has('route-lookup');
    const inactive = manual && has('inactive');
    const description = manual && has('description') ? words.rest() : undefined;
    words.finish();
    if (dns && (destination !== undefined || service !== undefined || portMap !== undefined)) return ASA_INVALID_INPUT;
    const crossing = this.crossesFamilies({ ...start, dns, unidirectional, noProxyArp, routeLookup, inactive });
    if (crossing && (destination !== undefined || service !== undefined || portMap !== undefined || dns)) return ASA_INVALID_INPUT;
    if ((!crossing && (start.netToNet === true || !this.familiesAgree(start))) || (destination !== undefined && !this.sameFamily(destination.mapped ?? destination.real, destination.real))) return ASA_INVALID_INPUT;
    if (start.isStatic && (start.usesInterface || start.interfaceIpv6) && service === undefined && portMap === undefined) return ASA_INVALID_INPUT;
    if (!start.isStatic && this.mapsToSubnet([start.mapped, start.pool?.name], start.inlineMapped === true)) return ASA_INVALID_INPUT;
    if (service !== undefined && !this.servicesAgree(service)) return ASA_INVALID_INPUT;
    return { ...start, destination, service, portMap, dns, unidirectional, noProxyArp, routeLookup, inactive, description };
  }

  private familiesOf(name: string): { readonly v4: boolean; readonly v6: boolean } {
    const bodies = bodiesOf(this.catalog, name);
    return { v4: bodies.some((body) => spansOf(body).size > 0 || body.kind === 'fqdn'), v6: !AddressSet6.fromBodies(bodies).empty };
  }

  private sameFamily(left: string, right: string): boolean {
    const [one, other] = [this.familiesOf(left), this.familiesOf(right)];
    return (one.v4 && other.v4) || (one.v6 && other.v6) || (!one.v4 && !one.v6);
  }

  private crossesFamilies(rule: AsaNatRule): boolean {
    const own = this.familiesOf(rule.real);
    return own.v4 !== own.v6 && (own.v4 ? this.fw.nat64Rules.isEmbedding(rule) : this.fw.nat64Rules.isPool(rule));
  }

  private familiesAgree({ real, mapped, inlineMapped, pool, usesInterface, interfaceIpv6 }: Pick<AsaNatRule, 'real' | 'mapped' | 'inlineMapped' | 'pool' | 'usesInterface' | 'interfaceIpv6'>): boolean {
    const own = this.familiesOf(real);
    if (!own.v4 && !own.v6) return true;
    if (inlineMapped === true) return isValidIPv6(mapped!) ? own.v6 : isValidIPv4(mapped!) && own.v4;
    return [mapped, pool?.name].every((name) => name === undefined || this.sameFamily(real, name)) && (!usesInterface || own.v4) && (interfaceIpv6 !== true || own.v6);
  }

  private mapsToSubnet(names: readonly (string | undefined)[], inline: boolean): boolean {
    return !inline && names.some((name) => name !== undefined && bodiesOf(this.catalog, name).some((body) => body.kind !== 'host' && body.kind !== 'range'));
  }

  private servicesAgree({ first, second }: { readonly first: string; readonly second: string }): boolean {
    const [left, right] = [first, second].map((name) => this.catalog.services.get(name)?.service);
    if (left === undefined || right === undefined || left.protocol !== right.protocol || !['tcp', 'udp'].includes(left.protocol)) return false;
    return ![left.source, left.destination, right.source, right.destination].some((match) => match?.operator === 'neq');
  }

  private serviceName(words: WordCursor): string {
    const name = words.take();
    if (!this.catalog.services.has(name)) throw new MissingObject(name);
    return name;
  }

  showNat(text: string | undefined): string {
    const words = WordCursor.of(text);
    const nameif = words.accept('interface') ? words.require((word) => (this.fw.portNamed(word) === undefined ? undefined : word)) : undefined;
    const chosen = this.addressFilter(words);
    const translated = words.accept('translated') ? this.addressFilter(words) : undefined;
    const detail = words.accept('detail');
    words.finish();
    const blocks = [ASA_NAT_SECTIONS.manual, ASA_NAT_SECTIONS.auto, ASA_NAT_SECTIONS.autoAfter].flatMap((section) => {
      const rows = this.sectionRules(section).flatMap((rule, at) => {
        const { twice, hitCount, reverseHitCount } = this.fw.getNatPolicy().byId(rule.id)!;
        if (nameif !== undefined && rule.from !== nameif && rule.from !== ANY_NAME) return [];
        if (chosen !== undefined && !twice!.real().meets(chosen)) return [];
        if (translated !== undefined && twice!.mapped?.().meets(translated) !== true) return [];
        return [
          `${at + 1} ${shownNatRule(rule)}`, `    translate_hits = ${hitCount}, untranslate_hits = ${reverseHitCount}`,
          ...(detail ? this.fw.natCompiler().detailLines(rule) : []),
        ];
      });
      return rows.length === 0 ? [] : [[SECTION_TITLES[section], ...rows].join('\n')];
    });
    return blocks.join('\n\n');
  }

  private addressFilter(words: WordCursor): AddressSet | undefined {
    const next = words.peek();
    if (next === 'object' || next === 'object-group') {
      words.take();
      const name = this.objectName(words, false);
      return this.fw.natCompiler().addressesOf(name);
    }
    if (next === undefined || !isValidIPv4(next)) return undefined;
    words.take();
    if (!isValidSubnetMask(words.peek() ?? '')) return AddressSet.of(next);
    return AddressSet.subnet(next, words.take());
  }

  showNatPool(): string {
    const allocated = new Map<string, number>();
    for (const slot of this.fw.translationSlots().filter((each) => each.kind === 'port')) {
      const rule = this.fw.natRules().get(slot.ruleId);
      const pool = rule?.pool?.name === undefined ? this.xlates().zoneName(slot.mappedInterface) : `PAT pool ${rule.pool.name}`;
      const extended = slot.extendedTo === undefined ? '' : `(${slot.extendedTo.split('/')[0]})`;
      const range = slot.protocol === IP_PROTO_ICMP || rule?.pool?.includeReserve ? '1-65535' : '1024-65535';
      const title = `${xlateProtocolName(slot.protocol)} ${pool}, address ${slot.mappedAddress}${extended}, range ${range}, allocated`;
      allocated.set(title, (allocated.get(title) ?? 0) + 1);
    }
    return [...allocated].map(([title, count]) => `${title} ${count}`).join('\n');
  }

  clearNatCounters(): string { this.fw.getNatPolicy().resetCounters(); return ''; }

  private xlates(): AsaXlates { return new AsaXlates(this.fw); }

  showXlate(text: string | undefined): string {
    if (text === 'count') return this.xlates().header();
    return this.xlates().render(this.xlateFilter(WordCursor.of(text)));
  }

  clearXlate(text: string | undefined): string {
    this.xlates().clear(this.xlateFilter(WordCursor.of(text)));
    return '';
  }

  private xlateFilter(words: WordCursor): (xlate: AsaXlate) => boolean {
    const tests: ((xlate: AsaXlate) => boolean)[] = [];
    while (!words.done()) {
      const keyword = words.require((word) => (['global', 'local', 'gport', 'lport', 'interface', 'type'].includes(word) ? word : undefined));
      if (keyword === 'interface') {
        const nameif = words.require((word) => (this.fw.portNamed(word) === undefined ? undefined : word));
        tests.push(({ from, to }) => from === nameif || to === nameif);
      } else if (keyword === 'type') {
        const typeNamed = (word: string | undefined): AsaXlateType | undefined => ASA_XLATE_TYPES.find((known) => known === word);
        const types = [words.require(typeNamed)];
        while (typeNamed(words.peek()) !== undefined) types.push(words.require(typeNamed));
        tests.push((xlate) => types.some((type) => xlate.types.includes(type)));
      } else if (keyword === 'gport' || keyword === 'lport') {
        const [first, last] = words.require(portRangeTyped);
        tests.push(({ mappedPort, realPort }) => within(keyword === 'gport' ? mappedPort : realPort, first, last));
      } else {
        const wanted = this.addressesTyped(words);
        tests.push(({ mapped, real }) => wanted.meets(keyword === 'global' ? mapped : real));
      }
    }
    return (xlate) => tests.every((test) => test(xlate));
  }

  private addressesTyped(words: WordCursor): AddressSet {
    const [first, last, ...extra] = words.take().split('-');
    if (extra.length > 0 || !isValidIPv4(first) || (last !== undefined && !isValidIPv4(last))) return words.refuse();
    if (!words.accept('netmask')) return AddressSet.of(first, last);
    return AddressSet.subnet(first, words.require((word) => (isValidSubnetMask(word) ? word : undefined)));
  }

  clearConfiguration(): void { for (const id of [...this.fw.natRules().keys()]) this.fw.removeNat(id); }

  configurationLines(section: number): string[] {
    return this.sectionRules(section).flatMap((rule) => (section === ASA_NAT_SECTIONS.auto
      ? [`object network ${rule.real}`, ` ${configuredNatRule(rule)}`] : [configuredNatRule(rule)]));
  }
}

class MissingObject extends Error {
  constructor(object: string) { super(asaObjectMissing(object)); }
}

function naming(run: () => string): string {
  try { return run(); } catch (error) {
    if (error instanceof MissingObject) return error.message;
    throw error;
  }
}

function within(value: number | undefined, first: number, last: number): boolean { return value !== undefined && value >= first && value <= last; }

function sameTranslation(left: AsaNatRule, right: AsaNatRule): boolean {
  const bare = (rule: AsaNatRule): string => configuredNatRule({ ...rule, inactive: false, description: undefined });
  return bare(left) === bare(right);
}
