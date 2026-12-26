import type { CellValue, StorageRow, TableMeta } from '../../engine/storage/BaseStorage';
import type { ServerProgramOutcome } from '../OracleInstance';
import type { DateFormat } from './AccessParameters';

export interface ExternalTableHost {
  readonly serverProcess: string;
  now(): Date;
  directoryPath(name: string): string | undefined;
  mayWrite(directory: string): boolean;
  mayExecute(directory: string, owner: string): boolean;
  runProgram(path: string, argument: string): ServerProgramOutcome;
  fileExists(path: string): boolean;
  readFile(path: string): string | null;
  writeFile(path: string, content: string): void;
  dateOf(text: string, format: DateFormat | null, column: TableMeta['columns'][number]): CellValue;
  dateText(text: string, format: DateFormat): string;
  shownDate(value: string): string;
  convert(table: TableMeta, row: StorageRow): void;
}
