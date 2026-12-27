import type { ServiceUnit, UnitFileFragment } from '../../LinuxServiceManager';
import type { LinuxService } from '../../service/LinuxService';
import { assignmentsOf } from '../ConfigFiles';
import { controlGroupOfUnit, sliceOfUnit } from '../ControlGroups';
import { fullUnitName, unitSuffix, unitName } from '../DependencyGraph';
import type { OrderedUnits } from '../UnitOrdering';
import { systemdClock, type SystemdClock, type TimestampStyle } from '../SystemdTime';
import type { BootTimestamps } from '../BootTimeline';
import type { TimerView } from '../TimerUnits';
import type { ManagerFacts } from './ManagerProperties';
import { resourceControlOf, type MachineLimits, type ResourceControl } from './ResourceControl';
import { requiredMounts, type UnitFacts, type UnitLoadState, type UnitUsage } from './UnitProperties';
import { UnitRelations } from './UnitRelations';
import { UnitSettingReader } from './UnitSettingReader';

const MAINTENANCE_TARGETS: ReadonlySet<string> = new Set(['rescue.target', 'emergency.target']);

export interface InspectedProcess {
  readonly pid: number;
  readonly command: string;
  readonly group: string;
  readonly kernelThread: boolean;
  readonly rssKib: number;
  readonly cpuMs: number;
  readonly threads: number;
}

export interface InspectedMachine {
  readonly limits: MachineLimits;
  hostname(): string;
  readonly cpuCount: number;
  kernelError(message: string): void;
  processes(): readonly InspectedProcess[];
  readonly virtualization: string;
  readonly architecture: string;
  bootUsec(): number;
  readonly quietBoot: boolean;
  accountId(kind: 'user' | 'group', name: string): number | null;
}

export interface InspectedUnits {
  status(name: string): LinuxService | null;
  list(): LinuxService[];
  zone(): string | undefined;
  timerView(name: string): TimerView | null;
  hasBadSetting(unit: LinuxService): boolean;
  fragmentsOnDisk(unit: LinuxService): readonly UnitFileFragment[];
  aliasesOf(name: string): readonly string[];
  linkedUnits(unit: LinuxService): { readonly wants: readonly string[]; readonly requires: readonly string[] };
  triggeredUnit(unit: LinuxService): string | null;
  expandIn(unit: string, text: string): string | null;
  nowUsec(): number;
  bootTimestamps(): BootTimestamps | null;
  commOf(pid: number): string;
  invocationIdOf(unit: ServiceUnit): string;
  jobCounts(): { readonly installed: number; readonly failed: number };
  managerEnvironment(): Readonly<Record<string, string>>;
}

export class UnitInspector {
  private relationsOfAll: UnitRelations | null = null;

  readonly clock: SystemdClock;
  readonly nowUsec: number;

  constructor(private readonly units: InspectedUnits, readonly machine: InspectedMachine) {
    this.clock = systemdClock(units.zone() ?? 'UTC');
    this.nowUsec = units.nowUsec();
  }

  private knownProcesses: readonly InspectedProcess[] | null = null;

  get processes(): readonly InspectedProcess[] {
    this.knownProcesses ??= this.machine.processes();
    return this.knownProcesses;
  }

  unitOfProcess(pid: number): string | null {
    const group = this.processes.find((process) => process.pid === pid)?.group ?? '';
    return group.split('/').reverse().find((part) => /\.(service|scope)$/.test(part)) ?? null;
  }

  commOf(pid: number): string {
    return this.units.commOf(pid);
  }

  stateOf(id: string): string | undefined {
    return this.unitOf(id)?.state;
  }

  private unitOf(id: string | null): LinuxService | null {
    return id === null ? null : this.units.status(id.replace(/\.service$/, ''));
  }

  isReferenced(unit: LinuxService): boolean {
    return this.relations().isReferenced(fullUnitName(unit.name));
  }

  changedOnDisk(unit: LinuxService): boolean {
    const onDisk = this.units.fragmentsOnDisk(unit);
    return onDisk.length !== unit.fragments.length || onDisk.some(({ path, content }, index) => path !== unit.fragments[index].path || content !== unit.fragments[index].content);
  }

