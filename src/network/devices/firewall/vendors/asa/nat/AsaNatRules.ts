import { uint32ToIp } from '../../../../../core/ip';
import type { AddressTerm, ServiceTerm, TwiceNatTerms } from '../../../nat/TwiceNatEngine';
import { AddressSet } from '../../../nat/AddressSpan';
import type { SourceTranslation } from '../../../nat/NatPolicyStore';
import type { AsaFirewall } from '../AsaFirewall';
import { ASA_NAT_SECTIONS } from '../AsaProfile';
import type { AsaAddress } from '../acl/AsaAddress';
import type { AsaObjectCatalog } from '../acl/AsaObjectCatalog';
import { asaPortName, asaProtocolNumber } from '../acl/AsaLiterals';
import { portRangesOf, renderServiceBody, type AsaService } from '../acl/AsaService';

export interface AsaPatPool { readonly name: string; readonly roundRobin: boolean; readonly extended: boolean; readonly includeReserve: boolean }

export interface AsaNatRule {
  readonly id: string;
  readonly from: string;
  readonly to: string;
  readonly section: number;
  readonly isStatic: boolean;
  readonly real: string;
  readonly mapped?: string;
  readonly inlineMapped?: boolean;
  readonly usesInterface: boolean;
  readonly interfaceIpv6?: boolean;
  readonly netToNet?: boolean;
  readonly pool?: AsaPatPool;
  readonly destination?: { readonly mapped?: string; readonly real: string };
  readonly service?: { readonly first: string; readonly second: string };
  readonly portMap?: { readonly protocol: 'tcp' | 'udp' | 'sctp'; readonly real: number; readonly mapped: number };
  readonly dns: boolean;
  readonly unidirectional: boolean;
  readonly noProxyArp: boolean;
  readonly routeLookup: boolean;
  readonly inactive: boolean;
  readonly description?: string;
}

export const ANY_NAME = 'any';

export function spansOf(address: AsaAddress): AddressSet {
  switch (address.kind) {
    case 'any': case 'any4': return AddressSet.EVERYTHING;
    case 'host': return AddressSet.of(address.address);
    case 'range': return AddressSet.of(address.first, address.last);
    case 'subnet': return AddressSet.subnet(address.network, address.mask);
    default: return new AddressSet([]);
  }
}

export function bodiesOf(catalog: AsaObjectCatalog, name: string): readonly AsaAddress[] {
  if (name === ANY_NAME) return [{ kind: 'any' }];
  return catalog.expandAddress({ kind: catalog.groups.has(name) ? 'object-group' : 'object', name }, () => undefined).map((entry) => entry.address);
}

function sourceWords(rule: AsaNatRule): { readonly head: string; readonly pooled: boolean } {
  const { pool } = rule;
  const words = [
    'source', rule.isStatic ? 'static' : 'dynamic', rule.real, ...(rule.mapped === undefined ? [] : [rule.mapped]),
    ...(pool === undefined ? [] : ['pat-pool', pool.name]),
    ...(pool?.roundRobin ? ['round-robin'] : []), ...(pool?.extended ? ['extended'] : []), ...(pool?.includeReserve ? ['include-reserve'] : []),
    ...(rule.usesInterface ? ['interface'] : rule.interfaceIpv6 ? ['interface', 'ipv6'] : []),
  ];
  return { head: words.join(' '), pooled: pool !== undefined };
}

function tailWords(rule: AsaNatRule): string {
  const { destination, service, portMap } = rule;
  return [
    ...(rule.netToNet ? ['net-to-net'] : []),
    ...(destination === undefined ? [] : [`destination static ${destination.mapped ?? 'interface'} ${destination.real}`]),
    ...(service === undefined ? [] : [`service ${service.first} ${service.second}`]),
    ...(portMap === undefined ? [] : [`service ${portMap.protocol} ${asaPortName(portMap.real, portMap.protocol)} ${asaPortName(portMap.mapped, portMap.protocol)}`]),
    ...(rule.dns ? ['dns'] : []), ...(rule.unidirectional ? ['unidirectional'] : []), ...(rule.noProxyArp ? ['no-proxy-arp'] : []),
    ...(rule.routeLookup ? ['route-lookup'] : []), ...(rule.inactive ? ['inactive'] : []),
    ...(rule.description === undefined ? [] : [`description ${rule.description}`]),
  ].join(' ');
}

export function shownNatRule(rule: AsaNatRule): string {
  const { head, pooled } = sourceWords(rule);
  const tail = tailWords(rule);
  return `(${rule.from}) to (${rule.to}) ${head}${tail === '' ? '' : `${pooled ? (rule.destination ? '  ' : ' ') : '   '}${tail}`}`;
}

