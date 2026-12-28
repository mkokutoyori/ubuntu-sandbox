import type { ServiceState } from '../../os/OSService';

export interface UnitTimestamps {
  inactiveExitUsec?: number;
  inactiveExitJournalMark?: number;
  activeEnterUsec?: number;
  activeExitUsec?: number;
  inactiveEnterUsec?: number;
}

export const isInactiveOrFailed = (state: ServiceState): boolean => state === 'inactive' || state === 'failed';
const isActiveOrReloading = (state: ServiceState): boolean => state === 'active';

export function stampUnitTransition(
  timestamps: UnitTimestamps, from: ServiceState, to: ServiceState, nowUsec: number, journalMark?: number, inactiveExitStamped = false,
): void {
  if (isInactiveOrFailed(from) && !isInactiveOrFailed(to)) {
    if (!inactiveExitStamped) {
      timestamps.inactiveExitUsec = nowUsec;
      timestamps.inactiveExitJournalMark = journalMark;
    }
  } else if (!isInactiveOrFailed(from) && isInactiveOrFailed(to)) timestamps.inactiveEnterUsec = nowUsec;
  if (!isActiveOrReloading(from) && isActiveOrReloading(to)) timestamps.activeEnterUsec = nowUsec;
  else if (isActiveOrReloading(from) && !isActiveOrReloading(to)) timestamps.activeExitUsec = nowUsec;
}

export const earlierBy = (usec: number, at: number | undefined): number | undefined => (at === undefined ? undefined : at - usec);

export function unitTransitionsEarlier(timestamps: UnitTimestamps, byUsec: number): UnitTimestamps {
  return {
    ...timestamps,
    inactiveExitUsec: earlierBy(byUsec, timestamps.inactiveExitUsec),
    activeEnterUsec: earlierBy(byUsec, timestamps.activeEnterUsec),
    activeExitUsec: earlierBy(byUsec, timestamps.activeExitUsec),
    inactiveEnterUsec: earlierBy(byUsec, timestamps.inactiveEnterUsec),
  };
}

export function statusTimestampUsec(timestamps: UnitTimestamps, state: ServiceState): number | undefined {
  if (state === 'active') return timestamps.activeEnterUsec;
  if (isInactiveOrFailed(state)) return timestamps.inactiveEnterUsec;
  if (state === 'activating') return timestamps.inactiveExitUsec;
  return timestamps.activeExitUsec;
}
