import type { ObjectStore } from '../../../model/ObjectStore';
import { addressObjectFor, renderAddress, renderObjectBody, type AsaAddress } from './AsaAddress';
import type { GroupKind } from './AsaAccessEntry';
import { asaIcmpName } from './AsaLiterals';
import { renderPortMatch, renderServiceBody, separateProtocols, type AsaService, type PortMatch } from './AsaService';

export type PortGroupProtocol = 'tcp' | 'udp' | 'tcp-udp';

export type AsaGroupMember =
  | { readonly kind: 'address'; readonly address: AsaAddress }
  | { readonly kind: 'object'; readonly name: string }
  | { readonly kind: 'group'; readonly name: string }
  | { readonly kind: 'service'; readonly service: AsaService }
  | { readonly kind: 'port'; readonly match: PortMatch }
  | { readonly kind: 'protocol'; readonly protocol: string }
  | { readonly kind: 'icmp'; readonly type: number };

export interface AsaNetworkObject {
  readonly name: string;
  body?: AsaAddress;
  description?: string;
}

export interface AsaServiceObject {
  readonly name: string;
  service?: AsaService;
  description?: string;
}

export interface AsaObjectGroup {
  readonly name: string;
  readonly kind: GroupKind;
  readonly ports?: PortGroupProtocol;
  description?: string;
  members: AsaGroupMember[];
}

const PRONG: Readonly<Record<GroupKind, string>> = {
  network: 'network-object', service: 'service-object', protocol: 'protocol-object', 'icmp-type': 'icmp-object',
};

export function renderMember(member: AsaGroupMember, group: AsaObjectGroup): string {
  const word = PRONG[group.kind];
  switch (member.kind) {
    case 'address': return `${word} ${renderAddress(member.address)}`;
    case 'object': return `${word} object ${member.name}`;
    case 'group': return `group-object ${member.name}`;
    case 'service': return `${word} ${renderServiceBody(member.service)}`;
    case 'port': return `port-object ${renderPortMatch(member.match, group.ports ?? 'tcp')}`;
    case 'protocol': return `${word} ${member.protocol}`;
    case 'icmp': return `${word} ${asaIcmpName(member.type)}`;
  }
}

export interface ExpandedAddress {
  readonly address: AsaAddress;
  readonly storeName: string;
}

export class AsaObjectCatalog {
  readonly networks = new Map<string, AsaNetworkObject>();
  readonly services = new Map<string, AsaServiceObject>();
  readonly groups = new Map<string, AsaObjectGroup>();

  constructor(private readonly store: () => ObjectStore) {}

  ensureNetwork(name: string): AsaNetworkObject | undefined {
    if (this.services.has(name) || this.groups.has(name)) return undefined;
    const existing = this.networks.get(name);
    if (existing) return existing;
    const created: AsaNetworkObject = { name };
    this.networks.set(name, created);
    return created;
  }

  defineNetwork(object: AsaNetworkObject, body: AsaAddress): void {
    object.body = body;
    const stored = addressObjectFor(object.name, body);
    if (stored) this.store().upsertAddress(stored);
  }

  ensureService(name: string): AsaServiceObject | undefined {
    if (this.networks.has(name) || this.groups.has(name)) return undefined;
    const existing = this.services.get(name);
    if (existing) return existing;
    const created: AsaServiceObject = { name };
    this.services.set(name, created);
    return created;
  }

  ensureGroup(name: string, kind: GroupKind, ports?: PortGroupProtocol): AsaObjectGroup | undefined {
    if (this.networks.has(name) || this.services.has(name)) return undefined;
    const existing = this.groups.get(name);
    if (existing) return existing.kind === kind && existing.ports === ports ? existing : undefined;
    const created: AsaObjectGroup = { name, kind, ports, members: [] };
    this.groups.set(name, created);
    if (kind === 'network') this.publishGroup(created);
    return created;
  }

  addMember(group: AsaObjectGroup, member: AsaGroupMember): boolean {
    if (member.kind === 'object' && !(group.kind === 'network' ? this.networks : this.services).has(member.name)) return false;
    if (member.kind === 'group') {
      const inner = this.groups.get(member.name);
      if (!inner || inner.kind !== group.kind || this.reaches(inner, group.name)) return false;
    }
    const line = renderMember(member, group);
    if (group.members.some((known) => renderMember(known, group) === line)) return true;
    group.members.push(member);
    if (group.kind === 'network') this.publishGroup(group);
    return true;
  }

  removeMember(group: AsaObjectGroup, member: AsaGroupMember): boolean {
    const line = renderMember(member, group);
    const index = group.members.findIndex((known) => renderMember(known, group) === line);
    if (index < 0) return false;
    group.members.splice(index, 1);
    if (group.kind === 'network') this.publishGroup(group);
    return true;
  }

  remove(name: string): boolean {
    if (this.networks.delete(name)) { this.store().removeAddress(name); return true; }
    if (this.services.delete(name)) return true;
    if (!this.groups.delete(name)) return false;
    this.store().removeAddressGroup(name);
    return true;
  }

  groupKind(name: string): GroupKind | undefined { return this.groups.get(name)?.kind; }

