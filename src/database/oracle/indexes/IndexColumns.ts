import type { IndexMeta, TableMeta } from '../../engine/storage/BaseStorage';

export interface IndexColumnEntry {
  columnName: string;
  position: number;
  length: number;
  charLength: number;
  descend: 'ASC' | 'DESC';
  expression: string | null;
}

export interface HiddenIndexColumn {
  index: IndexMeta;
  position: number;
  name: string;
  internalId: number;
}

const ATTRIBUTE_PATH = /^"[^"]+"(?:\."[^"]+")+$/;

export const isComputedKey = (expression: string | null): boolean => expression !== null && !ATTRIBUTE_PATH.test(expression);

export function hiddenIndexColumns(table: TableMeta, siblings: IndexMeta[], laidColumns = table.columns.length): HiddenIndexColumn[] {
  let next = laidColumns + (table.unusedColumnDefinitions?.length ?? 0) + 1;
  const hidden: HiddenIndexColumn[] = [];
  for (const index of siblings) {
    index.columns.forEach((_, position) => {
      const expression = index.expressions?.[position] ?? null;
      if ((expression === null || ATTRIBUTE_PATH.test(expression)) && index.descending?.[position] !== true) return;
      hidden.push({ index, position, name: `SYS_NC${String(next).padStart(5, '0')}$`, internalId: next });
      next++;
    });
  }
  return hidden;
}

function quoteTableColumns(text: string, table: TableMeta): string {
  if (text.includes('"."')) return text;
  const names = new Set(table.columns.map(c => c.name.toUpperCase()));
  return text.replace(/"[^"]*"|'[^']*'|[A-Za-z_][A-Za-z0-9_$#]*/g, token => (names.has(token.toUpperCase()) && !/^["']/.test(token) ? `"${token.toUpperCase()}"` : token));
}

export function indexColumnEntries(index: IndexMeta, table: TableMeta | undefined, siblings: IndexMeta[] = [index], laidColumns?: number): IndexColumnEntry[] {
  const hiddenOf = table === undefined ? [] : hiddenIndexColumns(table, siblings, laidColumns).filter(hidden => hidden.index === index);
  return index.columns.map((column, i) => {
    const expression = index.expressions?.[i] ?? null;
    const hidden = hiddenOf.find(entry => entry.position === i)?.name ?? null;
    const source = expression === null ? table?.columns.find(c => c.name.toUpperCase() === column.toUpperCase()) : undefined;
    const base = expression === null ? source : table?.columns.find(c => expression.toUpperCase().includes(c.name.toUpperCase()));
    const type = base?.dataType;
    const textual = type !== undefined && ['VARCHAR', 'VARCHAR2', 'CHAR', 'NVARCHAR2', 'NCHAR'].includes(String(type.baseType).toUpperCase());
    const length = type === undefined ? column.length : textual ? (type.precision ?? 0) : String(type.baseType).toUpperCase() === 'DATE' ? 7 : 22;
    const written = (hidden === null ? null : expression) ?? (index.descending?.[i] ? column : null);
    return {
      columnName: hidden ?? column,
      position: i + 1,
      length,
      charLength: textual ? (type?.precision ?? 0) : 0,
      descend: index.descending?.[i] ? 'DESC' : 'ASC',
      expression: written === null || table === undefined ? null : quoteTableColumns(written, table),
    };
  });
}
