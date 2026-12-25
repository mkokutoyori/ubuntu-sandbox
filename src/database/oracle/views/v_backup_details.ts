import { columnsOf, rowsOf, type ColumnSpec } from './_columns';
import { queryResult } from '../../engine/executor/ResultSet';
import { registerView } from './registry';
import type { ViewContext } from './types';
import {
  availableDatafileCopies, backupPieceDetails, backupSetDetails, datafileBytesOf, displayedSize, fromBackupSet, fromImageCopy, inDetailedSets, numberOf, outputBytesOf, ownerSession, rowsOfView,
  type ViewRow,
} from './_backupDetails';

const SESSION: readonly ColumnSpec[] = [['SESSION_KEY', 'num'], ['SESSION_RECID', 'num'], ['SESSION_STAMP', 'num']];
const SOURCE: readonly ColumnSpec[] = [['BTYPE', 'str', 9], ['BTYPE_KEY', 'num'], ...SESSION, ['ID1', 'num'], ['ID2', 'num']];
const RESETLOGS: readonly ColumnSpec[] = [['RESETLOGS_CHANGE#', 'num'], ['RESETLOGS_TIME', 'date']];
const CHECKPOINT: readonly ColumnSpec[] = [['CHECKPOINT_CHANGE#', 'num'], ['CHECKPOINT_TIME', 'date']];
const KEEP: readonly ColumnSpec[] = [['KEEP', 'str', 3], ['KEEP_UNTIL', 'date'], ['KEEP_OPTIONS', 'str', 11]];

function detailsView(name: string, comment: string, spec: readonly ColumnSpec[], rowsFrom: (ctx: ViewContext) => readonly ViewRow[]): void {
  registerView({ name, comment, query: ctx => queryResult(columnsOf(spec), rowsOf(spec, rowsFrom(ctx))) });
}

function withSize(row: ViewRow, bytes: number, ratio: number): ViewRow {
  return { ...row, FILESIZE: bytes, COMPRESSION_RATIO: ratio, FILESIZE_DISPLAY: displayedSize(bytes) };
}

const inKeyOrder = (rows: ViewRow[]): ViewRow[] => rows.sort((a, b) => numberOf(a, 'BTYPE_KEY') - numberOf(b, 'BTYPE_KEY'));

function tablespaceOfFile(ctx: ViewContext): (fileNo: ViewRow[string]) => ViewRow {
  const tablespaces = new Map(rowsOfView('V$TABLESPACE', ctx).map(row => [row['TS#'], row.NAME]));
  const files = new Map(rowsOfView('V$DATAFILE', ctx).map(row => [row['FILE#'], row]));
  return fileNo => {
    const file = files.get(fileNo);
    return file === undefined ? {} : { 'TS#': file['TS#'], TSNAME: tablespaces.get(file['TS#']) ?? null, CON_ID: file.CON_ID ?? 0 };
  };
}

detailsView('V$BACKUP_SET_DETAILS', 'Available backup sets, their sizes and rates', [
  ...SESSION, ['BS_KEY', 'num'], ['RECID', 'num'], ['STAMP', 'num'], ['SET_STAMP', 'num'], ['SET_COUNT', 'num'], ['BACKUP_TYPE', 'str', 1], ['CONTROLFILE_INCLUDED', 'str', 3],
  ['INCREMENTAL_LEVEL', 'num'], ['PIECES', 'num'], ['START_TIME', 'date'], ['COMPLETION_TIME', 'date'], ['ELAPSED_SECONDS', 'num'], ['BLOCK_SIZE', 'num'], ...KEEP,
  ['DEVICE_TYPE', 'str', 17], ['COMPRESSED', 'str', 3], ['NUM_COPIES', 'num'], ['OUTPUT_BYTES', 'num'], ['ORIGINAL_INPUT_BYTES', 'num'], ['COMPRESSION_RATIO', 'num'], ['STATUS', 'str', 1],
  ['ORIGINAL_INPRATE_BYTES', 'num'], ['OUTPUT_RATE_BYTES', 'num'], ['ORIGINAL_INPUT_BYTES_DISPLAY', 'str', 4000], ['OUTPUT_BYTES_DISPLAY', 'str', 4000],
  ['ORIGINAL_INPRATE_BYTES_DISPLAY', 'str', 4000], ['OUTPUT_RATE_BYTES_DISPLAY', 'str', 4000], ['TIME_TAKEN_DISPLAY', 'str', 4000], ['ENCRYPTED', 'str', 3], ['BACKED_BY_OSB', 'str', 3], ['CON_ID', 'num'],
], backupSetDetails);

detailsView('V$BACKUP_PIECE_DETAILS', 'Available pieces of complete backup sets', [
  ...SESSION, ['BS_KEY', 'num'], ['BP_KEY', 'num'], ['RECID', 'num'], ['STAMP', 'num'], ['SET_STAMP', 'num'], ['SET_COUNT', 'num'], ['PIECE#', 'num'], ['COPY#', 'num'], ['DEVICE_TYPE', 'str', 17],
  ['HANDLE', 'str', 513], ['COMMENTS', 'str', 64], ['MEDIA', 'str', 65], ['MEDIA_POOL', 'num'], ['CONCUR', 'str', 3], ['TAG', 'str', 32], ['STATUS', 'str', 1], ['START_TIME', 'date'],
  ['COMPLETION_TIME', 'date'], ['ELAPSED_SECONDS', 'num'], ['DELETED', 'str', 3], ['BYTES', 'num'], ['IS_RECOVERY_DEST_FILE', 'str', 3], ['RMAN_STATUS_RECID', 'num'], ['RMAN_STATUS_STAMP', 'num'],
  ['COMPRESSED', 'str', 3], ['BACKED_BY_VSS', 'str', 3], ['ENCRYPTED', 'str', 3], ['BACKED_BY_OSB', 'str', 3], ['FOR_XTTS', 'str', 3], ['SAME_ENDIAN', 'str', 3], ['PIECES_PER_SET', 'num'],
  ['SIZE_BYTES_DISPLAY', 'str', 4000], ['CON_ID', 'num'],
], backupPieceDetails);

