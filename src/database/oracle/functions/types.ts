import type { CellValue } from '../../engine/storage/BaseStorage';

export interface SqlFunctionContext {
  sessionUser: string;
  currentSchema: string;
  compare(a: CellValue, b: CellValue): number;
  coerceDate(value: unknown): Date | null;
  clockText(): { sysdate: string; systimestamp: string };
  formatDate(d: Date): string;
  metadataFunction(name: import('../metadata/MetadataApi').MetadataFunction, args: CellValue[]): CellValue;
  userId(): number | null;
  schemaExists(name: string): boolean;
  objectVisible(qualifier: string | null, name: string): boolean;
  sysGuid(): CellValue;
  callOut?(): import('../network/UtlNetworkEngine').UtlNetworkEngine | undefined;
}

export type SqlFunctionImpl = (args: CellValue[], ctx: SqlFunctionContext) => CellValue;

export type SqlFunctionBundle = Record<string, SqlFunctionImpl>;
