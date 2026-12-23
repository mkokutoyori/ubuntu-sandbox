export interface DatafileCopyRecord {
  readonly recid: number;
  readonly name: string;
  readonly tag: string;
  readonly fileNo: number;
  readonly checkpointScn: number;
  readonly checkpointTime: number;
  readonly incrementalLevel: number | null;
  readonly bytes: number;
  readonly status: 'A' | 'D' | 'U' | 'X';
  readonly completedAt: number;
  readonly keep: boolean;
  readonly keepUntil: number | null;
  readonly keepLogs: boolean;
}

type DatafileCopySource = (deviceId: string) => readonly DatafileCopyRecord[];

let source: DatafileCopySource = () => [];

export function provideDatafileCopies(provider: DatafileCopySource): void {
  source = provider;
}

export function datafileCopiesOf(deviceId: string): readonly DatafileCopyRecord[] {
  return source(deviceId);
}

export interface BackupSetKeep {
  readonly until: number | null;
  readonly options: 'NOLOGS' | 'BACKUP_LOGS' | null;
}

type BackupSetKeepSource = (deviceId: string) => ReadonlyMap<number, BackupSetKeep>;

let keepSource: BackupSetKeepSource = () => new Map();

export function provideBackupSetKeeps(provider: BackupSetKeepSource): void {
  keepSource = provider;
}

export function backupSetKeepsOf(deviceId: string): ReadonlyMap<number, BackupSetKeep> {
  return keepSource(deviceId);
}
