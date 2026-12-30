/**
 * LinuxService — Linux-flavoured {@link OSService}.
 *
 * Adds systemd-specific behaviour on top of the cross-OS base:
 *   - `wantsAutoRestart` honours the Linux subset of restart policies
 *   - structurally compatible with the legacy ServiceUnit interface
 *
 * State transitions stay in {@link LinuxServiceManager} (aggregate
 * root + event publisher).
 */

import type { PathUnitState } from '../systemd/PathUnits';
import type { ConfigDiagnostic } from '../systemd/ConfigFiles';
import type { UnitConditions } from '../systemd/conditions/UnitCondition';
import { OSService } from '../../os/OSService';
import type {
  ServiceUnit, ServiceType, ServiceState, EnabledState, RestartPolicy, UnitFileFragment, UnitInstall,
} from '../LinuxServiceManager';
import type { ServiceSettings } from '../systemd/ServiceSettings';
import type { RunState } from '../systemd/ServiceRun';
import { earlierBy, unitTransitionsEarlier, type UnitTimestamps } from '../systemd/UnitTimestamps';
import { unitSuffix } from '../systemd/DependencyGraph';

const ACTIVE_SUBSTATE_OF_NON_SERVICE: Record<Exclude<ReturnType<typeof unitSuffix>, 'service'>, string> = {
  target: 'active',
  socket: 'listening',
  timer: 'waiting',
  path: 'waiting',
  scope: 'running',
};

const AUTO_RESTART: ReadonlySet<RestartPolicy> = new Set<RestartPolicy>([
  'always', 'on-failure', 'on-abnormal',
]);

export interface UnitCheck {
  readonly holds: boolean;
  readonly usec: number;
}

const NO_CONDITIONS: UnitConditions = { conditions: [], asserts: [] };

export interface FinishedCommand {
  readonly key: string;
  readonly argv: string;
  readonly pid: number;
  readonly startUsec?: number;
  readonly exitUsec?: number;
  readonly code?: number;
  readonly signal?: string;
}

const triggeredUnitRuns = new WeakMap<LinuxService, () => boolean>();

export class LinuxService extends OSService implements ServiceUnit {
  // Re-declare with the Linux-specific narrowed types from the legacy
  // ServiceUnit interface, so existing consumers stay type-safe.
  declare type: ServiceType;
  remainAfterExit: boolean;
  declare state: ServiceState;
  declare enabled: EnabledState;
  declare restart: RestartPolicy;
  dynamicUser: boolean;
  allowIsolate?: boolean;
  defaultDependencies: boolean;
  install: UnitInstall;
  restartSec?: number;
  startLimitBurst?: number;
  startLimitIntervalSec?: number;
  logRateLimitIntervalUsec?: number;
  logRateLimitBurst?: number;
  listenStream?: number;
  timerState?: 'running' | 'waiting' | 'elapsed';
  pathState?: PathUnitState;
  startRateLimited?: boolean;
  activates?: string;
  lastExit?: { code?: number; signal?: string; pid?: number };
  failedReason?: string;
  startLimitHit?: boolean;
  autoRestartPending?: boolean;
  runState?: RunState;
  finishedCommands?: FinishedCommand[];
  ownsAccount?: boolean;
  restartEpochs?: number[];
  readinessDelayMs?: number;
  portOverride?: { port: number; source: 'cli' | 'env' | 'config-reload'; cliArg?: string };
  timestamps: UnitTimestamps;
  documentation: string[];
  sourcePath?: string;
  mainStartUsec?: number;
  mainExitUsec?: number;
  consumedCpuMs?: number;
  readonly fragments: readonly UnitFileFragment[];
  readonly slice?: string;
  readonly loadSettings?: () => ServiceSettings;
  conditions: UnitConditions = NO_CONDITIONS;
  settingProblems: readonly ConfigDiagnostic[] = [];
  conditionCheck?: UnitCheck;
  assertCheck?: UnitCheck;
  private loadedSettings?: ServiceSettings;

