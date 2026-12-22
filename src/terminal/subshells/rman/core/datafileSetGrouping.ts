import type { DatafileInfo } from '../integration/IRmanOracleContext';

export function groupDatafilesPerSet(files: ReadonlyArray<DatafileInfo>, filesPerSet: number): ReadonlyArray<ReadonlyArray<DatafileInfo>> {
  const sets = Math.ceil(files.length / filesPerSet);
  const bySize = [...files].sort((a, b) => b.sizeBytes - a.sizeBytes || a.fileNo - b.fileNo);
  const groups: DatafileInfo[][] = Array.from({ length: sets }, () => []);
  const loads: number[] = new Array<number>(sets).fill(0);
  for (const file of bySize) {
    let target = -1;
    for (let candidate = 0; candidate < sets; candidate++) {
      if (groups[candidate].length >= filesPerSet) continue;
      if (target === -1 || loads[candidate] < loads[target]) target = candidate;
    }
    groups[target].push(file);
    loads[target] += file.sizeBytes;
  }
  const order = groups.map((group, index) => index).sort((a, b) => loads[b] - loads[a] || a - b);
  return order.map(index => groups[index]);
}

export function datafileSetOpening(compressed: boolean, incrementalLevel: 0 | 1 | undefined): readonly [string, string] {
  const kind = incrementalLevel === undefined ? 'full' : `incremental level ${incrementalLevel}`;
  return [
    `channel ORA_DISK_1: starting${compressed ? ' compressed' : ''} ${kind} datafile backup set`,
    'channel ORA_DISK_1: specifying datafile(s) in backup set',
  ];
}
