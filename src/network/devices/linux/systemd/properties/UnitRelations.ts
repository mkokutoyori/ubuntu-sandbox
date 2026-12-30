import type { LinuxService } from '../../service/LinuxService';
import { sliceOfUnit } from '../ControlGroups';
import { fullUnitName, unitSuffix } from '../DependencyGraph';
import type { UnitRelation } from './UnitProperties';
import type { UnitSettingReader } from './UnitSettingReader';

const INVERSES: ReadonlyArray<readonly [forward: UnitRelation, inverse: UnitRelation]> = [
  ['Requires', 'RequiredBy'], ['Requisite', 'RequisiteOf'], ['Wants', 'WantedBy'], ['BindsTo', 'BoundBy'], ['PartOf', 'ConsistsOf'],
  ['Conflicts', 'ConflictedBy'], ['Before', 'After'], ['OnFailure', 'OnFailureOf'], ['OnSuccess', 'OnSuccessOf'], ['Triggers', 'TriggeredBy'],
];
const DECLARED: readonly UnitRelation[] = ['Requires', 'Requisite', 'Wants', 'BindsTo', 'PartOf', 'Conflicts', 'Before', 'After', 'OnFailure', 'OnSuccess'];
const PULLED_BY_TARGETS: readonly UnitRelation[] = ['Requires', 'Requisite', 'Wants', 'BindsTo', 'PartOf'];
const LOGGED_OUTPUT = /^(journal|kmsg|syslog)/;
const SHUTDOWN_TARGET = 'shutdown.target';
const ROOT_MOUNT = '-.mount';

export interface LinkedUnits { readonly wants: readonly string[]; readonly requires: readonly string[] }

export interface RelatedUnit {
  readonly unit: LinuxService;
  readonly settings: UnitSettingReader;
  readonly requiredMounts: readonly string[];
  readonly linked: LinkedUnits;
  readonly activates: string | null;
}

export class UnitRelations {
  private readonly referenced = new Set<string>();
  private readonly withoutDefaults: ReadonlySet<string>;
  private readonly edges = new Map<string, Map<UnitRelation, Set<string>>>();

  constructor(units: Iterable<RelatedUnit>) {
    const related = [...units];
    this.withoutDefaults = new Set(related.filter(({ settings }) => !settings.boolean('DefaultDependencies', true)).map(({ unit }) => fullUnitName(unit.name)));
    for (const each of related) this.declare(each);
    for (const each of related) this.addDefaultDependencies(each);
  }

  of(id: string, kind: UnitRelation): readonly string[] {
    return [...(this.edges.get(id)?.get(kind) ?? [])];
  }

  isReferenced(id: string): boolean {
    return this.referenced.has(id);
  }

  private link(from: string, kind: UnitRelation, to: string): void {
    if (from === to) return;
    this.record(from, kind, to);
    const pair = INVERSES.find((inverse) => inverse.includes(kind));
    if (pair !== undefined) this.record(to, pair[0] === kind ? pair[1] : pair[0], from);
  }

  private record(from: string, kind: UnitRelation, to: string): void {
    const kinds = this.edges.get(from) ?? new Map<UnitRelation, Set<string>>();
    this.edges.set(from, kinds.set(kind, (kinds.get(kind) ?? new Set()).add(to)));
  }

  private declare({ unit, settings, linked, activates }: RelatedUnit): void {
    const id = fullUnitName(unit.name);
    const refer = (kind: UnitRelation, other: string): void => {
      this.link(id, kind, other);
      if (other !== id) this.referenced.add(other);
    };
    for (const kind of DECLARED) for (const other of settings.words(kind)) refer(kind, fullUnitName(other));
    for (const other of linked.requires) refer('Requires', other);
    for (const other of linked.wants) refer('Wants', other);
    if (activates !== null) {
      this.referenced.add(activates);
      this.link(id, 'Triggers', activates);
      this.link(id, 'Before', activates);
    }
  }

  private addDefaultDependencies(related: RelatedUnit): void {
    const { unit, settings, requiredMounts } = related;
    const id = fullUnitName(unit.name);
    const type = unitSuffix(unit.name);
    if (type === 'service' || type === 'socket') this.addExecutionDependencies(id, related);
    if (type === 'service' && settings.has('Sockets')) for (const socket of settings.words('Sockets')) { this.link(id, 'Wants', socket); this.link(id, 'After', socket); }
    if (type === 'scope') {
      this.requireAfter(id, sliceOfUnit(unit.name, settings.text('Slice')));
      if (requiredMounts.length > 0) this.requireAfter(id, ROOT_MOUNT);
    }
    if (this.withoutDefaults.has(id)) return;
    if (type === 'target') this.orderAfterPulledUnits(id);
    else if (type !== 'scope') this.requireAfter(id, 'sysinit.target');
    if (type === 'service') this.link(id, 'After', 'basic.target');
    if (type === 'socket') this.link(id, 'Before', 'sockets.target');
    if (type === 'path') {
      this.link(id, 'Before', 'paths.target');
      if (requiredMounts.length > 0) this.requireAfter(id, ROOT_MOUNT);
    }
    if (type === 'timer') {
      this.link(id, 'Before', 'timers.target');
      if (settings.has('OnCalendar')) for (const target of ['time-sync.target', 'time-set.target']) this.link(id, 'After', target);
    }
    if (id === SHUTDOWN_TARGET) return;
    this.link(id, 'Before', SHUTDOWN_TARGET);
    this.link(id, 'Conflicts', SHUTDOWN_TARGET);
  }

  private requireAfter(id: string, other: string): void {
    this.link(id, 'Requires', other);
    this.link(id, 'After', other);
  }

  private orderAfterPulledUnits(id: string): void {
    const ordered = new Set([...this.of(id, 'Before'), ...this.of(id, 'After'), ...this.withoutDefaults]);
    for (const other of PULLED_BY_TARGETS.flatMap((kind) => this.of(id, kind))) if (!ordered.has(other)) this.link(id, 'After', other);
  }

  private addExecutionDependencies(id: string, { unit, settings, requiredMounts }: RelatedUnit): void {
    this.requireAfter(id, sliceOfUnit(unit.name, settings.text('Slice')));
    if (requiredMounts.length > 0) this.requireAfter(id, ROOT_MOUNT);
    if (['StateDirectory', 'CacheDirectory', 'LogsDirectory'].some((key) => settings.words(key).length > 0)) this.link(id, 'After', 'systemd-remount-fs.service');
    if (settings.boolean('PrivateTmp', false) || settings.boolean('DynamicUser', false)) {
      this.link(id, 'Wants', 'tmp.mount');
      this.link(id, 'After', 'tmp.mount');
      this.link(id, 'After', 'systemd-tmpfiles-setup.service');
    }
    if ([settings.text('StandardOutput', 'journal'), settings.text('StandardError')].some((stream) => LOGGED_OUTPUT.test(stream))) this.link(id, 'After', 'systemd-journald.socket');
    if (settings.has('BusName') && settings.text('Type', 'dbus') === 'dbus') this.requireAfter(id, 'dbus.socket');
  }
}
