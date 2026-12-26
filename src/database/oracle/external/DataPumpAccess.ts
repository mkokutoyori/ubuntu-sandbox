import type { StorageRow, TableMeta } from '../../engine/storage/BaseStorage';
import { decodeCell, encodeCell, type DumpCell } from '../datapump/DataPumpEngine';
import { parseCells } from '../functions/TypeInstance';
import { KUP_ERRORS, ORACLE_ERRORS, oracleError, osAdditionalInformation, osErrorLines } from '../OracleConfig';
import { parseDataPumpParameters } from './AccessParameters';
import { calloutFailure, cartridgeFailure } from './CartridgeFailure';
import type { ExternalDefinition } from './ExternalDefinition';
import { openDataFiles, openingLines, outputFile, pathIn } from './ExternalFiles';
import type { ExternalTableHost } from './ExternalTableHost';

interface UnloadedStream {
  readonly format: typeof STREAM_FORMAT;
  readonly columns: readonly { readonly name: string; readonly type: string }[];
  readonly rows: readonly (readonly DumpCell[])[];
}

const STREAM_FORMAT = 'ORACLE-SIM-EXTERNAL-STREAM';
const OPENINGS_OF_AN_UNLOAD = 1;
const OPENINGS_OF_A_READ = 3;

const familyOf = (type: string): string => (/CHAR/.test(type) ? 'TEXT' : /^(?:DATE|TIMESTAMP)/.test(type) ? 'DATE' : /^(?:NUMBER|FLOAT)/.test(type) ? 'NUMBER' : type);

function parsedStream(content: string): UnloadedStream | null {
  try {
    const parsed = parseCells(content) as UnloadedStream | null;
    return parsed?.format === STREAM_FORMAT ? parsed : null;
  } catch {
    return null;
  }
}

export class DataPumpAccess {
  constructor(private readonly host: ExternalTableHost, private readonly table: Pick<TableMeta, 'name' | 'columns'>, private readonly definition: ExternalDefinition) {}

  unload(rows: readonly StorageRow[]): void {
    const { host, definition, table } = this;
    const [first] = definition.locations;
    const journal = this.journal();
    if (first === undefined) throw cartridgeFailure('ODCIEXTTABLEOPEN', KUP_ERRORS.NO_SOURCE);
    const directory = first.directory ?? definition.defaultDirectory ?? '';
    const path = pathIn(host, directory, first.file);
    if (!host.mayWrite(directory)) throw cartridgeFailure('ODCIEXTTABLEOPEN', oracleError(KUP_ERRORS.NO_WRITE_ACCESS, directory));
    if (host.readFile(path) !== null) {
      const refusal = oracleError(KUP_ERRORS.FILE_EXISTS, first.file, host.directoryPath(directory) ?? '');
      journal(OPENINGS_OF_AN_UNLOAD, refusal);
      throw cartridgeFailure('ODCIEXTTABLEOPEN', refusal);
    }
    const stream: UnloadedStream = {
      format: STREAM_FORMAT, columns: table.columns.map(column => ({ name: column.name, type: column.dataType.name.toUpperCase() })), rows: rows.map(row => row.map(encodeCell)),
    };
    host.writeFile(path, JSON.stringify(stream));
    journal(OPENINGS_OF_AN_UNLOAD);
  }

  rows(): StorageRow[] {
    const { host, definition, table } = this;
    const files = openDataFiles(host, definition);
    this.journal()(OPENINGS_OF_A_READ);
    if (files.length === 0) throw cartridgeFailure('ODCIEXTTABLEOPEN', KUP_ERRORS.NO_SOURCE);
    return files.flatMap(({ path, content }) => {
      const stream = parsedStream(content);
      if (stream === null) {
        throw calloutFailure(
          'ODCIEXTTABLEOPEN', oracleError(ORACLE_ERRORS.ORA_31619, path), ORACLE_ERRORS.ORA_27072, ...osErrorLines('ENOTTY', 4), osAdditionalInformation(1), osAdditionalInformation(content.length),
        );
      }
      const sources = table.columns.map(column => {
        const at = stream.columns.findIndex(unloaded => unloaded.name === column.name);
        if (at < 0) throw cartridgeFailure('ODCIEXTTABLEOPEN', oracleError(ORACLE_ERRORS.ORA_26034, column.name));
        const wanted = familyOf(column.dataType.name.toUpperCase());
        const unloaded = familyOf(stream.columns[at].type);
        if (wanted !== unloaded && wanted !== 'TEXT') throw cartridgeFailure('ODCIEXTTABLEOPEN', oracleError(ORACLE_ERRORS.ORA_26097, column.name));
        return { at, asText: wanted === 'TEXT' };
      });
      return stream.rows.map(cells => {
        const row: StorageRow = sources.map(({ at, asText }) => {
          const value = decodeCell(cells[at]);
          return asText && typeof value === 'number' ? String(value) : value;
        });
        return row;
      });
    });
  }

  private journal(): (openings: number, ...remarks: readonly string[]) => void {
    const { host, definition, table } = this;
    const { logFile } = parseDataPumpParameters(definition.accessParameters ?? '');
    const file = outputFile(host, definition.defaultDirectory, logFile, table.name, 'log');
    return (openings, ...remarks) => file?.append([...Array.from({ length: openings }, () => openingLines(host)).flat(), ...remarks].map(line => `${line}\n`).join(''));
  }
}
