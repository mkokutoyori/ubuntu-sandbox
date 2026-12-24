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
    runAt: missedForGood ? undefined : due,
    ...(missedForGood ? { missedRuns: (task.missedRuns ?? 0) + 1 } : {}),
    lastRunTime: read(lastRunTime),
    startDate: read(startDate),
    ...(task.lastResult === undefined ? {} : { lastResult: Number(task.lastResult) }),
  };
}
