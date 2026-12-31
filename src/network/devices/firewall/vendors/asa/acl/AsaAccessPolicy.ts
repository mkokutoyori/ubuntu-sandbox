import { isTimeRangeActive, timeRangeBodyLines, type TimeRange } from '../../../../router/security/timeRange';
import type { ObjectStore } from '../../../model/ObjectStore';
import type { ScheduleStore } from '../../../model/ScheduleObject';
import { ipToUint32 } from '@/network/core/ip';
import { addressBounds, type AsaAddress } from './AsaAddress';
import { renderEntry, type AsaAclEntry, type AsaExtendedEntry } from './AsaAccessEntry';
import type { SecurityRule } from '../../../model/SecurityRule';
import type { TreatedFlow } from '../../../session/FlowTreatment';
import { AsaAccessLists, renderBinding } from './AsaAccessLists';
import { AsaObjectCatalog } from './AsaObjectCatalog';
import { AsaPolicyCompiler, type PolicyCompilerTarget } from './AsaPolicyCompiler';

export interface AccessPolicyDeps extends PolicyCompilerTarget {
  objects(): ObjectStore;
  schedules(): ScheduleStore;
  interfaceAddress(nameif: string): string | undefined;
  firstMatch(rules: readonly SecurityRule[], flow: TreatedFlow): SecurityRule | undefined;
}

const ANY_PROTOCOL = 0;
const UNNAMED_SOURCE = '0.0.0.0';
const UNNAMED_IPV6_SOURCE = '::';

export class AsaAccessPolicy {
  readonly catalog: AsaObjectCatalog;
  readonly lists: AsaAccessLists;
  readonly compiler: AsaPolicyCompiler;
  private readonly timeRanges = new Map<string, TimeRange>();

  constructor(private readonly deps: AccessPolicyDeps) {
    this.catalog = new AsaObjectCatalog(() => deps.objects());
    this.lists = new AsaAccessLists(this.catalog, (nameif) => deps.interfaceAddress(nameif));
    this.compiler = new AsaPolicyCompiler(this.lists, deps);
  }

  refresh(): void { this.compiler.compile(); }

  refreshIfBound(name: string): void {
    if (this.lists.bindings.some((binding) => binding.acl === name) || this.deps.classLists().includes(name)) this.refresh();
  }

  classifies(name: string, flow: TreatedFlow, addressesOnly: boolean): boolean {
    return this.deps.firstMatch(this.compiler.rulesOfClassList(name, addressesOnly), flow)?.action === 'allow';
  }

  admitsAddress(name: string, address: string): boolean {
    return this.lists.get(name) !== undefined && this.classifies(name, {
      ingressInterface: '', egressInterface: '', protocol: ANY_PROTOCOL, tos: 0, sourcePort: 0, destPort: 0, sourceIP: address.includes(':') ? UNNAMED_IPV6_SOURCE : UNNAMED_SOURCE, destIP: address,
    }, true);
  }

  admitsWholeRange(name: string, network: string, maskBits: number): boolean {
    const first = ipToUint32(network);
    let undecided: (readonly [number, number])[] = [[first, first + 2 ** (32 - maskBits) - 1]];
    for (const { entry } of this.lists.get(name)?.entries ?? []) {
      if (entry.kind !== 'standard') continue;
      const [low, high] = addressBounds(entry.destination);
      const touched = undecided.filter(([from, to]) => from <= high && to >= low);
      if (touched.length > 0 && entry.action === 'deny') return false;
      undecided = undecided.flatMap((span): (readonly [number, number])[] => (touched.includes(span) ? [[span[0], low - 1] as const, [high + 1, span[1]] as const].filter(([from, to]) => from <= to) : [span]));
      if (undecided.length === 0) return true;
    }
    return false;
  }

  admitsRoute(name: string, address: string, mask: string): boolean {
    const list = this.lists.get(name);
    if (list === undefined) return false;
    if (list.entries.some(({ entry }) => entry.kind === 'standard')) return this.admitsAddress(name, address);
    return this.classifies(name, {
      ingressInterface: '', egressInterface: '', protocol: ANY_PROTOCOL, tos: 0, sourcePort: 0, destPort: 0,
      sourceIP: address, destIP: mask,
    }, true);
  }

  matcherOf(entries: readonly AsaExtendedEntry[]): (flow: TreatedFlow) => boolean {
    const rules = this.compiler.rulesFor(entries);
    return (flow) => this.deps.firstMatch(rules, flow)?.action === 'allow';
  }

  entryMatching(name: string, flow: TreatedFlow): string | undefined {
    const rule = this.deps.firstMatch(this.compiler.rulesOfClassList(name, false), flow);
    const entry = rule && this.compiler.entryOf(rule, name);
    return entry === undefined ? undefined : renderEntry(entry).replace(/^extended /, '');
  }

  linesBehind(ruleId: string | undefined): readonly string[] | undefined {
    const origin = ruleId === undefined ? undefined : this.compiler.origin(ruleId);
    return origin === undefined ? undefined : [renderBinding(origin.binding), `access-list ${origin.binding.acl} ${renderEntry(origin.entry)}`];
  }

  referentsOf(name: string): readonly string[] {
    const users = [...this.catalog.groupsUsing(name)];
    for (const list of this.lists.names()) {
      if (this.lists.get(list)!.entries.some(({ entry }) => entryNames(entry).includes(name))) users.push(list);
    }
    return users;
  }

  ensureTimeRange(name: string): TimeRange {
    const existing = this.timeRanges.get(name);
    if (existing) return existing;
    const created: TimeRange = { name, periodic: [] };
    this.timeRanges.set(name, created);
    this.deps.schedules().bindRule(name, (localMs) => isTimeRangeActive(created, new Date(localMs)));
    return created;
  }

  getTimeRange(name: string): TimeRange | undefined { return this.timeRanges.get(name); }

  withinHours(name: string, localMs: number): boolean {
    const range = this.timeRanges.get(name);
    return range !== undefined && isTimeRangeActive(range, new Date(localMs));
  }

  listTimeRanges(): TimeRange[] { return [...this.timeRanges.values()]; }

  removeTimeRange(name: string): boolean {
    this.deps.schedules().unbindRule(name);
    return this.timeRanges.delete(name);
  }

  timeRangeLines(): string[] {
    return this.listTimeRanges().flatMap((range) => [`time-range ${range.name}`, ...timeRangeBodyLines(range).map((line) => ` ${line}`), '!']);
  }
}

function addressName(address: AsaAddress): readonly string[] {
  return address.kind === 'object' || address.kind === 'object-group' ? [address.name] : [];
}

export function entryNames(entry: AsaAclEntry): readonly string[] {
  if (entry.kind === 'remark') return [];
  if (entry.kind === 'standard') return addressName(entry.destination);
  const ports = [entry.sourcePort, entry.destinationPort]
    .flatMap((port) => (port !== undefined && 'group' in port ? [port.group] : []));
  return [
    ...addressName(entry.source), ...addressName(entry.destination), ...ports,
    ...(entry.service.kind === 'protocol' ? [] : [entry.service.name]),
    ...(entry.icmpGroup === undefined ? [] : [entry.icmpGroup]),
  ];
}
