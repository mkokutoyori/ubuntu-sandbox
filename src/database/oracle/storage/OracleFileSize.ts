import { DEFAULT_BLOCK_SIZE, parseSize } from '../views/_fileSize';

const REDO_BLOCK_SIZE = 512;
const FILE_LABEL = /^\[ORACLE (DATAFILE|TEMPFILE|REDO LOG|STANDBY REDO LOG)\b[^\n]* - (\d+(?:\.\d+)?[KMGT]?)\]/;

export function datafileBytesOnDisk(size: string): number {
  return parseSize(size) + DEFAULT_BLOCK_SIZE;
}

export function declaredBytesOfImage(body: string): number | undefined {
  const label = FILE_LABEL.exec(body);
  if (label === null) return undefined;
  const bytes = label[1].endsWith('FILE') ? datafileBytesOnDisk(label[2]) : parseSize(label[2]) + REDO_BLOCK_SIZE;
  return bytes > body.length ? bytes : undefined;
}
