import type { ViewContext } from './types';
import { displayDuration, displaySize } from '../storage/RmanJobDisplay';
import { queryView } from './registry';

type CellValue = string | number | null;
export type ViewRow = Readonly<Record<string, CellValue>>;

const DISPLAY_WIDTH = 9;

export function rowsOfView(name: string, ctx: ViewContext): ViewRow[] {
  const result = queryView(name, ctx);
  if (result === undefined) return [];
  const names = result.columns.map(column => column.name);
  return result.rows.map(row => Object.fromEntries(names.map((column, index) => [column, row[index] as CellValue])));
}

export const numberOf = (row: ViewRow, column: string): number => Number(row[column] ?? 0);

export function displayedSize(bytes: number | null): string | null {
  return bytes === null ? null : displaySize(bytes).padStart(DISPLAY_WIDTH);
}

export function sumOf(rows: readonly ViewRow[], bytesOf: (row: ViewRow) => number): number | null {
  return rows.length === 0 ? null : rows.reduce((total, row) => total + bytesOf(row), 0);
}

export function extremeOf(rows: readonly ViewRow[], column: string, wanted: 'min' | 'max'): CellValue {
  return rows.map(row => row[column]).filter((value): value is string | number => value !== null && value !== undefined)
    .reduce<CellValue>((best, value) => (best === null || (wanted === 'min' ? value < best : value > best) ? value : best), null);
}

export function distinctCount(rows: readonly ViewRow[], ...columns: string[]): number {
  return new Set(rows.map(row => columns.map(column => String(row[column])).join('|'))).size;
}

export const ratioAtLeastOne = (input: number | null, output: number | null): number => (input !== null && output ? Math.max(1, input / output) : 1);

const bytesOfBlocks = (blocks: string) => (row: ViewRow): number => (numberOf(row, blocks) + 1) * numberOf(row, 'BLOCK_SIZE');

export const outputBytesOf = bytesOfBlocks('BLOCKS');
export const datafileBytesOf = bytesOfBlocks('DATAFILE_BLOCKS');

const setKey = (row: ViewRow): string => `${row.SET_STAMP}.${row.SET_COUNT}`;

function groupedBy(rows: readonly ViewRow[], keyOf: (row: ViewRow) => string): Map<string, ViewRow[]> {
  const groups = new Map<string, ViewRow[]>();
  for (const row of rows) groups.set(keyOf(row), [...(groups.get(keyOf(row)) ?? []), row]);
  return groups;
}

interface RmanSession {
  readonly SESSION_KEY: CellValue;
  readonly SESSION_RECID: CellValue;
  readonly SESSION_STAMP: CellValue;
}

function sessionLookup(ctx: ViewContext): (row: ViewRow) => RmanSession {
  const commands = new Map(rowsOfView('V$RMAN_STATUS', ctx).map(row => [`${row.RECID}.${row.STAMP}`, row]));
  return row => {
    const command = commands.get(`${row.RMAN_STATUS_RECID}.${row.RMAN_STATUS_STAMP}`);
    return { SESSION_KEY: command?.SESSION_RECID ?? null, SESSION_RECID: command?.SESSION_RECID ?? null, SESSION_STAMP: command?.SESSION_STAMP ?? null };
  };
}

function completeCopies(set: ViewRow, pieces: readonly ViewRow[]): ViewRow[][] {
  return [...groupedBy(pieces, piece => String(piece['COPY#'])).values()].filter(copy => copy.length === set.PIECES);
}

function availablePieces(ctx: ViewContext): Map<string, ViewRow[]> {
  return groupedBy(rowsOfView('V$BACKUP_PIECE', ctx).filter(piece => piece.STATUS === 'A'), setKey);
}

function originalInputBytes(ctx: ViewContext): (set: ViewRow) => number | null {
  const datafiles = groupedBy(rowsOfView('V$BACKUP_DATAFILE', ctx), setKey);
  const spfiles = groupedBy(rowsOfView('V$BACKUP_SPFILE', ctx), setKey);
  const logs = groupedBy(rowsOfView('V$BACKUP_REDOLOG', ctx), setKey);
  return set => {
    const files = sumOf(datafiles.get(setKey(set)) ?? [], datafileBytesOf);
    const parameterFiles = sumOf(spfiles.get(setKey(set)) ?? [], row => numberOf(row, 'BYTES'));
    if (files === null && parameterFiles === null) return sumOf(logs.get(setKey(set)) ?? [], outputBytesOf);
    return (files ?? 0) + (parameterFiles ?? 0);
  };
}

