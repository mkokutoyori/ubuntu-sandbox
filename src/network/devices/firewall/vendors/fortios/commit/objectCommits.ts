import { nat64RuleId } from '../../../nat/FirewallNat64';
import { IPAddress, IP_PROTO_TCP, IPv6Address } from '../../../../../core/types';
import { ipv6FromBigInt, ipv6ToBigInt } from '../../../../../core/Ipv6Arithmetic';
import { addressObjectMatches, literalAddress, vipAddress } from '../../../model/AddressObject';
import { proxyOwnerKey, type Firewall } from '../../../Firewall';
import type {
  CategoryAction, CategoryFilterEntry, FilterTable, UntrustedCertAction, UrlFilterEntry, UtmAction,
} from '../../../inspection/UtmProfiles';
import type {
  FortiCategoryFilterPatch, FortiCentralSnatPatch, FortiFilterTablePatch,
  FortiUrlFilterPatch, FortiVipPatch, FortiVip6Patch, FortiNat46VipPatch, FortiNat64VipPatch, FortiIpPool6Patch, FortiFqdnVipPatch, FortiBalancedVipPatch,
} from '../schema/types';

export function utmAction(declared: string): UtmAction {
  if (declared === 'block') return 'block';
  if (declared === 'monitor' || declared === 'log-only') return 'monitor';
  return 'allow';
}

export function untrustedCertAction(declared: string | undefined): UntrustedCertAction {
  if (declared === 'block') return 'block';
  if (declared === 'ignore') return 'ignore';
  return 'allow';
}

export function urlEntry(entry: FortiUrlFilterPatch): UrlFilterEntry {
  return {
    id: entry.id,
    pattern: entry.pattern,
    type: entry.type === 'wildcard' || entry.type === 'regex' ? entry.type : 'simple',
    action: entry.action === 'exempt' ? 'exempt' : utmAction(entry.action),
  };
}

export function filterTable(table: FortiFilterTablePatch): FilterTable {
  return {
    id: table.id,
    name: table.name,
    entries: table.entries.filter(entry => entry.enabled).map(urlEntry),
    comment: table.comment,
  };
}

function categoryAction(declared: string): CategoryAction {
  return declared === 'block' || declared === 'warning' || declared === 'authenticate' ? declared : 'monitor';
}

export function categoryEntry(entry: FortiCategoryFilterPatch): CategoryFilterEntry {
  return {
    id: entry.id, category: entry.category, action: categoryAction(entry.action),
    logged: entry.logged, warnSec: entry.warnSec, groups: entry.groups,
    prompt: entry.prompt === 'per-domain' ? 'per-domain' : 'per-category',
  };
}

export function vipRuleId(name: string): string {
  return `vip:${name}`;
}

export function centralSnatRuleId(id: string): string {
  return `csnat:${id}`;
}

export function applyFqdnVipToFirewall(
  fw: Firewall, vip: FortiFqdnVipPatch,
): string | void {
  const object = fw.getObjectStore().getAddress(vip.mappedAddressObject);
  if (!object) return `unknown address ${vip.mappedAddressObject}.`;
  if (object.kind !== 'fqdn' || object.fqdn === undefined) {
    return `${vip.mappedAddressObject} is not a fqdn address object.`;
  }

  const fqdn = object.fqdn;
  fw.bindFqdnVip(vip.name, () => {
    const resolved = fw.getDnsClient().resolve(fqdn)[0];
    if (resolved === undefined) return;

    applyVipToFirewall(fw, {
      name: vip.name,
      externalAddress: vip.externalAddress,
      externalEndAddress: vip.externalEndAddress,
      mappedAddress: resolved,
      externalInterfaces: vip.externalInterfaces,
      sourceFilters: vip.sourceFilters,
      arpReply: vip.arpReply,
      portForward: false,
      protocol: 0,
      externalPortFrom: 0,
      externalPortTo: 0,
      mappedPort: 0,
      natSourceVip: false,
      comment: vip.comment,
    });
  });
}

function ipv6Value(text: string): bigint {
  return ipv6ToBigInt(new IPv6Address(text));
}

function ipv6Prefix(text: string): { network: bigint; length: number } {
  const [address, length] = text.split('/');
  return { network: ipv6Value(address), length: Number(length) };
}

