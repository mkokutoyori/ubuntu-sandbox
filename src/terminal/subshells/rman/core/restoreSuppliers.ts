import type { BackupSet } from '../catalog/types';

const newestFirst = (x: BackupSet, y: BackupSet): number => y.completionTime - x.completionTime || y.bsKey - x.bsKey;

export function newestSupplierOf(sets: ReadonlyArray<BackupSet>, fileNo: number): BackupSet | undefined {
  return [...sets].sort(newestFirst).find(set => set.datafiles.some(entry => entry.fileNo === fileNo));
}

export function restoreSuppliers(sets: ReadonlyArray<BackupSet>, fileNos: ReadonlyArray<number>): BackupSet[] {
  const chosen = new Set(fileNos.map(fileNo => newestSupplierOf(sets, fileNo)).filter((set): set is BackupSet => set !== undefined));
  return [...chosen].sort((x, y) => x.bsKey - y.bsKey);
}
