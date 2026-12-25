import { datafileFailure, oracleFailure } from '../OracleFailure';
import { ORACLE_ERRORS, oracleError } from '../OracleConfig';
import type { OracleInstance } from '../OracleInstance';
import type { NumberedDatafile, OracleStorage, TablespaceMeta } from '../OracleStorage';

const place = ({ fileNo, entry }: NumberedDatafile): { fileNo: number; path: string } => ({ fileNo, path: entry.path });
const isActive = ({ entry }: NumberedDatafile): boolean => entry.onlineBackup?.active === true;
const isOffline = ({ entry, tablespace }: NumberedDatafile): boolean => entry.offline === true || tablespace.status === 'OFFLINE';
const isReadOnly = ({ tablespace }: NumberedDatafile): boolean => tablespace.status === 'READ ONLY';

export class OnlineBackup {
  constructor(private readonly storage: OracleStorage, private readonly instance: OracleInstance) {}

  beginTablespace(tablespace: TablespaceMeta): void {
    this.requireOpen();
    if (tablespace.status === 'READ ONLY') throw oracleFailure(ORACLE_ERRORS.ORA_01642, tablespace.name);
    const files = this.filesOf(tablespace);
    const offline = files.find(isOffline);
    if (offline !== undefined) throw datafileFailure(ORACLE_ERRORS.ORA_01128, place(offline));
    this.begin(files);
  }

  endTablespace(tablespace: TablespaceMeta): void {
    if (tablespace.status === 'READ ONLY') throw oracleFailure(ORACLE_ERRORS.ORA_01642, tablespace.name);
    const files = this.filesOf(tablespace);
    if (files.every(isOffline)) throw oracleFailure(ORACLE_ERRORS.ORA_01140);
    this.end(files);
  }

  beginDatabase(): void {
    this.requireOpen();
    this.begin(this.storage.numberedDatafiles().filter(file => !isOffline(file) && !isReadOnly(file)));
  }

  endDatabase(): void {
    const files = this.storage.numberedDatafiles();
    const outside = files.filter(file => !isActive(file) && !isReadOnly(file));
    this.end(files);
    if (this.instance.state !== 'OPEN' || outside.length === 0) return;
    this.instance.logAlertEvent(outside.map(({ fileNo }) => `WARNING: datafile #${fileNo} was not in online backup mode`).join('\n'));
    throw oracleFailure(ORACLE_ERRORS.ORA_01260);
  }

  endDatafiles(files: readonly NumberedDatafile[]): void {
    const open = this.instance.state === 'OPEN';
    const refused = files.filter(file => open || !isActive(file));
    for (const file of files) if (!refused.includes(file)) this.leave(file);
    if (refused.length === 0) return;
    throw oracleFailure([
      oracleError(ORACLE_ERRORS.ORA_01235, String(refused.length), String(files.length - refused.length)),
      oracleError(open ? ORACLE_ERRORS.ORA_01234 : ORACLE_ERRORS.ORA_01199, String(refused[0].fileNo)),
      oracleError(ORACLE_ERRORS.ORA_01110, String(refused[0].fileNo), refused[0].entry.path),
    ].join('\n'));
  }

  requireWritesPreventable(files: readonly NumberedDatafile[]): void {
    const active = files.find(isActive);
    if (active !== undefined) throw datafileFailure(ORACLE_ERRORS.ORA_01150, place(active));
  }

  filesOf({ name }: TablespaceMeta): NumberedDatafile[] {
    return this.storage.numberedDatafiles().filter(({ tablespace }) => tablespace.name === name);
  }

  private begin(files: readonly NumberedDatafile[]): void {
    if (!this.instance.archiveLogMode) throw oracleFailure(ORACLE_ERRORS.ORA_01123);
    const active = files.find(isActive);
    if (active !== undefined) throw datafileFailure(ORACLE_ERRORS.ORA_01146, place(active));
    const { scn, timeMs } = this.instance.checkpointToFreeze();
    for (const { entry } of files) entry.onlineBackup = { active: true, scn, timeMs };
  }

  private end(files: readonly NumberedDatafile[]): void {
    const active = files.filter(isActive);
    if (active.length === 0) throw oracleFailure(ORACLE_ERRORS.ORA_01142);
    for (const file of active) this.leave(file);
  }

  private leave({ entry }: NumberedDatafile): void {
    this.storage.leaveOnlineBackup(entry);
    if (this.instance.state === 'OPEN') return;
    delete entry.needsRecovery;
    delete entry.restoredCheckpoint;
  }

  private requireOpen(): void {
    if (this.instance.state !== 'OPEN') throw oracleFailure(ORACLE_ERRORS.ORA_01109);
  }
}
