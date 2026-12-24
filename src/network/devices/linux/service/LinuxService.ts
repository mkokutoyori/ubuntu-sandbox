/**
 * LinuxService — Linux-flavoured {@link OSService}.
 *
 * Adds systemd-specific behaviour on top of the cross-OS base:
 *   - `props` is mandatory-shaped (no undefined access)
 *   - `wantsAutoRestart` honours the Linux subset of restart policies
 *   - DEFAULT_SHOW_KEYS for `systemctl show <unit>` formatting
 *   - structurally compatible with the legacy ServiceUnit interface
 *
 * State transitions stay in {@link LinuxServiceManager} (aggregate
 * root + event publisher).
 */

import { OSService } from '../../os/OSService';
import type {
  ServiceUnit, ServiceType, ServiceState, EnabledState, RestartPolicy, UnitCommands, UnitInstall, UnitSettings,
} from '../LinuxServiceManager';
import type { FailedCondition, UnitCondition } from '../systemd/UnitConditions';
import type { TimerSettings } from '../systemd/TimerSettings';
import type { UnitTimestamps } from '../systemd/UnitTimestamps';
import { fullUnitName, unitSuffix } from '../systemd/DependencyGraph';
import { unitResult } from './UnitResult';

const ACTIVE_SUBSTATE_OF_NON_SERVICE: Record<Exclude<ReturnType<typeof unitSuffix>, 'service'>, string> = {
  target: 'active',
  socket: 'listening',
  timer: 'waiting',
};

const AUTO_RESTART: ReadonlySet<RestartPolicy> = new Set<RestartPolicy>([
  'always', 'on-failure', 'on-abnormal',
]);

export interface ExitedCommand {
  readonly directive: string;
  readonly argv: readonly string[];
  readonly pid: number;
  readonly exitCode: number;
}

const observedSubStates = new WeakMap<LinuxService, () => string>();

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
  restartSec?: number;
  startLimitBurst?: number;
  startLimitIntervalSec?: number;
  logRateLimitIntervalUsec?: number;
  logRateLimitBurst?: number;
  listenStream?: number;
  timer?: TimerSettings;
  conditions: UnitCondition[];
  asserts: UnitCondition[];
  failedCondition: FailedCondition | null = null;
  failedAssert: FailedCondition | null = null;
  activates?: string;
  lastExit?: { code?: number; signal?: string; pid?: number };
  failedReason?: string;
  startLimitHit?: boolean;
  autoRestartPending?: boolean;
  restartEpochs?: number[];
  readinessDelayMs?: number;
  portOverride?: { port: number; source: 'cli' | 'env' | 'config-reload'; cliArg?: string };
  timestamps: UnitTimestamps;
  documentation: string[];
  exited: ExitedCommand[] = [];
  exec: UnitCommands;
  settings: UnitSettings;
  install: UnitInstall;
  dropIns: readonly string[];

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
      props: init.props,
    });
    if (init.mainPid !== undefined) this.mainPid = init.mainPid;
    this.timestamps = { ...init.timestamps };
    this.documentation = [...(init.documentation ?? [])];
    this.exec = init.exec ?? {};
    this.settings = init.settings ?? {};
    this.install = init.install ?? {};
    this.dropIns = init.dropIns ?? [];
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
    this.timer = init.timer;
    this.conditions = init.conditions ?? [];
    this.asserts = init.asserts ?? [];
    this.activates = init.activates;
  }

  get activeSince(): Date | undefined {
    return this.state === 'active' && this.timestamps.activeEnterUsec !== undefined ? new Date(this.timestamps.activeEnterUsec / 1000) : undefined;
  }

  observeTriggeredUnit(subState: () => string): void {
    observedSubStates.set(this, subState);
  }

  override subState(): string {
    const suffix = unitSuffix(this.name);
    if (this.state !== 'active' || suffix === 'service') return super.subState();
    return observedSubStates.get(this)?.() ?? ACTIVE_SUBSTATE_OF_NON_SERVICE[suffix];
  }

  /** Linux supervisor only resurrects these three restart policies. */
  wantsAutoRestart(): boolean { return AUTO_RESTART.has(this.restart); }

  /** A reasonable default property set for `systemctl show <unit>`. */
  static readonly DEFAULT_SHOW_KEYS = [
    'Id', 'Description', 'LoadState', 'ActiveState', 'SubState',
    'UnitFileState', 'MainPID', 'Type', 'User', 'ExecStart', 'Restart',
    'FragmentPath',
  ];

  /**
   * Persist a runtime resource-control override (systemctl set-property).
   * Mirrors well-known keys into typed fields via the base implementation.
   */
  override setProperty(key: string, value: string): void {
    super.setProperty(key, value);
  }

  override effectiveProp(key: string): string {
    switch (key) {
      case 'Id':
      case 'Names': return this.props[key] ?? fullUnitName(this.name);
      case 'Result': return unitResult(this);
      case 'ExecMainPID': return String(this.lastExit?.pid ?? this.mainPid ?? 0);
      case 'ExecMainStatus': return String(this.lastExit?.code ?? 0);
      default: {
        const derived = super.effectiveProp(key);
        return derived !== '' ? derived : (this.settings[key] ?? []).join(' ');
      }
    }
  }

  /** Plain ServiceUnit-shaped snapshot for telemetry / UI projections. */
  snapshot(): ServiceUnit {
    return { ...this } as unknown as ServiceUnit;
  }
}
