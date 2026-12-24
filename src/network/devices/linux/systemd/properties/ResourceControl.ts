import type { UnitSettingReader } from './UnitSettingReader';

const TASKS_SHARE_PERCENT = 15;

export interface MachineLimits {
  readonly memoryBytes: number;
  readonly tasks: number;
}

export interface ResourceControl {
  readonly memoryMin: number;
  readonly memoryLow: number;
  readonly memoryHigh: number;
  readonly memoryMax: number;
  readonly memorySwapMax: number;
  readonly memoryLimit: number;
  readonly tasksMax: number;
  readonly effectiveMemoryMax: number;
}

export function resourceControlOf(settings: UnitSettingReader, limits: MachineLimits): ResourceControl {
  const memory = (key: string, fallback: number): number => settings.size(key, fallback, limits.memoryBytes);
  const declared = {
    memoryMin: memory('MemoryMin', 0),
    memoryLow: memory('MemoryLow', 0),
    memoryHigh: memory('MemoryHigh', Infinity),
    memoryMax: memory('MemoryMax', Infinity),
    memorySwapMax: memory('MemorySwapMax', Infinity),
    memoryLimit: memory('MemoryLimit', Infinity),
    tasksMax: settings.size('TasksMax', Math.floor((limits.tasks * TASKS_SHARE_PERCENT) / 100), limits.tasks),
  };
  const unified = declared.memoryMin > 0 || declared.memoryLow > 0
    || [declared.memoryHigh, declared.memoryMax, declared.memorySwapMax].some(Number.isFinite);
  return { ...declared, effectiveMemoryMax: unified ? declared.memoryMax : declared.memoryLimit };
}
