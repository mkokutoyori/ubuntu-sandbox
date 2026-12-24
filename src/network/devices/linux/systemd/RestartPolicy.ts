import { isServiceResult, type ServiceResult } from './ServiceRun';
import type { ExitStatusSet, ServiceSettings } from './ServiceSettings';

const DEFAULT_START_LIMIT_BURST = 5;
const DEFAULT_START_LIMIT_INTERVAL_SEC = 10;
export const DEFAULT_RESTART_SEC = 0.1;

export interface MainExit {
  readonly code?: number;
  readonly signal?: string;
}

const CLEAN_DAEMON_SIGNALS: ReadonlySet<string> = new Set(['HUP', 'INT', 'TERM', 'PIPE']);

export const endsDaemonCleanly = (signal: string): boolean => CLEAN_DAEMON_SIGNALS.has(signal.replace(/^SIG/, ''));

export function holdsExit(set: ExitStatusSet | undefined, exit: MainExit | undefined): boolean {
  if (set === undefined || exit === undefined) return false;
  return exit.signal === undefined ? exit.code !== undefined && set.codes.has(exit.code) : set.signals.has(exit.signal.replace(/^SIG/, ''));
}

export interface RestartingUnit {
  readonly restart: string;
  readonly lastExit?: MainExit;
  readonly settings: ServiceSettings | undefined;
}

export function restartsAfter({ restart, lastExit, settings }: RestartingUnit, result: ServiceResult): boolean {
  if (holdsExit(settings?.restartPreventStatus, lastExit)) return false;
  if (holdsExit(settings?.restartForceStatus, lastExit)) return true;
  switch (restart) {
    case 'always': return true;
    case 'on-success': return result === 'success';
    case 'on-failure': return result !== 'success' && result !== 'exec-condition';
    case 'on-abnormal': return result !== 'success' && result !== 'exec-condition' && result !== 'exit-code';
    case 'on-abort': return result === 'signal' || result === 'core-dump';
    default: return false;
  }
}

export interface RateLimited {
  readonly startLimitBurst?: number;
  readonly startLimitIntervalSec?: number;
  restartEpochs?: number[];
}

export function startLimitReached(unit: RateLimited, now: number): boolean {
  const burst = unit.startLimitBurst ?? DEFAULT_START_LIMIT_BURST;
  const intervalMs = (unit.startLimitIntervalSec ?? DEFAULT_START_LIMIT_INTERVAL_SEC) * 1000;
  const epochs = (unit.restartEpochs ?? []).filter((at) => now - at <= intervalMs);
  unit.restartEpochs = epochs;
  if (epochs.length >= burst && intervalMs > 0) return true;
  epochs.push(now);
  return false;
}

export function startLimitResult({ failedReason = '' }: { readonly failedReason?: string }): ServiceResult {
  return isServiceResult(failedReason) ? failedReason : 'start-limit-hit';
}
