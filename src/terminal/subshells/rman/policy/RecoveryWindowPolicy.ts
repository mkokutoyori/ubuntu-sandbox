import { simulationNowMs } from '@/network/core/SystemClock';

import type { IRetentionPolicy, RetentionKind } from './IRetentionPolicy';
import { isKept } from '../catalog/keep';
import { RedundancyPolicy } from './RedundancyPolicy';
import type { BackupSet } from '../catalog/types';

export class RecoveryWindowPolicy implements IRetentionPolicy {
  readonly kind: RetentionKind = 'recovery_window';
  readonly value: number;

  constructor(days: number) {
    if (!Number.isInteger(days) || days < 1) {
      throw new Error(`RecoveryWindowPolicy: days must be >= 1 (got ${days})`);
    }
    this.value = days;
  }

  describe(): string { return `RECOVERY WINDOW OF ${this.value} DAYS`; }

  findObsolete(sets: ReadonlyArray<BackupSet>, nowMs: number = simulationNowMs()): BackupSet[] {
    const cutoff = nowMs - this.value * 86_400_000;
    const preWindow = sets.filter(set => !isKept(set, nowMs) && set.completionTime < cutoff);
    return new RedundancyPolicy(1).findObsolete(preWindow, nowMs);
  }
}
