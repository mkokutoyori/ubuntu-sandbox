import { padToWidth } from '@/network/devices/shells/cli/TextTable';
import type { DescribedColumn } from './RelationColumns';

const LINE_NUMBER_WIDTH = 11;
const NULLABILITY_WIDTH = 9;

function describedType(column: DescribedColumn): string {
  const { type, precision, scale } = column;
  if (type === 'UROWID' && (precision === undefined || precision === 4000)) return 'ROWID';
  if (type.startsWith('INTERVAL')) return type;
  if (type.startsWith('TIMESTAMP') && precision !== undefined) return type.replace('TIMESTAMP', `TIMESTAMP(${precision})`);
  if (precision !== undefined) {
    if (scale !== undefined && scale !== 0) return `${type}(${precision},${scale})`;
    return `${type}(${precision}${column.charSemantics ? ' CHAR' : ''})`;
  }
  return type === 'NUMBER' && scale !== undefined && scale !== 0 ? `${type}(38,${scale})` : type;
}

export function describedColumnLines(columns: ReadonlyArray<DescribedColumn>, linesize: number, numbered = false): string[] {
  const typeWidth = Math.max(1, Math.round(0.4 * (linesize - LINE_NUMBER_WIDTH)));
  const nameWidth = Math.max(1, linesize - LINE_NUMBER_WIDTH - typeWidth) - (numbered ? LINE_NUMBER_WIDTH - 1 : 0);
  const lead = ' '.repeat(numbered ? LINE_NUMBER_WIDTH : 1);
  const rows = columns.flatMap((column, index) => {
    const type = describedType(column);
    const prefix = numbered ? `${String(index + 1).padStart(5)}      ` : ' ';
    const typeLines = Array.from({ length: Math.max(1, Math.ceil(type.length / typeWidth)) }, (_, line) => type.slice(line * typeWidth, (line + 1) * typeWidth));
    return [
      `${prefix}${padToWidth(column.name, nameWidth + 1)}${padToWidth(column.nullable ? '' : 'NOT NULL', NULLABILITY_WIDTH)}${typeLines[0]}`,
      ...typeLines.slice(1).map(continuation => `${' '.repeat(prefix.length + nameWidth + 1 + NULLABILITY_WIDTH)}${continuation}`),
    ];
  });
  return [
    `${lead}${padToWidth('Name', nameWidth + 1)}Null?    Type`,
    `${lead}${'-'.repeat(nameWidth)} -------- ${'-'.repeat(typeWidth)}`,
    ...rows,
  ];
}
