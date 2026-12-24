/**
 * LinuxServiceJournalProjection — reactive bridge from the service-lifecycle
 * event stream to the systemd journal.
 *
 * Real systemd writes a "Started …" / "Stopped …" / "Reloaded …" line to the
 * journal for every unit state change; `journalctl -u <unit>` shows them.
 * This projection reproduces that — it subscribes to the service-lifecycle
 * events `LinuxServiceManager` publishes and records the matching journal
 * line, attributed to the unit so the `-u` filter finds it.
 */

import { SIGNAL_NUMBERS, type Signal } from './LinuxProcessManager';
import type { IEventBus, Unsubscribe } from '@/events/EventBus';
import type { LinuxLogManager } from './LinuxLogManager';
import { fullUnitName, unitSuffix } from './systemd/DependencyGraph';
import { jobMessageFormat } from './systemd/JobMessages';
import { journalledExitStatus } from './systemd/ExitStatus';
import type {
  ServiceLifecyclePayload,
  ServiceConditionUnmetPayload,
  ServiceControlExitedPayload,
  ServiceMainExitedPayload,
  ServiceRef,
  ServiceRestartScheduledPayload,
  ServiceStartLimitedPayload,
  ServiceStateChangedPayload,
} from './events';

export type UnitDescriber = (name: string) => string;

export class LinuxServiceJournalProjection {
  private readonly subscriptions: Unsubscribe[] = [];
  private readonly startJobs = new Set<string>();

  constructor(
    bus: IEventBus,
    private readonly logManager: LinuxLogManager,
    private readonly deviceId: string,
    private readonly describe: UnitDescriber = (name) => `${name}.service`,
  ) {
    this.subscriptions.push(
      bus.subscribe('linux.service.starting', (e) => this.journalStarting(e.payload)),
      bus.subscribe('linux.service.stopping', (e) => this.journalJobMessage(e.payload, 'stopping')),
      bus.subscribe('linux.service.reloading', (e) => this.journalJob(e.payload, 'Reloading %s...')),
      bus.subscribe('linux.service.started', (e) => this.journalStarted(e.payload)),
      bus.subscribe('linux.service.stopped', (e) => this.journalStopped(e.payload)),
      bus.subscribe('linux.service.reloaded', (e) => this.journalJob(e.payload, 'Reloaded %s.')),
      bus.subscribe('linux.service.failed', (e) => this.journalFailed(e.payload)),
      bus.subscribe('linux.service.main-exited', (e) => this.journalMainExit(e.payload)),
      bus.subscribe('linux.service.control-exited', (e) => this.journalControlExit(e.payload)),
      bus.subscribe('linux.service.restart-scheduled', (e) => this.journalRestart(e.payload)),
      bus.subscribe('linux.service.start-limited', (e) => this.journalStartLimit(e.payload)),
      bus.subscribe('linux.service.condition-unmet', (e) => this.journalUnmet(e.payload)),
      bus.subscribe('linux.service.state-changed', (e) => this.journalStateChange(e.payload)),
    );
  }

  dispose(): void {
    for (const off of this.subscriptions) off();
    this.subscriptions.length = 0;
  }

  private journalJob(p: ServiceRef, format: string, priority = 'info'): void {
    if (p.deviceId !== this.deviceId) return;
    this.logManager.logSystemd(fullUnitName(p.name), format.replace('%s', this.describe(p.name)), priority);
  }

  private journalJobMessage(p: ServiceRef, message: Parameters<typeof jobMessageFormat>[1], priority = 'info'): void {
    const format = jobMessageFormat(p.name, message);
    if (format !== null) this.journalJob(p, format, priority);
  }

  private journalStarting(p: ServiceRef): void {
    if (p.deviceId !== this.deviceId) return;
    this.startJobs.add(p.name);
    this.journalJobMessage(p, 'starting');
  }

  private journalStarted(p: ServiceLifecyclePayload): void {
    if (p.deviceId !== this.deviceId) return;
    this.startJobs.delete(p.name);
    if (p.type === 'oneshot' && unitSuffix(p.name) === 'service') this.journalJob(p, 'Finished %s.');
    else this.journalJobMessage(p, 'started');
  }

