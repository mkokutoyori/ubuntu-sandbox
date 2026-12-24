import type { BackupSet } from '../catalog/types';
import type { IRmanOracleContext } from '../integration/IRmanOracleContext';
import { formatOracleDate, rmanWall } from './pureUtils';
import { renderTable, type TableColumn } from '@/network/devices/shells/cli/TextTable';

export const NO_DATAFILE_COPY = 'specification does not match any datafile copy in the repository';
export const NO_CONTROLFILE_COPY = 'specification does not match any control file copy in the repository';
export const NO_BACKUP_SET = 'specification does not match any backup set in the repository';
export const NO_FOREIGN_ARCHIVED_LOG = 'specification does not match any foreign archived log in the repository';
export const NOTHING_TO_VALIDATE = 'validate cancelled because there are no files to validate';
export const excludedFromWholeBackup = (fileNo: number): string => `file ${fileNo} is excluded from whole database backup`;
export const NO_ARCHIVED_LOG = 'specification does not match any archived log in the repository';
export const NO_BACKUP = 'specification does not match any backup in the repository';

const STATUS_CODES = { AVAILABLE: 'A', EXPIRED: 'X', UNAVAILABLE: 'U', DELETED: 'D' } as const;

function byFileThenNewest(a: BackupSet, b: BackupSet): number {
  return (a.datafiles[0]?.fileNo ?? 0) - (b.datafiles[0]?.fileNo ?? 0) || (b.datafiles[0]?.ckpScn.value ?? 0) - (a.datafiles[0]?.ckpScn.value ?? 0) || b.bsKey - a.bsKey;
}

function byNewest(a: BackupSet, b: BackupSet): number {
  return b.pieces[0].checkpointScn.value - a.pieces[0].checkpointScn.value || b.bsKey - a.bsKey;
}

export function copiesInListingOrder(copies: ReadonlyArray<BackupSet>): BackupSet[] {
  return [
    ...copies.filter(set => set.type === 'DATAFILECOPY').sort(byFileThenNewest),
    ...copies.filter(set => set.type === 'CONTROLFILECOPY').sort(byNewest),
  ];
}

export function datafileCopyLines(unordered: ReadonlyArray<BackupSet>, ctx: IRmanOracleContext, expired: ReadonlySet<number> = new Set()): string[] {
  return datafileCopyTable([...unordered].sort(byFileThenNewest), ctx, expired);
}

export function datafileCopyTable(copies: ReadonlyArray<BackupSet>, ctx: IRmanOracleContext, expired: ReadonlySet<number> = new Set()): string[] {
  const shortDate = (epochMs: number): string => formatOracleDate(rmanWall(ctx, epochMs));
  const statusCode = (set: BackupSet): string => (expired.has(set.bsKey) ? 'X' : STATUS_CODES[set.pieces[0]?.status ?? 'AVAILABLE']);
  const columns: ReadonlyArray<TableColumn<BackupSet>> = [
    { header: 'Key',             width: 7,  value: set => String(set.bsKey) },
    { header: 'File',            width: 4,  value: set => String(set.datafiles[0]?.fileNo ?? 0) },
    { header: 'S',               width: 1,  value: statusCode },
    { header: 'Completion Time', width: 15, value: set => shortDate(set.completionTime) },
    { header: 'Ckp SCN',         width: 10, value: set => String(set.datafiles[0]?.ckpScn.value ?? 0) },
    { header: 'Ckp Time',        width: 15, value: set => shortDate(set.datafiles[0]?.ckpTime ?? set.completionTime) },
    { header: 'Sparse',          width: 6,  value: () => 'NO' },
  ];
  const rows = copies.flatMap((set, index) => [
    ...(index === 0 ? [] : ['']),
    ...renderTable([set], columns, { gap: 1, rule: false, header: false, padTrailing: true }),
    `        Name: ${set.pieces[0].path}`,
    ...(set.tag.label === '' ? [] : [`        Tag: ${set.tag.label}`]),
  ]);
  const [header, rule] = renderTable([], columns, { gap: 1, rule: true, padTrailing: false });
  return ['List of Datafile Copies', '=======================', '', header, rule, ...rows];
}

export function controlfileCopyLines(unordered: ReadonlyArray<BackupSet>, ctx: IRmanOracleContext, expired: ReadonlySet<number> = new Set()): string[] {
  return controlfileCopyTable([...unordered].sort(byNewest), ctx, expired);
}

export function controlfileCopyTable(copies: ReadonlyArray<BackupSet>, ctx: IRmanOracleContext, expired: ReadonlySet<number> = new Set()): string[] {
  const shortDate = (epochMs: number): string => formatOracleDate(rmanWall(ctx, epochMs));
  const columns: ReadonlyArray<TableColumn<BackupSet>> = [
    { header: 'Key',             width: 7,  value: set => String(set.bsKey) },
    { header: 'S',               width: 1,  value: set => (expired.has(set.bsKey) ? 'X' : STATUS_CODES[set.pieces[0]?.status ?? 'AVAILABLE']) },
    { header: 'Completion Time', width: 15, value: set => shortDate(set.completionTime) },
    { header: 'Ckp SCN',         width: 10, value: set => String(set.pieces[0].checkpointScn.value) },
    { header: 'Ckp Time',        width: 15, value: set => shortDate(set.completionTime) },
  ];
  const rows = copies.flatMap((set, index) => [
    ...(index === 0 ? [] : ['']),
    ...renderTable([set], columns, { gap: 1, rule: false, header: false, padTrailing: true }),
    `        Name: ${set.pieces[0].path}`,
    `        Tag: ${set.tag.label}`,
  ]);
  const [header, rule] = renderTable([], columns, { gap: 1, rule: true, padTrailing: true });
  return ['List of Control File Copies', '===========================', '', header, rule, ...rows];
}

export function selectControlfileCopies(sets: ReadonlyArray<BackupSet>, filter: { readonly tag?: string }): BackupSet[] {
  return sets.filter(set => set.type === 'CONTROLFILECOPY' && (filter.tag === undefined || set.tag.label.toUpperCase() === filter.tag));
}

export interface DatafileCopyFilter {
  readonly fileNo?: string;
  readonly tablespace?: string;
  readonly tag?: string;
}

export function selectDatafileCopies(sets: ReadonlyArray<BackupSet>, ctx: IRmanOracleContext, filter: DatafileCopyFilter): BackupSet[] {
  const tablespaceFiles = new Set(ctx.getDatafiles().filter(file => file.tablespace.toUpperCase() === filter.tablespace).map(file => file.fileNo));
  return sets.filter(set => set.type === 'DATAFILECOPY'
    && (filter.fileNo === undefined || set.datafiles.some(entry => entry.fileNo === Number(filter.fileNo)))
    && (filter.tablespace === undefined || set.datafiles.some(entry => tablespaceFiles.has(entry.fileNo)))
    && (filter.tag === undefined || set.tag.label.toUpperCase() === filter.tag));
}
