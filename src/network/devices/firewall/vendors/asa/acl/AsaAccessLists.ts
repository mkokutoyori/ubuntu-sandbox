import { escapesImplicitDeny, etherTypeMatches, passesUnfiltered } from './AsaEtherType';
import { md5 } from '@/crypto/hash';
import type { SecurityRule } from '../../../model/SecurityRule';
import { portRangesOf, renderIcmp, renderPortMatch, serviceEntryOf, type AsaService, type PortMatch } from './AsaService';
import { renderAddress, type AsaAddress } from './AsaAddress';
import { digestedEntry, renderEntry, renderOptions, type AsaAclEntry, type AsaExtendedEntry } from './AsaAccessEntry';
import type { AsaObjectCatalog, ExpandedAddress } from './AsaObjectCatalog';

export type AccessDirection = 'in' | 'out' | 'control-plane';

export interface AccessBinding {
  readonly acl: string;
  readonly direction: AccessDirection;
  readonly nameif?: string;
  readonly perUserOverride?: boolean;
}

export interface AccessElement {
  readonly service: AsaService;
  readonly source: ExpandedAddress;
  readonly destination: ExpandedAddress;
}

export interface StoredEntry {
  readonly id: number;
  readonly entry: AsaAclEntry;
}

export interface AsaAccessList {
  name: string;
  readonly entries: StoredEntry[];
  readonly retainedHits: Map<string, number>;
}

export interface ElementView {
  readonly text: string;
  readonly hits: number;
}

const HASH_ENCODER = new TextEncoder();

export function aclHash(text: string): string {
  const digest = md5(HASH_ENCODER.encode(text));
  const view = new DataView(digest.buffer, digest.byteOffset, digest.byteLength);
  const folded = [0, 4, 8, 12].reduce((sum, at) => sum ^ view.getUint32(at, true), 0) >>> 0;
  return hex(folded);
}

function hex(value: number): string { return `0x${value.toString(16).padStart(8, '0')}`; }

export interface HitReader {
  hits(key: string): number;
  lastHitAt(key: string): number | undefined;
}

function combined(entry: AsaExtendedEntry, catalog: AsaObjectCatalog): readonly AsaService[] {
  const selector = entry.service;
  const protocols = selector.kind === 'protocol' ? [selector.protocol]
    : entry.sourcePort === undefined && entry.destinationPort === undefined ? undefined
      : catalog.expandServices(selector.kind, selector.name).map((service) => service.protocol);
  if (protocols === undefined && selector.kind !== 'protocol') return catalog.expandServices(selector.kind, selector.name);
  if (entry.icmpGroup !== undefined && selector.kind === 'protocol') {
    const { protocol } = selector;
    return catalog.expandIcmpTypes(entry.icmpGroup).map((icmpType) => ({ protocol, icmpType }));
  }
  const ports = (choice: AsaExtendedEntry['sourcePort']): readonly (PortMatch | undefined)[] => {
    if (choice === undefined) return [undefined];
    return 'group' in choice ? catalog.expandPorts(choice.group) : [choice];
  };
  return (protocols ?? []).flatMap((protocol) => ports(entry.sourcePort).flatMap((source) => ports(entry.destinationPort)
    .map((destination) => ({ protocol, source, destination, icmpType: entry.icmpType, icmpCode: entry.icmpCode }))));
}

function namesObjects(entry: AsaExtendedEntry): boolean {
  const byName = (address: AsaAddress): boolean => address.kind === 'object' || address.kind === 'object-group';
  return entry.service.kind !== 'protocol' || byName(entry.source) || byName(entry.destination)
    || entry.icmpGroup !== undefined
    || [entry.sourcePort, entry.destinationPort].some((port) => port !== undefined && 'group' in port);
}

export function elementText(element: AccessElement, entry: AsaExtendedEntry): string {
  const { service } = element;
  const port = (match: PortMatch | undefined): string => (match ? ` ${renderPortMatch(match, service.protocol)}` : '');
  return `extended ${entry.action} ${service.protocol} ${renderAddress(element.source.address)}${port(service.source)}`
    + ` ${renderAddress(element.destination.address)}${port(service.destination)}${renderIcmp(service)}${renderOptions(entry, 'counters')}`;
}

