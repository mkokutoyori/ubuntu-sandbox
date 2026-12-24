import type { ResultSet } from '@/database/engine/executor/ResultSet';
import { QueryResultRenderer, type TabulatedColumn } from '@/database/oracle/commands/QueryResultRenderer';
import type { SqlSessionFormats } from '../integration/IRmanOracleContext';

const LINE_WIDTH = 80;
const NUMBER_WIDTH = 10;
const EXACT_NUMBER_WIDTH = 40;
const TIMESTAMP_WIDTH = 31;
const ZONED_TIMESTAMP_WIDTH = 37;
const INTERVAL_WIDTH = 19;
const BINARY_FLOATING_WIDTH = 15;
const VALUE_PADDING_MODULUS = 256;
const ROWS_WITHOUT_COUNT = 6;
const DEFAULT_DATE_FORMAT = 'DD-MON-RR';

interface ListedColumn {
  readonly index: number;
  readonly heading: string;
  readonly width: number;
  readonly numeric: boolean;
}

function listedWidth(column: TabulatedColumn): number {
  switch (column.kind) {
    case 'number': return Math.max(NUMBER_WIDTH, column.heading.length);
    case 'timestamp': return TIMESTAMP_WIDTH;
    case 'zoned timestamp': return ZONED_TIMESTAMP_WIDTH;
    case 'interval': return INTERVAL_WIDTH;
    case 'binary floating': return BINARY_FLOATING_WIDTH;
    case 'raw':
    case 'long': return LINE_WIDTH;
    default: return column.width;
  }
}

function lineGroups(columns: readonly ListedColumn[]): ListedColumn[][] {
  const groups: ListedColumn[][] = [[]];
  let used = 0;
  for (const column of columns) {
    const needed = used + (used > 0 ? 1 : 0) + column.width;
    if (needed > LINE_WIDTH) {
      groups.push([column]);
      used = column.width;
    } else {
      groups[groups.length - 1].push(column);
      used = needed;
    }
  }
  return groups;
}

const displayWidth = (column: ListedColumn): number => Math.min(column.width, LINE_WIDTH);

function headingCell(column: ListedColumn): string {
  const heading = column.heading.slice(0, displayWidth(column));
  return column.numeric ? heading.padStart(displayWidth(column)) : heading.padEnd(displayWidth(column));
}

function valueCell(column: ListedColumn, value: string): string {
  if (column.numeric) return value.slice(0, NUMBER_WIDTH).padStart(column.width);
  return value.padEnd(Math.max(1, column.width % VALUE_PADDING_MODULUS));
}

export function queryListing(result: ResultSet, formats: SqlSessionFormats): string[] {
  if (result.rows.length === 0) return ['', 'no rows selected'];
  const table = new QueryResultRenderer({
    heading: true, pagesize: 0, linesize: Number.MAX_SAFE_INTEGER, colsep: ' ', underline: '-', recsep: 'OFF', recsepchar: ' ', newpage: 1,
    breaks: [], computes: [], numWidth: EXACT_NUMBER_WIDTH, longLength: LINE_WIDTH, longChunkSize: LINE_WIDTH, nullDisplay: '', wrap: true,
    dateFormat: formats.date ?? DEFAULT_DATE_FORMAT, timestampFormat: formats.timestamp, timestampTzFormat: formats.zonedTimestamp, dateLanguage: formats.language,
  }, new Map()).tabulate(result);
  const columns = table.columns
    .map((column, index): ListedColumn => ({ index, heading: column.heading, width: listedWidth(column), numeric: column.kind === 'number' }))
    .filter(column => result.columns[column.index].dataType?.precision !== 0 || column.numeric);
  const groups = lineGroups(columns);
  const line = (cells: readonly string[]): string => cells.join(' ');
  return [
    ...groups.flatMap(group => [line(group.map(headingCell)), line(group.map(column => '-'.repeat(displayWidth(column))))]),
    ...table.rows.flatMap(row => [...groups.map(group => line(group.map(column => valueCell(column, row[column.index])))), ...(groups.length > 1 ? [' '] : [])]),
    ...(result.rows.length > ROWS_WITHOUT_COUNT ? ['', `${result.rows.length} rows selected`] : []),
  ];
}
