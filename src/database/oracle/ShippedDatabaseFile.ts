import type { DatabaseToAdopt, MountedDatabaseDescription } from '@/adapters/OracleDatabaseDuplication';

export type ShippedFileKind = 'DATAFILE' | 'CONTROLFILE' | 'ARCHIVEDLOG' | 'PASSWORDFILE';

export interface ShippedDatabaseFile {
  readonly kind: ShippedFileKind;
  readonly fileNo: number;
  readonly path: string;
  readonly tablespace: string;
  readonly tablespaceType: string;
  readonly sizeBytes: number;
  readonly body: string;
  readonly fromDbUniqueName: string;
  readonly log?: { readonly sequence: number; readonly firstScn: number; readonly resetlogsId?: number };
  readonly database?: DatabaseToAdopt;
}

export interface DatabaseDuplicationPort {
  describe(): MountedDatabaseDescription;
  adopt(source: DatabaseToAdopt): void;
}

export interface DatabaseFileRequest {
  readonly operation: 'READ' | 'REMOVE' | 'DESCRIBE';
  readonly path: string;
}
