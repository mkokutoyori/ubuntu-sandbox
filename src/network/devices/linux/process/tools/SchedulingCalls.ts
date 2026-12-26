import type { Errno } from '@/network/core/Errno';
import { rlimitOf } from '../../limits/ResourceLimits';
import type { LinuxProcess } from '../LinuxProcess';

const HIGHEST_REALTIME_PRIORITY = 99;
const IO_PRIORITY_LEVELS = 8;
const DEADLINE_RUNTIME_MIN_NS = 1024;
const DEADLINE_PERIOD_MIN_NS = 100_000;
const DEADLINE_PERIOD_MAX_NS = (1 << 22) * 1000;
const OOM_ADJ_MIN = -1000;
const OOM_ADJ_MAX = 1000;
const OOM_ADJ_SCALE = 1000;

export type SchedulingPolicy = 'SCHED_OTHER' | 'SCHED_FIFO' | 'SCHED_RR' | 'SCHED_BATCH' | 'SCHED_IDLE' | 'SCHED_DEADLINE';

export const PRIORITY_RANGES: Readonly<Record<SchedulingPolicy, readonly [number, number]>> = {
  SCHED_OTHER: [0, 0],
  SCHED_FIFO: [1, HIGHEST_REALTIME_PRIORITY],
  SCHED_RR: [1, HIGHEST_REALTIME_PRIORITY],
  SCHED_BATCH: [0, 0],
  SCHED_IDLE: [0, 0],
  SCHED_DEADLINE: [0, 0],
};

export const IO_CLASSES = ['none', 'realtime', 'best-effort', 'idle'] as const;
export type IoClass = typeof IO_CLASSES[number];

export interface DeadlineParameters {
  readonly runtime: number;
  readonly deadline: number;
  readonly period: number;
}

export interface SchedulerRequest {
  readonly policy: SchedulingPolicy;
  readonly priority: number;
  readonly resetOnFork: boolean;
  readonly deadline: DeadlineParameters;
}

const isRealtime = (policy: string): boolean => policy === 'SCHED_FIFO' || policy === 'SCHED_RR';
const mayReachNice = (process: LinuxProcess, nice: number): boolean => 20 - nice <= rlimitOf(process.rlimits, 'nice').soft;
const owns = (uid: number, process: LinuxProcess): boolean => uid === 0 || process.uid === uid;

function deadlineIsValid({ runtime, deadline, period }: DeadlineParameters): boolean {
  const length = period === 0 ? deadline : period;
  return deadline !== 0 && runtime >= DEADLINE_RUNTIME_MIN_NS && deadline >= runtime && length >= deadline
    && length >= DEADLINE_PERIOD_MIN_NS && length <= DEADLINE_PERIOD_MAX_NS;
}

export function setScheduler(uid: number, process: LinuxProcess | undefined, request: SchedulerRequest): Errno | null {
  if (process === undefined) return 'ESRCH';
  const { policy, priority } = request;
  if (priority > HIGHEST_REALTIME_PRIORITY || priority < 0) return 'EINVAL';
  if (policy === 'SCHED_DEADLINE' && !deadlineIsValid(request.deadline)) return 'EINVAL';
  if (isRealtime(policy) !== (priority !== 0)) return 'EINVAL';
  if (uid !== 0) {
    const highestPriority = rlimitOf(process.rlimits, 'rtprio').soft;
    if (isRealtime(policy) && ((policy !== process.schedPolicy && highestPriority === 0)
      || (priority > process.rtPriority && priority > highestPriority))) return 'EPERM';
    if (policy === 'SCHED_DEADLINE') return 'EPERM';
    if (process.schedPolicy === 'SCHED_IDLE' && policy !== 'SCHED_IDLE' && !mayReachNice(process, process.nice)) return 'EPERM';
    if (!owns(uid, process)) return 'EPERM';
    if (process.schedResetOnFork && !request.resetOnFork) return 'EPERM';
  }
  process.schedPolicy = policy;
  process.rtPriority = priority;
  process.schedResetOnFork = request.resetOnFork;
  process.schedDeadline = policy === 'SCHED_DEADLINE' ? request.deadline : null;
  return null;
}

export function setAffinity(uid: number, process: LinuxProcess | undefined, cpus: readonly number[], cpuCount: number): Errno | null {
  if (process === undefined) return 'ESRCH';
  if (!owns(uid, process)) return 'EPERM';
  const present = cpus.filter((cpu) => cpu < cpuCount);
  if (present.length === 0) return 'EINVAL';
  process.cpuAffinity = present.length === cpuCount ? undefined : present;
  return null;
}

export function setIoPriority(uid: number, targets: readonly LinuxProcess[], ioClass: number, data: number): Errno | null {
  const name: IoClass | undefined = IO_CLASSES[ioClass];
  if (name === undefined) return 'EINVAL';
  if (name === 'realtime' && uid !== 0) return 'EPERM';
  if ((name === 'realtime' || name === 'best-effort') && (data < 0 || data >= IO_PRIORITY_LEVELS)) return 'EINVAL';
  if (name === 'none' && data !== 0) return 'EINVAL';
  if (targets.length === 0) return 'ESRCH';
  for (const process of targets) {
    if (!owns(uid, process)) return 'EPERM';
    process.ioClass = name;
    process.ioClassData = data;
  }
  return null;
}

export function setNice(uid: number, targets: readonly LinuxProcess[], nice: number, apply: (pid: number, nice: number) => void): Errno | null {
  let failure: Errno | null = targets.length === 0 ? 'ESRCH' : null;
  for (const process of targets) {
    if (!owns(uid, process)) failure = 'EPERM';
    else if (nice < process.nice && uid !== 0 && !mayReachNice(process, nice)) failure = 'EACCES';
    else apply(process.pid, nice);
  }
  return failure;
}

export function setOomScoreAdjust(uid: number, process: LinuxProcess | undefined, value: number): Errno | null {
  if (process === undefined) return 'ENOENT';
  if (!owns(uid, process)) return 'EACCES';
  if (value < OOM_ADJ_MIN || value > OOM_ADJ_MAX) return 'EINVAL';
  if (uid !== 0 && value < process.oomScoreAdjMin) return 'EACCES';
  process.oomScoreAdj = value;
  if (uid === 0) process.oomScoreAdjMin = value;
  return null;
}

export function oomScoreOf(adjust: number, residentPages: number | null, totalPages: number): number {
  if (residentPages === null || adjust === OOM_ADJ_MIN) return 0;
  const badness = residentPages + adjust * Math.trunc(totalPages / OOM_ADJ_SCALE);
  return Math.trunc((1000 + Math.trunc((badness * 1000) / totalPages)) * 2 / 3);
}
