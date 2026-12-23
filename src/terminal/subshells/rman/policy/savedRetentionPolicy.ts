import type { IRetentionPolicy, RetentionKind } from './IRetentionPolicy';
import { NonePolicy } from './NonePolicy';
import { RecoveryWindowPolicy } from './RecoveryWindowPolicy';
import { RedundancyPolicy } from './RedundancyPolicy';

export interface SavedRetentionPolicy {
  readonly kind: RetentionKind;
  readonly value: number | null;
}

export function savedRetentionPolicy(policy: IRetentionPolicy): SavedRetentionPolicy {
  return { kind: policy.kind, value: policy.value };
}

export function retentionPolicyFrom(saved: SavedRetentionPolicy): IRetentionPolicy {
  if (saved.kind === 'none') return new NonePolicy();
  if (saved.kind === 'recovery_window') return new RecoveryWindowPolicy(saved.value ?? 7);
  return new RedundancyPolicy(saved.value ?? 1);
}
