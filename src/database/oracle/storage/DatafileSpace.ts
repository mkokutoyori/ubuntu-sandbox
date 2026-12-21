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
