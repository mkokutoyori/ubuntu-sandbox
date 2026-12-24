import { likeDate } from '@/powershell/runtime/dotnetDateTime';
import type { WinScheduledTask } from './WinSystemCommands';

type TaskInstants = Pick<WinScheduledTask, 'runAt' | 'lastRunTime' | 'startDate'>;

export type ScheduledTaskSnapshot = Omit<WinScheduledTask, keyof TaskInstants | 'instance'> & { readonly [K in keyof TaskInstants]?: string | number };

const written = (instant: Date | undefined): string | undefined => instant?.toISOString();

export function snapshotScheduledTask({ instance: _running, runAt, lastRunTime, startDate, ...task }: WinScheduledTask): ScheduledTaskSnapshot {
  return { ...task, runAt: written(runAt), lastRunTime: written(lastRunTime), startDate: written(startDate) };
}

export function scheduledTaskOf({ runAt, lastRunTime, startDate, ...task }: ScheduledTaskSnapshot, now: Date): WinScheduledTask {
  const read = (instant: string | number | undefined): Date | undefined => (instant === undefined ? undefined : likeDate(now, new Date(instant).getTime()));
  const due = read(runAt);
  const missedForGood = due !== undefined && task.intervalMs === undefined && due.getTime() <= now.getTime();
  return {
    ...task,
    runAt: missedForGood ? undefined : due && likeDate(now, nextOccurrence(due.getTime(), task.intervalMs, now.getTime())),
    ...(missedForGood ? { missedRuns: (task.missedRuns ?? 0) + 1 } : {}),
    lastRunTime: read(lastRunTime),
    startDate: read(startDate),
    ...(task.lastResult === undefined ? {} : { lastResult: Number(task.lastResult) }),
  };
}

function nextOccurrence(runAt: number, intervalMs: number | undefined, now: number): number {
  if (intervalMs === undefined || intervalMs <= 0) return runAt;
  const sinceLast = (((now - runAt) % intervalMs) + intervalMs) % intervalMs;
  return now + intervalMs - sinceLast;
}
