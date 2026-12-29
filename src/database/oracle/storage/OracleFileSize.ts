import { fileTextByteLength } from '@/crypto/encoding';
import { DEFAULT_BLOCK_SIZE, parseSize } from '../views/_fileSize';
import { hasControlFileBanner } from './ControlFileImage';

export const REDO_BLOCK_SIZE = 512;
export const CONTROL_FILE_BLOCK_BYTES = 16384;
export const CONTROL_FILE_BLOCKS = 972;
const FILE_LABEL = /^\[ORACLE (DATAFILE|TEMPFILE|REDO LOG|STANDBY REDO LOG)\b[^\n]* - (\d+(?:\.\d+)?[KMGT]?)\]/i;

export function datafileBytesOnDisk(size: string): number {
  return parseSize(size) + DEFAULT_BLOCK_SIZE;
}

export function redoBlocksHolding(bytes: number): number {
  return Math.max(1, Math.ceil(bytes / REDO_BLOCK_SIZE));
}

export function archivedLogBytesOnDisk(textBytes: number): number {
  return (redoBlocksHolding(textBytes) + 1) * REDO_BLOCK_SIZE;
}

export function redoBlocksOfFile(bytesOnDisk: number): number {
  return Math.max(1, Math.ceil(bytesOnDisk / REDO_BLOCK_SIZE) - 1);
}

export function declaredBytesOfImage(body: string): number | undefined {
  if (hasControlFileBanner(body)) return (CONTROL_FILE_BLOCKS + 1) * CONTROL_FILE_BLOCK_BYTES;
  if (body.startsWith('[ORACLE ARCHIVED REDO LOG ')) return archivedLogBytesOnDisk(fileTextByteLength(body));
  const label = FILE_LABEL.exec(body);
  if (label === null) return undefined;
  const bytes = label[1].endsWith('FILE') ? datafileBytesOnDisk(label[2]) : parseSize(label[2]) + REDO_BLOCK_SIZE;
  return bytes > body.length ? bytes : undefined;
}
