import { makeService } from '../../../model/ServiceObject';
import type { ObjectStore } from '../../../model/ObjectStore';
import { PolicyStore } from '../../../model/PolicyStore';
import type { PolicyLogSetting, SecurityRule } from '../../../model/SecurityRule';
import { LOGGING_SEVERITIES } from '../../../../inspection/config/LoggingConfig';
import { bridgeGroupOfInterface } from '../../../l2/BridgeGroups';
import { harvestHits, type AccessBinding, type AsaAccessLists, type AsaAccessList, type StoredEntry } from './AsaAccessLists';
import type { AsaExtendedEntry, AsaLogSetting, AsaStandardEntry } from './AsaAccessEntry';

export interface PolicyCompilerTarget {
  objects(): ObjectStore;
  stores(): Readonly<Record<AccessBinding['direction'], PolicyStore>>;
  portOf(nameif: string): string | undefined;
  classLists(): readonly string[];
  applyBindings(bound: { readonly ingress: readonly string[]; readonly egress: readonly string[]; readonly everywhere: boolean }): void;
}

const ID_SEPARATOR = '§';

const asExtended = ({ action, destination }: AsaStandardEntry): AsaExtendedEntry => (
  { kind: 'extended', action, service: { kind: 'protocol', protocol: 'ip' }, source: { kind: 'any4' }, destination, inactive: false });

function logSettingOf(log: AsaLogSetting | undefined): PolicyLogSetting | undefined {
  if (log?.mode === 'disable') return { mode: 'none' };
  if (log?.mode !== 'flow') return undefined;
  return { mode: 'flow', severity: LOGGING_SEVERITIES[log.severity], intervalSec: log.intervalSec };
}

export class AsaPolicyCompiler {
  private readonly classRules = new Map<string, { readonly exact: readonly SecurityRule[]; readonly addresses: readonly SecurityRule[] }>();
  private readonly compiled = new Map<string, { readonly list: AsaAccessList; readonly key: string; readonly rule: SecurityRule; readonly entry: AsaExtendedEntry; readonly binding: AccessBinding }>();

  constructor(private readonly lists: AsaAccessLists, private readonly target: PolicyCompilerTarget) {}

  compile(): void {
    this.harvest();
    const stores = this.target.stores();
    for (const store of Object.values(stores)) for (const rule of store.ordered()) if (rule.id.includes(ID_SEPARATOR)) store.remove(rule.id);

    const ordered = [...this.lists.packetBindings()].sort((left, right) => this.turnOf(left) - this.turnOf(right));
    const ingress: string[] = [];
    const egress: string[] = [];
    let everywhere = false;
    ordered.forEach((binding, at) => {
      const port = binding.nameif === undefined ? undefined : this.target.portOf(binding.nameif);
      if (binding.nameif !== undefined && port === undefined) return;
      if (binding.nameif === undefined) everywhere = true;
      else if (binding.direction === 'in') ingress.push(port!);
      else if (binding.direction === 'out') egress.push(port!);
      this.install(binding, port, stores[binding.direction], at);
    });
    this.target.applyBindings({ ingress, egress, everywhere });
    this.classRules.clear();
    for (const name of this.target.classLists()) this.classRules.set(name, { exact: this.detached(name, false), addresses: this.detached(name, true) });
  }

  private turnOf({ nameif, direction }: AccessBinding): number {
    if (nameif === undefined) return 2;
    const virtual = bridgeGroupOfInterface(this.target.portOf(nameif) ?? '') !== undefined;
    return virtual === (direction === 'out') ? 0 : 1;
  }

  rulesOfClassList(name: string, addressesOnly: boolean): readonly SecurityRule[] {
    const rules = this.classRules.get(name);
    return (addressesOnly ? rules?.addresses : rules?.exact) ?? [];
  }

  entryOf(rule: SecurityRule, name: string): AsaExtendedEntry | undefined {
    const stored = this.lists.get(name)?.entries.find((each) => String(each.id) === rule.id.split(ID_SEPARATOR)[1]);
    return stored?.entry.kind === 'extended' ? stored.entry : undefined;
  }

  lineOf(ruleId: string): string | undefined {
    const held = this.compiled.get(ruleId);
    if (held === undefined) return undefined;
    return `${held.list.name}/${held.list.entries.findIndex(({ entry }) => entry === held.entry) + 1}`;
  }