detailsView('V$BACKUP_COPY_DETAILS', 'Available image copies of data files and control files', [
  ...SESSION, ['COPY_KEY', 'num'], ['FILE#', 'num'], ['NAME', 'str', 513], ['TAG', 'str', 32], ['CREATION_CHANGE#', 'num'], ['CREATION_TIME', 'date'], ...CHECKPOINT, ['MARKED_CORRUPT', 'num'],
  ['OUTPUT_BYTES', 'num'], ['COMPLETION_TIME', 'date'], ['CONTROLFILE_TYPE', 'str', 1], ...KEEP, ['IS_RECOVERY_DEST_FILE', 'str', 3], ['SPARSE_BACKUP', 'str', 3], ['OUTPUT_BYTES_DISPLAY', 'str', 4000], ['CON_ID', 'num'],
], ctx => availableDatafileCopies(ctx).map(copy => ({
  ...copy, COPY_KEY: copy.RECID, OUTPUT_BYTES: outputBytesOf(copy), SPARSE_BACKUP: 'NO', OUTPUT_BYTES_DISPLAY: displayedSize(outputBytesOf(copy)),
})));

detailsView('V$BACKUP_DATAFILE_DETAILS', 'Data files held by available backup sets and image copies', [
  ...SOURCE, ['FILE#', 'num'], ['CREATION_CHANGE#', 'num'], ['CREATION_TIME', 'date'], ...RESETLOGS, ['INCREMENTAL_LEVEL', 'num'], ['INCREMENTAL_CHANGE#', 'num'], ...CHECKPOINT,
  ['MARKED_CORRUPT', 'num'], ['FILESIZE', 'num'], ['COMPRESSION_RATIO', 'num'], ['SPARSE_BACKUP', 'str', 3], ['TS#', 'num'], ['TSNAME', 'str', 30], ['FILESIZE_DISPLAY', 'str', 4000], ['CON_ID', 'num'],
], ctx => {
  const tablespaceOf = tablespaceOfFile(ctx);
  const backedUp = inDetailedSets('V$BACKUP_DATAFILE', ctx).filter(({ file }) => file['FILE#'] !== 0).map(({ file, set }) => withSize(
    { ...file, ...fromBackupSet(set), ...tablespaceOf(file['FILE#']) }, datafileBytesOf(file), (numberOf(file, 'DATAFILE_BLOCKS') + 1) / (numberOf(file, 'BLOCKS') + 1)));
  const copied = availableDatafileCopies(ctx).filter(copy => copy['FILE#'] !== 0).map(copy => withSize(
    { ...copy, ...fromImageCopy(copy), ...tablespaceOf(copy['FILE#']), 'INCREMENTAL_CHANGE#': 0, SPARSE_BACKUP: 'NO' }, outputBytesOf(copy), 1));
  return [...inKeyOrder(backedUp), ...inKeyOrder(copied)];
});

detailsView('V$BACKUP_CONTROLFILE_DETAILS', 'Control files held by available backup sets and image copies', [
  ...SOURCE, ['CREATION_TIME', 'date'], ...RESETLOGS, ...CHECKPOINT, ['FILESIZE', 'num'], ['COMPRESSION_RATIO', 'num'], ['FILESIZE_DISPLAY', 'str', 4000], ['CON_ID', 'num'],
], ctx => [
  ...inKeyOrder(inDetailedSets('V$BACKUP_DATAFILE', ctx).filter(({ file }) => file['FILE#'] === 0).map(({ file, set }) => withSize({ ...file, ...fromBackupSet(set) }, datafileBytesOf(file), 1))),
  ...inKeyOrder(availableDatafileCopies(ctx).filter(copy => copy['FILE#'] === 0).map(copy => withSize({ ...copy, ...fromImageCopy(copy) }, outputBytesOf(copy), 1))),
]);

detailsView('V$BACKUP_ARCHIVELOG_DETAILS', 'Archived logs held by available backup sets', [
  ...SOURCE, ['THREAD#', 'num'], ['SEQUENCE#', 'num'], ...RESETLOGS, ['FIRST_CHANGE#', 'num'], ['FIRST_TIME', 'date'], ['NEXT_CHANGE#', 'num'], ['NEXT_TIME', 'date'],
  ['FILESIZE', 'num'], ['COMPRESSION_RATIO', 'num'], ['FILESIZE_DISPLAY', 'str', 4000], ['CON_ID', 'num'],
], ctx => inKeyOrder(inDetailedSets('V$BACKUP_REDOLOG', ctx).map(({ file, set }) => withSize({ ...file, ...fromBackupSet(set) }, outputBytesOf(file), numberOf(set, 'COMPRESSION_RATIO')))));

detailsView('V$BACKUP_SPFILE_DETAILS', 'Server parameter files held by available backup sets', [
  ...SESSION, ['BS_KEY', 'num'], ['SET_STAMP', 'num'], ['SET_COUNT', 'num'], ['MODIFICATION_TIME', 'date'], ['FILESIZE', 'num'], ['FILESIZE_DISPLAY', 'str', 4000], ['CON_ID', 'num'],
], ctx => inDetailedSets('V$BACKUP_SPFILE', ctx).map(({ file, set }) => ({
  ...file, ...ownerSession(set), BS_KEY: set.RECID, FILESIZE: file.BYTES, FILESIZE_DISPLAY: displayedSize(numberOf(file, 'BYTES')),
})));
