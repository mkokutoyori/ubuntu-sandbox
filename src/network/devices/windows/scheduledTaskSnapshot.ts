import { likeDate } from '@/powershell/runtime/dotnetDateTime';
import type { WinScheduledTask } from './WinSystemCommands';

type TaskMoment = 'runAt' | 'lastRunTime' | 'startDate';

export type ScheduledTaskSnapshot = Omit<WinScheduledTask, TaskMoment | 'instance'> & { readonly [K in TaskMoment]?: number };

export function captureScheduledTasks(tasks: ReadonlyMap<string, WinScheduledTask>): ScheduledTaskSnapshot[] {
  return [...tasks.values()].map(({ runAt, lastRunTime, startDate, instance: _running, ...definition }) => ({
    ...definition,
    ...(runAt ? { runAt: runAt.getTime() } : {}),
    ...(lastRunTime ? { lastRunTime: lastRunTime.getTime() } : {}),
    ...(startDate ? { startDate: startDate.getTime() } : {}),
  }));
}

export function restoreScheduledTask(snapshot: ScheduledTaskSnapshot, now: Date): WinScheduledTask {
  const { runAt, lastRunTime, startDate, ...definition } = snapshot;
  const moment = (epochMs: number | undefined): Date | undefined => (epochMs === undefined ? undefined : likeDate(now, epochMs));
  return {
    ...definition,
    runAt: moment(runAt === undefined ? undefined : nextOccurrence(runAt, definition.intervalMs, now.getTime())),
    lastRunTime: moment(lastRunTime),
    startDate: moment(startDate),
  };
}

function nextOccurrence(runAt: number, intervalMs: number | undefined, now: number): number {
  if (intervalMs === undefined || intervalMs <= 0) return runAt;
  const sinceLast = (((now - runAt) % intervalMs) + intervalMs) % intervalMs;
  return now + intervalMs - sinceLast;
}