export function backupSetDetails(ctx: ViewContext): ViewRow[] {
  const pieces = availablePieces(ctx);
  const inputOf = originalInputBytes(ctx);
  const sessionOf = sessionLookup(ctx);
  return rowsOfView('V$BACKUP_SET', ctx).flatMap(set => {
    const copies = completeCopies(set, pieces.get(setKey(set)) ?? []);
    const input = inputOf(set);
    if (copies.length === 0 || input === null) return [];
    const available = copies.flat();
    const output = sumOf(copies[0], piece => numberOf(piece, 'BYTES')) ?? 0;
    const seconds = numberOf(set, 'ELAPSED_SECONDS') || 1;
    return [{
      ...set, ...sessionOf(available[0]), BS_KEY: set.RECID,
      DEVICE_TYPE: distinctCount(available, 'DEVICE_TYPE') === 1 ? available[0].DEVICE_TYPE : '*',
      COMPRESSED: available[0].COMPRESSED, NUM_COPIES: copies.length, OUTPUT_BYTES: output, ORIGINAL_INPUT_BYTES: input,
      COMPRESSION_RATIO: ratioAtLeastOne(input, output), STATUS: 'A',
      ORIGINAL_INPRATE_BYTES: input / seconds, OUTPUT_RATE_BYTES: output / seconds,
      ORIGINAL_INPUT_BYTES_DISPLAY: displayedSize(input), OUTPUT_BYTES_DISPLAY: displayedSize(output),
      ORIGINAL_INPRATE_BYTES_DISPLAY: displayedSize(input / seconds), OUTPUT_RATE_BYTES_DISPLAY: displayedSize(output / seconds),
      TIME_TAKEN_DISPLAY: displayDuration(numberOf(set, 'ELAPSED_SECONDS') * 1000),
      ENCRYPTED: available[0].ENCRYPTED, BACKED_BY_OSB: available[0].BACKED_BY_OSB,
    }];
  });
}

export function backupPieceDetails(ctx: ViewContext): ViewRow[] {
  const pieces = availablePieces(ctx);
  const sessionOf = sessionLookup(ctx);
  return rowsOfView('V$BACKUP_SET', ctx).flatMap(set => completeCopies(set, pieces.get(setKey(set)) ?? []).flat().map(piece => ({
    ...piece, ...sessionOf(piece), BS_KEY: set.RECID, BP_KEY: piece.RECID, PIECES_PER_SET: set.PIECES,
    SIZE_BYTES_DISPLAY: displayedSize(numberOf(piece, 'BYTES')),
  })));
}

export function availableDatafileCopies(ctx: ViewContext): ViewRow[] {
  const sessionOf = sessionLookup(ctx);
  return rowsOfView('V$DATAFILE_COPY', ctx).filter(copy => copy.STATUS === 'A').map(copy => ({ ...copy, ...sessionOf(copy) }));
}

export function inDetailedSets(name: string, ctx: ViewContext): { readonly file: ViewRow; readonly set: ViewRow }[] {
  const sets = new Map(backupSetDetails(ctx).map(set => [setKey(set), set]));
  return rowsOfView(name, ctx).flatMap(file => {
    const set = sets.get(setKey(file));
    return set === undefined ? [] : [{ file, set }];
  });
}

export function ownerSession(row: ViewRow): RmanSession {
  return { SESSION_KEY: row.SESSION_KEY, SESSION_RECID: row.SESSION_RECID, SESSION_STAMP: row.SESSION_STAMP };
}

export function fromBackupSet(set: ViewRow): ViewRow {
  return { BTYPE: 'BACKUPSET', BTYPE_KEY: set.RECID, ...ownerSession(set), ID1: set.SET_STAMP, ID2: set.SET_COUNT };
}

export function fromImageCopy(copy: ViewRow): ViewRow {
  return { BTYPE: 'IMAGECOPY', BTYPE_KEY: copy.RECID, ...ownerSession(copy), ID1: copy.RECID, ID2: copy.STAMP };
}
