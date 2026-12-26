import type { VfsChange } from '../VirtualFileSystem';
import type { UnitSettingReader } from './properties/UnitSettingReader';
import { USEC_PER_MSEC } from './SystemdTime';

export const PATH_SPEC_TYPES = ['PathExists', 'PathExistsGlob', 'DirectoryNotEmpty', 'PathChanged', 'PathModified'] as const;

export type PathSpecType = typeof PATH_SPEC_TYPES[number];
export type PathUnitState = 'waiting' | 'running';
export type PathUnitResult = 'success' | 'resources' | 'unit-start-limit-hit';

const PATH_FAILURES: ReadonlySet<string> = new Set<PathUnitResult>(['resources', 'unit-start-limit-hit']);
export const isPathFailure = (result: string): boolean => PATH_FAILURES.has(result);

const REPORTS_CHANGES: ReadonlySet<PathSpecType> = new Set<PathSpecType>(['PathChanged', 'PathModified']);
const NEVER_CREATED: ReadonlySet<PathSpecType> = new Set<PathSpecType>(['PathExists', 'PathExistsGlob']);
const DEFAULT_DIRECTORY_MODE = 0o755;

export interface PathSpec {
  readonly type: PathSpecType;
  readonly path: string;
}

export interface PathSettings {
  readonly specs: readonly PathSpec[];
  readonly makeDirectory: boolean;
  readonly directoryMode: number;
}

export interface TriggeredByPath {
  readonly inactive: boolean;
  readonly startLimitHit: boolean;
}

export interface PathHost {
  exists(path: string): boolean;
  globExists(pattern: string): boolean;
  isEmptyDirectory(path: string): boolean;
  inodeOf(path: string): number | null;
  makeDirectory(path: string, mode: number): string | null;
  warn(unit: string, message: string): void;
  triggered(unit: string): TriggeredByPath | null;
  start(unit: string): void;
  entered(unit: string, state: PathUnitState): void;
  died(unit: string, result: PathUnitResult): void;
  observe(listener: (change: VfsChange) => void): () => void;
  wakeIn(delayUsec: number, wake: () => void): () => void;
}

interface ArmedSpec extends PathSpec {
  previouslyExisted: boolean;
}

interface ArmedPath {
  readonly unit: string;
  activates: string;
  specs: ArmedSpec[];
  state: PathUnitState;
  changed: boolean;
  cancelWake: (() => void) | null;
}

export const simplifiedPath = (path: string): string => `/${path.split('/').filter((part) => part !== '' && part !== '.').join('/')}`;

const parentOf = (path: string): string => path.slice(0, path.lastIndexOf('/')) || '/';
const placesOf = (change: VfsChange): string[] => (change.kind === 'moved' ? [change.from, change.path] : [change.path]);

export function pathSettingsOf(settings: UnitSettingReader): PathSettings {
  const specs = settings.sequence(PATH_SPEC_TYPES).flatMap(({ key, line }): PathSpec[] => (line.startsWith('/') ? [{ type: key as PathSpecType, path: simplifiedPath(line) }] : []));
  return {
    specs: specs.reverse(),
    makeDirectory: settings.boolean('MakeDirectory', false),
    directoryMode: settings.mode('DirectoryMode', DEFAULT_DIRECTORY_MODE),
  };
}

export class PathUnits {
  private readonly armed = new Map<string, ArmedPath>();
  private stopObserving: (() => void) | null = null;

  constructor(private readonly host: PathHost) {}

  get armedCount(): number { return this.armed.size; }

  start(unit: string, activates: string, settings: PathSettings): void {
    this.disarm(unit);
    if (settings.makeDirectory) this.makeDirectories(unit, settings);
    const path: ArmedPath = { unit, activates, specs: freshSpecs(settings), state: 'waiting', changed: false, cancelWake: null };
    this.armed.set(unit, path);
    this.stopObserving ??= this.host.observe((change) => this.observe(change));
    this.enterWaiting(path, true, false);
  }

  reload(unit: string, activates: string, settings: PathSettings): void {
    const path = this.armed.get(unit);
    if (path === undefined) return;
    const known = path.specs;
    path.activates = activates;
    path.specs = freshSpecs(settings).map((spec) => ({ ...spec, previouslyExisted: known.find(({ type, path: at }) => type === spec.type && at === spec.path)?.previouslyExisted ?? false }));
    if (path.state === 'waiting') this.enterWaiting(path, true, false);
  }

