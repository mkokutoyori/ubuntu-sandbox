import type { VfsAdapter, BlockCorruptionType } from '../integration/IRmanOracleContext';
import { readBackupPieceImage } from './BackupPieceImage';
import { pieceReadLines } from './backupSetCopies';
import { parseDatafileImage } from '@/database/oracle/storage/DatafileImage';
import { damagedBlocksIn, type DamagedBlock } from '@/database/oracle/storage/DamagedBlocks';
import { ORACLE_ERRORS, oracleError, osErrorLines } from '@/database/oracle/OracleConfig';

const DATAFILE_BANNER = 'ORACLE DATAFILE';
const SEGMENT_MARKER  = 'ORACLE-SEGMENT-IMAGE';

export type PieceFault = 'missing' | 'unreadable' | 'checksum';

export interface PieceVerdict {
  readonly path:  string;
  readonly fault: PieceFault | null;
}

export function bannerIsIntact(text: string, banner: string): boolean {
  return text.length === 0 || text.includes(banner);
}

function readPieceHeader(vfs: VfsAdapter, path: string): { verdict: PieceVerdict; text: string } {
  if (!vfs.fileExists(path)) return { verdict: { path, fault: 'missing' }, text: '' };
  const read = vfs.readFile(path);
  if (read.ok === false) return { verdict: { path, fault: 'unreadable' }, text: '' };
  const text = new TextDecoder().decode(read.value);
  if (!bannerIsIntact(text, 'ORACLE RMAN BACKUP PIECE')) return { verdict: { path, fault: 'unreadable' }, text };
  return { verdict: { path, fault: null }, text };
}

export function checkBackupPieceHeader(vfs: VfsAdapter, path: string): PieceVerdict {
  return readPieceHeader(vfs, path).verdict;
}

export function validateBackupPiece(vfs: VfsAdapter, path: string): PieceVerdict {
  const { verdict, text } = readPieceHeader(vfs, path);
  if (verdict.fault !== null) return verdict;
  if ((vfs.overwrittenRanges?.(path) ?? []).length > 0) return { path, fault: 'checksum' };
  const parsed = readBackupPieceImage(text);
  if (parsed === null) return { path, fault: null };
  return { path, fault: parsed.checksumOk ? null : 'checksum' };
}

export function pieceFaultMessage(verdict: PieceVerdict): string {
  switch (verdict.fault) {
    case 'missing':
      return [oracleError(ORACLE_ERRORS.ORA_19505, verdict.path), ORACLE_ERRORS.ORA_27037].join('\n');
    case 'unreadable':
    case 'checksum':
      return [oracleError(ORACLE_ERRORS.ORA_19870, verdict.path), oracleError(ORACLE_ERRORS.ORA_19501, verdict.path)].join('\n');
    default:
      return '';
  }
}

const PIECE_OPEN_INFORMATION = 7;

export function restoreFailureLines(channel: string, verdict: PieceVerdict): string[] {
  const cause = verdict.fault === 'missing'
    ? [oracleError(ORACLE_ERRORS.ORA_19505, verdict.path), ORACLE_ERRORS.ORA_27037, ...osErrorLines('ENOENT', PIECE_OPEN_INFORMATION)]
    : [oracleError(ORACLE_ERRORS.ORA_19501, verdict.path)];
  return [`channel ${channel}: ${oracleError(ORACLE_ERRORS.ORA_19870, verdict.path)}`, ...cause, ''];
}

export function datafileFault(
  vfs: VfsAdapter,
  datafile: { path: string; tablespace: string },
  checkLogical: boolean,
): BlockCorruptionType | null {
  const read = vfs.readFile(datafile.path);
  const text = read.ok ? new TextDecoder().decode(read.value) : '';
  if (!bannerIsIntact(text, DATAFILE_BANNER)) return 'CORRUPT';
  if (!checkLogical || !text.includes(SEGMENT_MARKER)) return null;
  const payload = parseDatafileImage(text);
  if (payload === null) return 'LOGICAL';
  return payload.tablespace.toUpperCase() === datafile.tablespace.toUpperCase()
    ? null
    : 'LOGICAL';
}

export function damagedDatafileBlocks(vfs: VfsAdapter, datafile: { path: string; sizeBytes: number }, blockSize: number): DamagedBlock[] {
  return damagedBlocksIn(vfs.overwrittenRanges?.(datafile.path) ?? [], blockSize).filter(({ block }) => block <= datafile.sizeBytes / blockSize);
}

export type CatalogableKind = 'BACKUPPIECE' | 'DATAFILECOPY' | 'ARCHIVELOG' | null;

export function classifyCatalogable(vfs: VfsAdapter, path: string): CatalogableKind {
  if (!vfs.fileExists(path)) return null;
  const read = vfs.readFile(path);
  if (read.ok === false) return null;
  const text = new TextDecoder().decode(read.value);
  if (text.includes('ORACLE RMAN DATAFILE COPY')) return 'DATAFILECOPY';
  if (text.includes('ORACLE RMAN BACKUP PIECE')) return 'BACKUPPIECE';
  if (text.includes('ORACLE ARCHIVED REDO LOG')) return 'ARCHIVELOG';
  return null;
}

export interface ValidatableSet {
  readonly type: string;
  readonly pieces: ReadonlyArray<{ readonly path: string; readonly tag: { readonly label: string } }>;
}

export interface SetValidation {
  readonly starting: string;
  readonly reading: string;
  readonly closing: ReadonlyArray<string>;
}

export function setValidationOpening(set: ValidatableSet, channel: string): string {
  return `channel ${channel}: starting validation of ${set.type === 'ARCHIVELOG' ? 'archived log' : 'datafile'} backup set`;
}

export function setValidationLines(vfs: VfsAdapter, set: ValidatableSet, channel: string): SetValidation | { readonly fault: string } {
  const reads: string[] = [];
  for (const [index, piece] of set.pieces.entries()) {
    const verdict = validateBackupPiece(vfs, piece.path);
    if (verdict.fault !== null) return { fault: pieceFaultMessage(verdict) };
    reads.push(...pieceReadLines(channel, set, piece, index + 1));
  }
  const [reading, ...read] = reads;
  return { starting: setValidationOpening(set, channel), reading, closing: [...read, `channel ${channel}: validation complete, elapsed time: 00:00:01`] };
}
