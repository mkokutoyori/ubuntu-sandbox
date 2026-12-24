import { simulationNowMs } from '@/network/core/SystemClock';

import type { IEventBus, Unsubscribe } from '@/events/EventBus';
import type { LinuxServiceManager } from '../LinuxServiceManager';
import type { LinuxService } from '../service/LinuxService';
import { isCleanExit, matchesExitStatus, type EndedProcess } from '../systemd/ExitStatus';

const DEFAULT_RESTART_SEC = 0.1;
const DEFAULT_START_LIMIT_BURST = 5;
const DEFAULT_START_LIMIT_INTERVAL_SEC = 10;

type RestartedUnit = Pick<LinuxService, 'restart' | 'settings'>;

function shouldRestart(unit: RestartedUnit, exit: EndedProcess): boolean {
  if (matchesExitStatus(unit.settings.RestartPreventExitStatus, exit)) return false;
  if (matchesExitStatus(unit.settings.RestartForceExitStatus, exit)) return true;
  const clean = isCleanExit(exit, unit.settings.SuccessExitStatus);
  switch (unit.restart) {
    case 'always': return true;
    case 'on-failure': return !clean;
    case 'on-abnormal':
    case 'on-abort': return exit.signal !== undefined && !clean;
    case 'on-success': return clean;
    default: return false;
  }
}

export class LinuxServiceSupervisor {
  private readonly off: Unsubscribe;
  private readonly pendingTimers = new Set<ReturnType<typeof setTimeout>>();

  constructor(
    bus: IEventBus,
    private readonly services: LinuxServiceManager,
    private readonly deviceId: string,
  ) {
    this.off = bus.subscribe('linux.process.exited', (event) => {
      const { deviceId, pid, signal, exitCode } = event.payload;
      if (deviceId !== this.deviceId) return;
      this.onMainProcessExit(pid, { code: exitCode, signal });
    });
  }

  dispose(): void {
    this.off();
    for (const timer of this.pendingTimers) clearTimeout(timer);
    this.pendingTimers.clear();
  }

  private onMainProcessExit(pid: number, exit: EndedProcess): void {
    const unit = this.services.findByMainPid(pid);
    if (!unit) this.services.noteWorkerExited(pid);
    if (!unit || unit.state !== 'active') return;

    this.services.noteMainExited(unit.name, { code: exit.code, signal: exit.signal });

    if (!shouldRestart(unit, exit)) {
      if (isCleanExit(exit, unit.settings.SuccessExitStatus)) {
        this.services.deactivateAfterExit(unit.name);
      } else {
        this.services.markFailed(unit.name, exit.signal === undefined ? 'exit-code' : 'signal');
      }
      return;
    }

    if (this.startLimitReached(unit)) {
      this.services.hitStartLimit(unit.name);
      return;
    }

    const counter = (unit.restartEpochs ?? []).length;
    const delayMs = (unit.restartSec ?? DEFAULT_RESTART_SEC) * 1000;
    this.services.scheduleAutoRestart(unit.name, counter, delayMs);
    const timer = setTimeout(() => {
      this.pendingTimers.delete(timer);
      this.services.completeAutoRestart(unit.name);
    }, delayMs);
    if (typeof (timer as unknown as { unref?: () => void }).unref === 'function') {
      (timer as unknown as { unref: () => void }).unref();
    }
    this.pendingTimers.add(timer);
  }

  private startLimitReached(unit: LinuxService): boolean {
    const burst = unit.startLimitBurst ?? DEFAULT_START_LIMIT_BURST;
    const intervalMs = (unit.startLimitIntervalSec ?? DEFAULT_START_LIMIT_INTERVAL_SEC) * 1000;
    const now = simulationNowMs();
    const epochs = (unit.restartEpochs ?? []).filter((t) => now - t <= intervalMs);
    if (epochs.length >= burst) {
      unit.restartEpochs = epochs;
      return true;
    }
    epochs.push(now);
    unit.restartEpochs = epochs;
    return false;
  }
}