  constructor(init: ServiceUnit) {
    super({
      name: init.name,
      description: init.description,
      type: init.type as ServiceType,
      execStart: init.execStart,
      execStop: init.execStop,
      execReload: init.execReload,
      user: init.user,
      group: init.group,
      wantedBy: init.wantedBy,
      wants: init.wants,
      after: init.after,
      before: init.before,
      requires: init.requires,
      bindsTo: init.bindsTo,
      partOf: init.partOf,
      conflicts: init.conflicts,
      restart: init.restart as RestartPolicy,
      loadedFrom: init.loadedFrom,
      state: init.state as ServiceState,
      enabled: init.enabled as EnabledState,
    });
    if (init.mainPid !== undefined) this.mainPid = init.mainPid;
    this.timestamps = { ...init.timestamps };
    this.loadSettings = init.loadSettings;
    this.fragments = init.fragments ?? [];
    this.slice = init.slice;
    this.runState = init.runState;
    this.ownsAccount = init.ownsAccount;
    this.documentation = [...(init.documentation ?? [])];
    this.sourcePath = init.sourcePath;
    this.install = init.install ?? {};
    this.dynamicUser = init.dynamicUser ?? false;
    this.remainAfterExit = init.remainAfterExit ?? false;
    this.defaultDependencies = init.defaultDependencies ?? true;
    this.allowIsolate = init.allowIsolate;
    this.restartSec = init.restartSec;
    this.startLimitBurst = init.startLimitBurst;
    this.logRateLimitIntervalUsec = init.logRateLimitIntervalUsec;
    this.logRateLimitBurst = init.logRateLimitBurst;
    this.startLimitIntervalSec = init.startLimitIntervalSec;
    this.lastExit = init.lastExit;
    this.failedReason = init.failedReason;
    this.startLimitHit = init.startLimitHit;
    this.restartEpochs = init.restartEpochs;
    this.listenStream = init.listenStream;
    this.activates = init.activates;
  }

  reloadedAs(loaded: LinuxService): this {
    Object.assign(this, loaded);
    this.loadedSettings = undefined;
    return this;
  }

  get settings(): ServiceSettings | undefined {
    this.loadedSettings ??= this.loadSettings?.();
    return this.loadedSettings;
  }

  get activeSince(): Date | undefined {
    return this.state === 'active' && this.timestamps.activeEnterUsec !== undefined ? new Date(this.timestamps.activeEnterUsec / 1000) : undefined;
  }

  startedEarlier(byUsec: number): void {
    this.timestamps = unitTransitionsEarlier(this.timestamps, byUsec);
    this.conditionCheck &&= { ...this.conditionCheck, usec: this.conditionCheck.usec - byUsec };
    this.assertCheck &&= { ...this.assertCheck, usec: this.assertCheck.usec - byUsec };
    this.mainStartUsec = earlierBy(byUsec, this.mainStartUsec);
    this.mainExitUsec = earlierBy(byUsec, this.mainExitUsec);
    this.finishedCommands = this.finishedCommands?.map((finished) => ({ ...finished, startUsec: earlierBy(byUsec, finished.startUsec), exitUsec: earlierBy(byUsec, finished.exitUsec) }));
  }

  observeTriggeredUnit(runs: () => boolean): void {
    triggeredUnitRuns.set(this, runs);
  }

  override subState(): string {
    const suffix = unitSuffix(this.name);
    if (this.autoRestartPending === true) return 'auto-restart';
    if (this.runState !== undefined && this.state !== 'inactive') return this.runState;
    if (this.state !== 'active' || suffix === 'service') return super.subState();
    if (suffix === 'socket' && triggeredUnitRuns.get(this)?.() === true) return 'running';
    if (suffix === 'path' && this.pathState !== undefined) return this.pathState;
    return suffix === 'timer' && this.timerState !== undefined ? this.timerState : ACTIVE_SUBSTATE_OF_NON_SERVICE[suffix];
  }

  /** Linux supervisor only resurrects these three restart policies. */
  wantsAutoRestart(): boolean { return AUTO_RESTART.has(this.restart); }

  /** Plain ServiceUnit-shaped snapshot for telemetry / UI projections. */
  snapshot(): ServiceUnit {
    return { ...this } as unknown as ServiceUnit;
  }
}
