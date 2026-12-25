import { oracleFailure } from '../OracleFailure';
import { ORACLE_ERRORS, databaseFilePath } from '../OracleConfig';
import type { OracleInstance } from '../OracleInstance';
import type { DatafileEntry, OracleStorage, TablespaceMeta } from '../OracleStorage';
import { segmentExtents } from './SegmentCatalog';

export function requireDroppableFile(storage: OracleStorage, instance: OracleInstance, tablespace: TablespaceMeta, file: string | number, temporary: boolean): DatafileEntry {
  if (tablespace.name === 'SYSTEM') throw oracleFailure(ORACLE_ERRORS.ORA_01541);
  const entry = locate(storage, tablespace, file, temporary);
  if (tablespace.datafiles.length === 1) throw oracleFailure(ORACLE_ERRORS.ORA_03261, tablespace.name);
  if (tablespace.datafiles[0] === entry) throw oracleFailure(ORACLE_ERRORS.ORA_03263, tablespace.name);
  if (entry.fileNo !== undefined && segmentExtents(storage).some(extent => extent.fileId === entry.fileNo)) throw oracleFailure(ORACLE_ERRORS.ORA_03262);
  return entry;
}

function locate(storage: OracleStorage, tablespace: TablespaceMeta, file: string | number, temporary: boolean): DatafileEntry {
  const path = typeof file === 'string' ? databaseFilePath(file) : pathOfNumber(storage, file, temporary);
  const member = tablespace.datafiles.find(entry => entry.path === path);
  if (member !== undefined) return member;
  const known = storage.getAllTablespaces().some(({ datafiles }) => datafiles.some(entry => entry.path === path));
  if (path === null || !known) throw oracleFailure(ORACLE_ERRORS.ORA_01565, String(file));
  throw oracleFailure(ORACLE_ERRORS.ORA_03284, path, tablespace.name);
}

function pathOfNumber(storage: OracleStorage, fileNo: number, temporary: boolean): string | null {
  return (temporary ? storage.listTempfiles() : storage.listDatafiles()).find(file => file.fileNo === fileNo)?.path ?? null;
}