function digestedElement(element: AccessElement, entry: AsaExtendedEntry): string {
  const { service } = element;
  const named = (written: AsaAddress, expanded: ExpandedAddress): AsaAddress => (written.kind === 'object' ? written : expanded.address);
  return digestedEntry({
    ...entry,
    service: entry.service.kind === 'object' ? entry.service : { kind: 'protocol', protocol: service.protocol },
    source: named(entry.source, element.source), destination: named(entry.destination, element.destination),
    ...(entry.service.kind === 'object' ? {} : {
      sourcePort: service.source, destinationPort: service.destination, icmpType: service.icmpType, icmpCode: service.icmpCode, icmpGroup: undefined,
    }),
  });
}

export function renderBinding(binding: AccessBinding): string {
  if (binding.nameif === undefined) return `access-group ${binding.acl} global`;
  const direction = binding.direction === 'out' ? 'out' : 'in';
  const suffix = binding.direction === 'control-plane' ? ' control-plane' : binding.perUserOverride ? ' per-user-override' : '';
  return `access-group ${binding.acl} ${direction} interface ${binding.nameif}${suffix}`;
}

export class AsaAccessLists {
  private readonly lists = new Map<string, AsaAccessList>();
  readonly bindings: AccessBinding[] = [];
  private counter = 0;

  constructor(
    private readonly catalog: AsaObjectCatalog,
    private readonly interfaceAddress: (nameif: string) => string | undefined,
  ) {}

  names(): readonly string[] { return [...this.lists.keys()]; }

  get(name: string): AsaAccessList | undefined { return this.lists.get(name); }

  isUsable(name: string): boolean {
    return this.lists.get(name)?.entries.some(({ entry }) => entry.kind !== 'remark' && entry.kind !== 'webtype' && entry.kind !== 'ethertype') ?? false;
  }

  filtersWeb(name: string): boolean { return this.lists.get(name)?.entries.some(({ entry }) => entry.kind === 'webtype') ?? false; }

  filtersFrames(name: string): boolean { return this.lists.get(name)?.entries.some(({ entry }) => entry.kind === 'ethertype') ?? false; }

  packetBindings(): readonly AccessBinding[] { return this.bindings.filter(({ acl }) => !this.filtersFrames(acl)); }

  admitsFrame(nameif: string, direction: 'in' | 'out', etherType: number): boolean {
    const bound = this.bindings.find((binding) => binding.nameif === nameif && binding.direction === direction && this.filtersFrames(binding.acl));
    const list = bound === undefined ? undefined : this.lists.get(bound.acl);
    for (const { id, entry } of list?.entries ?? []) {
      if (entry.kind !== 'ethertype' || !etherTypeMatches(entry.match, etherType)) continue;
      list!.retainedHits.set(String(id), (list!.retainedHits.get(String(id)) ?? 0) + 1);
      return entry.action === 'permit';
    }
    return list === undefined ? direction === 'out' || passesUnfiltered(etherType) : escapesImplicitDeny(etherType);
  }

  add(name: string, entry: AsaAclEntry, line?: number): boolean {
    const list = this.lists.get(name) ?? { name, entries: [], retainedHits: new Map<string, number>() };
    const kind = list.entries.find((stored) => stored.entry.kind !== 'remark')?.entry.kind;
    if (kind !== undefined && entry.kind !== 'remark' && kind !== entry.kind) return false;
    this.lists.set(name, list);

    const text = renderEntry(entry);
    const activity = (stored: StoredEntry): string => renderEntry(withoutActivity(stored.entry));
    const twin = entry.kind === 'remark' ? -1 : list.entries.findIndex((stored) => activity(stored) === renderEntry(withoutActivity(entry)));
    if (twin >= 0) {
      if (renderEntry(list.entries[twin].entry) !== text) list.entries[twin] = { id: list.entries[twin].id, entry };
      return true;
    }
    const at = line === undefined ? list.entries.length : Math.max(0, Math.min(line - 1, list.entries.length));
    list.entries.splice(at, 0, { id: ++this.counter, entry });
    return true;
  }

  remove(name: string, entry: AsaAclEntry): boolean {
    const list = this.lists.get(name);
    if (!list) return false;
    const text = renderEntry(entry);
    const index = list.entries.findIndex((stored) => renderEntry(stored.entry) === text);
    if (index < 0) return false;
    list.entries.splice(index, 1);
    if (list.entries.length === 0) this.drop(name);
    return true;
  }