export function applyNat64VipToFirewall(fw: Firewall, vip: FortiNat64VipPatch): void {
  const externalFrom = ipv6Value(vip.nat66MappedFrom ?? vip.externalFrom);
  const externalTo = externalFrom + ipv6Value(vip.externalTo) - ipv6Value(vip.externalFrom);
  const ruleId = vip.nat66MappedFrom === undefined ? nat64RuleId(vip.name) : vipRuleId(vip.name);
  fw.applyNat64Vip({
    name: vip.name, externalFrom, externalTo,
    target: vip.mappedFrom === undefined ? { kind: 'embedded' } : { kind: 'mapped', from: new IPAddress(vip.mappedFrom) },
    portForward: vip.portForward,
    sources: vip.sources.map(ipv6Prefix),
  }, { ruleId, addRoute: vip.addRoute });
  if (vip.nat66MappedFrom !== undefined) return;
  fw.getObjectStore().upsertAddress(vipAddress(vip.name, vip.externalFrom, ruleId,
    vip.externalTo === vip.externalFrom ? undefined : vip.externalTo, { family: 'ipv6' }));
}

export function applyVip6ToFirewall(fw: Firewall, vip: FortiVip6Patch): void {
  fw.getNat66().setMapping({
    id: vip.name,
    externalFrom: ipv6Value(vip.externalFrom),
    externalTo: ipv6Value(vip.externalTo),
    mappedFrom: ipv6Value(vip.mappedFrom),
    portForward: vip.portForward,
    sources: vip.sources.map(ipv6Prefix),
  });
  const mappedTo = ipv6FromBigInt(ipv6Value(vip.mappedFrom) + ipv6Value(vip.externalTo) - ipv6Value(vip.externalFrom)).toString();
  fw.getObjectStore().upsertAddress(
    vipAddress(vip.name, vip.mappedFrom, vipRuleId(vip.name), mappedTo === vip.mappedFrom ? undefined : mappedTo, { family: 'ipv6' }));
}

export function applyIpPool6ToFirewall(fw: Firewall, pool: FortiIpPool6Patch): void {
  fw.removeNat46Pool(pool.name);
  fw.getNat66().removePool(pool.name);
  if (pool.type === 'overload') {
    const range = { name: pool.name, from: ipv6Value(pool.startIP), to: ipv6Value(pool.endIP) };
    if (pool.nat46) { fw.applyNat46Pool(range, { addRoute: pool.addNat46Route }); return; }
    fw.getNat66().setPool(pool.name, { kind: 'overload', from: pool.startIP, to: pool.endIP });
    return;
  }
  const internal = pool.internalPrefix.split('/');
  const external = pool.externalPrefix.split('/');
  fw.getNat66().setPool(pool.name, {
    kind: 'nptv6',
    internal: { address: new IPv6Address(internal[0]), length: Number(internal[1]) },
    external: { address: new IPv6Address(external[0]), length: Number(external[1]) },
  });
}

export function applyNat46VipToFirewall(fw: Firewall, vip: FortiNat46VipPatch): void {
  const from = new IPAddress(vip.externalFrom).toUint32();
  const to = new IPAddress(vip.externalTo).toUint32();
  const ruleId = vipRuleId(vip.name);
  const filters = vip.sourceFilters.map(literalAddress).filter(filter => filter !== undefined);
  fw.applyNat46Vip({
    name: vip.name, externalFrom: BigInt(from), externalTo: BigInt(to), mappedFrom: ipv6Value(vip.mappedFrom),
    interfaces: vip.externalInterfaces, followsNat44: vip.followsNat44, portForward: vip.portForward,
    admitsSource: (address) => filters.length === 0 || filters.some(filter => addressObjectMatches(filter, address, {})),
  }, { ruleId, addRoute: vip.addRoute });
  if (vip.followsNat44) return;
  fw.getObjectStore().upsertAddress(
    vipAddress(vip.name, vip.externalFrom, ruleId, vip.externalTo === vip.externalFrom ? undefined : vip.externalTo));
  publishVipProxyArp(fw, vip.name, vip.arpReply, { from: vip.externalFrom, to: vip.externalTo }, vip.externalInterfaces);
}

function publishVipProxyArp(
  fw: Firewall, name: string, replies: boolean, range: { from: string; to?: string }, interfaces: readonly string[],
): void {
  const owner = proxyOwnerKey('vip', name);
  if (!replies) { fw.clearProxyArpEntries(owner); return; }
  fw.setProxyArpEntries(owner, interfaces.length === 0 ? [range] : interfaces.map(iface => ({ ...range, iface })));
}

