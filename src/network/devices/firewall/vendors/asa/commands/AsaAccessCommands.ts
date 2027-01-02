import { parseWebtypeEntry } from '../acl/AsaWebtypeEntry';
import { parseEtherTypeEntry } from '../acl/AsaEtherType';
import type { AsaAccessHost, AsaGroupFamily, AsaObjectKind } from '@/cli/vendors/asa/asaAccessFamily';
import type { AsaFirewall } from '../AsaFirewall';
import { parseAclAddress, parseHost, parseNetwork, parseRange, type AsaAddress } from '../acl/AsaAddress';
import { parseExtendedEntry, parseRemark, parseStandardEntry, type AsaAclEntry } from '../acl/AsaAccessEntry';
import { entryNames, type AsaAccessPolicy } from '../acl/AsaAccessPolicy';
import type { AccessDirection } from '../acl/AsaAccessLists';
import type { AsaGroupMember, AsaNetworkObject, AsaObjectGroup, AsaServiceObject, PortGroupProtocol } from '../acl/AsaObjectCatalog';
import { asaIcmpType, asaProtocol } from '../acl/AsaLiterals';
import { parsePortMatch, parseServiceBody } from '../acl/AsaService';
import { WordCursor } from '../acl/WordCursor';
import {
  ASA_INVALID_INPUT, asaAccessListMissing, asaGroupInUse, asaGroupMissing, asaMemberMissing, asaObjectInUse, asaObjectMissing, ASA_ACCESS_LIST_ABSENT,
} from '../AsaMessages';

export interface AsaModeControl {
  enter(mode: string): void;
}

const GROUP_MODE: Readonly<Record<AsaGroupFamily, string>> = {
  network: 'config-group', service: 'config-service-group', protocol: 'config-protocol-group', 'icmp-type': 'config-icmp-group',
};

const DENY_FLOW_CEILING = { 'alert-interval': 3600, 'deny-flow-max': 4096 } as const;

const NAME_LIMIT = 241;
const DESCRIPTION_LIMIT = 200;

export class AsaAccessCommands implements AsaAccessHost {
  private network?: AsaNetworkObject;
  private service?: AsaServiceObject;
  private group?: AsaObjectGroup;

  constructor(private readonly fw: AsaFirewall, private readonly modes: AsaModeControl) {}

  private get policy(): AsaAccessPolicy { return this.fw.accessPolicy(); }

  private readonly named = (word: string): string => this.fw.runningState().addressNamed(word);

  accessList(name: string, text: string, present: boolean): string {
    if (name === 'alert-interval' || name === 'deny-flow-max') return this.denyFlowSetting(name, WordCursor.of(text), present);
    if (name.length > NAME_LIMIT) return ASA_INVALID_INPUT;
    const words = WordCursor.of(text);
    if (words.accept('rename')) {
      const renamed = present && this.policy.lists.rename(name, words.take());
      this.policy.refresh();
      return renamed ? '' : ASA_INVALID_INPUT;
    }
    const line = words.accept('line')
      ? words.require((word) => (/^[1-9]\d{0,9}$/.test(word) ? Number(word) : undefined)) : undefined;
    if (words.accept('ethertype')) return this.etherType(name, words, line, present);
    const entry = this.parseEntry(words);
    if (!present) {
      if (!this.policy.lists.remove(name, entry)) return ASA_ACCESS_LIST_ABSENT;
      this.policy.refresh();
      return '';
    }
    const missing = entryNames(entry).find((wanted) => !this.knows(wanted));
    if (missing !== undefined) return asaObjectMissing(missing);
    if (!this.policy.lists.add(name, entry, line)) return ASA_INVALID_INPUT;
    this.policy.refreshIfBound(name);
    return '';
  }

  private etherType(name: string, words: WordCursor, line: number | undefined, present: boolean): string {
    const { entries, savedAs } = parseEtherTypeEntry(words);
    words.finish();
    const { lists } = this.policy;
    if (!present) return entries.map((entry) => lists.remove(name, entry)).some(Boolean) ? '' : ASA_ACCESS_LIST_ABSENT;
    return entries.every((entry, at) => lists.add(name, entry, line === undefined ? undefined : line + at)) ? savedAs.join('\n') : ASA_INVALID_INPUT;
  }

  private parseEntry(words: WordCursor): AsaAclEntry {
    if (words.accept('remark')) return parseRemark(words);
    if (words.accept('standard')) return parseStandardEntry(words, this.named);
    if (words.accept('webtype')) return parseWebtypeEntry(words, this.named);
    words.accept('extended');
    return parseExtendedEntry(words, this.named, (group) => this.policy.catalog.groupKind(group));
  }

  private knows(name: string): boolean {
    const { networks, services, groups } = this.policy.catalog;
    return networks.has(name) || services.has(name) || groups.has(name);
  }

