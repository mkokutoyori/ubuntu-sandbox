import type { CellValue, StorageRow, TableMeta } from '../../engine/storage/BaseStorage';
import type { DateFormat } from './AccessParameters';

export interface ExternalTableHost {
  readonly serverProcess: string;
  now(): Date;
  directoryPath(name: string): string | undefined;
  mayWrite(directory: string): boolean;
  readFile(path: string): string | null;
  writeFile(path: string, content: string): void;
  dateOf(text: string, format: DateFormat | null, column: TableMeta['columns'][number]): CellValue;
  dateText(text: string, format: DateFormat): string;
  convert(table: TableMeta, row: StorageRow): void;
}
