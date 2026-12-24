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
import { signalNumber } from '@/bash/runtime/Signals';
import type { LinuxLogManager } from './LinuxLogManager';
import { journalledExitStatus } from './systemd/ExitStatus';
import { fullUnitName, unitSuffix } from './systemd/DependencyGraph';
import { describeEnd } from './systemd/ServiceRun';
import type {
  ServiceLifecyclePayload,
  ServiceControlExitedPayload,
  ServiceMainExitedPayload,
  ServiceMessagePayload,
  ServiceRef,
  ServiceStartDeclinedPayload,
  ServiceStartLimitedPayload,
  ServiceStateChangedPayload,
} from './events';

export type UnitDescriber = (name: string) => string;

interface JobResultWording { readonly started: string; readonly startFailed: string; readonly stopped: string }
const SERVICE_WORDING: JobResultWording = { started: 'Started %s.', startFailed: 'Failed to start %s.', stopped: 'Stopped %s.' };
const SOCKET_WORDING: JobResultWording = { started: 'Listening on %s.', startFailed: 'Failed to listen on %s.', stopped: 'Closed %s.' };
const wordingOf = (name: string): JobResultWording => (unitSuffix(name) === 'socket' ? SOCKET_WORDING : SERVICE_WORDING);

export class LinuxServiceJournalProjection {
  private readonly subscriptions: Unsubscribe[] = [];
  private readonly startJobs = new Set<string>();

  constructor(
    bus: IEventBus,
    private readonly logManager: LinuxLogManager,
    private readonly deviceId: string,
    private readonly describe: UnitDescriber = fullUnitName,
  ) {
    this.subscriptions.push(
      bus.subscribe('linux.service.starting', (e) => this.journalStarting(e.payload)),
      bus.subscribe('linux.service.stopping', (e) => this.journalStopping(e.payload)),
      bus.subscribe('linux.service.reloading', (e) => this.journalJob(e.payload, 'Reloading %s...')),
      bus.subscribe('linux.service.started', (e) => this.journalStarted(e.payload)),
      bus.subscribe('linux.service.stopped', (e) => this.journalStopped(e.payload)),
      bus.subscribe('linux.service.reloaded', (e) => this.journalJob(e.payload, 'Reloaded %s.')),
      bus.subscribe('linux.service.failed', (e) => this.journalFailed(e.payload)),
      bus.subscribe('linux.service.message', (e) => this.journalMessage(e.payload)),
      bus.subscribe('linux.service.unit-file-problem', ({ payload: p }) => {
        if (p.deviceId === this.deviceId) this.logManager.logSystemd(fullUnitName(p.name), p.text, p.priority);
      }),
      bus.subscribe('linux.service.main-exited', (e) => this.journalMainExit(e.payload)),
      bus.subscribe('linux.service.control-exited', (e) => this.journalControlExit(e.payload)),
      bus.subscribe('linux.service.start-declined', (e) => this.journalDeclined(e.payload)),
      bus.subscribe('linux.service.start-limited', (e) => this.journalStartLimit(e.payload)),
      bus.subscribe('linux.service.state-changed', (e) => this.journalTarget(e.payload)),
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

  private journalStopping(p: ServiceRef): void {
    if (fullUnitName(p.name).endsWith('.service')) this.journalJob(p, 'Stopping %s...');
  }

  private journalStarting(p: ServiceRef): void {
    if (p.deviceId !== this.deviceId) return;
    this.startJobs.add(p.name);
    this.journalJob(p, 'Starting %s...');
  }

  private journalStarted(p: ServiceLifecyclePayload): void {
    if (p.deviceId !== this.deviceId) return;
    this.startJobs.delete(p.name);
    this.journalJob(p, p.type === 'oneshot' ? 'Finished %s.' : wordingOf(p.name).started);
  }

  private journalTarget(p: ServiceStateChangedPayload): void {
    if (p.deviceId !== this.deviceId || !p.name.endsWith('.target')) return;
    if (p.to === 'active') this.logManager.logSystemd(p.name, `Reached target ${this.describe(p.name)}.`);
    else if (p.from === 'active') this.logManager.logSystemd(p.name, `Stopped target ${this.describe(p.name)}.`);
  }

  private journalStopped(p: ServiceLifecyclePayload): void {
    if (p.deviceId !== this.deviceId || p.name.endsWith('.target')) return;
    const unit = fullUnitName(p.name);
    if (p.resultJournaled !== true) this.logManager.logSystemd(unit, `${unit}: Deactivated successfully.`);
    this.journalJob(p, wordingOf(p.name).stopped);
  }

  private journalMessage(p: ServiceMessagePayload): void {
    if (p.deviceId !== this.deviceId) return;
    const unit = fullUnitName(p.name);
    this.logManager.logSystemd(unit, `${unit}: ${p.message}`, p.priority);
  }

  private journalFailed(p: { deviceId: string; name: string; reason?: string; resultJournaled?: boolean; startJobFailed?: boolean }): void {
    if (p.deviceId !== this.deviceId) return;
    const unit = fullUnitName(p.name);
    if (p.resultJournaled !== true) this.logManager.logSystemd(unit, `${unit}: Failed with result '${p.reason ?? 'failure'}'.`, 'warning');
    if (!this.startJobs.delete(p.name) && p.startJobFailed !== true) return;
    this.journalJob(p, wordingOf(p.name).startFailed, 'err');
  }

  private journalControlExit(p: ServiceControlExitedPayload): void {
    if (p.deviceId !== this.deviceId) return;
    const unit = fullUnitName(p.name);
    const pid = this.logManager.allocatePid();
    for (const line of p.output) this.logManager.logDaemon(p.tag, line, pid, unit);
    this.logManager.logSystemd(unit,
      `${unit}: Control process exited, code=exited, status=${journalledExitStatus(p.exitCode)}`, 'notice');
    if (p.job === 'reload') this.journalJob(p, 'Reload failed for %s.', 'err');
  }

  private journalMainExit(p: ServiceMainExitedPayload): void {
    if (p.deviceId !== this.deviceId) return;
    const unit = fullUnitName(p.name);
    if (p.diagnostic) this.logManager.logSystemd(unit, `${unit}: ${p.diagnostic}`);
    if (p.signal === undefined && (p.exitCode ?? 0) === 0) {
      this.logManager.logSystemd(unit, `${unit}: Deactivated successfully.`);
      return;
    }
    const killedBy = p.signal?.replace(/^SIG/, '');
    this.logManager.logSystemd(unit, `${unit}: Main process exited, ${describeEnd({ exitCode: killedBy === undefined ? p.exitCode ?? 0 : 128 + signalNumber(killedBy), killedBy })}`);
  }

  private journalDeclined(p: ServiceStartDeclinedPayload): void {
    if (p.deviceId !== this.deviceId) return;
    if (p.unmet === 'condition') {
      this.journalJob(p, 'Condition check resulted in %s being skipped.');
      return;
    }
    const unit = fullUnitName(p.name);
    this.logManager.logSystemd(unit, `${unit}: Starting requested but asserts failed.`, 'notice');
    this.journalJob(p, 'Assertion failed for %s.', 'warning');
  }

  private journalStartLimit(p: ServiceStartLimitedPayload): void {
    if (p.deviceId !== this.deviceId) return;
    const unit = fullUnitName(p.name);
    this.startJobs.add(p.name);
    this.logManager.logSystemd(unit, `${unit}: Start request repeated too quickly.`);
  }
}
