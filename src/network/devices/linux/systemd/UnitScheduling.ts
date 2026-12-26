import type { Errno } from '@/network/core/Errno';
import type { LinuxProcess } from '../process/LinuxProcess';
import {
  IO_CLASSES, PRIORITY_RANGES, setAffinity, setIoPriority, setNice, setOomScoreAdjust, setScheduler, type SchedulingPolicy,
} from '../process/tools/SchedulingCalls';
import { parseCpuList } from '../process/tools/CpuSet';
import { parseBoolean } from './ConfigFiles';
import { EXIT_CPUAFFINITY, EXIT_IOPRIO, EXIT_OOM_ADJUST, EXIT_SETSCHEDULER } from './ExitStatus';
import { safeAtoi } from './SafeNumbers';
import type { UnitSettingReader } from './properties/UnitSettingReader';

const MANAGER_UID = 0;
const CPU_SETSIZE = 1024;
const NICE_RANGE = [-20, 19] as const;
const OOM_SCORE_ADJUST_RANGE = [-1000, 1000] as const;
const IO_PRIORITY_RANGE = [0, 7] as const;
const POLICY_NAMES = ['other', 'fifo', 'rr', 'batch', '', 'idle'];
const POLICIES: readonly (SchedulingPolicy | null)[] = ['SCHED_OTHER', 'SCHED_FIFO', 'SCHED_RR', 'SCHED_BATCH', null, 'SCHED_IDLE'];
const NO_DEADLINE = { runtime: 0, deadline: 0, period: 0 };

export interface UnitScheduling {
  readonly nice: number | null;
  readonly oomScoreAdjust: number | null;
  readonly io: { readonly ioClass: number; readonly data: number } | null;
  readonly cpu: { readonly policy: number; readonly priority: number } | null;
  readonly resetOnFork: boolean;
  readonly cpus: readonly number[] | null;
}

export interface SchedulingRefusal {
  readonly step: number;
  readonly errno: Errno;
  readonly explanation: string;
}

const within = (value: string, [lowest, highest]: readonly [number, number]): number | null => {
  const parsed = safeAtoi(value);
  return typeof parsed === 'number' && parsed >= lowest && parsed <= highest ? parsed : null;
};

function indexIn(names: readonly string[], value: string): number | null {
  const index = value === '' ? -1 : names.indexOf(value);
  if (index >= 0) return index;
  const number = safeAtoi(value);
  return typeof number === 'number' && number >= 0 && number < names.length ? number : null;
}

export function unitScheduling(settings: UnitSettingReader): UnitScheduling {
  let nice: number | null = null;
  let oomScoreAdjust: number | null = null;
  let io: UnitScheduling['io'] = null;
  let cpu: UnitScheduling['cpu'] = null;
  let resetOnFork = false;
  const readers: Readonly<Record<string, (value: string) => void>> = {
    Nice: (value) => { nice = value === '' ? null : within(value, NICE_RANGE) ?? nice; },
    OOMScoreAdjust: (value) => { oomScoreAdjust = value === '' ? null : within(value, OOM_SCORE_ADJUST_RANGE) ?? oomScoreAdjust; },
    IOSchedulingClass: (value) => {
      const ioClass = indexIn(IO_CLASSES, value);
      if (value === '') io = null;
      else if (ioClass !== null) io = { ioClass, data: io?.data ?? 0 };
    },
    IOSchedulingPriority: (value) => {
      const data = within(value, IO_PRIORITY_RANGE);
      if (value === '') io = null;
      else if (data !== null) io = { ioClass: io?.ioClass ?? IO_CLASSES.indexOf('best-effort'), data };
    },
    CPUSchedulingPolicy: (value) => {
      const policy = indexIn(POLICY_NAMES, value);
      if (value === '') cpu = null;
      else if (policy !== null) {
        const [lowest, highest] = rangeOf(policy);
        cpu = { policy, priority: Math.min(highest, Math.max(lowest, cpu?.priority ?? 0)) };
      }
    },
    CPUSchedulingPriority: (value) => {
      const policy = cpu?.policy ?? 0;
      const priority = within(value, rangeOf(policy));
      if (priority !== null) cpu = { policy, priority };
    },
    CPUSchedulingResetOnFork: (value) => { resetOnFork = parseBoolean(value) ?? resetOnFork; },
  };
  for (const { key, value } of settings.assignmentsOf(Object.keys(readers))) readers[key](value);
  const affinity = settings.text('CPUAffinity') === 'numa' ? '' : settings.cpuSet('CPUAffinity');
  return { nice, oomScoreAdjust, io, cpu, resetOnFork, cpus: affinity === '' ? null : parseCpuList(affinity.replace(/ /g, ','), CPU_SETSIZE) };
}

function rangeOf(policy: number): readonly [number, number] {
  const named = POLICIES[policy];
  return named === null || named === undefined ? [0, 0] : PRIORITY_RANGES[named];
}

export function applyUnitScheduling(process: LinuxProcess, wanted: UnitScheduling, cpuCount: number, renice: (pid: number, nice: number) => void): SchedulingRefusal | null {
  const { nice, oomScoreAdjust, io, cpu, cpus, resetOnFork } = wanted;
  if (oomScoreAdjust !== null) {
    const errno = setOomScoreAdjust(MANAGER_UID, process, oomScoreAdjust);
    if (errno !== null) return { step: EXIT_OOM_ADJUST, errno, explanation: 'Failed to adjust OOM setting' };
  }
  if (nice !== null) setNice(MANAGER_UID, [process], nice, renice);
  if (cpu !== null) {
    const policy = POLICIES[cpu.policy];
    const errno = policy === null ? 'EINVAL' : setScheduler(MANAGER_UID, process, { policy, priority: cpu.priority, resetOnFork, deadline: NO_DEADLINE });
    if (errno !== null) return { step: EXIT_SETSCHEDULER, errno, explanation: 'Failed to set up CPU scheduling' };
  }
  if (cpus !== null) {
    const errno = setAffinity(MANAGER_UID, process, cpus, cpuCount);
    if (errno !== null) return { step: EXIT_CPUAFFINITY, errno, explanation: 'Failed to set up CPU affinity' };
  }
  if (io !== null) {
    const errno = setIoPriority(MANAGER_UID, [process], io.ioClass, io.data);
    if (errno !== null) return { step: EXIT_IOPRIO, errno, explanation: 'Failed to set up IO scheduling priority' };
  }
  return null;
}
