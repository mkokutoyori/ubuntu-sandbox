import type { Errno } from '@/network/core/Errno';

export type RlimitResource =
  | 'cpu' | 'fsize' | 'data' | 'stack' | 'core' | 'rss' | 'nproc' | 'nofile' | 'memlock'
  | 'as' | 'locks' | 'sigpending' | 'msgqueue' | 'nice' | 'rtprio' | 'rttime';

export interface Rlimit {
  soft: number;
  hard: number;
}

export type ResourceLimits = Map<RlimitResource, Rlimit>;

interface KernelLimit {
  readonly resource: RlimitResource;
  readonly label: string;
  readonly unit: string | null;
  readonly initial: Readonly<Rlimit>;
}

export const RLIM_INFINITY = Number.POSITIVE_INFINITY;
export const NR_OPEN = 1_048_576;
export const DEFAULT_TASK_LIMIT = 15_730;
const SERVICE_NOFILE: Readonly<Rlimit> = { soft: 1024, hard: 524_288 };
const UNBOUNDED: Readonly<Rlimit> = { soft: RLIM_INFINITY, hard: RLIM_INFINITY };
const both = (value: number): Readonly<Rlimit> => ({ soft: value, hard: value });

const KERNEL_LIMITS: readonly KernelLimit[] = [
  { resource: 'cpu', label: 'Max cpu time', unit: 'seconds', initial: UNBOUNDED },
  { resource: 'fsize', label: 'Max file size', unit: 'bytes', initial: UNBOUNDED },
  { resource: 'data', label: 'Max data size', unit: 'bytes', initial: UNBOUNDED },
  { resource: 'stack', label: 'Max stack size', unit: 'bytes', initial: { soft: 8_388_608, hard: RLIM_INFINITY } },
  { resource: 'core', label: 'Max core file size', unit: 'bytes', initial: { soft: 0, hard: RLIM_INFINITY } },
  { resource: 'rss', label: 'Max resident set', unit: 'bytes', initial: UNBOUNDED },
  { resource: 'nproc', label: 'Max processes', unit: 'processes', initial: both(DEFAULT_TASK_LIMIT) },
  { resource: 'nofile', label: 'Max open files', unit: 'files', initial: { soft: 1024, hard: NR_OPEN } },
  { resource: 'memlock', label: 'Max locked memory', unit: 'bytes', initial: both(67_108_864) },
  { resource: 'as', label: 'Max address space', unit: 'bytes', initial: UNBOUNDED },
  { resource: 'locks', label: 'Max file locks', unit: 'locks', initial: UNBOUNDED },
  { resource: 'sigpending', label: 'Max pending signals', unit: 'signals', initial: both(DEFAULT_TASK_LIMIT) },
  { resource: 'msgqueue', label: 'Max msgqueue size', unit: 'bytes', initial: both(819_200) },
  { resource: 'nice', label: 'Max nice priority', unit: null, initial: both(0) },
  { resource: 'rtprio', label: 'Max realtime priority', unit: null, initial: both(0) },
  { resource: 'rttime', label: 'Max realtime timeout', unit: 'us', initial: UNBOUNDED },
];

export const RLIMIT_RESOURCES: readonly RlimitResource[] = KERNEL_LIMITS.map(({ resource }) => resource);

export function defaultRlimits(): ResourceLimits {
  return new Map(KERNEL_LIMITS.map(({ resource, initial }) => [resource, { ...initial }]));
}

export function serviceRlimits(): ResourceLimits {
  return defaultRlimits().set('nofile', { ...SERVICE_NOFILE });
}

export function initRlimits(): ResourceLimits {
  return defaultRlimits().set('nofile', { ...both(NR_OPEN) });
}

export function copyRlimits(limits: ReadonlyMap<RlimitResource, Rlimit>): ResourceLimits {
  return new Map([...limits].map(([resource, limit]) => [resource, { ...limit }]));
}

export function rlimitOf(limits: ReadonlyMap<RlimitResource, Rlimit>, resource: RlimitResource): Rlimit {
  return limits.get(resource) ?? { ...UNBOUNDED };
}

export function setRlimit(limits: ResourceLimits, resource: RlimitResource, wanted: Rlimit, privileged: boolean): Errno | null {
  if (wanted.soft > wanted.hard) return 'EINVAL';
  if (resource === 'nofile' && wanted.hard > NR_OPEN) return 'EPERM';
  if (wanted.hard > rlimitOf(limits, resource).hard && !privileged) return 'EPERM';
  limits.set(resource, { soft: wanted.soft, hard: wanted.hard });
  return null;
}

export function setClosestRlimit(limits: ResourceLimits, resource: RlimitResource, wanted: Rlimit): Errno | null {
  const refused = setRlimit(limits, resource, wanted, true);
  if (refused !== 'EPERM') return refused;
  const { hard } = rlimitOf(limits, resource);
  if (hard === RLIM_INFINITY) return refused;
  return setRlimit(limits, resource, { soft: Math.min(wanted.soft, hard), hard: Math.min(wanted.hard, hard) }, true);
}

const shown = (value: number): string => (value === RLIM_INFINITY ? 'unlimited' : String(value));

export function renderProcPidLimits(limits: ReadonlyMap<RlimitResource, Rlimit>): string {
  const row = (label: string, soft: string, hard: string): string => `${label.padEnd(25)} ${soft.padEnd(20)} ${hard.padEnd(20)} `;
  const lines = KERNEL_LIMITS.map(({ resource, label, unit }) => {
    const { soft, hard } = rlimitOf(limits, resource);
    return `${row(label, shown(soft), shown(hard))}${unit === null ? '' : unit.padEnd(10)}\n`;
  });
  return `${row('Limit', 'Soft Limit', 'Hard Limit')}${'Units'.padEnd(10)}\n${lines.join('')}`;
}

export function resourceLabelled(label: string): RlimitResource | undefined {
  return KERNEL_LIMITS.find((limit) => limit.label === label)?.resource;
}
