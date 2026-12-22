import type { ServiceResult } from './ServiceRun';

const DEFAULT_START_LIMIT_BURST = 5;
const DEFAULT_START_LIMIT_INTERVAL_SEC = 10;
export const DEFAULT_RESTART_SEC = 0.1;

export function restartsAfter(policy: string, result: ServiceResult): boolean {
  switch (policy) {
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