  private denyFlowSetting(setting: keyof typeof DENY_FLOW_CEILING, words: WordCursor, present: boolean): string {
    const ceiling = DENY_FLOW_CEILING[setting];
    const value = present
      ? words.require((word) => (/^\d+$/.test(word) && Number(word) >= 1 && Number(word) <= ceiling ? Number(word) : undefined)) : undefined;
    this.fw.runningState().denyFlow[setting] = value;
    return '';
  }

  accessGroup(acl: string, text: string, present: boolean): string {
    const words = WordCursor.of(text);
    let direction: AccessDirection = 'in';
    let nameif: string | undefined;
    let perUserOverride = false;
    if (!words.accept('global')) {
      direction = words.require((word) => (word === 'in' || word === 'out' ? word : undefined));
      words.expect('interface');
      nameif = words.require((word) => (this.fw.portNamed(word) === undefined ? undefined : word));
      if (direction === 'in' && words.accept('control-plane')) direction = 'control-plane';
      else if (direction === 'in') perUserOverride = words.accept('per-user-override');
    }
    words.finish();
    const { lists } = this.policy;
    if (present && lists.filtersFrames(acl) && !(nameif !== undefined && direction !== 'control-plane' && !perUserOverride && this.fw.bridgesNamed(nameif))) return ASA_INVALID_INPUT;
    if (present && !lists.isUsable(acl) && !lists.filtersFrames(acl)) return asaAccessListMissing(acl);
    if (present) lists.bind({ acl, direction, nameif, perUserOverride });
    else if (!lists.unbind({ acl, direction, nameif })) return ASA_INVALID_INPUT;
    this.policy.refresh();
    return '';
  }

  openObject(kind: AsaObjectKind, name: string): string {
    this.forgetSelection();
    if (kind === 'network') {
      this.network = this.policy.catalog.ensureNetwork(name);
      if (!this.network) return ASA_INVALID_INPUT;
      this.modes.enter('config-object');
      return '';
    }
    this.service = this.policy.catalog.ensureService(name);
    if (!this.service) return ASA_INVALID_INPUT;
    this.modes.enter('config-service-object');
    return '';
  }

  removeObject(kind: AsaObjectKind, name: string): string {
    const known = kind === 'network' ? this.policy.catalog.networks : this.policy.catalog.services;
    if (!known.has(name)) return asaObjectMissing(name);
    if (this.isNamed(name)) return asaObjectInUse(name);
    this.policy.catalog.remove(name);
    return '';
  }

  private isNamed(object: string): boolean {
    return this.policy.referentsOf(object).length > 0 || this.fw.natNames(object) || this.fw.snmpSettings().namesObject(object);
  }

  selectedNetworkObject(): string | undefined { return this.network?.name; }

  objectBody(keyword: 'host' | 'subnet' | 'range' | 'fqdn' | 'service', text: string, present: boolean): string {
    const words = WordCursor.of(text);
    if (keyword === 'service') {
      if (!this.service) return ASA_INVALID_INPUT;
      const service = parseServiceBody(words, false);
      words.finish();
      this.service.service = present ? service : undefined;
      this.policy.refresh();
      return '';
    }
    if (!this.network) return ASA_INVALID_INPUT;
    const body = this.networkBody(keyword, words);
    words.finish();
    if (!present) return '';
    this.policy.catalog.defineNetwork(this.network, body);
    this.policy.refresh();
    return '';
  }

  private networkBody(keyword: 'host' | 'subnet' | 'range' | 'fqdn', words: WordCursor): AsaAddress {
    if (keyword === 'host') return parseHost(words, this.named);
    if (keyword === 'subnet') return parseNetwork(words, this.named);
    if (keyword === 'range') return parseRange(words);
    const family = words.accept('v4') ? 'v4' : words.accept('v6') ? 'v6' : undefined;
    return { kind: 'fqdn', name: words.take(), family };
  }

  openGroup(kind: AsaGroupFamily, name: string, ports: string | undefined): string {
    this.forgetSelection();
    this.group = this.policy.catalog.ensureGroup(name, kind, ports as PortGroupProtocol | undefined);
    if (!this.group) return ASA_INVALID_INPUT;
    this.modes.enter(GROUP_MODE[kind]);
    return '';
  }

  removeGroup(kind: AsaGroupFamily, name: string): string {
    if (this.policy.catalog.groupKind(name) !== kind) return asaGroupMissing(name);
    if (this.isNamed(name)) return asaGroupInUse(name);
    this.policy.catalog.remove(name);
    return '';
  }

