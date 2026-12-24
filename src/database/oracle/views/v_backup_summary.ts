import { columnsOf, rowsOf, type ColumnSpec } from './_columns';
import { queryResult } from '../../engine/executor/ResultSet';
import { registerView } from './registry';
import type { ViewContext } from './types';
import {
  availableDatafileCopies, backupSetDetails, datafileBytesOf, displayedSize, distinctCount, extremeOf, inDetailedSets, numberOf, outputBytesOf, ratioAtLeastOne, rowsOfView, sumOf,
  type ViewRow,
} from './_backupDetails';

const CHECKPOINTS: readonly ColumnSpec[] = [['MIN_CHECKPOINT_CHANGE#', 'num'], ['MAX_CHECKPOINT_CHANGE#', 'num'], ['MIN_CHECKPOINT_TIME', 'date'], ['MAX_CHECKPOINT_TIME', 'date']];
const VOLUMES: readonly ColumnSpec[] = [
  ['INPUT_BYTES', 'num'], ['OUTPUT_BYTES', 'num'], ['COMPRESSION_RATIO', 'num'], ['INPUT_BYTES_DISPLAY', 'str', 4000], ['OUTPUT_BYTES_DISPLAY', 'str', 4000], ['CON_ID', 'num'],
];

function summaryView(name: string, comment: string, spec: readonly ColumnSpec[], rowFrom: (ctx: ViewContext) => ViewRow): void {
  registerView({
    name, comment,
    query: ctx => queryResult(columnsOf(spec), rowsOf(spec, [{ ...rowFrom(ctx), CON_ID: ctx.sessionContainerId ?? 0 }])),
  });
}

function volumes(input: number | null, output: number | null): ViewRow {
  return {
    INPUT_BYTES: input, OUTPUT_BYTES: output, COMPRESSION_RATIO: ratioAtLeastOne(input, output),
    INPUT_BYTES_DISPLAY: displayedSize(input), OUTPUT_BYTES_DISPLAY: displayedSize(output),
  };
}

function checkpoints(files: readonly ViewRow[]): ViewRow {
  return {
    'MIN_CHECKPOINT_CHANGE#': extremeOf(files, 'CHECKPOINT_CHANGE#', 'min'), 'MAX_CHECKPOINT_CHANGE#': extremeOf(files, 'CHECKPOINT_CHANGE#', 'max'),
    MIN_CHECKPOINT_TIME: extremeOf(files, 'CHECKPOINT_TIME', 'min'), MAX_CHECKPOINT_TIME: extremeOf(files, 'CHECKPOINT_TIME', 'max'),
  };
}

const averageOf = (rows: readonly ViewRow[], column: string): number | null => (rows.length === 0 ? null : (sumOf(rows, row => numberOf(row, column)) ?? 0) / rows.length);
const nullWhenNone = (count: number): number | null => (count === 0 ? null : count);
const addedUp = (a: number | null, b: number | null): number | null => (a === null && b === null ? null : (a ?? 0) + (b ?? 0));

function filesBackedUp(ctx: ViewContext, wanted: (row: ViewRow) => boolean): { readonly files: ViewRow[]; readonly input: number | null; readonly output: number | null } {
  const inSets = inDetailedSets('V$BACKUP_DATAFILE', ctx).map(({ file }) => file).filter(wanted);
  const copies = availableDatafileCopies(ctx).filter(wanted);
  const copied = sumOf(copies, outputBytesOf);
  return { files: [...inSets, ...copies], input: addedUp(sumOf(inSets, datafileBytesOf), copied), output: addedUp(sumOf(inSets, outputBytesOf), copied) };
}

summaryView('V$BACKUP_SET_SUMMARY', 'Totals over the available backup sets', [
  ['NUM_BACKUPSETS', 'num'], ['OLDEST_BACKUP_TIME', 'date'], ['NEWEST_BACKUP_TIME', 'date'], ['OUTPUT_BYTES', 'num'], ['ORIGINAL_INPUT_BYTES', 'num'], ['ORIGINAL_INPRATE_BYTES', 'num'],
  ['OUTPUT_RATE_BYTES', 'num'], ['COMPRESSION_RATIO', 'num'], ['ORIGINAL_INPUT_BYTES_DISPLAY', 'str', 4000], ['OUTPUT_BYTES_DISPLAY', 'str', 4000], ['ORIGINAL_INPRATE_BYTES_DISPLAY', 'str', 4000],
  ['OUTPUT_RATE_BYTES_DISPLAY', 'str', 4000], ['CON_ID', 'num'],
], ctx => {
  const sets = backupSetDetails(ctx);
  const output = sumOf(sets, set => numberOf(set, 'OUTPUT_BYTES'));
  const input = sumOf(sets, set => numberOf(set, 'ORIGINAL_INPUT_BYTES'));
  const inputRate = averageOf(sets, 'ORIGINAL_INPRATE_BYTES');
  const outputRate = averageOf(sets, 'OUTPUT_RATE_BYTES');
  return {
    NUM_BACKUPSETS: sets.length, OLDEST_BACKUP_TIME: extremeOf(sets, 'START_TIME', 'min'), NEWEST_BACKUP_TIME: extremeOf(sets, 'START_TIME', 'max'), OUTPUT_BYTES: output, ORIGINAL_INPUT_BYTES: input,
    ORIGINAL_INPRATE_BYTES: inputRate, OUTPUT_RATE_BYTES: outputRate, COMPRESSION_RATIO: ratioAtLeastOne(input, output), ORIGINAL_INPUT_BYTES_DISPLAY: displayedSize(input),
    OUTPUT_BYTES_DISPLAY: displayedSize(output), ORIGINAL_INPRATE_BYTES_DISPLAY: displayedSize(inputRate), OUTPUT_RATE_BYTES_DISPLAY: displayedSize(outputRate),
  };
});

