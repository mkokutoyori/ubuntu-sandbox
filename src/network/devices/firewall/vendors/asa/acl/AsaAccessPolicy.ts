import { isTimeRangeActive, timeRangeBodyLines, type TimeRange } from '../../../../router/security/timeRange';
import type { ObjectStore } from '../../../model/ObjectStore';
import type { ScheduleStore } from '../../../model/ScheduleObject';
import type { AsaAddress } from './AsaAddress';
import type { AsaAclEntry } from './AsaAccessEntry';
import { AsaAccessLists } from './AsaAccessLists';
import { AsaObjectCatalog } from './AsaObjectCatalog';
import { AsaPolicyCompiler, type PolicyCompilerTarget } from './AsaPolicyCompiler';

export interface AccessPolicyDeps extends PolicyCompilerTarget {
  objects(): ObjectStore;
  schedules(): ScheduleStore;
  interfaceAddress(nameif: string): string | undefined;
}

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
    if (this.lists.bindings.some((binding) => binding.acl === name)) this.refresh();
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