  groupMember(keyword: string, text: string, present: boolean): string {
    if (!this.group) return ASA_INVALID_INPUT;
    const words = WordCursor.of(text);
    const member = this.parseMember(this.group, keyword, words);
    if (member === undefined) return ASA_INVALID_INPUT;
    words.finish();
    if (present) {
      if (member.kind === 'group' && !this.policy.catalog.groups.has(member.name)) return asaGroupMissing(member.name);
      if (member.kind === 'object' && !this.knows(member.name)) return asaObjectMissing(member.name);
      if (!this.policy.catalog.addMember(this.group, member)) return ASA_INVALID_INPUT;
    } else if (!this.policy.catalog.removeMember(this.group, member)) return asaMemberMissing(this.group.name);
    this.policy.refresh();
    return '';
  }

  private parseMember(group: AsaObjectGroup, keyword: string, words: WordCursor): AsaGroupMember | undefined {
    if (keyword === 'group-object') return { kind: 'group', name: words.take() };
    if (keyword === 'protocol-object') return { kind: 'protocol', protocol: words.require(asaProtocol) };
    if (keyword === 'icmp-object') return { kind: 'icmp', type: words.require(asaIcmpType) };
    if (keyword === 'port-object') {
      if (group.ports === undefined) return undefined;
      const match = words.demand(() => parsePortMatch(words, group.ports!));
      return match.operator === 'eq' || match.operator === 'range' ? { kind: 'port', match } : undefined;
    }
    if (keyword === 'service-object') {
      if (group.ports !== undefined) return undefined;
      return words.accept('object') ? { kind: 'object', name: words.take() } : { kind: 'service', service: parseServiceBody(words, true) };
    }
    if (words.accept('object')) return { kind: 'object', name: words.take() };
    const address = words.demand(() => parseAclAddress(words, this.named));
    return ['host', 'subnet', 'prefix'].includes(address.kind) ? { kind: 'address', address } : undefined;
  }

  describeObject(text: string | undefined): string {
    const target = this.network ?? this.service ?? this.group;
    if (!target) return ASA_INVALID_INPUT;
    target.description = text?.slice(0, DESCRIPTION_LIMIT);
    return '';
  }

  showAccessList(name: string | undefined, brief: boolean): string {
    if (name === 'element-count') return this.elementCount();
    if (name !== undefined && this.policy.lists.get(name) === undefined) return asaAccessListMissing(name);
    if (brief && name !== undefined) {
      const { compiler } = this.policy;
      return this.policy.lists.showBrief(name, { hits: (key) => compiler.liveHits(key), lastHitAt: (key) => compiler.lastHitAt(key) });
    }
    const { denyFlow } = this.fw.runningState();
    const header = [
      `access-list cached ACL log flows: total 0, denied 0 (deny-flow-max ${denyFlow['deny-flow-max'] ?? 4096})`,
      `            alert-interval ${denyFlow['alert-interval'] ?? 300}`,
    ];
    const body = this.policy.lists.show(name, (key) => this.policy.compiler.liveHits(key), (fqdn) => this.fw.getDnsClient().resolve(fqdn));
    return [...(name === undefined ? header : []), ...(body === '' ? [] : [body])].join('\n');
  }

  showObjectGroups(kind: AsaGroupFamily | undefined, name: string | undefined): string {
    const { catalog, lists, compiler } = this.policy;
    if (name !== undefined && !catalog.groups.has(name)) return asaGroupMissing(name);
    return [...catalog.groups.values()].filter((group) => (kind === undefined || group.kind === kind) && (name === undefined || group.name === name)).flatMap((group) => {
      const counted = lists.groupHits(group.name, (key) => compiler.liveHits(key));
      return catalog.linesOf(group, (addresses) => ` (hitcnt=${[...catalog.storedAs(addresses)].reduce((sum, each) => sum + (counted.get(each) ?? 0), 0)})`);
    }).join('\n');
  }

  private elementCount(): string {
    return `Total number of access-list elements: ${this.policy.lists.elementCount()}`;
  }

  clearAccessListCounters(name: string): string {
    if (this.policy.lists.get(name) === undefined) return asaAccessListMissing(name);
    this.policy.compiler.forgetHits(name);
    return '';
  }

  clearConfiguration(section: string, name: string | undefined): boolean {
    const { lists, catalog } = this.policy;
    if (section === 'access-list') for (const known of name === undefined ? lists.names() : [name]) lists.drop(known);
    else if (section === 'access-group') lists.bindings.splice(0);
    else if (section === 'object' || section === 'object-group') {
      const doomed = section === 'object-group' ? [...catalog.groups.keys()] : [...catalog.networks.keys(), ...catalog.services.keys()];
      for (const known of doomed) if (!this.isNamed(known)) catalog.remove(known);
    } else if (section === 'time-range') for (const range of this.policy.listTimeRanges()) this.policy.removeTimeRange(range.name);
    else return false;
    this.policy.refresh();
    return true;
  }

  forgetSelection(): void {
    this.network = undefined;
    this.service = undefined;
    this.group = undefined;
  }
}
