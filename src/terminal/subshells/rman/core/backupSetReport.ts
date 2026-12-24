import { hasKeepAttributes, keepOptions } from '../catalog/keep';
import type { BackupSet } from '../catalog/types';
import { formatOracleDate, formatSize, formatElapsed, rmanWall } from './pureUtils';
import { renderTable, type TableColumn, type TableStyle } from '@/network/devices/shells/cli/TextTable';
import { copyCountOf, copyNumbersOf, pieceCountOf, piecesOfCopy } from './backupSetCopies';
import { NO_ARCHIVED_LOG } from './datafileCopyListing';
import { isBackupOf } from './archivedLogRange';

const RMAN_TABLE: TableStyle = { gap: 1, rule: true };
const RMAN_NESTED_TABLE: TableStyle = { gap: 1, rule: true, indent: '  ' };
const RMAN_SET_TABLE: TableStyle = { gap: 1, rule: true, padTrailing: true };

function typeOf(set: BackupSet): string {
  switch (set.type) {
    case 'FULL':           return 'Full';
    case 'INCREMENTAL_0':  return 'Incr';
    case 'INCREMENTAL_1':  return 'Incr';
    case 'ARCHIVELOG':     return 'ArchLog';
    case 'CONTROLFILE':    return 'Full';
    case 'SPFILE':         return 'Full';
    case 'DATAFILECOPY':   return 'DFCopy';
    case 'CONTROLFILECOPY': return 'CFCopy';
  }
}

function levelOf(set: BackupSet): string {
  switch (set.type) {
    case 'INCREMENTAL_0': return '0';
    case 'INCREMENTAL_1': return '1';
    default:              return '';
  }
}

const setColumns = (wall: WallOf): ReadonlyArray<TableColumn<BackupSet>> => [
  { header: 'BS Key',          width: 7,  value: set => String(set.bsKey) },
  { header: 'Type',                       value: typeOf },
  { header: 'LV',              width: 2,  value: levelOf },
  { header: 'Size',            width: 10, value: set => formatSize(set.sizeBytes) },
  { header: 'Device Type',     width: 11, value: () => 'DISK' },
  { header: 'Elapsed Time',    width: 12, value: set => formatElapsed(set.completionTime - set.startTime) },
  { header: 'Completion Time', width: 15, value: set => formatOracleDate(wall(set.completionTime)) },
];

interface ArchivedLogBackupRow {
  readonly thread: number;
  readonly sequence: number;
  readonly lowScn: number;
  readonly lowTime: number;
  readonly nextScn: number;
  readonly nextTime: number;
}

const archivedLogBackupColumns = (wall: WallOf): ReadonlyArray<TableColumn<ArchivedLogBackupRow>> => [
  { header: 'Thrd',      width: 4,  value: row => String(row.thread) },
  { header: 'Seq',       width: 7,  value: row => String(row.sequence) },
  { header: 'Low SCN',   width: 10, value: row => String(row.lowScn) },
  { header: 'Low Time',  width: 9,  value: row => formatOracleDate(wall(row.lowTime)) },
  { header: 'Next SCN',  width: 10, value: row => String(row.nextScn) },
  { header: 'Next Time', width: 9,  value: row => formatOracleDate(wall(row.nextTime)) },
];

interface DatafileRow {
  readonly fileNo: number;
  readonly level: string;
  readonly ckpScn: number;
  readonly ckpTime: number;
  readonly path: string;
}

const datafileColumns = (wall: WallOf): ReadonlyArray<TableColumn<DatafileRow>> => [
  { header: 'File',        width: 4,  value: row => String(row.fileNo) },
  { header: 'LV',          width: 2,  value: row => row.level },
  { header: 'Type',        width: 4,  value: () => 'Full' },
  { header: 'Ckp SCN',     width: 10, value: row => String(row.ckpScn) },
  { header: 'Ckp Time',    width: 9,  value: row => formatOracleDate(wall(row.ckpTime)) },
  { header: 'Abs Fuz SCN', width: 11, value: () => '' },
  { header: 'Sparse',      width: 6,  value: () => ' NO' },
  { header: 'Name',        width: 4,  value: row => row.path },
];

interface ArchivedLogRow {
  readonly thread: number;
  readonly sequence: number;
  readonly path: string;
  readonly firstScn: number;
  readonly nextScn: number;
  readonly firstTime?: number;
  readonly recid?: number;
  readonly key?: number;
  readonly expired?: boolean;
  readonly unavailable?: boolean;
  readonly endOfRedo?: boolean;
}