export function configuredNatRule(rule: AsaNatRule): string {
  const { head } = sourceWords(rule);
  const tail = tailWords(rule);
  const pair = `(${rule.from},${rule.to})`;
  const body = rule.section === ASA_NAT_SECTIONS.auto
    ? head.replace(/^source (static|dynamic) \S+/, '$1') : `${rule.section === ASA_NAT_SECTIONS.autoAfter ? 'after-auto ' : ''}${head}`;
  return `nat ${pair} ${body}${tail === '' ? '' : ` ${tail}`}`;
}

export function namesUsedBy(rule: AsaNatRule): readonly string[] {
  const { destination, service, pool } = rule;
  return [rule.real, ...(rule.inlineMapped ? [] : [rule.mapped]), pool?.name, destination?.mapped, destination?.real, service?.first, service?.second]
    .filter((name): name is string => name !== undefined && name !== ANY_NAME);
}

function serviceTerm(service: AsaService | undefined, keepsSource: boolean): ServiceTerm {
  return {
    protocol: asaProtocolNumber(service?.protocol ?? '') ?? -1,
    source: keepsSource ? portRangesOf(service?.source)?.[0] : undefined, destination: portRangesOf(service?.destination)?.[0],
  };
}

export class AsaNatCompiler {
  constructor(private readonly fw: AsaFirewall) {}

  private get catalog(): AsaObjectCatalog { return this.fw.accessPolicy().catalog; }

  private term(name: string): AddressTerm { return () => AddressSet.union(bodiesOf(this.catalog, name).map(spansOf)); }

  terms(rule: AsaNatRule): TwiceNatTerms {
    const { mapped, pool, destination, service, portMap } = rule;
    const real = this.term(rule.real);
    const target = mapped === undefined ? undefined : rule.inlineMapped ? this.inlineTarget(mapped, real, rule.isStatic) : this.term(mapped);
    const ported = (port: number) => ({ protocol: asaProtocolNumber(portMap!.protocol)!, source: { from: port, to: port } });
    return {
      real, usesInterface: rule.usesInterface, unidirectional: rule.unidirectional, rewritesDns: rule.dns, proxiesArp: !rule.noProxyArp,
      routeLookup: rule.routeLookup,
      standalone: rule.section === ASA_NAT_SECTIONS.auto,
      ...(rule.isStatic ? { mapped: target } : { dynamic: {
        ...(mapped === undefined ? {} : rule.inlineMapped ? { overloaded: target } : { addresses: this.portion(mapped, (kind) => kind !== 'host'), overloaded: this.portion(mapped, (kind) => kind === 'host') }),
        ...(pool === undefined ? {} : { portPool: { addresses: this.term(pool.name), roundRobin: pool.roundRobin, extended: pool.extended, lowest: pool.includeReserve ? 1 : 1024 } }),
      } }),
      ...(destination === undefined ? {} : { destination: { mapped: destination.mapped === undefined ? undefined : this.term(destination.mapped), real: this.term(destination.real) } }),
      ...(portMap !== undefined ? { service: { first: ported(portMap.real), second: ported(portMap.mapped) } } : {}),
      ...(service === undefined ? {} : { service: { first: this.service(service.first, rule), second: this.service(service.second, rule) } }),
    };
  }

  private service(name: string, rule: AsaNatRule): ServiceTerm { return serviceTerm(this.catalog.services.get(name)?.service, rule.isStatic); }

  private portion(name: string, wanted: (kind: AsaAddress['kind']) => boolean): AddressTerm {
    return () => AddressSet.union(bodiesOf(this.catalog, name).filter((body) => wanted(body.kind)).map(spansOf));
  }

  private inlineTarget(address: string, real: AddressTerm, isStatic: boolean): AddressTerm {
    return () => (isStatic ? AddressSet.sized(address, real().size) : AddressSet.of(address));
  }

  install(rule: AsaNatRule, line?: number): void {
    const policy = this.fw.getNatPolicy();
    policy.remove(rule.id);
    policy.insert({
      id: rule.id, section: rule.section, enabled: !rule.inactive, type: rule.isStatic ? 'static' : 'dynamic-pat',
      fromZone: [rule.from], toZone: [rule.to], originalSource: [rule.real],
      originalDestination: rule.destination === undefined ? undefined : [rule.destination.mapped ?? 'interface'],
      bidirectional: rule.isStatic && !rule.unidirectional, sourceTranslation: this.described(rule),
      destinationTranslation: rule.destination === undefined ? undefined : { kind: 'static-ip', translatedAddress: rule.destination.real },
      twice: this.terms(rule), ...(rule.section === ASA_NAT_SECTIONS.auto ? { precedence: () => this.precedence(rule) } : {}),
    }, line);
  }

