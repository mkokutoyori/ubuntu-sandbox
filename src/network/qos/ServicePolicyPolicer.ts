import { simulationNowMs } from '@/network/core/SystemClock';
import type { ClassMap, PolicyMap, PolicyMapAction, PolicyMapClass } from '@/network/devices/router/security/CiscoSecurityConfig';

export interface ServicePolicyHost {
  policyMap(name: string): PolicyMap | undefined;
  classMap(name: string): ClassMap | undefined;
  accessListPermits(reference: string, packet: unknown): boolean;
}

export interface PolicerCounters {
  conformedPackets: number;
  conformedBytes: number;
  exceededPackets: number;
  exceededBytes: number;
}

interface Bucket extends PolicerCounters {
  tokens: number;
  lastRefillMs: number;
  readonly bitsPerSecond: number;
  readonly burstBytes: number;
  readonly conformTransmits: boolean;
  readonly exceedTransmits: boolean;
}

export const CONTROL_PLANE = 'control-plane';

export const MINIMUM_BURST_BYTES = 1500;

export interface PolicerSpec {
  readonly bitsPerSecond: number;
  readonly burstBytes: number;
  readonly conformTransmits: boolean;
  readonly exceedTransmits: boolean;
}

export function parsePoliceAction(action: PolicyMapAction): PolicerSpec | null {
  if (action.kind !== 'police') return null;
  const bitsPerSecond = /^\d+$/.test(action.args[0] ?? '') ? Number(action.args[0]) : NaN;
  if (!Number.isFinite(bitsPerSecond) || bitsPerSecond <= 0) return null;
  const burst = /^\d+$/.test(action.args[1] ?? '') ? Number(action.args[1]) : Math.max(MINIMUM_BURST_BYTES, Math.floor(bitsPerSecond / 32));
  const wordAfter = (keyword: string): string | undefined => {
    const at = action.args.findIndex((word) => word.toLowerCase() === keyword);
    return at < 0 ? undefined : action.args[at + 1]?.toLowerCase();
  };
  return {
    bitsPerSecond, burstBytes: burst,
    conformTransmits: (wordAfter('conform-action') ?? 'transmit') === 'transmit',
    exceedTransmits: (wordAfter('exceed-action') ?? 'drop') === 'transmit',
  };
}

export class ServicePolicyPolicer {
  private readonly buckets = new Map<string, Bucket>();

  constructor(private readonly host: ServicePolicyHost) {}

  classify(policy: PolicyMap, packet: unknown): PolicyMapClass | null {
    for (const policyClass of policy.classes) {
      if (policyClass.kind === 'class-default') continue;
      if (this.classMatches(policyClass.className, packet)) return policyClass;
    }
    return policy.classes.find((policyClass) => policyClass.kind === 'class-default') ?? null;
  }

  police(attachment: string, policyName: string, packet: unknown, bytes: number, now: number = simulationNowMs()): boolean {
    const policy = this.host.policyMap(policyName);
    if (policy === undefined) return true;
    const policyClass = this.classify(policy, packet);
    if (policyClass === null) return true;
    if (policyClass.actions.some((candidate) => candidate.kind === 'drop')) return false;
    const action = policyClass.actions.find((candidate) => candidate.kind === 'police');
    const spec = action === undefined ? null : parsePoliceAction(action);
    if (spec === null) return true;
    const key = `${attachment}|${policyName}|${policyClass.className}`;
    let bucket = this.buckets.get(key);
    if (bucket === undefined) {
      bucket = { ...spec, tokens: spec.burstBytes, lastRefillMs: now, conformedPackets: 0, conformedBytes: 0, exceededPackets: 0, exceededBytes: 0 };
      this.buckets.set(key, bucket);
    }
    bucket.tokens = Math.min(bucket.burstBytes, bucket.tokens + (bucket.bitsPerSecond / 8) * (Math.max(0, now - bucket.lastRefillMs) / 1000));
    bucket.lastRefillMs = now;
    if (bucket.tokens >= bytes) {
      bucket.tokens -= bytes;
      bucket.conformedPackets++;
      bucket.conformedBytes += bytes;
      return bucket.conformTransmits;
    }
    bucket.exceededPackets++;
    bucket.exceededBytes += bytes;
    return bucket.exceedTransmits;
  }

  counters(attachment: string, policyName: string, className: string): PolicerCounters | null {
    return this.buckets.get(`${attachment}|${policyName}|${className}`) ?? null;
  }

  reset(attachment: string): void {
    for (const key of [...this.buckets.keys()]) if (key.startsWith(`${attachment}|`)) this.buckets.delete(key);
  }

  private classMatches(className: string, packet: unknown): boolean {
    const map = this.host.classMap(className);
    if (map === undefined || map.matches.length === 0) return false;
    const results = map.matches.map((match) => {
      if (match.kind === 'any') return true;
      if (match.kind === 'access-group-name' || match.kind === 'access-group-num') {
        return match.value !== undefined && this.host.accessListPermits(match.value, packet);
      }
      return false;
    });
    return map.matchAll ? results.every(Boolean) : results.some(Boolean);
  }
}
