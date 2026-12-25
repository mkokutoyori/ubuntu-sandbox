import type { IEventBus, Unsubscribe } from '@/events/EventBus';
import { getDefaultScheduler, type TimerHandle } from '@/events/Scheduler';
import type { Equipment } from '@/network/equipment/Equipment';
import type { OracleDatabase } from '@/database/oracle/OracleDatabase';
import { simulationNowMs } from '@/network/core/SystemClock';
import { DeviceCatalogRegistry } from '@/terminal/subshells/rman/catalog/DeviceCatalogRegistry';
import { DeviceConfigRegistry } from '@/terminal/subshells/rman/session/DeviceConfigRegistry';
import { LinuxRmanContext } from '@/terminal/subshells/rman/integration/LinuxRmanContext';
import { RmanEventBus } from '@/terminal/subshells/rman/reactive/RmanEventBus';
import { ReactiveChannelPool } from '@/terminal/subshells/rman/channel/ReactiveChannelPool';
import { DEFAULT_CHANNEL_CONFIGS } from '@/terminal/subshells/rman/channel/defaults';
import { JobBuilder } from '@/terminal/subshells/rman/job/JobBuilder';
import { RmanJobEngine } from '@/terminal/subshells/rman/job/RmanJobEngine';

export interface OracleControlFileAutobackupCtx {
  resolveDevice(deviceId: string): Equipment | null;
  resolveDatabase(deviceId: string): OracleDatabase | null;
}

const MMON_AUTOBACKUP_INTERVAL_MS = 300_000;
const AUTOBACKUP_DELAY_MS = 300_000;

const STRUCTURE_CHANGES = [
  'oracle.storage.tablespace-created', 'oracle.storage.tablespace-dropped', 'oracle.storage.tablespace-renamed', 'oracle.storage.tablespace-status-changed',
  'oracle.storage.datafile-added', 'oracle.storage.datafile-dropped', 'oracle.storage.datafile-renamed', 'oracle.redo.online-log-changed', 'oracle.redo.standby-log-changed',
] as const;

export class OracleControlFileAutobackup {
  private subs: Unsubscribe[] = [];
  private lastChangeAt: number | null = null;
  private timer: TimerHandle | null = null;

  constructor(
    private readonly bus: IEventBus,
    private readonly ctx: OracleControlFileAutobackupCtx,
    private readonly deviceId: string,
  ) {}

  start(): void {
    this.subs.push(
      ...STRUCTURE_CHANGES.map((topic) => this.bus.subscribe(topic, () => { this.lastChangeAt = simulationNowMs(); })),
      this.bus.subscribe('oracle.instance.state-changed', (e) => this.watch(e.payload.newState === 'OPEN')),
      this.bus.subscribe('oracle.controlfile.resetlogs-opened', () => this.backUp()),
      this.bus.subscribe('oracle.controlfile.autobackup-written', () => { this.lastChangeAt = null; }),
    );
  }

  stop(): void {
    for (const unsubscribe of this.subs) unsubscribe();
    this.subs = [];
    this.watch(false);
  }

  private watch(open: boolean): void {
    if (this.timer !== null) getDefaultScheduler().clear(this.timer);
    this.timer = open ? getDefaultScheduler().setInterval(() => this.backUpSettledChanges(), MMON_AUTOBACKUP_INTERVAL_MS) : null;
  }

  private backUpSettledChanges(): void {
    if (this.lastChangeAt !== null && simulationNowMs() - this.lastChangeAt >= AUTOBACKUP_DELAY_MS) this.backUp();
  }

  private backUp(): void {
    const device = this.ctx.resolveDevice(this.deviceId);
    const instance = this.ctx.resolveDatabase(this.deviceId)?.instance;
    const config = DeviceConfigRegistry.get(this.deviceId).snapshot();
    const autobackup = JobBuilder.configuredAutobackup(config);
    if (device === null || instance?.archiveLogMode !== true || autobackup === null) return;
    const engine = new RmanJobEngine(new RmanEventBus(), new ReactiveChannelPool(DEFAULT_CHANNEL_CONFIGS), DeviceCatalogRegistry.get(this.deviceId),
      LinuxRmanContext.forDevice(device), () => config.retentionPolicy, () => config.snapshotControlfile);
    this.lastChangeAt = null;
    engine.run(JobBuilder.byServer(autobackup));
  }
}