  drop(name: string): boolean {
    for (let at = this.bindings.length - 1; at >= 0; at--) if (this.bindings[at].acl === name) this.bindings.splice(at, 1);
    return this.lists.delete(name);
  }

  rename(from: string, to: string): boolean {
    const list = this.lists.get(from);
    if (!list) return false;
    if (from === to) return true;
    if (this.lists.has(to)) return false;
    const ordered = [...this.lists.values()];
    list.name = to;
    this.lists.clear();
    for (const known of ordered) this.lists.set(known.name, known);
    this.bindings.forEach((binding, at) => { if (binding.acl === from) this.bindings[at] = { ...binding, acl: to }; });
    return true;
  }

  bind(binding: AccessBinding): void {
    this.unbind(binding);
    this.bindings.push(binding);
  }

  unbind(binding: Pick<AccessBinding, 'direction' | 'nameif' | 'acl'>): boolean {
    const onFrames = this.filtersFrames(binding.acl);
    const at = this.bindings.findIndex((known) => known.direction === binding.direction && known.nameif === binding.nameif && this.filtersFrames(known.acl) === onFrames);
    if (at < 0) return false;
    this.bindings.splice(at, 1);
    return true;
  }

  elementsOf(entry: AsaExtendedEntry): readonly AccessElement[] {
    const sources = this.catalog.expandAddress(entry.source, this.interfaceAddress);
    const destinations = this.catalog.expandAddress(entry.destination, this.interfaceAddress);
    return combined(entry, this.catalog).flatMap((service) => sources
      .flatMap((source) => destinations.map((destination) => ({ service, source, destination }))));
  }

  serviceEntryOf(element: AccessElement) { return serviceEntryOf(element.service); }

  hitKey(stored: StoredEntry, element: AccessElement): string {
    const { service } = element;
    return `${stored.id}|${element.source.storeName}|${element.destination.storeName}|${JSON.stringify([service.protocol, portRangesOf(service.source), portRangesOf(service.destination), service.icmpType, service.icmpCode])}`;
  }

  configurationLines(): string[] {
    return [...this.lists.values()].flatMap((list) => list.entries.map(({ entry }) => `access-list ${list.name} ${renderEntry(entry)}`));
  }

  bindingLines(): string[] { return this.bindings.map(renderBinding); }

  elementCount(name?: string): number {
    return [...this.lists.values()].filter((list) => name === undefined || list.name === name)
      .flatMap((list) => list.entries)
      .reduce((sum, { entry }) => sum + (entry.kind === 'extended' ? this.elementsOf(entry).length : entry.kind === 'remark' ? 0 : 1), 0);
  }

  showBrief(name: string, reader: HitReader): string {
    const list = this.lists.get(name)!;
    const bare = (hash: string): string => hash.slice(2);
    const rows = list.entries.flatMap((stored) => {
      const { entry } = stored;
      if (entry.kind !== 'extended') return [];
      const elements = this.elementsOf(entry);
      const parent = namesObjects(entry) ? bare(aclHash(`${name} ${digestedEntry(entry)}`)) : '00000000';
      return elements.flatMap((element) => {
        const key = this.hitKey(stored, element);
        const hits = (list.retainedHits.get(key) ?? 0) + reader.hits(key);
        const at = Math.floor((reader.lastHitAt(key) ?? 0) / 1000);
        return hits === 0 ? [] : [`${bare(aclHash(`${name} ${digestedElement(element, entry)}`))} ${parent} ${bare(hex(hits))} ${bare(hex(at))}`];
      });
    });
    return [this.heading(list), ...rows].join('\n');
  }

  private heading(list: AsaAccessList): string {
    if (this.filtersFrames(list.name)) return `access-list ${list.name}; ${this.elementCount(list.name)} elements`;
    return `access-list ${list.name}; ${this.elementCount(list.name)} elements; name hash: ${aclHash(list.name)}`;
  }

  show(only: string | undefined, liveHits: (key: string) => number, resolved: (fqdn: string) => readonly string[]): string {
    return [...this.lists.values()].filter((list) => only === undefined || list.name === only)
      .map((list) => this.showOne(list, liveHits, resolved)).join('\n');
  }

