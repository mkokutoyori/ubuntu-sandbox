import type { LinuxProcess } from '../process/LinuxProcess';
import { RLIM_INFINITY, RLIMIT_RESOURCES, serviceRlimits, setClosestRlimit, type Rlimit, type RlimitResource } from '../limits/ResourceLimits';
import { EXIT_LIMITS } from './ExitStatus';
import { parseSize } from './ParseSize';
import { parseSec, parseTime } from './SystemdTime';
import type { UnitSettingReader } from './properties/UnitSettingReader';
import type { SchedulingRefusal } from './UnitScheduling';

const USEC_PER_SEC = 1_000_000;
const HIGHEST_NICE_LIMIT = 40;
const NICE_ORIGIN = 20;
const LIMIT_PREFIX = 'Limit';

const KEYS: ReadonlyMap<string, RlimitResource> = new Map(RLIMIT_RESOURCES.map((resource) => [`${LIMIT_PREFIX}${resource.toUpperCase()}`, resource]));
const unsigned = (text: string): number | null => (/^\s*\+?\d+$/.test(text) ? Number(text) : null);

function parseNice(text: string): number | null {
  const sign = /^[-+]/.exec(text)?.[0];
  const value = unsigned(sign === undefined ? text : text.slice(1));
  if (value === null) return null;
  if (sign === undefined) return value > HIGHEST_NICE_LIMIT ? null : value;
  if (sign === '-') return value > NICE_ORIGIN ? null : NICE_ORIGIN + value;
  return value >= NICE_ORIGIN ? null : NICE_ORIGIN - value;
}

function parseSpan(parsed: ReturnType<typeof parseTime>, unit: number): number | null {
  return parsed.ok ? Math.ceil(parsed.usec / unit) : null;
}

function parseOne(resource: RlimitResource, text: string): number | null {
  if (text === 'infinity' && resource !== 'nice') return RLIM_INFINITY;
  switch (resource) {
    case 'cpu': return parseSpan(parseSec(text), USEC_PER_SEC);
    case 'rttime': return parseSpan(parseTime(text, 1), 1);
    case 'nice': return parseNice(text);
    case 'nofile': case 'nproc': case 'locks': case 'sigpending': case 'rtprio': return unsigned(text);
    default: return parseSize(text, 1024);
  }
}

export function parseUnitLimit(resource: RlimitResource, value: string): Rlimit | null {
  const parts = value.split(':');
  if (parts.length > 2) return null;
  const soft = parseOne(resource, parts[0]);
  const hard = parts.length === 1 ? soft : parseOne(resource, parts[1]);
  return soft === null || hard === null || soft > hard ? null : { soft, hard };
}

export function unitLimits(settings: UnitSettingReader): ReadonlyMap<RlimitResource, Rlimit> {
  const limits = new Map<RlimitResource, Rlimit>();
  for (const { key, value } of settings.assignmentsOf([...KEYS.keys()])) {
    const resource = KEYS.get(key)!;
    const limit = value === '' ? null : parseUnitLimit(resource, value);
    if (value === '') limits.delete(resource);
    else if (limit !== null) limits.set(resource, limit);
  }
  return limits;
}

function limitNamed(limits: ReadonlyMap<RlimitResource, Rlimit>, name: string): number {
  const soft = name.endsWith('Soft');
  const limit = limits.get((soft ? name.slice(0, -'Soft'.length) : name).toLowerCase() as RlimitResource);
  return (soft ? limit?.soft : limit?.hard) ?? RLIM_INFINITY;
}

export function defaultLimit(property: string): number {
  return limitNamed(serviceRlimits(), property.slice(`Default${LIMIT_PREFIX}`.length));
}

export function unitLimit(settings: UnitSettingReader, property: string): number {
  return limitNamed(new Map([...serviceRlimits(), ...unitLimits(settings)]), property.slice(LIMIT_PREFIX.length));
}

export function applyUnitLimits(process: LinuxProcess, settings: UnitSettingReader): SchedulingRefusal | null {
  for (const [resource, limit] of unitLimits(settings)) {
    const errno = setClosestRlimit(process.rlimits, resource, limit);
    if (errno !== null) return { step: EXIT_LIMITS, errno, explanation: `Failed to adjust resource limit RLIMIT_${resource.toUpperCase()}` };
  }
  return null;
}