  settingsOf(unit: LinuxService): UnitSettingReader {
    const fragments = unit.enabled === 'masked' ? [] : unit.fragments;
    return new UnitSettingReader(fragments.flatMap(({ path, content }) => assignmentsOf(content).map((assignment) => ({ ...assignment, path }))), (text) => this.units.expandIn(unit.name, text));
  }

  resourcesOf(unit: LinuxService): ResourceControl {
    return resourceControlOf(this.settingsOf(unit), this.machine.limits);
  }

  facts(name: string, timestampStyle: TimestampStyle): UnitFacts {
    const unit = this.units.status(name);
    const id = fullUnitName(unit?.name ?? name);
    const settings = unit === null ? new UnitSettingReader([], () => null) : this.settingsOf(unit);
    const slice = unit === null ? '' : sliceOfUnit(unit.name, settings.text('Slice'));
    const group = unit === null ? '' : controlGroupOfUnit(unit.name, settings.text('Slice'));
    const usage = group === '' ? null : this.usageOf(group);
    return {
      id, unit, settings, slice, usage, timestampStyle,
      type: unitSuffix(id),
      names: [id, ...(unit === null ? [] : this.units.aliasesOf(unit.name))],
      loadState: this.loadStateOf(unit),
      resources: resourceControlOf(settings, this.machine.limits),
      limits: this.machine.limits,
      dropInPaths: unit?.fragments.slice(1).map(({ path }) => path) ?? [],
      needsDaemonReload: unit !== null && this.changedOnDisk(unit),
      controlGroup: usage === null ? '' : group,
      invocationId: unit?.timestamps.inactiveExitUsec === undefined ? '' : this.units.invocationIdOf(unit),
      bootUsec: this.machine.bootUsec(),
      triggered: this.unitOf(unit === null ? null : this.units.triggeredUnit(unit))?.timestamps ?? null,
      timer: unit === null ? null : this.units.timerView(unit.name),
      clock: this.clock,
      relations: (kind) => this.relations().of(id, kind),
      accountId: (kind, account) => this.machine.accountId(kind, account),
    };
  }

  managerFacts(): ManagerFacts {
    const units = this.units.list();
    const { installed, failed } = this.units.jobCounts();
    const { virtualization, architecture, quietBoot, limits } = this.machine;
    return {
      virtualization: virtualization === 'none' ? '' : virtualization, architecture, bootUsec: this.machine.bootUsec(), boot: this.units.bootTimestamps(), quietBoot,
      environment: Object.entries(this.units.managerEnvironment()).map(([name, value]) => `${name}=${value}`),
      loadedUnits: units.length, failedUnits: units.filter(({ state }) => state === 'failed').length,
      inMaintenance: units.some(({ name, state }) => MAINTENANCE_TARGETS.has(name) && state === 'active'),
      installedJobs: installed, failedJobs: failed,
      defaultTasksMax: resourceControlOf(new UnitSettingReader([], () => null), limits).tasksMax,
    };
  }

  private loadStateOf(unit: LinuxService | null): UnitLoadState {
    if (unit === null) return 'not-found';
    if (unit.enabled === 'masked') return 'masked';
    return this.units.hasBadSetting(unit) ? 'bad-setting' : 'loaded';
  }

  private usageOf(group: string): UnitUsage | null {
    const members = this.processes.filter((process) => process.group === group || process.group.startsWith(`${group}/`));
    if (members.length === 0) return null;
    return {
      memoryBytes: members.reduce((total, { rssKib }) => total + rssKib * 1024, 0),
      tasks: members.reduce((total, { threads }) => total + threads, 0),
      cpuUsec: members.reduce((total, { cpuMs }) => total + cpuMs * 1000, 0),
    };
  }

  bootOrder(): OrderedUnits {
    return {
      edges: (unit, kind) => this.relations().of(fullUnitName(unit), kind === 'after' ? 'After' : 'Before').map(unitName),
    };
  }

  private relations(): UnitRelations {
    this.relationsOfAll ??= new UnitRelations(this.units.list().map((unit) => {
      const settings = this.settingsOf(unit);
      return { unit, settings, requiredMounts: requiredMounts(settings, unitSuffix(unit.name)), linked: this.units.linkedUnits(unit), activates: this.units.triggeredUnit(unit) };
    }));
    return this.relationsOfAll;
  }
}
