import { simulationNowMs } from '@/network/core/SystemClock';

import type { IEventBus, Unsubscribe } from '@/events/EventBus';
import type { LinuxServiceManager } from '../LinuxServiceManager';
import { DEFAULT_RESTART_SEC, endsDaemonCleanly, holdsExit, restartsAfter, startLimitReached, type MainExit } from '../systemd/RestartPolicy';
import { exitOfDaemon } from '../process/SignalHandlers';
import type { ExitStatusSet } from '../systemd/ServiceSettings';
import type { ServiceResult } from '../systemd/ServiceRun';
import type { UnitTimers } from '../systemd/ServiceRuns';

function resultOf(exit: MainExit, success: ExitStatusSet | undefined): ServiceResult {
  if (holdsExit(success, exit)) return 'success';
  if (exit.signal !== undefined) return endsDaemonCleanly(exit.signal) ? 'success' : 'signal';
  return (exit.code ?? 0) === 0 ? 'success' : 'exit-code';
}

export class LinuxServiceSupervisor {
  private readonly off: Unsubscribe;
  private readonly pendingRestarts = new Set<() => void>();

  constructor(
    bus: IEventBus,
    private readonly services: LinuxServiceManager,
    private readonly deviceId: string,
    private readonly after: UnitTimers['after'],
  ) {
    this.off = bus.subscribe('linux.process.exited', (event) => {
      const { deviceId, pid, comm, signal, exitCode } = event.payload;
      if (deviceId !== this.deviceId) return;
      this.onMainProcessExit(pid, exitOfDaemon(comm, { code: exitCode, signal }));
    });
  }

  dispose(): void {
    this.off();
    for (const cancel of this.pendingRestarts) cancel();
    this.pendingRestarts.clear();
  }

  private onMainProcessExit(pid: number, exit: MainExit): void {
    const unit = this.services.findByMainPid(pid);
    if (!unit) this.services.noteWorkerExited(pid);
    if (!unit || unit.state !== 'active' || this.services.runsForReal(unit)) return;

    this.services.noteMainExited(unit.name, { code: exit.code, signal: exit.signal });

    const result = this.services.wasKilledForMemory(pid) ? 'oom-kill' : resultOf(exit, unit.settings?.successStatus);
    if (!restartsAfter(unit, result)) {
      if (result === 'success') {
        this.services.deactivateAfterExit(unit.name);
      } else {
        this.services.markFailed(unit.name, result);
      }
      return;
    }

    if (startLimitReached(unit, simulationNowMs())) {
      this.services.hitStartLimit(unit.name, result);
      return;
    }

    const counter = (unit.restartEpochs ?? []).length;
    const delaySeconds = unit.restartSec ?? DEFAULT_RESTART_SEC;
    this.services.scheduleAutoRestart(unit.name, counter, delaySeconds * 1000, result);
    const cancel = this.after(delaySeconds, () => {
      this.pendingRestarts.delete(cancel);
      this.services.completeAutoRestart(unit.name);
    });
    this.pendingRestarts.add(cancel);
  }
}
