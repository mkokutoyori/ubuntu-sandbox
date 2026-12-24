import type { DataColumn } from '@/database/oracle/commands/QueryResultRenderer';

const LINE_WIDTH = 80;
const HEADING_WIDTH = 80;
const WIDTH_MODULUS = 256;
const ABSENT_LENGTH = 255;
const ROWS_WITHOUT_FEEDBACK = 6;
export const DEFAULT_NUMBER_WIDTH = 10;

const FIXED_WIDTHS: ReadonlyMap<string, number> = new Map([
  ['TIMESTAMP', 31], ['TIMESTAMP WITH TIME ZONE', 37], ['TIMESTAMP WITH LOCAL TIME ZONE', 31],
  ['INTERVAL DAY TO SECOND', 19], ['INTERVAL YEAR TO MONTH', 10], ['ROWID', 18], ['RAW', 80], ['CLOB', 80], ['BLOB', 80], ['LONG', 80],
]);

interface ReportColumn {
  readonly heading: string;
  readonly width: number;
  readonly numeric: boolean;
  readonly texts: readonly string[];
}

const fitted = (text: string, width: number, numeric: boolean): string => {
  const cut = text.slice(0, width);
  return numeric ? cut.padStart(width) : cut.padEnd(width);
};

function padded(text: string, width: number, numeric: boolean): string {
  if (width <= HEADING_WIDTH) return fitted(text, width, numeric);
  const paddedWidth = width % WIDTH_MODULUS;
  return text.padEnd(paddedWidth === ABSENT_LENGTH ? 0 : paddedWidth);
}

function reportColumn(column: DataColumn, numberWidth: number): ReportColumn {
  const longest = Math.max(0, ...column.texts.map(text => text.length));
  const width = column.numeric ? numberWidth : FIXED_WIDTHS.get(column.typeName.replace(/\(\d+(?:,\d+)?\)/g, '')) ?? column.width ?? longest;
  return { heading: column.name, width, numeric: column.numeric, texts: column.texts };
}

function wrapped(columns: readonly ReportColumn[], cell: (column: ReportColumn) => string): string[] {
  const lines: string[] = [];
  let current: string[] = [];
  let used = 0;
  for (const column of columns) {
    const needed = (current.length > 0 ? 1 : 0) + column.width;
    if (used + needed > LINE_WIDTH) {
      lines.push(current.join(' '));
      current = [];
      used = 0;
    }
    used += (current.length > 0 ? 1 : 0) + column.width;
    current.push(cell(column));
  }
  return [...lines, current.join(' ')];
}

export function queryReport(data: readonly DataColumn[], numberWidth: number): string[] {
  const rows = data[0]?.texts.length ?? 0;
  if (rows === 0) return ['', 'no rows selected'];
  const columns = data.map(column => reportColumn(column, numberWidth));
  const headingWidth = (column: ReportColumn): number => Math.min(column.width, HEADING_WIDTH);
  const dashes = wrapped(columns, column => '-'.repeat(headingWidth(column)));
  const lines = wrapped(columns, column => fitted(column.heading, headingWidth(column), column.numeric)).flatMap((heading, index) => [heading, dashes[index]]);
  for (let row = 0; row < rows; row++) {
    const printed = wrapped(columns, column => padded(column.texts[row], column.width, column.numeric));
    lines.push(...printed, ...(printed.length > 1 ? [' '] : []));
  }
  return rows > ROWS_WITHOUT_FEEDBACK ? [...lines, '', `${rows} rows selected`] : lines;
}