const PIECE_STATUS_CODES = { AVAILABLE: 'A', UNAVAILABLE: 'U', EXPIRED: 'X', DELETED: 'D' } as const;

export function setStatusCode(set: BackupSet): string {
  const codes = new Set(set.pieces.map(piece => PIECE_STATUS_CODES[piece.status]));
  return codes.size > 1 ? 'M' : [...codes][0] ?? 'A';
}

/** Render the LV column (TY column already always 'B' for backupset). */
export function lvCode(s: BackupSet): string {
  switch (s.type) {
    case 'FULL':           return 'F';
    case 'INCREMENTAL_0':  return '0';
    case 'INCREMENTAL_1':  return '1';
    case 'ARCHIVELOG':     return 'A';
    case 'CONTROLFILE':    return 'F';
    case 'SPFILE':         return 'F';
    case 'DATAFILECOPY':   return 'F';
    case 'CONTROLFILECOPY': return 'F';
  }
}

export function backupSummaryLines(sets: ReadonlyArray<BackupSet>, ctx: { hostZoneName?(): string }): string[] {
  const columns: ReadonlyArray<TableColumn<BackupSet>> = [
    { header: 'Key',             width: 7,  value: set => String(set.bsKey) },
    { header: 'TY',              width: 2,  value: () => 'B' },
    { header: 'LV',              width: 2,  value: lvCode },
    { header: 'S',               width: 1,  value: setStatusCode },
    { header: 'Device Type',     width: 11, value: () => 'DISK' },
    { header: 'Completion Time', width: 15, value: set => formatOracleDate(rmanWall(ctx, set.completionTime)) },
    { header: '#Pieces',         width: 7,  value: set => String(pieceCountOf(set)) },
    { header: '#Copies',         width: 7,  value: set => String(copyCountOf(set)) },
    { header: 'Compressed',      width: 10, value: set => set.pieces.some(p => p.compressed) ? 'YES' : 'NO' },
    { header: 'Tag', ruleWidth: 3,           value: set => set.tag.label },
  ];
  return ['', 'List of Backups', '===============', ...renderTable(sets, columns, RMAN_TABLE), ''];
}

export type WallOf = (atMs: number) => Date;

export type IncludedFileFocus = 'controlfile' | 'spfile';

export function backupSetLines(sets: ReadonlyArray<BackupSet>, ctx?: { hostZoneName?(): string; dbName?: string }, focus?: IncludedFileFocus): string[] {
  const wall: WallOf = (atMs) => rmanWall(ctx, atMs);
  const lines: string[] = ['', 'List of Backup Sets', '===================', ''];
  sets.forEach(set => {
    if (copyCountOf(set) > 1 || pieceCountOf(set) > 1) {
      lines.push('', ...duplexedSetLines(set, wall));
      return;
    }
    const columns = set.type === 'ARCHIVELOG' ? setColumns(wall).filter(column => column.header !== 'Type' && column.header !== 'LV') : setColumns(wall);
    lines.push('', ...renderTable([set], columns, RMAN_SET_TABLE));
    for (const piece of set.pieces) {
      lines.push(`        BP Key: ${piece.key.bpKey}   Status: ${piece.status}  Compressed: ${
        piece.compressed ? 'YES' : 'NO'}${piece.encrypted ? '  Encrypted: YES' : ''}  Tag: ${piece.tag.label}`);
      lines.push(`        Piece Name: ${piece.path}`);
    }
    if (hasKeepAttributes(set)) {
      lines.push(`        Keep: ${(keepOptions(set) ?? '').padEnd(19)}Until: ${(set.keepUntilMs === undefined ? 'FOREVER' : formatOracleDate(wall(set.keepUntilMs))).padEnd(15)}`);
    }
    const controlfileLines = set.type === 'CONTROLFILE' && focus !== 'spfile'
      ? [`  Control File Included: Ckp SCN: ${set.pieces[0]?.checkpointScn.value ?? 0}      Ckp time: ${formatOracleDate(wall(set.completionTime))}`]
      : [];
    const spfileLines = (set.type === 'SPFILE' || (set.type === 'CONTROLFILE' && set.spfileIncluded === true)) && focus !== 'controlfile'
      ? [`  SPFILE Included: Modification time: ${formatOracleDate(wall(set.completionTime))}`, `  SPFILE db_unique_name: ${set.spfileDbUniqueName ?? ctx?.dbName ?? ''}`]
      : [];
    lines.push(...(set.autobackup === true ? [...spfileLines, ...controlfileLines] : [...controlfileLines, ...spfileLines]));
    if (set.archivedLogs !== undefined && set.archivedLogs.length > 0) {
      lines.push('', `  List of Archived Logs in backup set ${set.bsKey}`, ...renderTable(set.archivedLogs, archivedLogBackupColumns(wall), RMAN_NESTED_TABLE));
    }
    if (set.datafiles.length > 0) {
      lines.push(`  List of Datafiles in backup set ${set.bsKey}`);
      lines.push(...renderTable(
        set.datafiles.map(df => ({
          fileNo: df.fileNo, level: levelOf(set), ckpScn: df.ckpScn.value,
          ckpTime: df.ckpTime, path: df.path,
        })),
        datafileColumns(wall), RMAN_NESTED_TABLE));
    }
  });
  lines.push('');
  return lines;
}