  private described(rule: AsaNatRule): SourceTranslation {
    const translatedAddress = [rule.mapped ?? rule.pool?.name].filter((name): name is string => name !== undefined);
    if (translatedAddress.length === 0) return { kind: 'interface-address' };
    return { kind: rule.isStatic ? 'static-ip' : 'dynamic-ip-and-port', translatedAddress };
  }

  private precedence(rule: AsaNatRule): string {
    const real = this.term(rule.real)();
    const padded = (value: number): string => String(value).padStart(10, '0');
    const real6 = this.fw.nat6.setNamed(rule.real);
    const wide = (value: bigint): string => String(value).padStart(39, '0');
    return [rule.isStatic ? 0 : 1, padded(real.size), padded(real.size === 0 ? 0 : real.lowest), wide(real6.size), wide(real6.spans[0]?.from ?? 0n), rule.real].join('|');
  }

  private detailLines6(rule: AsaNatRule): string[] {
    const { nat6 } = this.fw;
    const { destination } = rule;
    return [
      `    Source - Origin: ${nat6.setNamed(rule.real).shown()}, Translated: ${nat6.mappedOf(rule).shown()}`,
      ...(destination === undefined ? [] : [`    Destination - Origin: ${nat6.setNamed(destination.mapped ?? destination.real).shown()}, Translated: ${nat6.setNamed(destination.real).shown()}`]),
      ...this.shownServices(rule),
    ];
  }

  detailLines(rule: AsaNatRule): string[] {
    if (this.fw.nat6.concerns(rule) && rule.real !== ANY_NAME) return this.detailLines6(rule);
    const { destination } = rule;
    const target = this.shownTargets(rule);
    return [
      `    Source - Origin: ${this.shownSet(this.term(rule.real)())}, Translated: ${target}`,
      ...(destination === undefined ? [] : [
        `    Destination - Origin: ${destination.mapped === undefined ? this.shownInterface(rule.from) : this.shownSet(this.term(destination.mapped)())}, Translated: ${this.shownSet(this.term(destination.real)())}`]),
      ...this.shownServices(rule),
    ];
  }

  private shownTargets(rule: AsaNatRule): string {
    const { mapped, pool } = this.pickTargets(rule);
    return [
      ...(mapped === undefined ? [] : [this.shownSet(mapped())]), ...(pool === undefined ? [] : [this.shownSet(pool())]),
      ...(rule.usesInterface ? [this.shownInterface(rule.to)] : []),
    ].join(', ');
  }

  private pickTargets(rule: AsaNatRule): { readonly mapped?: AddressTerm; readonly pool?: AddressTerm } {
    return {
      ...(rule.mapped === undefined ? {} : { mapped: rule.inlineMapped ? this.inlineTarget(rule.mapped, this.term(rule.real), rule.isStatic) : this.term(rule.mapped) }),
      ...(rule.pool === undefined ? {} : { pool: this.term(rule.pool.name) }),
    };
  }

  private shownServices(rule: AsaNatRule): string[] {
    if (rule.portMap !== undefined) {
      const { protocol, real, mapped } = rule.portMap;
      return [`    Service - Protocol: ${protocol} Real: ${asaPortName(real, protocol)} Mapped: ${asaPortName(mapped, protocol)}`];
    }
    if (rule.service === undefined) return [];
    const body = (name: string): string => { const service = this.catalog.services.get(name)?.service; return service === undefined ? '' : renderServiceBody(service); };
    return [`    Service - Origin: ${body(rule.service.first)} , Translated: ${body(rule.service.second)} `];
  }

  private shownInterface(nameif: string): string {
    const port = this.fw.portNamed(nameif);
    const own = port === undefined ? undefined : this.fw.getInterfaceTable().get(port);
    return own?.ip === undefined || own.mask === undefined ? '' : `${own.ip}/${32 - Math.log2(AddressSet.subnet(own.ip, own.mask).size)}`;
  }

  addressesOf(name: string): AddressSet { return this.term(name)(); }

  shownSet(set: AddressSet): string {
    return set.spans.map(({ from, to }) => {
      const size = to - from + 1;
      const bits = Math.log2(size);
      return Number.isInteger(bits) && from % size === 0 ? `${uint32ToIp(from)}/${32 - bits}` : `${uint32ToIp(from)}-${uint32ToIp(to)}`;
    }).join(', ');
  }


}
