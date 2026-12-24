import type { ArchivedLogRecord } from '../integration/IRmanOracleContext';
import type { BackupSet } from '../catalog/types';
import { isKept } from '../catalog/keep';
import type { IRetentionPolicy } from './IRetentionPolicy';

export interface Obsolescence {
  readonly sets: BackupSet[];
  readonly logs: ArchivedLogRecord[];
}

const holdsLogs = (set: BackupSet): boolean => set.type === 'ARCHIVELOG' && (set.archivedLogs?.length ?? 0) > 0;

function recoveryFloorScn(retained: ReadonlyArray<BackupSet>): number {
  const oldestPerFile = new Map<number, number>();
  for (const set of retained) {
    for (const entry of set.datafiles) {
      const known = oldestPerFile.get(entry.fileNo);
      if (known === undefined || entry.ckpScn.value < known) oldestPerFile.set(entry.fileNo, entry.ckpScn.value);
    }
  }
  return oldestPerFile.size === 0 ? 0 : Math.min(...oldestPerFile.values());
}

export function findObsolescence(
  policy: IRetentionPolicy, sets: ReadonlyArray<BackupSet>, logs: ReadonlyArray<ArchivedLogRecord>, nowMs: number,
): Obsolescence {
  const decided = policy.findObsolete(sets, nowMs);
  const byTime = (a: BackupSet, b: BackupSet): number => a.completionTime - b.completionTime || a.bsKey - b.bsKey;
  if (policy.kind === 'none') return { sets: decided.sort(byTime), logs: [] };
  const decidedData = decided.filter(set => !holdsLogs(set));
  const doomed = new Set(decidedData.map(set => set.bsKey));
  const floor = recoveryFloorScn(sets.filter(set => !doomed.has(set.bsKey) && !holdsLogs(set) && set.datafiles.length > 0));
  const windowEdge = policy.kind === 'recovery_window' ? nowMs - (policy.value ?? 0) * 86_400_000 : Infinity;
  const unneeded = (set: BackupSet): boolean => floor > 0 && !isKept(set, nowMs) && set.completionTime < windowEdge && (set.archivedLogs ?? []).every(entry => entry.nextScn <= floor);
  const obsoleteLogSets = sets.filter(set => holdsLogs(set) && unneeded(set));
  return {
    sets: [...decidedData, ...obsoleteLogSets].sort(byTime),
    logs: floor > 0 ? logs.filter(log => log.expired !== true && log.nextScn <= floor && (log.nextTime ?? 0) < windowEdge) : [],
  };
}
