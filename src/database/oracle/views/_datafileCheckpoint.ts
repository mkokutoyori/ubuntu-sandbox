import type { FrozenCheckpoint } from '../OracleStorage';

export interface DatafileCheckpoint {
  readonly scn: number;
  readonly time: Date;
}

export function datafileCheckpoint(
  file: { readonly frozenCheckpoint?: FrozenCheckpoint },
  instance: { getCheckpointScn(): number; getCheckpointTime(): Date },
): DatafileCheckpoint {
  return file.frozenCheckpoint === undefined
    ? { scn: instance.getCheckpointScn(), time: instance.getCheckpointTime() }
    : { scn: file.frozenCheckpoint.scn, time: new Date(file.frozenCheckpoint.timeMs) };
}