  origin(ruleId: string): { readonly entry: AsaExtendedEntry; readonly binding: AccessBinding } | undefined { return this.compiled.get(ruleId); }

  rulesFor(entries: readonly AsaExtendedEntry[]): readonly SecurityRule[] {
    return this.detachedRules({ name: '', entries: entries.map((entry, id) => ({ id, entry })), retainedHits: new Map() }, false);
  }

  private detached(name: string, addressesOnly: boolean): readonly SecurityRule[] {
    const list = this.lists.get(name);
    return list === undefined ? [] : this.detachedRules(list, addressesOnly);
  }

  private detachedRules(list: AsaAccessList, addressesOnly: boolean): readonly SecurityRule[] {
    const store = new PolicyStore();
    for (const stored of list.entries) {
      if (stored.entry.kind === 'remark' || stored.entry.kind === 'webtype' || stored.entry.kind === 'ethertype' || (stored.entry.kind === 'extended' && stored.entry.inactive)) continue;
      const entry = stored.entry.kind === 'standard' ? asExtended(stored.entry) : stored.entry;
      this.installEntry(list, stored, entry, { acl: list.name, direction: 'in', perUserOverride: false }, undefined, store, 0, { addressesOnly });
    }
    return store.ordered();
  }

  liveHits(key: string): number {
    let total = 0;
    for (const entry of this.compiled.values()) if (entry.key === key) total += entry.rule.hitCount;
    return total;
  }

  lastHitAt(key: string): number | undefined {
    const seen = [...this.compiled.values()].filter((entry) => entry.key === key).map((entry) => entry.rule.lastHitAt ?? 0);
    const latest = Math.max(this.lastHits.get(key) ?? 0, ...seen);
    return latest === 0 ? undefined : latest;
  }

  private readonly lastHits = new Map<string, number>();

  harvest(): void {
    for (const { key, rule } of this.compiled.values()) if (rule.lastHitAt !== undefined) this.lastHits.set(key, rule.lastHitAt);
    for (const { list, key, rule } of this.compiled.values()) harvestHits(list, key, rule);
    this.compiled.clear();
  }

  forgetHits(name: string): void {
    for (const entry of this.compiled.values()) if (entry.list.name === name) entry.rule.hitCount = 0;
    this.lists.clearCounters(name);
  }

  private install(binding: AccessBinding, port: string | undefined, store: PolicyStore, at: number): void {
    const list = this.lists.get(binding.acl);
    for (const stored of list?.entries ?? []) {
      if (stored.entry.kind !== 'extended' || stored.entry.inactive) continue;
      this.installEntry(list!, stored, stored.entry, binding, port, store, at);
    }
  }

  private installEntry(
    list: AsaAccessList, stored: StoredEntry, entry: AsaExtendedEntry, binding: AccessBinding,
    port: string | undefined, store: PolicyStore, at: number, forClass?: { readonly addressesOnly: boolean },
  ): void {
    this.lists.elementsOf(entry).forEach((element, index) => {
      const id = [list.name, stored.id, index, at].join(ID_SEPARATOR);
      const service = forClass?.addressesOnly === true ? 'any' : this.publishService(element);
      store.append({
        id, name: list.name,
        from: [binding.direction === 'out' ? 'any' : port ?? 'any'],
        to: [binding.direction === 'out' ? port ?? 'any' : 'any'],
        source: [element.source.storeName], destination: [element.destination.storeName],
        source6: [element.source.storeName], destination6: [element.destination.storeName],
        service: [service], action: entry.action === 'permit' ? 'allow' : 'deny',
        schedule: entry.timeRange, logPolicy: forClass === undefined ? logSettingOf(entry.log) : undefined,
      });
      if (forClass !== undefined) return;
      const rule = store.byId(id);
      if (rule) this.compiled.set(id, { list, key: this.lists.hitKey(stored, element), rule, entry, binding });
    });
  }

  private publishService(element: Parameters<AsaAccessLists['serviceEntryOf']>[0]): string {
    const entry = this.lists.serviceEntryOf(element);
    const name = `inline ${JSON.stringify(entry)}`;
    if (this.target.objects().getService(name) === undefined) {
      this.target.objects().addService(makeService(name, [entry], { predefined: true }));
    }
    return name;
  }
}
