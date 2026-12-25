const DEFAULT_FILES_PER_SET = 64;

export function filesPerSetLimit(count: number, requested: number, channels: number): number {
  return Math.max(1, Math.min(requested > 0 ? requested : DEFAULT_FILES_PER_SET, Math.ceil(count / channels)));
}

export function groupDatafilesPerSet<File extends { readonly sizeBytes: number }>(files: ReadonlyArray<File>, filesPerSet: number, population = files.length, first: 'heaviest' | 'lightest' = 'heaviest'): ReadonlyArray<ReadonlyArray<File>> {
  const sets = Math.ceil(population / filesPerSet);
  const bySize = [...files].sort((a, b) => b.sizeBytes - a.sizeBytes);
  const groups: File[][] = Array.from({ length: sets }, () => []);
  const loads: number[] = new Array<number>(sets).fill(0);
  for (const file of bySize) {
    let target = -1;
    for (let candidate = 0; candidate < sets; candidate++) {
      if (groups[candidate].length >= filesPerSet) continue;
      if (target === -1 || loads[candidate] <= loads[target]) target = candidate;
    }
    groups[target].push(file);
    loads[target] += file.sizeBytes;
  }
  const order = groups.map((group, index) => index).sort((a, b) => (first === 'heaviest' ? loads[b] - loads[a] : loads[a] - loads[b]) || b - a);
  return order.map(index => groups[index]).filter(group => group.length > 0);
}

export function datafileSetOpening(compressed: boolean, incrementalLevel: 0 | 1 | undefined, channelId: string): readonly [string, string] {
  const kind = incrementalLevel === undefined ? 'full' : `incremental level ${incrementalLevel}`;
  return [
    `channel ${channelId}: starting${compressed ? ' compressed' : ''} ${kind} datafile backup set`,
    `channel ${channelId}: specifying datafile(s) in backup set`,
  ];
}

export function groupArchivedLogsPerSet<Log>(logs: ReadonlyArray<Log>, bytesOf: (log: Log) => number, channels: number, filesPerSet: number): ReadonlyArray<ReadonlyArray<Log>> {
  const limit = filesPerSetLimit(logs.length, filesPerSet, channels);
  const share = logs.reduce((total, log) => total + bytesOf(log), 0) / channels;
  const groups: Log[][] = [];
  let open: Log[] | null = null;
  let load = 0;
  for (const log of logs) {
    if (open === null) {
      open = [];
      load = 0;
      groups.push(open);
    }
    open.push(log);
    load += bytesOf(log);
    if (load >= share || open.length >= limit) open = null;
  }
  return groups;
}

export function validationSetOpening(kind: 'datafile' | 'archived log', asBackup: boolean, channelId: string): readonly [string, string] {
  if (asBackup) return kind === 'datafile' ? datafileSetOpening(false, undefined, channelId) : [`channel ${channelId}: starting archived log backup set`, `channel ${channelId}: specifying archived log(s) in backup set`];
  return [`channel ${channelId}: starting validation of ${kind}`, `channel ${channelId}: specifying ${kind}(s) for validation`];
}
