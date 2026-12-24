/**
 * RedundancyPolicy — garde N copies de CHAQUE fichier de donnees.
 *
 * Le compte se fait par FICHIER, pas par jeu : une sauvegarde complete
 * suivie de deux sauvegardes du seul tablespace USERS ne donne pas
 * trois copies de SYSTEM. Compter les jeux declarait la complete
 * obsolete et laissait SYSTEM sans aucune copie.
 *
 * Un jeu qui ne porte AUCUN fichier de donnees — un fichier de
 * controle, un journal archive, la suite d'un jeu decoupe — ne peut pas
 * se juger ainsi : il suit alors le compte des jeux de son propre type.
 */

import type { IRetentionPolicy, RetentionKind } from './IRetentionPolicy';
import type { BackupSet } from '../catalog/types';
import { isKept } from '../catalog/keep';
import { simulationNowMs } from '@/network/core/SystemClock';

export class RedundancyPolicy implements IRetentionPolicy {
  readonly kind: RetentionKind = 'redundancy';
  readonly value: number;

  constructor(redundancy: number) {
    if (!Number.isInteger(redundancy) || redundancy < 1) {
      throw new Error(`RedundancyPolicy: n must be >= 1 (got ${redundancy})`);
    }
    this.value = redundancy;
  }

  describe(): string { return `REDUNDANCY ${this.value}`; }

  findObsolete(sets: ReadonlyArray<BackupSet>, nowMs: number = simulationNowMs()): BackupSet[] {
    const live = sets.filter(set => !isKept(set, nowMs));
    return withUnneededLevelOnes(live, obsoleteBaseBackups(live, this.value));
  }
}

const isLevelOne = (set: BackupSet): boolean => set.type === 'INCREMENTAL_1';

export function obsoleteBaseBackups(live: ReadonlyArray<BackupSet>, copiesToKeep: number): BackupSet[] {
  const newestFirst = live.filter(set => !isLevelOne(set)).sort((a, b) => b.completionTime - a.completionTime);
  const copiesPerFile = new Map<number, number>();
  const copiesPerType = new Map<string, number>();
  const obsolete: BackupSet[] = [];
  for (const set of newestFirst) {
    const files = set.datafiles.map(entry => entry.fileNo);
    const alreadyKept = files.length > 0
      ? files.every(fileNo => (copiesPerFile.get(fileNo) ?? 0) >= copiesToKeep)
      : (copiesPerType.get(set.type) ?? 0) >= copiesToKeep;
    if (alreadyKept) obsolete.push(set);
    for (const fileNo of files) copiesPerFile.set(fileNo, (copiesPerFile.get(fileNo) ?? 0) + 1);
    if (files.length === 0) copiesPerType.set(set.type, (copiesPerType.get(set.type) ?? 0) + 1);
  }
  return obsolete;
}

export function withUnneededLevelOnes(live: ReadonlyArray<BackupSet>, obsoleteBases: ReadonlyArray<BackupSet>): BackupSet[] {
  const levelOnes = live.filter(isLevelOne);
  if (levelOnes.length === 0) return [...obsoleteBases];
  const doomed = new Set(obsoleteBases.map(set => set.bsKey));
  const oldestRetainedBase = new Map<number, number>();
  for (const set of live) {
    if (isLevelOne(set) || doomed.has(set.bsKey)) continue;
    for (const entry of set.datafiles) {
      const known = oldestRetainedBase.get(entry.fileNo);
      if (known === undefined || entry.ckpScn.value < known) oldestRetainedBase.set(entry.fileNo, entry.ckpScn.value);
    }
  }
  const precedesEveryRetainedBase = (set: BackupSet): boolean => set.datafiles.length > 0 && set.datafiles.every(entry => {
    const base = oldestRetainedBase.get(entry.fileNo);
    return base !== undefined && entry.ckpScn.value <= base;
  });
  return [...obsoleteBases, ...levelOnes.filter(precedesEveryRetainedBase)];
}