summaryView('V$BACKUP_DATAFILE_SUMMARY', 'Totals over the data files backed up', [
  ['NUM_FILES_BACKED', 'num'], ['NUM_DISTINCT_FILES_BACKED', 'num'], ['NUM_DISTINCT_TS_BACKED', 'num'], ...CHECKPOINTS, ...VOLUMES,
], ctx => {
  const tablespaceOf = new Map(rowsOfView('V$DATAFILE', ctx).map(file => [file['FILE#'], file['TS#']]));
  const { files, input, output } = filesBackedUp(ctx, row => row['FILE#'] !== 0);
  return {
    NUM_FILES_BACKED: nullWhenNone(files.length), NUM_DISTINCT_FILES_BACKED: distinctCount(files, 'FILE#', 'CREATION_CHANGE#'),
    NUM_DISTINCT_TS_BACKED: new Set(files.map(file => tablespaceOf.get(file['FILE#']))).size, ...checkpoints(files), ...volumes(input, output),
  };
});

summaryView('V$BACKUP_CONTROLFILE_SUMMARY', 'Totals over the control files backed up', [
  ['NUM_FILES_BACKED', 'num'], ['NUM_DISTINCT_FILES_BACKED', 'num'], ...CHECKPOINTS, ...VOLUMES,
], ctx => {
  const { files, input, output } = filesBackedUp(ctx, row => row['FILE#'] === 0);
  return { NUM_FILES_BACKED: nullWhenNone(files.length), NUM_DISTINCT_FILES_BACKED: 1, ...checkpoints(files), ...volumes(input, output) };
});

summaryView('V$BACKUP_ARCHIVELOG_SUMMARY', 'Totals over the archived logs backed up', [
  ['NUM_FILES_BACKED', 'num'], ['NUM_DISTINCT_FILES_BACKED', 'num'], ['MIN_FIRST_CHANGE#', 'num'], ['MAX_NEXT_CHANGE#', 'num'], ['MIN_FIRST_TIME', 'date'], ['MAX_NEXT_TIME', 'date'], ...VOLUMES,
], ctx => {
  const logs = inDetailedSets('V$BACKUP_REDOLOG', ctx).map(({ file }) => file);
  const sets = backupSetDetails(ctx).filter(set => set.BACKUP_TYPE === 'L');
  return {
    NUM_FILES_BACKED: logs.length, NUM_DISTINCT_FILES_BACKED: distinctCount(logs, 'THREAD#', 'SEQUENCE#', 'RESETLOGS_CHANGE#', 'RESETLOGS_TIME'),
    'MIN_FIRST_CHANGE#': extremeOf(logs, 'FIRST_CHANGE#', 'min'), 'MAX_NEXT_CHANGE#': extremeOf(logs, 'NEXT_CHANGE#', 'max'),
    MIN_FIRST_TIME: extremeOf(logs, 'FIRST_TIME', 'min'), MAX_NEXT_TIME: extremeOf(logs, 'NEXT_TIME', 'max'),
    ...volumes(sumOf(sets, set => numberOf(set, 'ORIGINAL_INPUT_BYTES')) ?? 0, sumOf(sets, set => numberOf(set, 'OUTPUT_BYTES')) ?? 0),
  };
});

summaryView('V$BACKUP_SPFILE_SUMMARY', 'Totals over the server parameter files backed up', [
  ['NUM_FILES_BACKED', 'num'], ['NUM_DISTINCT_FILES_BACKED', 'num'], ['MIN_MODIFICATION_TIME', 'date'], ['MAX_MODIFICATION_TIME', 'date'], ['INPUT_BYTES', 'num'], ['INPUT_BYTES_DISPLAY', 'str', 4000],
  ['CON_ID', 'num'],
], ctx => {
  const files = inDetailedSets('V$BACKUP_SPFILE', ctx).map(({ file }) => file);
  const input = sumOf(files, file => numberOf(file, 'BYTES'));
  return {
    NUM_FILES_BACKED: files.length, NUM_DISTINCT_FILES_BACKED: distinctCount(files, 'MODIFICATION_TIME'), MIN_MODIFICATION_TIME: extremeOf(files, 'MODIFICATION_TIME', 'min'),
    MAX_MODIFICATION_TIME: extremeOf(files, 'MODIFICATION_TIME', 'max'), INPUT_BYTES: input, INPUT_BYTES_DISPLAY: displayedSize(input),
  };
});

summaryView('V$BACKUP_COPY_SUMMARY', 'Totals over the image copies', [
  ['NUM_COPIES', 'num'], ['NUM_DISTINCT_COPIES', 'num'], ...CHECKPOINTS, ['OUTPUT_BYTES', 'num'], ['OUTPUT_BYTES_DISPLAY', 'str', 4000], ['CON_ID', 'num'],
], ctx => {
  const copies = availableDatafileCopies(ctx);
  const output = sumOf(copies, outputBytesOf);
  return {
    NUM_COPIES: copies.length, NUM_DISTINCT_COPIES: copies.length === 0 ? null : distinctCount(copies, 'FILE#', 'CREATION_CHANGE#', 'CHECKPOINT_CHANGE#'), ...checkpoints(copies),
    OUTPUT_BYTES: output, OUTPUT_BYTES_DISPLAY: displayedSize(output),
  };
});