  clearCounters(name: string): boolean {
    const list = this.lists.get(name);
    list?.retainedHits.clear();
    return list !== undefined;
  }

  groupHits(group: string, liveHits: (key: string) => number): ReadonlyMap<string, number> {
    const counted = new Map<string, number>();
    for (const list of this.lists.values()) {
      for (const stored of list.entries) {
        const { entry } = stored;
        if (entry.kind !== 'extended') continue;
        const sides = (['source', 'destination'] as const).filter((side) => { const written = entry[side]; return written.kind === 'object-group' && this.catalog.includes(written.name, group); });
        if (sides.length === 0) continue;
        for (const element of this.elementsOf(entry)) {
          const key = this.hitKey(stored, element);
          const hits = (list.retainedHits.get(key) ?? 0) + liveHits(key);
          for (const side of sides) counted.set(element[side].storeName, (counted.get(element[side].storeName) ?? 0) + hits);
        }
      }
    }
    return counted;
  }

  private showOne(list: AsaAccessList, liveHits: (key: string) => number, resolved: (fqdn: string) => readonly string[]): string {
    const body: string[] = [];
    list.entries.forEach((stored, index) => {
      const prefix = `access-list ${list.name} line ${index + 1} `;
      const { entry } = stored;
      if (entry.kind === 'remark') { body.push(`${prefix}${renderEntry(entry)}`); return; }
      if (entry.kind === 'ethertype') {
        body.push(`access-list ${list.name} ${renderEntry(entry)}${entry.match.kind === 'dsap' ? '' : ' '}(hitcount=${list.retainedHits.get(String(stored.id)) ?? 0})`);
        return;
      }
      if (entry.kind === 'webtype') { body.push(`${prefix}${renderEntry(entry)} (hitcnt=${list.retainedHits.get(String(stored.id)) ?? 0})${entry.inactive ? ' (inactive)' : ''} ${aclHash(`${list.name} ${digestedEntry(entry)}`)}`); return; }
      if (entry.kind === 'standard') {
        body.push(`${prefix}${renderEntry(entry)} (hitcnt=0) ${aclHash(`${list.name} ${digestedEntry(entry)}`)}`);
        return;
      }
      const elements = this.elementsOf(entry).map((element) => {
        const key = this.hitKey(stored, element);
        return { hash: aclHash(`${list.name} ${digestedElement(element, entry)}`), text: elementText(element, entry), hits: (list.retainedHits.get(key) ?? 0) + liveHits(key) };
      });
      const total = elements.reduce((sum, element) => sum + element.hits, 0);
      const summary = renderEntry(entry, 'counters');
      const off = entry.inactive ? ' (inactive)' : '';
      body.push(`${prefix}${summary} (hitcnt=${total})${off} ${aclHash(`${list.name} ${digestedEntry(entry)}`)}`);
      if (!namesObjects(entry)) return;
      for (const { text, hits, hash } of elements) {
        const { line, unresolved } = this.withResolvedNames(text, resolved);
        body.push(unresolved ? `  ${prefix}${line} (inactive) ${hash}` : `  ${prefix}${line} (hitcnt=${hits})${off} ${hash}`);
      }
    });
    return [this.heading(list), ...body].join('\n');
  }

  private withResolvedNames(text: string, resolved: (fqdn: string) => readonly string[]): { line: string; unresolved: boolean } {
    let unresolved = false;
    const line = text.replace(/fqdn (?:v[46] )?(\S+)/g, (_, name: string) => {
      const [address] = resolved(name);
      if (address !== undefined) return `host ${address} (${name})`;
      unresolved = true;
      return `fqdn ${name} (unresolved)`;
    });
    return { line, unresolved };
  }
}

function withoutActivity(entry: AsaAclEntry): AsaAclEntry {
  return entry.kind === 'extended' || entry.kind === 'webtype' ? { ...entry, inactive: false, log: undefined, timeRange: undefined } : entry;
}

export function harvestHits(list: AsaAccessList, key: string, rule: SecurityRule): void {
  if (rule.hitCount > 0) list.retainedHits.set(key, (list.retainedHits.get(key) ?? 0) + rule.hitCount);
}