  private journalStateChange(p: ServiceStateChangedPayload): void {
    if (p.deviceId !== this.deviceId) return;
    if (p.name.endsWith('.timer') && p.to === 'inactive') this.logManager.logSystemd(p.name, `${p.name}: Deactivated successfully.`);
    if (!p.name.endsWith('.target')) return;
    if (p.to === 'active') this.logManager.logSystemd(p.name, `Reached target ${this.describe(p.name)}.`);
    else if (p.from === 'active') this.logManager.logSystemd(p.name, `Stopped target ${this.describe(p.name)}.`);
  }

  private journalStopped(p: ServiceLifecyclePayload): void {
    if (p.deviceId !== this.deviceId) return;
    const unit = fullUnitName(p.name);
    if (unitSuffix(unit) !== 'timer') this.logManager.logSystemd(unit, `${unit}: Deactivated successfully.`);
    this.journalJobMessage(p, 'stopped');
  }

  private journalFailed(p: { deviceId: string; name: string; reason?: string }): void {
    if (p.deviceId !== this.deviceId) return;
    const unit = fullUnitName(p.name);
    this.logManager.logSystemd(unit, `${unit}: Failed with result '${p.reason ?? 'failure'}'.`, 'warning');
    if (!this.startJobs.delete(p.name)) return;
    this.journalJobMessage(p, 'startFailed', 'err');
  }

  private journalControlExit(p: ServiceControlExitedPayload): void {
    if (p.deviceId !== this.deviceId) return;
    const unit = fullUnitName(p.name);
    const pid = this.logManager.allocatePid();
    for (const line of p.output) this.logManager.logDaemon(p.tag, line, pid, unit, 'err');
    this.logManager.logSystemd(unit,
      `${unit}: Control process exited, code=exited, status=${journalledExitStatus(p.exitCode)}`, 'notice');
    if (p.job === 'reload') this.journalJob(p, 'Reload failed for %s.', 'err');
  }

  private journalMainExit(p: ServiceMainExitedPayload): void {
    if (p.deviceId !== this.deviceId) return;
    const unit = fullUnitName(p.name);
    if (p.diagnostic) this.logManager.logSystemd(unit, `${unit}: ${p.diagnostic}`);
    if (p.signal !== undefined) {
      const short = p.signal.replace(/^SIG/, '');
      this.logManager.logSystemd(unit,
        `${unit}: Main process exited, code=killed, status=${SIGNAL_NUMBERS[p.signal as Signal]}/${short}`);
      return;
    }
    const code = p.exitCode ?? 0;
    if (code === 0) {
      this.logManager.logSystemd(unit, `${unit}: Deactivated successfully.`);
    } else {
      this.logManager.logSystemd(unit,
        `${unit}: Main process exited, code=exited, status=${journalledExitStatus(code)}`);
    }
  }

  private journalRestart(p: ServiceRestartScheduledPayload): void {
    if (p.deviceId !== this.deviceId) return;
    const unit = fullUnitName(p.name);
    this.logManager.logSystemd(unit,
      `${unit}: Scheduled restart job, restart counter is at ${p.counter}.`);
  }

  private journalUnmet(p: ServiceConditionUnmetPayload): void {
    if (p.deviceId !== this.deviceId) return;
    if (p.kind === 'condition') {
      this.journalJob(p, 'Condition check resulted in %s being skipped.');
      return;
    }
    this.logManager.logSystemd(fullUnitName(p.name), `${fullUnitName(p.name)}: Starting requested but asserts failed.`, 'notice');
    this.journalJob(p, 'Assertion failed for %s.', 'err');
  }

  private journalStartLimit(p: ServiceStartLimitedPayload): void {
    if (p.deviceId !== this.deviceId) return;
    const unit = fullUnitName(p.name);
    this.startJobs.add(p.name);
    this.logManager.logSystemd(unit, `${unit}: Start request repeated too quickly.`);
  }
}