  groupsUsing(name: string): readonly string[] {
    return [...this.groups.values()]
      .filter((group) => group.members.some((member) => (member.kind === 'object' || member.kind === 'group') && member.name === name))
      .map((group) => group.name);
  }

  expandAddress(address: AsaAddress, interfaceAddress: (nameif: string) => string | undefined): readonly ExpandedAddress[] {
    if (address.kind === 'object') {
      const body = this.networks.get(address.name)?.body;
      return body === undefined ? [] : [{ address: body, storeName: address.name }];
    }
    if (address.kind === 'object-group') {
      return (this.groups.get(address.name)?.members ?? []).flatMap((member) => {
        if (member.kind === 'address') return this.expandAddress(member.address, interfaceAddress);
        if (member.kind === 'object') return this.expandAddress({ kind: 'object', name: member.name }, interfaceAddress);
        return member.kind === 'group' ? this.expandAddress({ kind: 'object-group', name: member.name }, interfaceAddress) : [];
      });
    }
    if (address.kind === 'interface') {
      const own = interfaceAddress(address.name);
      return own === undefined ? [] : [{ address, storeName: this.publishInline({ kind: 'host', address: own }) }];
    }
    return [{ address, storeName: this.publishInline(address) }];
  }

  expandServices(kind: 'object' | 'object-group', name: string): readonly AsaService[] {
    if (kind === 'object') {
      const service = this.services.get(name)?.service;
      return service === undefined ? [] : [service];
    }
    return (this.groups.get(name)?.members ?? []).flatMap((member): readonly AsaService[] => {
      if (member.kind === 'service') return separateProtocols(member.service);
      if (member.kind === 'protocol') return [{ protocol: member.protocol }];
      if (member.kind === 'object') return this.expandServices('object', member.name);
      return member.kind === 'group' ? this.expandServices('object-group', member.name) : [];
    });
  }

  expandPorts(name: string): readonly PortMatch[] {
    return (this.groups.get(name)?.members ?? []).flatMap((member) => {
      if (member.kind === 'port') return [member.match];
      return member.kind === 'group' ? this.expandPorts(member.name) : [];
    });
  }

  expandIcmpTypes(name: string): readonly number[] {
    return (this.groups.get(name)?.members ?? []).flatMap((member) => {
      if (member.kind === 'icmp') return [member.type];
      return member.kind === 'group' ? this.expandIcmpTypes(member.name) : [];
    });
  }

  configurationLines(): string[] {
    const lines: string[] = [];
    for (const object of this.networks.values()) {
      lines.push(`object network ${object.name}`);
      if (object.body) lines.push(` ${renderObjectBody(object.body)}`);
      if (object.description) lines.push(` description ${object.description}`);
    }
    for (const object of this.services.values()) {
      lines.push(`object service ${object.name}`);
      if (object.service) lines.push(` service ${renderServiceBody(object.service)}`);
      if (object.description) lines.push(` description ${object.description}`);
    }
    return lines;
  }

  groupLines(): string[] {
    return [...this.groups.values()].flatMap((group) => this.linesOf(group));
  }

  linesOf(group: AsaObjectGroup, hits: (addresses: AsaAddress) => string = () => ''): string[] {
    const whole = group.kind === 'network' ? hits({ kind: 'object-group', name: group.name }) : '';
    return [
      `object-group ${group.kind} ${group.name}${group.ports ? ` ${group.ports}` : ''}${whole}`,
      ...(group.description ? [` description ${group.description}`] : []),
      ...group.members.map((member) => {
        const addresses: AsaAddress | undefined = group.kind !== 'network' ? undefined : member.kind === 'address' ? member.address
          : member.kind === 'object' ? { kind: 'object', name: member.name } : member.kind === 'group' ? { kind: 'object-group', name: member.name } : undefined;
        return ` ${renderMember(member, group)}${addresses === undefined ? '' : hits(addresses)}`;
      }),
    ];
  }

  private publishInline(address: AsaAddress): string {
    if (address.kind === 'any') return 'any';
    const name = renderAddress(address);
    const object = addressObjectFor(name, address, true);
    if (object && this.store().getAddress(name) === undefined) this.store().addAddress(object);
    return name;
  }

  private publishGroup(group: AsaObjectGroup): void {
    const members = this.expandAddress({ kind: 'object-group', name: group.name }, () => undefined).map((entry) => entry.storeName);
    this.store().replaceAddressGroup(group.name, [...new Set(members)]);
    for (const outer of this.groupsUsing(group.name)) this.publishGroup(this.groups.get(outer)!);
  }

  includes(outer: string, inner: string): boolean {
    const group = this.groups.get(outer);
    return group !== undefined && this.reaches(group, inner);
  }

  storedAs(address: AsaAddress): ReadonlySet<string> { return new Set(this.expandAddress(address, () => undefined).map(({ storeName }) => storeName)); }

  private reaches(from: AsaObjectGroup, target: string): boolean {
    if (from.name === target) return true;
    return from.members.some((member) => {
      const inner = member.kind === 'group' ? this.groups.get(member.name) : undefined;
      return inner !== undefined && this.reaches(inner, target);
    });
  }
}
