import type { IndexMeta, TableMeta } from '../../engine/storage/BaseStorage';

export interface IndexColumnEntry {
  columnName: string;
  position: number;
  length: number;
  charLength: number;
  descend: 'ASC' | 'DESC';
  expression: string | null;
}

const HIDDEN_NAME = /^SYS_NC(\d{5})\$$/;

export function nextHiddenColumnNumber(table: TableMeta, siblings: IndexMeta[]): number {
  let highest = table.columns.length;
  for (const index of siblings) {
    for (const name of index.hiddenColumns ?? []) {
      const m = name ? HIDDEN_NAME.exec(name) : null;
      if (m) highest = Math.max(highest, Number(m[1]));
    }
  }
  return highest + 1;
}

export function hiddenColumnNamesFor(index: IndexMeta, table: TableMeta, siblings: IndexMeta[]): (string | null)[] {
  let next = nextHiddenColumnNumber(table, siblings);
  return index.columns.map((_, i) => {
    const needsHidden = (index.expressions?.[i] ?? null) !== null || index.descending?.[i] === true;
    return needsHidden ? `SYS_NC${String(next++).padStart(5, '0')}$` : null;
  });
}

function quoteTableColumns(text: string, table: TableMeta): string {
  const names = new Set(table.columns.map(c => c.name.toUpperCase()));
  return text.replace(/"[^"]*"|'[^']*'|[A-Za-z_][A-Za-z0-9_$#]*/g, token => (names.has(token.toUpperCase()) && !/^["']/.test(token) ? `"${token.toUpperCase()}"` : token));
}

export function indexColumnEntries(index: IndexMeta, table: TableMeta | undefined): IndexColumnEntry[] {
  return index.columns.map((column, i) => {
    const expression = index.expressions?.[i] ?? null;
    const hidden = index.hiddenColumns?.[i] ?? null;
    const source = expression === null ? table?.columns.find(c => c.name.toUpperCase() === column.toUpperCase()) : undefined;
    const base = expression === null ? source : table?.columns.find(c => expression.toUpperCase().includes(c.name.toUpperCase()));
    const type = base?.dataType;
    const textual = type !== undefined && ['VARCHAR', 'VARCHAR2', 'CHAR', 'NVARCHAR2', 'NCHAR'].includes(String(type.baseType).toUpperCase());
    const length = type === undefined ? column.length : textual ? (type.precision ?? 0) : String(type.baseType).toUpperCase() === 'DATE' ? 7 : 22;
    const written = expression ?? (index.descending?.[i] ? column : null);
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
