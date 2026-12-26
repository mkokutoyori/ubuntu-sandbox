import { OracleError } from '../../engine/types/DatabaseError';
import type { CellValue, StorageRow, TableMeta } from '../../engine/storage/BaseStorage';
import { KUP_ERRORS, oracleError } from '../OracleConfig';
import { splitRecords } from '../sqlloader/RecordReader';
import { bigDataParameters, type BigDataParameters } from './BigDataParameters';
import type { ExternalDefinition } from './ExternalDefinition';
import { openDataFiles } from './ExternalFiles';
import type { ExternalTableHost } from './ExternalTableHost';
import { cartridgeFailure } from './CartridgeFailure';

const BINARY_READERS: Readonly<Record<string, string>> = { parquet: KUP_ERRORS.NOT_PARQUET, avro: KUP_ERRORS.NOT_AVRO };
const DATE_MASK = 'YYYY-MM-DD HH24:MI:SS';
const FRACTION = '.FF';

export class BigDataAccess {
  private readonly parameters: BigDataParameters;

  constructor(private readonly host: ExternalTableHost, private readonly table: TableMeta, private readonly definition: ExternalDefinition) {
    this.parameters = bigDataParameters(definition.accessParameters ?? '');
  }

  rows(): StorageRow[] {
    const { format, skippedLines } = this.parameters;
    if (format !== 'textfile' && format !== 'csv' && BINARY_READERS[format] === undefined) throw cartridgeFailure('ODCIEXTTABLEOPEN', oracleError(KUP_ERRORS.UNKNOWN_READER, format));
    const files = openDataFiles(this.host, this.definition, 'PATH');
    if (BINARY_READERS[format] !== undefined) throw cartridgeFailure('ODCIEXTTABLEOPEN', BINARY_READERS[format]);
    return files.flatMap(({ content }) => splitRecords(content).slice(skippedLines).map(line => this.row(line)));
  }

  private row(line: string): StorageRow {
    const { columns } = this.table;
    const fields = this.fields(line);
    return columns.map((column, index) => this.cell(column, index, fields[index] ?? ''));
  }

  private cell(column: TableMeta['columns'][number], index: number, text: string): CellValue {
    if (text === '' || text === this.parameters.nullText) return null;
    const cells: StorageRow = new Array(this.table.columns.length).fill(null);
    const type = column.dataType.name.toUpperCase();
    try {
      cells[index] = type === 'DATE' ? this.host.dateOf(text, { type: 'DATE', mask: DATE_MASK }, column)
        : type.startsWith('TIMESTAMP') ? this.host.dateOf(text, { type: 'TIMESTAMP', mask: `${DATE_MASK}${FRACTION}` }, column) : text;
      this.host.convert(this.table, cells);
      return cells[index];
    } catch (error) {
      if (error instanceof OracleError) return null;
      throw error;
    }
  }

  private fields(line: string): string[] {
    const { terminator, quote } = this.parameters;
    if (quote === null) return line.split(terminator);
    const fields: string[] = [];
    let at = 0;
    while (at <= line.length) {
      let field = '';
      if (line[at] === quote) {
        at += 1;
        while (at < line.length && (line[at] !== quote || line[at + 1] === quote)) {
          field += line[at];
          at += line[at] === quote ? 2 : 1;
        }
        at += 1;
      }
      const found = line.indexOf(terminator, at);
      const end = found === -1 ? line.length : found;
      fields.push(field + line.slice(at, end));
      at = end + 1;
    }
    return fields;
  }
}