export function applyVipToFirewall(fw: Firewall, vip: FortiVipPatch): void {
  const interfaces = vip.externalInterfaces.filter(name => name !== 'any');
  fw.removeNat46Vip(vip.name);
  fw.setSslOffload(vipRuleId(vip.name), vip.name, undefined);

  fw.getNatPolicy().upsert({
    id: vipRuleId(vip.name),
    type: 'static',
    name: vip.name,
    fromZone: interfaces.length > 0 ? [...interfaces] : ['any'],
    originalSource: vip.sourceFilters.length > 0 ? [...vip.sourceFilters] : ['any'],
    originalDestination: [vip.externalAddress],
    originalPort: vip.portForward
      ? {
        protocol: vip.protocol,
        from: vip.externalPortFrom,
        to: vip.externalPortTo === 0 ? vip.externalPortFrom : vip.externalPortTo,
      }
      : undefined,
    destinationTranslation: {
      kind: 'static-ip',
      translatedAddress: vip.mappedAddress,
      translatedEndAddress: vip.mappedEndAddress,
      translatedPort: vip.portForward && vip.mappedPort > 0 ? vip.mappedPort : undefined,
    },
    comment: vip.comment,
  });

  fw.getObjectStore().upsertAddress(
    vipAddress(vip.name, vip.mappedAddress, vipRuleId(vip.name), vip.mappedEndAddress));

  publishVipProxyArp(fw, vip.name, vip.arpReply, { from: vip.externalAddress, to: vip.externalEndAddress }, interfaces);
}

export function applyBalancedVipToFirewall(
  fw: Firewall, vip: FortiBalancedVipPatch,
): string | void {
  const interfaces = vip.externalInterfaces.filter(name => name !== 'any');
  fw.applyRealServerPool(vip.name, vip.method, vip.servers, vip.monitors);
  fw.setSslOffload(vipRuleId(vip.name), vip.name, vip.protocol === IP_PROTO_TCP && vip.externalPort > 0
    ? vip.sslOffload && { ...vip.sslOffload, port: vip.externalPort, ...(vip.clientCertificate === undefined ? {} : { clientCertificate: vip.clientCertificate }) }
    : undefined);

  fw.getNatPolicy().upsert({
    id: vipRuleId(vip.name),
    type: 'static',
    name: vip.name,
    fromZone: interfaces.length > 0 ? [...interfaces] : ['any'],
    originalSource: vip.sourceFilters.length > 0 ? [...vip.sourceFilters] : ['any'],
    originalDestination: [vip.externalAddress],
    originalPort: vip.externalPort > 0
      ? { protocol: vip.protocol, from: vip.externalPort, to: vip.externalPort }
      : undefined,
    destinationTranslation: {
      kind: 'load-balance',
      translatedAddress: vip.servers[0]?.address ?? vip.externalAddress,
      pool: vip.name,
    },
    comment: vip.comment,
  });

  fw.getObjectStore().upsertAddress(
    vipAddress(vip.name, vip.externalAddress, vipRuleId(vip.name), vip.externalEndAddress));

  publishVipProxyArp(fw, vip.name, vip.arpReply, { from: vip.externalAddress, to: vip.externalEndAddress }, interfaces);
}

export function applyCentralSnatToFirewall(fw: Firewall, entry: FortiCentralSnatPatch): void {
  fw.getNatPolicy().upsert({
    id: centralSnatRuleId(entry.id),
    type: entry.translate ? 'dynamic-pat' : 'no-nat',
    enabled: entry.enabled,
    fromZone: listOrAny(entry.sourceInterfaces),
    toZone: listOrAny(entry.destinationInterfaces),
    originalSource: listOrAny(entry.originalAddresses),
    originalDestination: listOrAny(entry.destinationAddresses),
    sourcePort: entry.sourcePortFrom > 0
      ? {
        protocol: entry.protocol,
        from: entry.sourcePortFrom,
        to: entry.sourcePortTo === 0 ? entry.sourcePortFrom : entry.sourcePortTo,
      }
      : undefined,
    noTranslation: !entry.translate,
    sourceTranslation: entry.translate
      ? {
        kind: 'dynamic-ip-and-port',
        pool: entry.pool,
        fallbackToInterface: entry.pool === undefined,
        translatedPortFrom: entry.translatedPortFrom,
        translatedPortTo: entry.translatedPortTo,
      }
      : undefined,
    comment: entry.comment,
  }, entry.position);
}

function listOrAny(values: readonly string[]): string[] {
  const cleaned = values.filter(value => value !== 'any' && value !== 'all');
  return cleaned.length > 0 ? cleaned : ['any'];
}