const duplexedSetColumns = (): ReadonlyArray<TableColumn<BackupSet>> => [
  { header: 'BS Key', width: 7,  value: set => String(set.bsKey) },
  { header: 'Type',               value: set => (set.type === 'ARCHIVELOG' ? '' : typeOf(set)) },
  { header: 'LV',     width: 2,  value: levelOf },
  { header: 'Size',   width: 10, value: set => formatSize(set.sizeBytes) },
];

const duplexedCopyColumns = (wall: WallOf): ReadonlyArray<TableColumn<BackupSet>> => [
  { header: 'Device Type',     width: 11, value: () => 'DISK' },
  { header: 'Elapsed Time',    width: 12, value: set => formatElapsed(set.completionTime - set.startTime) },
  { header: 'Completion Time', width: 15, value: set => formatOracleDate(wall(set.completionTime)) },
  { header: 'Compressed',      width: 10, value: set => (set.pieces.some(piece => piece.compressed) ? 'YES' : 'NO') },
  { header: 'Tag', ruleWidth: 3,           value: set => set.tag.label },
];

const duplexedPieceColumns = (): ReadonlyArray<TableColumn<{ key: number; number: number; status: string; path: string }>> => [
  { header: 'BP Key',     width: 7,  value: row => String(row.key) },
  { header: 'Pc#',        width: 3,  value: row => String(row.number) },
  { header: 'Status',     width: 11, value: row => row.status },
  { header: 'Piece Name', width: 10, value: row => row.path },
];

function duplexedSetLines(set: BackupSet, wall: WallOf): string[] {
  const table = set.type === 'ARCHIVELOG'
    ? renderTable([set], [duplexedSetColumns()[0], duplexedSetColumns()[3]], RMAN_TABLE)
    : copyCountOf(set) === 1 ? renderTable([set], setColumns(wall), RMAN_SET_TABLE) : renderTable([set], duplexedSetColumns(), RMAN_TABLE);
  const lines: string[] = [...table];
  if (set.archivedLogs !== undefined && set.archivedLogs.length > 0) {
    lines.push('', `  List of Archived Logs in backup set ${set.bsKey}`, ...renderTable(set.archivedLogs, archivedLogBackupColumns(wall), RMAN_NESTED_TABLE));
  }
  if (set.datafiles.length > 0) {
    lines.push(`  List of Datafiles in backup set ${set.bsKey}`, ...renderTable(
      set.datafiles.map(df => ({ fileNo: df.fileNo, level: levelOf(set), ckpScn: df.ckpScn.value, ckpTime: df.ckpTime, path: df.path })),
      datafileColumns(wall), RMAN_NESTED_TABLE));
  }
  for (const copy of copyNumbersOf(set)) {
    lines.push('', `  Backup Set Copy #${copy} of backup set ${set.bsKey}`,
      ...renderTable([set], duplexedCopyColumns(wall), RMAN_NESTED_TABLE),
      '', `    List of Backup Pieces for backup set ${set.bsKey} Copy #${copy}`,
      ...renderTable(piecesOfCopy(set, copy).map((piece, index) => ({ key: piece.key.bpKey, number: index + 1, status: piece.status, path: piece.path })),
        duplexedPieceColumns(), { gap: 1, rule: true, indent: '    ' }));
  }
  lines.push('');
  return lines;
}

