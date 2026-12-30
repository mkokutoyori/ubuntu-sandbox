import type { AceInheritFlag } from '../WindowsFileSystem';

export type IntegrityLevel = 'low' | 'medium' | 'high' | 'system';

export interface MandatoryLabel {
  readonly level: IntegrityLevel;
  readonly inherit?: readonly AceInheritFlag[];
  readonly inherited?: boolean;
}

export interface LabelIdentity {
  readonly sid: string;
  readonly name: string;
}

const LEVEL_RIDS: Readonly<Record<IntegrityLevel, number>> = { low: 4096, medium: 8192, high: 12288, system: 16384 };
const DEFAULT_OBJECT_LEVEL: IntegrityLevel = 'medium';
const SYSTEM_IDENTITIES: readonly string[] = ['system', 'local service', 'network service'];
const ELEVATED_IDENTITY = 'administrators';

export function labelIdentity(level: IntegrityLevel): LabelIdentity {
  return { sid: `S-1-16-${LEVEL_RIDS[level]}`, name: `Mandatory Label\\${level[0].toUpperCase()}${level.slice(1)} Mandatory Level` };
}

export function dominates(subject: IntegrityLevel, object: IntegrityLevel): boolean {
  return LEVEL_RIDS[subject] >= LEVEL_RIDS[object];
}

export function objectLevel(label: MandatoryLabel | null): IntegrityLevel {
  return label === null || (label.inherit ?? []).includes('IO') ? DEFAULT_OBJECT_LEVEL : label.level;
}

export function subjectLevel(identities: ReadonlySet<string>): IntegrityLevel {
  if (SYSTEM_IDENTITIES.some((name) => identities.has(name))) return 'system';
  return identities.has(ELEVATED_IDENTITY) ? 'high' : 'medium';
}