  disarm(unit: string): void {
    this.armed.get(unit)?.cancelWake?.();
    this.armed.delete(unit);
    if (this.armed.size > 0) return;
    this.stopObserving?.();
    this.stopObserving = null;
  }

  stateOf(unit: string): PathUnitState | null { return this.armed.get(unit)?.state ?? null; }

  unitChanged(unit: string): void {
    for (const path of [...this.armed.values()]) {
      if (path.activates !== unit) continue;
      const triggered = this.host.triggered(unit);
      if (triggered?.startLimitHit === true) this.die(path, 'unit-start-limit-hit');
      else if ((path.state === 'running') === (triggered?.inactive !== false)) this.settle(path, () => this.enterWaiting(path, false, true));
    }
  }

  private observe(change: VfsChange): void {
    for (const path of [...this.armed.values()]) {
      if (path.state !== 'waiting') continue;
      const reported = path.specs.some((spec) => REPORTS_CHANGES.has(spec.type) && this.isReportedOn(spec, change));
      if (!reported && !path.specs.some((spec) => this.concerns(spec, change))) continue;
      path.changed ||= reported;
      this.settle(path, () => {
        const triggers = path.changed;
        path.changed = false;
        if (triggers) this.enterRunning(path);
        else this.enterWaiting(path, false, false);
      });
    }
  }

  private isReportedOn({ path, previouslyExisted }: ArmedSpec, change: VfsChange): boolean {
    if (!previouslyExisted) return false;
    if (placesOf(change).some((place) => place === path || parentOf(place) === path)) return true;
    return (change.kind === 'modified' || change.kind === 'attrib') && change.inode === this.host.inodeOf(path);
  }

  private concerns({ type, path }: ArmedSpec, change: VfsChange): boolean {
    if (type === 'PathExistsGlob') return change.kind !== 'modified';
    return placesOf(change).some((place) => place === path || path.startsWith(`${place}/`) || parentOf(place) === path);
  }

  private settle(path: ArmedPath, step: () => void): void {
    if (path.cancelWake !== null) return;
    path.cancelWake = this.host.wakeIn(USEC_PER_MSEC, () => {
      path.cancelWake = null;
      if (this.armed.get(path.unit) === path) step();
    });
  }

  private enterWaiting(path: ArmedPath, initial: boolean, fromTriggerNotify: boolean): void {
    if (this.host.triggered(path.activates)?.inactive === false) {
      this.enter(path, 'running');
      return;
    }
    if (this.isGood(path, initial, fromTriggerNotify) || this.isGood(path, false, fromTriggerNotify)) this.enterRunning(path);
    else this.enter(path, 'waiting');
  }

  private enterRunning(path: ArmedPath): void {
    if (this.host.triggered(path.activates) === null) {
      this.die(path, 'resources');
      return;
    }
    this.enter(path, 'running');
    this.host.start(path.activates);
    if (this.armed.get(path.unit) !== path || path.state !== 'running') return;
    const triggered = this.host.triggered(path.activates);
    if (triggered?.startLimitHit === true) this.die(path, 'unit-start-limit-hit');
    else if (triggered?.inactive !== false) this.settle(path, () => this.enterWaiting(path, false, true));
  }

  private isGood({ specs }: ArmedPath, initial: boolean, fromTriggerNotify: boolean): boolean {
    return specs.some((spec) => {
      const { type, path } = spec;
      if (type === 'PathExists') return this.host.exists(path);
      if (type === 'PathExistsGlob') return this.host.globExists(path);
      if (type === 'DirectoryNotEmpty') return this.host.exists(path) && !this.host.isEmptyDirectory(path);
      const exists = this.host.exists(path);
      const appeared = !initial && !fromTriggerNotify && exists !== spec.previouslyExisted;
      spec.previouslyExisted = exists;
      return appeared;
    });
  }

  private enter(path: ArmedPath, state: PathUnitState): void {
    path.state = state;
    if (state === 'waiting') path.changed = false;
    this.host.entered(path.unit, state);
  }

  private die(path: ArmedPath, result: PathUnitResult): void {
    this.disarm(path.unit);
    this.host.died(path.unit, result);
  }

  private makeDirectories(unit: string, { specs, directoryMode }: PathSettings): void {
    for (const { type, path } of specs) {
      const failure = NEVER_CREATED.has(type) ? null : this.host.makeDirectory(path, directoryMode);
      if (failure !== null) this.host.warn(unit, `mkdir(${path}) failed: ${failure}`);
    }
  }
}

function freshSpecs({ specs }: PathSettings): ArmedSpec[] {
  return specs.map((spec) => ({ ...spec, previouslyExisted: false }));
}