const ARCHIVED_LOG_COPY_COLUMNS: ReadonlyArray<TableColumn<{ row: ArchivedLogRow; wall: WallOf }>> = [
  { header: 'Key',      width: 7,  value: ({ row }) => String(row.key ?? row.recid ?? row.sequence) },
  { header: 'Thrd',     width: 4,  value: ({ row }) => String(row.thread) },
  { header: 'Seq',      width: 7,  value: ({ row }) => String(row.sequence) },
  { header: 'S',        width: 1,  value: ({ row }) => (row.expired ? 'X' : row.unavailable ? 'U' : 'A') },
  { header: 'Low Time', width: 9,  value: ({ row, wall }) => formatOracleDate(wall(row.firstTime ?? 0)) },
];

export function archivedLogLines(logs: ReadonlyArray<ArchivedLogRow>, dbName: string, ctx?: { hostZoneName?(): string }): string[] {
  if (logs.length === 0) return [NO_ARCHIVED_LOG, ''];
  const wall: WallOf = (atMs) => rmanWall(ctx, atMs);
  const [header, rule] = renderTable([], ARCHIVED_LOG_COPY_COLUMNS, { gap: 1, rule: true, padTrailing: true });
  const rows = logs.flatMap(row => [
    ...renderTable([{ row, wall }], ARCHIVED_LOG_COPY_COLUMNS, { gap: 1, rule: false, header: false, padTrailing: false }),
    `        Name: ${row.path}${row.endOfRedo === true ? ' (TERMINAL)' : ''}`,
    '',
  ]);
  return ['', `List of Archived Log Copies for database with db_unique_name ${dbName}`, '=====================================================================', '', header, rule, ...rows, ''];
}

export function restorePreviewLines(
  sets: ReadonlyArray<BackupSet>,
  logs: ReadonlyArray<ArchivedLogRow>,
  untilScn?: number,
  ctx?: { hostZoneName?(): string },
  dbName = '',
  summary = false,
  archivedLogSets: ReadonlyArray<BackupSet> = [],
  closedAt: ReadonlyMap<number, number> = new Map(),
): string[] {
  const checkpoints = sets.flatMap(set => set.datafiles.length > 0
    ? set.datafiles.map(df => df.ckpScn.value)
    : set.pieces.map(piece => piece.checkpointScn.value));
  const toRecover = sets.flatMap(set => set.datafiles.length > 0
    ? set.datafiles.filter(df => closedAt.get(df.fileNo) !== df.ckpScn.value).map(df => df.ckpScn.value)
    : set.pieces.map(piece => piece.checkpointScn.value));
  if (toRecover.length === 0 && checkpoints.length > 0) return summary ? backupSummaryLines(sets, ctx ?? {}) : backupSetLines(sets, ctx);
  const startScn = toRecover.length > 0 ? Math.min(...toRecover) : 0;
  const fuzziness = Math.max(startScn, ...toRecover);
  const neededRange = (firstScn: number, nextScn: number): boolean => nextScn > startScn && (untilScn === undefined || firstScn < untilScn);
  const needed = logs.filter(log => log.expired !== true && log.unavailable !== true && neededRange(log.firstScn, log.nextScn));
  const newestFirst = [...archivedLogSets].sort((a, b) => b.completionTime - a.completionTime || b.bsKey - a.bsKey);
  const missing = newestFirst.flatMap(set => set.archivedLogs ?? [])
    .filter(entry => neededRange(entry.lowScn, entry.nextScn) && !needed.some(log => isBackupOf(entry, log)));
  const logSuppliers = [...new Set(missing.map(entry => newestFirst.find(set => (set.archivedLogs ?? []).some(held => isBackupOf(held, { ...entry, firstScn: entry.lowScn })))))]
    .filter((set): set is BackupSet => set !== undefined)
    .sort((a, b) => a.bsKey - b.bsKey);
  const listed = [...sets, ...logSuppliers];
  const lines = summary ? backupSummaryLines(listed, ctx ?? {}) : backupSetLines(listed, ctx);
  if (needed.length > 0) lines.push(...archivedLogLines(needed, dbName, ctx).slice(0, -1));
  const recoveryScn = untilScn ?? [...needed, ...missing].reduce((high, log) => Math.max(high, log.nextScn), fuzziness);
  if (needed.length === 0 && missing.length === 0) lines.push(`archived logs generated after SCN ${startScn} not found in repository`);
  lines.push(
    `recovery will be done up to SCN ${recoveryScn}`,
    `Media recovery start SCN is ${startScn}`,
    `Recovery must be done beyond SCN ${fuzziness} to clear datafile fuzziness`,
  );
  return lines;
}
