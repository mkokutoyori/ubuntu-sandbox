export type RelationExists = (name: string) => boolean;

interface Span { start: number; end: number }

function stringSpans(sql: string): Span[] {
  const spans: Span[] = [];
  const pattern = /'(?:[^']|'')*'/g;
  for (let match = pattern.exec(sql); match !== null; match = pattern.exec(sql)) spans.push({ start: match.index, end: match.index + match[0].length });
  return spans;
}

function insideString(spans: readonly Span[], offset: number): boolean {
  return spans.some(span => offset >= span.start && offset < span.end);
}

function firstWord(sql: string, word: string, from = 0): number | null {
  const spans = stringSpans(sql);
  const pattern = new RegExp(`(?<![\\w$#"])${word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\w$#"])`, 'gi');
  pattern.lastIndex = from;
  for (let match = pattern.exec(sql); match !== null; match = pattern.exec(sql)) {
    if (!insideString(spans, match.index)) return match.index;
  }
  return null;
}

function firstSelectItem(sql: string): number | null {
  const match = /^\s*(?:with\b[\s\S]*?\)\s*)?select\s+(?:distinct\s+|unique\s+|all\s+)?/i.exec(sql);
  return match === null ? null : match[0].length;
}

function missingRelation(sql: string, exists: RelationExists): number | null {
  const pattern = /\b(?:from|join|into|update|table|truncate\s+table|on)\s+(?:"?[A-Za-z][\w$#]*"?\.)?("?[A-Za-z][\w$#]*"?)/gi;
  const spans = stringSpans(sql);
  for (let match = pattern.exec(sql); match !== null; match = pattern.exec(sql)) {
    if (insideString(spans, match.index)) continue;
    const name = match[1].replace(/"/g, '');
    if (/^(?:select|dual|table)$/i.test(name)) continue;
    if (!exists(name)) return match.index + match[0].length - match[1].length;
  }
  return null;
}

function valueOffset(sql: string, index: number): number | null {
  const open = /\bvalues\s*\(/i.exec(sql);
  if (open === null) return null;
  let depth = 0;
  let item = 0;
  let inString = false;
  let start = open.index + open[0].length;
  for (let i = start; i < sql.length; i++) {
    const ch = sql[i];
    if (inString) { if (ch === "'") inString = false; continue; }
    if (ch === "'") { inString = true; continue; }
    if (ch === '(') depth++;
    else if (ch === ')') { if (depth === 0) break; depth--; }
    else if (ch === ',' && depth === 0) {
      if (item === index) break;
      item++;
      start = i + 1;
    }
  }
  if (item !== index) return null;
  while (/\s/.test(sql[start] ?? '')) start++;
  return start;
}

function insertColumnIndex(sql: string, column: string, columnsOf: (table: string) => readonly string[]): number | null {
  const header = /^\s*insert\s+into\s+(?:"?[A-Za-z][\w$#]*"?\.)?("?[A-Za-z][\w$#]*"?)\s*(\(([^)]*)\))?\s*values/i.exec(sql);
  if (header === null) return null;
  const listed = header[3] !== undefined ? header[3].split(',').map(name => name.trim().replace(/"/g, '').toUpperCase()) : columnsOf(header[1].replace(/"/g, '').toUpperCase()).map(name => name.toUpperCase());
  const index = listed.indexOf(column.toUpperCase());
  return index < 0 ? null : index;
}

function afterKeyword(sql: string, pattern: RegExp): number | null {
  const match = pattern.exec(sql);
  return match === null ? null : match.index + match[0].length - match[1].length;
}

export function errorOffset(sql: string, message: string, exists: RelationExists, columnsOf: (table: string) => readonly string[]): number | null {
  const code = /^ORA-(\d{5})/.exec(message)?.[1];
  switch (code) {
    case '00904': {
      const name = /^ORA-00904: "([^"]+)"/.exec(message)?.[1];
      return name === undefined ? null : firstWord(sql, name);
    }
    case '00942': return missingRelation(sql, exists);
    case '00913': case '00947': return afterKeyword(sql, /\binto\s+(?:"?[A-Za-z][\w$#]*"?\.)?("?[A-Za-z][\w$#]*"?)/i);
    case '00937': case '00979': return firstSelectItem(sql);
    case '01476': { const slash = sql.indexOf('/'); return slash < 0 ? null : slash; }
    case '01400': case '12899': {
      const column = /\."([^"]+)"\)\s*$/.exec(message)?.[1] ?? /\."([^"]+)" \(actual/.exec(message)?.[1];
      if (column === undefined) return null;
      const index = insertColumnIndex(sql, column, columnsOf);
      return index === null ? null : valueOffset(sql, index);
    }
    case '01407': {
      const column = /\."([^"]+)"\)/.exec(message)?.[1];
      return column === undefined ? null : firstWord(sql, column);
    }
    default: return null;
  }
}
