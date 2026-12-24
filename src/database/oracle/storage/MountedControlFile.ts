import type { RuntimeArchivedLogRecord, RuntimeBackupRecord } from '../views/OracleRuntimeState';

export type ControlFileOrigin = 'CURRENT' | 'BACKUP' | 'CREATED';

export interface ForgottenRecords {
  readonly archivedLogs: readonly RuntimeArchivedLogRecord[];
  readonly backups: readonly RuntimeBackupRecord[];
}

export class MountedControlFile {
  private _origin: ControlFileOrigin = 'CURRENT';
  private _recovered = false;
  private _behindDatafiles = false;
  private _implicitCrosscheckDue = false;
  private readonly forgottenLogs = new Map<string, RuntimeArchivedLogRecord>();
  private readonly forgottenBackups = new Map<string, RuntimeBackupRecord>();

  get origin(): ControlFileOrigin { return this._origin; }

  get behindDatafiles(): boolean { return this._behindDatafiles; }

  get recoveryDue(): boolean { return this._origin === 'BACKUP' && !this._recovered; }

  restoredFromBackup(forgotten: ForgottenRecords, behindDatafiles: boolean): void {
    this._origin = 'BACKUP';
    this._recovered = false;
    this._behindDatafiles = this._behindDatafiles || behindDatafiles;
    this._implicitCrosscheckDue = true;
    for (const log of forgotten.archivedLogs) this.forgottenLogs.set(log.name, log);
    for (const backup of forgotten.backups) this.forgottenBackups.set(backup.handle, backup);
  }

  databaseRecovered(): void {
    this._recovered = true;
    this._behindDatafiles = false;
  }

  created(): void {
    this.openedWithResetlogs();
    this._origin = 'CREATED';
  }

  openedWithResetlogs(): void {
    this._origin = 'CURRENT';
    this._recovered = false;
    this._behindDatafiles = false;
    this._implicitCrosscheckDue = false;
  }

  takeImplicitCrosscheck(): boolean {
    const due = this._implicitCrosscheckDue;
    this._implicitCrosscheckDue = false;
    return due;
  }

  unrecordedLogs(): RuntimeArchivedLogRecord[] {
    return [...this.forgottenLogs.values()].sort((a, b) => a.firstScn - b.firstScn);
  }

  recallLog(path: string): RuntimeArchivedLogRecord | undefined {
    const log = this.forgottenLogs.get(path);
    this.forgottenLogs.delete(path);
    return log;
  }

  recallBackup(handle: string): RuntimeBackupRecord | undefined {
    const backup = this.forgottenBackups.get(handle);
    this.forgottenBackups.delete(handle);
    return backup;
  }
}
