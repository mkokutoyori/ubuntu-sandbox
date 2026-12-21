import type { OracleStorage } from '../OracleStorage';
import { DEFAULT_BLOCK_SIZE, SMALL_FILE_HEADER_BYTES, fileHeaderBytes } from '../views/_fileSize';

export interface DatafileSpace {
  readonly fileNo: number;
  readonly tablespace: string;
  readonly blockSize: number;
  readonly headerBytes: number;
  readonly usedBytes: number;
  readonly freeBytes: number;
}

export function datafileSpace(storage: OracleStorage): DatafileSpace[] {
  const out: DatafileSpace[] = [];
  const files = storage.listDatafiles();
  for (const ts of storage.getAllTablespaces()) {
    if (ts.type === 'TEMPORARY') continue;
    const blockSize = ts.blockSize || DEFAULT_BLOCK_SIZE;
    let remainingUsed = storage.getTablespaceUsedBytes(ts.name);
    for (const file of files.filter(f => f.tablespace === ts.name)) {
      const headerBytes = fileHeaderBytes(file.sizeBytes);
      const unit = ts.allocationType === 'UNIFORM' ? ts.initialExtent : SMALL_FILE_HEADER_BYTES;
      const capacity = Math.floor(Math.max(file.sizeBytes - headerBytes, 0) / unit) * unit;
      const usedBytes = Math.min(remainingUsed, capacity);
      remainingUsed -= usedBytes;
      out.push({ fileNo: file.fileNo, tablespace: ts.name, blockSize, headerBytes, usedBytes, freeBytes: capacity - usedBytes });
    }
  }
  return out;
}

export function datafileChangedBytes(storage: OracleStorage, incrementalStartScns: ReadonlyMap<number, number>): Map<number, number> {
  const files = datafileSpace(storage);
  const usedByTablespace = new Map<string, number>();
  for (const file of files) usedByTablespace.set(file.tablespace, (usedByTablespace.get(file.tablespace) ?? 0) + file.usedBytes);
  const changed = new Map<number, number>();
  for (const file of files) {
    const startScn = incrementalStartScns.get(file.fileNo);
    if (startScn === undefined) continue;
    const tablespaceUsed = usedByTablespace.get(file.tablespace) ?? 0;
    const tablespaceBlocks = storage.changedBlocksSince(file.tablespace, startScn);
    const fileBlocks = tablespaceUsed === 0 ? 0 : Math.round(tablespaceBlocks * file.usedBytes / tablespaceUsed);
    changed.set(file.fileNo, file.blockSize + Math.min(file.usedBytes, fileBlocks * file.blockSize));
  }
  return changed;
}
