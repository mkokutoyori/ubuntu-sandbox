import { spelledName } from '../naming/QuotedNames';
import { auditOptionFault } from '../security/audit/classic/AuditOptionCatalog';
import { answerToStrayWordAfter } from './StrayWord';
import { ErrorTriggerRefusal } from '../triggers/systemEvents';
import { ORACLE_ERRORS, oracleError } from '../OracleConfig';
import { isAdministrativePrivilege, isSystemPrivilege } from '../security/systemPrivileges';
import { ParserError } from '../../engine/parser/ParserError';
import { INDEX_ORGANIZED_WITHOUT_KEY, INVALID_PARALLEL_DEGREE, INVALID_PARALLEL_INSTANCES, INVALID_PARALLEL_OPTION, MISSING_PARALLEL_OPTIONS, OPTION_REFUSED_BY_INDEX_ORGANIZATION, INVALID_COLUMN_SPECIFICATION, INVALID_RELATIONAL_OPERATOR, INVALID_TABLE_OPTION, INVALID_ANALYZE_COMMAND, INVALID_DATATYPE, INVALID_REJECT_LIMIT, MISPLACED_CONSTRAINT, MISSING_KEYWORD, REJECT_WITHOUT_LIMIT, MISSING_GRANT_DIRECTION, MISSING_LIMIT, MISSING_PROFILE_VALUE, MISSING_SAVEPOINT_NAME, MEMOPTIMIZED_ROWSTORE, MISSING_COLUMN_NAME, MISSING_DIRECTORY_NAME, MISSING_EXCEPT, MISSING_FROM, MISSING_IDENTITY_AS, MISSING_INDEX_NAME, MISSING_OBJECT_NAME, MISSING_PRIVILEGE, MISSING_ROLE_NAME, MISSING_SELECT_KEYWORD, MISSING_SEQUENCE_NAME, MISSING_SYNONYM_NAME, MISSING_TABLE_NAME, MISSING_TABLE_OPTION_KEYWORD, MISSING_TABLESPACE_NAME, MISSING_TRIGGER_NAME, MISSING_VIEW_NAME, NO_ALTER_USER_OPTION } from '../../engine/parser/BaseParser';
import { isReadableBeforeOpen, isReadFromTheControlFile } from '../MountedStateGuard';
import { DatabaseError, OracleError } from '../../engine/types/DatabaseError';
import { PlsqlException } from '../plsql/PlsqlException';
import { SESSION_TIMEOUT_NOT_INTEGER, SESSION_TIMEOUT_NOT_NUMBER, EXPLAINED_STATEMENT_MISSING, EXPLAINED_STATEMENT_REFUSED, FLUSH_GLOBAL_ALONE, NO_SESSION_PARAMETER } from '../OracleParser';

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

const literalPattern = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const anyCasePattern = (name: string): string => name.replace(/[A-Z]/g, letter => `[${letter}${letter.toLowerCase()}]`).replace(/\$/g, '\\$&');

function firstQuotedName(sql: string, reported: string): number | null {
  const parts = [...reported.matchAll(/"([^"]+)"/g)].map(part => part[1]);
  const spellings = parts.map(part => (/^[A-Z][A-Z0-9_$#]*$/.test(part) ? `(?:"${literalPattern(part)}"|(?<![\\w$#"])${anyCasePattern(part)}(?![\\w$#"]))` : `"${literalPattern(part)}"`));
  const spans = stringSpans(sql);
  for (const match of sql.matchAll(new RegExp(spellings.join('\\s*\\.\\s*'), 'g'))) if (!insideString(spans, match.index)) return match.index;
  return null;
}

function firstSelectItem(sql: string): number | null {
  const match = /^\s*(?:with\b[\s\S]*?\)\s*)?select\s+(?:distinct\s+|unique\s+|all\s+)?/i.exec(sql);
  return match === null ? null : match[0].length;
}

const CLAUSE_AFTER_RELATION = 'where|group|order|connect|start|having|union|minus|intersect|join|inner|left|right|full|cross|natural|outer|on|using|for|fetch|offset|partition|model|pivot|unpivot|sample|as';

function listedRelations(sql: string, from: number): Array<{ name: string; at: number }> {
  const next = new RegExp(`(?:\\s+(?:as\\s+)?(?!(?:${CLAUSE_AFTER_RELATION})\\b)"?[A-Za-z][\\w$#]*"?)?\\s*,\\s*(?:"?[A-Za-z][\\w$#]*"?\\.)?("?[A-Za-z][\\w$#]*"?)`, 'iy');
  const found: Array<{ name: string; at: number }> = [];
  next.lastIndex = from;
  for (let match = next.exec(sql); match !== null; match = next.exec(sql)) {
    found.push({ name: match[1], at: match.index + match[0].length - match[1].length });
  }
  return found;
}

function missingRelation(sql: string, exists: RelationExists): number | null {
  const pattern = /\b(from|join|into|update|using|table|truncate\s+table|on)\s+(?:(?:"[^"]+"|[A-Za-z][\w$#]*)\.)?("[^"]+"|[A-Za-z][\w$#]*)/gi;
  const spans = stringSpans(sql);
  for (let match = pattern.exec(sql); match !== null; match = pattern.exec(sql)) {
    if (insideString(spans, match.index)) continue;
    const end = match.index + match[0].length;
    const relations = [{ name: match[2], at: end - match[2].length }, ...(/^from$/i.test(match[1]) ? listedRelations(sql, end) : [])];
    for (const relation of relations) {
      const name = spelledName(relation.name);
      if (/^(?:select|dual|table)$/i.test(name)) continue;
      if (!exists(name)) return relation.at;
    }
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

function listedColumnName(entry: string): string {
  return entry.replace(/["\s]/g, '').replace(/^.*\./, '').toUpperCase();
}

function insertColumnIndex(sql: string, column: string, columnsOf: (table: string) => readonly string[]): number | null {
  const header = /^\s*insert\s+into\s+(?:((?:"[^"]+"|[A-Za-z][\w$#]*))\.)?((?:"[^"]+"|[A-Za-z][\w$#]*))\s*(\(([^)]*)\))?\s*values/i.exec(sql);
  if (header === null) return null;
  const qualified = `${header[1] === undefined ? '' : `${spelledName(header[1]).toUpperCase()}.`}${spelledName(header[2]).toUpperCase()}`;
  const listed = header[4] !== undefined ? header[4].split(',').map(listedColumnName) : columnsOf(qualified).map(name => name.toUpperCase());
  const index = listed.indexOf(column.toUpperCase());
  return index < 0 ? null : index;
}

function auditOptionFaultOffset(sql: string): number | null {
  const head = /^\s*(?:no)?audit\s+/i.exec(sql);
  if (head === null) return null;
  const tail = sql.slice(head[0].length);
  const stop = tail.search(/\s(?:by|whenever|on|in|container)\b/i);
  const optionText = stop < 0 ? tail : tail.slice(0, stop);
  let groupStart = 0;
  for (const group of optionText.split(',')) {
    const words = [...group.matchAll(/\S+/g)].map(match => ({ text: match[0], offset: groupStart + (match.index ?? 0) }));
    groupStart += group.length + 1;
    if (words.length === 0) continue;
    const fault = auditOptionFault(words.map(word => word.text));
    if (fault === null) continue;
    const word = words[fault.wordIndex] ?? words[words.length - 1];
    const last = fault.wordIndex >= words.length ? word.text.length - 1 : 0;
    return head[0].length + word.offset + last;
  }
  return null;
}

function afterKeyword(sql: string, pattern: RegExp): number | null {
  const match = pattern.exec(sql);
  return match === null ? null : match.index + match[0].length - match[1].length;
}


function nthMatch(sql: string, pattern: RegExp, nth: number): number | null {
  const spans = stringSpans(sql);
  let found = 0;
  for (const match of sql.matchAll(pattern)) {
    if (insideString(spans, match.index!)) continue;
    if (++found === nth) return match.index!;
  }
  return null;
}

function duplicateIndexColumnOffset(sql: string): number | null {
  const open = sql.indexOf('(', sql.search(/\bon\b/i));
  if (open < 0) return null;
  const seen = new Set<string>();
  const pattern = /((?:"[^"]+"|[A-Za-z][\w$#]*))\s*(?:asc|desc)?\s*[,)]/gi;
  pattern.lastIndex = open + 1;
  for (let match = pattern.exec(sql); match !== null; match = pattern.exec(sql)) {
    const key = spelledName(match[1]).toUpperCase();
    if (seen.has(key)) return match.index;
    seen.add(key);
  }
  return null;
}

function duplicateAssignmentOffset(sql: string): number | null {
  const set = /\bset\s+/i.exec(sql);
  if (set === null) return null;
  const seen = new Set<string>();
  let depth = 0;
  let quoted = false;
  let itemStart = set.index + set[0].length;
  for (let i = itemStart; i <= sql.length; i++) {
    const char = sql[i];
    if (char === "'") quoted = !quoted;
    if (quoted) continue;
    if (char === '(') depth++;
    else if (char === ')') depth--;
    else if ((char === ',' && depth === 0) || i === sql.length || (depth === 0 && /^\swhere\s/i.test(sql.slice(i, i + 7)))) {
      const name = /^\s*((?:"[^"]+"|[A-Za-z][\w$#]*))\s*=/.exec(sql.slice(itemStart, i));
      if (name !== null) {
        const key = spelledName(name[1]).toUpperCase();
        if (seen.has(key)) return itemStart + name[0].length - name[0].trimStart().length;
        seen.add(key);
      }
      itemStart = i + 1;
      if (i === sql.length || char !== ',') break;
    }
  }
  return null;
}

function missingPolicyObject(sql: string, exists: (name: string) => boolean): number | null {
  for (const match of sql.matchAll(/\bon\s+((?:(?:"[^"]+"|[A-Za-z][\w$#]*)\s*\.\s*)?)("[^"]+"|[A-Za-z][\w$#]*)/gi)) {
    const written = match[1].trim() === '' ? match[2] : `${match[1].trim()}${match[2]}`;
    if (!exists(spelledName(written))) return match.index + match[0].length - match[2].length;
  }
  return null;
}

function typeNameOffset(sql: string): number | null {
  const cast = /\bcast\s*\([^()]*?\bas\s+([A-Za-z][\w$#]*)/i.exec(sql);
  if (cast !== null) return cast.index + cast[0].length - cast[1].length;
  const column = /(?:\(|,)\s*(?:(?:"[^"]+"|[A-Za-z][\w$#]*))\s+(?:[A-Za-z][\w$#]*\.)?((?:"[^"]+"|[A-Za-z][\w$#]*))/.exec(sql.slice(sql.search(/\(/) < 0 ? 0 : 0));
  return column === null ? null : column.index + column[0].length - column[1].length;
}

function typeArgumentOffset(sql: string, code: string): number | null {
  for (const match of sql.matchAll(/\b(number|numeric|decimal|dec|float|varchar2|varchar|nvarchar2|char|nchar|raw)\s*\(\s*(\d+)\s*(?:,\s*(-?\d+)\s*)?(?:byte|char)?\s*\)/gi)) {
    const type = match[1].toLowerCase();
    const first = Number(match[2]);
    const second = match[3] === undefined ? undefined : Number(match[3]);
    const argumentsStart = match.index + match[0].indexOf('(') + 1;
    const firstAt = argumentsStart + match[0].slice(match[0].indexOf('(') + 1).search(/\d/);
    const secondAt = second === undefined ? 0 : match.index + match[0].lastIndexOf(match[3]);
    const closeAt = match.index + match[0].lastIndexOf(')');
    const numeric = /^(?:number|numeric|decimal|dec)$/.test(type);
    if (code === '01727' && numeric && (first < 1 || first > 38)) return first === 0 ? closeAt : firstAt;
    if (code === '01728' && numeric && second !== undefined && (second < -84 || second > 127)) return secondAt;
    if (code === '01724' && type === 'float' && (first < 1 || first > 126)) return firstAt;
    if (code === '01723' && /^(?:varchar2|varchar|nvarchar2|char|nchar|raw)$/.test(type) && first === 0) return closeAt;
    if (code === '00910' && !numeric && type !== 'float') {
      const limit = type === 'raw' || type === 'char' || type === 'nvarchar2' ? 2000 : type === 'nchar' ? 1000 : 4000;
      if (first > limit) return firstAt;
    }
  }
  return null;
}

function droppedDuplicateOffset(sql: string): number | null {
  const list = /\b(?:drop|set\s+unused)\s+(?:column\s*)?\(([^)]*)\)/i.exec(sql);
  if (list === null) return null;
  const base = list.index + list[0].indexOf('(') + 1;
  const seen = new Set<string>();
  for (const word of list[1].matchAll(/(?:"[^"]+"|[A-Za-z][\w$#]*)/g)) {
    const name = spelledName(word[0]).toUpperCase();
    if (seen.has(name)) return base + (word.index ?? 0);
    seen.add(name);
  }
  return null;
}

function duplicateColumnOffset(sql: string): number | null {
  const open = sql.indexOf('(');
  if (open < 0 || !/^\s*(?:create\s+table|insert\s+into)\b/i.test(sql)) return null;
  const seen = new Set<string>();
  let depth = 0;
  let itemStart = open + 1;
  for (let i = open + 1; i <= sql.length; i++) {
    const char = sql[i];
    if (char === '(') depth++;
    else if ((char === ')' && depth > 0)) depth--;
    else if ((char === ',' && depth === 0) || (char === ')' && depth === 0) || i === sql.length) {
      const item = sql.slice(itemStart, i);
      const name = /^\s*((?:"[^"]+"|[A-Za-z][\w$#]*))/.exec(item);
      if (name !== null && !/^(constraint|primary|unique|foreign|check)$/i.test(name[1])) {
        const key = spelledName(name[1]).toUpperCase();
        if (seen.has(key)) return /^\s*insert\b/i.test(sql) ? open + 1 + (sql.slice(open + 1).length - sql.slice(open + 1).trimStart().length) : itemStart + name[0].length - name[1].length;
        seen.add(key);
      }
      itemStart = i + 1;
      if (char === ')') break;
    }
  }
  return null;
}


interface ItemSpan { start: number; end: number }

function listItems(sql: string, from: number, stop: RegExp): ItemSpan[] {
  const items: ItemSpan[] = [];
  let depth = 0;
  let inString = false;
  let start = from;
  let i = from;
  for (; i < sql.length; i++) {
    const ch = sql[i];
    if (inString) { if (ch === "'") inString = false; continue; }
    if (ch === "'") { inString = true; continue; }
    if (ch === '(') depth++;
    else if (ch === ')') { if (depth === 0) break; depth--; }
    else if (depth === 0 && ch === ',') { items.push({ start, end: i }); start = i + 1; }
    else if (depth === 0 && /\s/.test(ch) && stop.test(sql.slice(i))) break;
  }
  items.push({ start, end: i });
  return items.map(item => {
    let { start: first, end } = item;
    while (first < end && /\s/.test(sql[first])) first++;
    while (end > first && /\s/.test(sql[end - 1])) end--;
    return { start: first, end };
  });
}

function expressionRoot(sql: string, span: ItemSpan): number {
  const text = sql.slice(span.start, span.end);
  if (/^\(\s*select\b/i.test(text)) {
    const inner = firstSelectItem(text.slice(1));
    return inner === null ? span.start : span.start + 1 + inner;
  }
  let depth = 0;
  let inString = false;
  let additive = -1;
  let multiplicative = -1;
  let operand = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inString) { if (ch === "'") { inString = false; operand = true; } continue; }
    if (ch === "'") { inString = true; continue; }
    if (ch === '(') { depth++; continue; }
    if (ch === ')') { depth--; operand = true; continue; }
    if (depth > 0) continue;
    if (/\s/.test(ch)) continue;
    if (operand && (ch === '+' || ch === '-' || (ch === '|' && text[i + 1] === '|'))) { if (ch === '|') i++; additive = i; operand = false; continue; }
    if (operand && (ch === '*' || ch === '/')) { multiplicative = i; operand = false; continue; }
    operand = true;
  }
  const root = additive >= 0 ? additive : multiplicative;
  return root >= 0 ? span.start + root : span.start;
}

function assignedValueOffset(sql: string, column: string, columnsOf: (table: string) => readonly string[]): number | null {
  const name = column.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const assigned = new RegExp(`(?:\\bset|,)\\s*(?:"?[\\w$#]+"?\\.)?"?${name}"?\\s*=\\s*`, 'i').exec(sql);
  if (/^\s*(?:update|merge)\b/i.test(sql) && assigned !== null) {
    const [item] = listItems(sql, assigned.index + assigned[0].length, /^\s+(?:where|when|delete)\b/i);
    return expressionRoot(sql, item);
  }
  const mergeInsert = /\binsert\s*\(([^)]*)\)\s*values\s*\(/i.exec(sql);
  if (/^\s*merge\b/i.test(sql) && mergeInsert !== null) {
    const at = mergeInsert[1].split(',').map(listedColumnName).indexOf(column.toUpperCase());
    const item = at < 0 ? undefined : listItems(sql, mergeInsert.index + mergeInsert[0].length, /^$/)[at];
    return item === undefined ? null : expressionRoot(sql, item);
  }
  const header = /^\s*insert\s+into\s+((?:(?:"[^"]+"|[A-Za-z][\w$#]*)\.)?(?:"[^"]+"|[A-Za-z][\w$#]*))\s*(\(([^)]*)\))?\s*(values\s*\(|(?=select\b|with\b))/i.exec(sql);
  if (header === null) return null;
  const listed = header[3] !== undefined ? header[3].split(',').map(listedColumnName) : columnsOf(spelledName(header[1]).toUpperCase()).map(entry => entry.toUpperCase());
  const at = listed.indexOf(column.toUpperCase());
  if (at < 0) return null;
  if (/^values/i.test(header[4])) {
    const item = listItems(sql, header.index + header[0].length, /^$/)[at];
    return item === undefined ? null : expressionRoot(sql, item);
  }
  const select = firstSelectItem(sql.slice(header.index + header[0].length));
  if (select === null) return null;
  const item = listItems(sql, header.index + header[0].length + select, /^\s+from\b/i)[at];
  return item === undefined ? null : expressionRoot(sql, item);
}

export function errorOffset(sql: string, message: string, exists: RelationExists, columnsOf: (table: string) => readonly string[], subject?: string): number | null {
  const code = /^ORA-(\d{5})/.exec(message)?.[1];
  if (code === '00942' && /^\s*merge\s+into\b/i.test(sql)) {
    const target = /^\s*merge\s+into\s+((?:(?:"[^"]+"|[\w$#]+)\.)?(?:"[^"]+"|[\w$#]+))/i.exec(sql);
    if (target !== null && exists(spelledName(target[1]))) return afterKeyword(sql, /\busing\s+(?:(?:"[^"]+"|[\w$#]+)\.)?((?:"[^"]+"|[\w$#]+))/i);
  }
  if ((code === '00913' || code === '00947') && /^\s*merge\s+into\b/i.test(sql)) {
    const listed = /\bwhen\s+not\s+matched\s+then\s+insert\s*\(/i.test(sql);
    return code === '00947' && listed ? sql.search(/\bvalues\b/i) : afterKeyword(sql, /^\s*merge\s+into\s+(?:(?:"[^"]+"|[\w$#]+)\.)?((?:"[^"]+"|[\w$#]+))/i);
  }
  if (/\nORA-04088: /.test(message)) {
    const target = afterKeyword(sql, /^\s*(?:insert\s+(?:\/\*.*?\*\/\s*)?into|update|delete\s+(?:from\s+)?)\s+(?:(?:"[^"]+"|[\w$#]+)\.)?((?:"[^"]+"|[\w$#]+))/i);
    if (target !== null) return target;
  }
  const storedFrame = [...message.matchAll(/\nORA-06512: at "(?!SYS\.)[\w$#]+\.([\w$#]+)", line \d+/g)].pop();
  if (storedFrame !== undefined) return firstWord(sql, storedFrame[1]);
  switch (code) {
    case '19025':
    case '19032':
    case '31011':
    case '64464': {
      const written = afterKeyword(sql, /^\s*(?:insert\s+into|update)\s+(?:(?:"[^"]+"|[\w$#]+)\.)?((?:"[^"]+"|[\w$#]+))/i);
      return written ?? afterKeyword(sql, /\bfrom\s+(?:(?:"[^"]+"|[\w$#]+)\.)?((?:"[^"]+"|[\w$#]+))/i);
    }
    case '00904': {
      const reported = /^ORA-00904: ("[^"]+"(?:\."[^"]+")?)/.exec(message)?.[1];
      if (reported === undefined) return null;
      const quoted = firstQuotedName(sql, reported);
      if (quoted !== null && sql[quoted] === '"') return quoted;
      const name = reported.replace(/"/g, '');
      const at = firstWord(sql, name);
      return at !== null && new RegExp(`^${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\.\\*`, 'i').test(sql.slice(at)) ? at + name.length + 1 : at;
    }
    case '00964': {
      const star = /[\w$#"]+(?:\.[\w$#"]+)*\.\*/.exec(sql);
      return star === null ? null : star.index + star[0].length - 1;
    }
    case '01507':
      return missingRelation(sql, name => !isReadFromTheControlFile(name));
    case '01219':
      return missingRelation(sql, isReadableBeforeOpen);
    case '00942': {
      if (/^\s*alter\s+table\b/i.test(sql)) {
        const exchanged = afterKeyword(sql, /\bexchange\s+(?:sub)?partition\s+.*?\bwith\s+table\s+(?:(?:"[^"]+"|[A-Za-z][\w$#]*)\.)?((?:"[^"]+"|[A-Za-z][\w$#]*))/i);
        if (exchanged !== null) return exchanged;
        const parent = /\breferences\s+(?:(?:"[^"]+"|[A-Za-z][\w$#]*)\.)?((?:"[^"]+"|[A-Za-z][\w$#]*))/i.exec(sql);
        if (parent !== null && !exists(spelledName(parent[1]))) return parent.index + parent[0].length - parent[1].length;
      }
      if (/^\s*(?:drop\s+view|alter\s+table)\b/i.test(sql)) return 0;
      const viewed = afterKeyword(sql, /^\s*alter\s+view\s+(?:(?:"[^"]+"|[A-Za-z][\w$#]*)\.)?((?:"[^"]+"|[A-Za-z][\w$#]*))/i);
      if (viewed !== null) return viewed;
      if (/^\s*alter\s+(?:public\s+)?synonym\b/i.test(sql)) return 0;
      const referenced = afterKeyword(sql, /\breferences\s+(?:(?:"[^"]+"|[A-Za-z][\w$#]*)\.)?((?:"[^"]+"|[A-Za-z][\w$#]*))/i);
      if (referenced !== null && /^\s*create\s+table\b/i.test(sql)) return referenced;
      const commented = afterKeyword(sql, /^\s*comment\s+on\s+table\s+(?:(?:"[^"]+"|[A-Za-z][\w$#]*)\.)?((?:"[^"]+"|[A-Za-z][\w$#]*))/i);
      if (commented !== null) return commented;
      const commentedColumn = afterKeyword(sql, /^\s*comment\s+on\s+column\s+(?:(?:"[^"]+"|[A-Za-z][\w$#]*)\.(?=[^\s.]+\.))?((?:"[^"]+"|[A-Za-z][\w$#]*))/i);
      if (commentedColumn !== null) return commentedColumn;
      const audited = /^\s*(?:create|alter)\s+audit\s+policy\b/i.test(sql) ? missingPolicyObject(sql, exists) : null;
      if (audited !== null) return audited;
      const dropped = afterKeyword(sql, /^\s*drop\s+table\s+(?:(?:"[^"]+"|[\w$#]+)\.)?(\S+)/i);
      return dropped ?? missingRelation(sql, exists)
        ?? afterKeyword(sql, /^\s*delete\s+(?:from\s+)?(?:(?:"[^"]+"|[A-Za-z][\w$#]*)\.)?((?:"[^"]+"|[A-Za-z][\w$#]*))/i);
    }
    case '02183': {
      const match = /^\s*alter\s+session\s+set\s+isolation_level\s*=\s*/i.exec(sql);
      return match === null ? null : match[0].length;
    }
    case '01867': {
      const match = /\bto_(?:ds|ym)interval\s*\(\s*/i.exec(sql);
      return match === null ? null : match.index + match[0].length;
    }
    case '27035': {
      const match = /\bblocksize\s+/i.exec(sql);
      return match === null ? null : match.index + match[0].length;
    }
    case '01750': {
      const at = sql.indexOf('(');
      return at < 0 ? null : at;
    }
    case '04042':
    case '01929':
    case '02225':
    case '22930':
      return afterKeyword(sql, /^\s*(?:grant|revoke)\b[^;]*?\bon\s+(?:directory\s+)?(?:(?:"[^"]+"|[A-Za-z][\w$#]*)\.)?((?:"[^"]+"|[A-Za-z][\w$#]*))(?=\s+(?:to|from)\b)/i);
    case '22928':
      return afterKeyword(sql, /^\s*(?:grant|revoke)\s+(\S)/i);
    case '00990': {
      const match = /^\s*(?:grant|revoke)\s+/i.exec(sql);
      if (match === null) return null;
      const list = /^([^]*?)\s+(?:to|from|on)\s/i.exec(sql.slice(match[0].length))?.[1];
      if (list === undefined) return match[0].length;
      let offset = match[0].length;
      for (const item of list.split(',')) {
        const leading = item.length - item.trimStart().length;
        const name = item.trim();
        if (/\s/.test(name) && !isSystemPrivilege(name) && !isAdministrativePrivilege(name)) return offset + leading;
        offset += item.length + 1;
      }
      return match[0].length;
    }
    case '01924': {
      const name = /'([^']+)'/.exec(message)?.[1];
      return name === undefined ? null : firstWord(sql, name);
    }
    case '01031': {
      const relation = String.raw`((?:(?:"[^"]+"|[A-Za-z][\w$#]*)\s*\.\s*)?)((?:"[^"]+"|[A-Za-z][\w$#]*))`;
      const patterns = [
        new RegExp(String.raw`^\s*(?:truncate|drop|analyze|comment\s+on)\s+table\s+${relation}`, 'i'),
        new RegExp(String.raw`^\s*grant\b[^;]*?\bon\s+(?:directory\s+)?${relation}(?=\s+to\b)`, 'i'),
        new RegExp(String.raw`^\s*create\s+(?:unique\s+|bitmap\s+)?index\s+\S+\s+on\s+${relation}`, 'i'),
        new RegExp(String.raw`^\s*create\s+(?:or\s+replace\s+)?trigger\b[^;]*?\bon\s+${relation}`, 'i'),
        new RegExp(String.raw`^\s*create\s+(?:or\s+replace\s+)?(?:force\s+)?view\s+${relation}`, 'i'),
        new RegExp(String.raw`^\s*drop\s+public\s+synonym\s+${relation}`, 'i'),
        /^\s*alter\s+()(materialized)\s+view\b/i,
      ];
      for (const pattern of patterns) {
        const match = pattern.exec(sql);
        if (match !== null) return match[0].length - match[2].length;
      }
      if (/^\s*(?:select|insert|update|delete|merge|with)\b/i.test(sql)) {
        const foreign = /\b(?:from|update|into|join|using)\s+(?:"[^"]+"|[A-Za-z][\w$#]*)\s*\.\s*((?:"[^"]+"|[A-Za-z][\w$#]*))/i.exec(sql);
        if (foreign !== null) return foreign.index + foreign[0].length - foreign[1].length;
      }
      return null;
    }
    case '00956': case '00969': case '00933': return code === '00956' && subject !== undefined ? firstWord(sql, subject) : auditOptionFaultOffset(sql);
    case '04063': return afterKeyword(sql, /\bfrom\s+(?:(?:"[^"]+"|[A-Za-z][\w$#]*)\.)?((?:"[^"]+"|[A-Za-z][\w$#]*))/i);
    case '12702': return afterKeyword(sql, /\bfrom\s+((?:(?:"[^"]+"|[A-Za-z][\w$#]*)\.)?(?:"[^"]+"|[A-Za-z][\w$#]*))/i);
    case '00913': return /^\s*select\b/i.test(sql) ? afterKeyword(sql, /(?:\b(?:in|all|any|some)|[=<>])\s*\(\s*(select\b)/i) : /^\s*update\b/i.test(sql) ? afterKeyword(sql, /=\s*\(\s*(select\b)/i) : afterKeyword(sql, /\binto\s+(?:(?:"[^"]+"|[A-Za-z][\w$#]*)\.)?((?:"[^"]+"|[A-Za-z][\w$#]*))/i);
    case '00922': return /^\s*alter\s+session\s*(?!\s*set\b)/i.exec(sql)?.[0].length ?? null;
    case '00921': return /^\s*alter\s+system\s*$/i.test(sql) ? sql.trimEnd().length : null;
    case '02065': case '02095': {
      const match = /^\s*alter\s+(?:session\s+set\s+|system\s+(?:(?:set|reset)\s+)?)/i.exec(sql);
      return match === null ? null : match[0].length;
    }
    case '02248': {
      const match = /^\s*alter\s+session\s+set\s+/i.exec(sql);
      return match === null ? null : match[0].length;
    }
    case '01435': case '46356': return subject === undefined ? null : firstWord(sql, subject);
    case '01917': case '01918': case '01919': case '01920': case '01921': {
      if (code === '01920' && /^\s*grant\b/i.test(sql)) return 0;
      const name = /'([^']+)'/.exec(message)?.[1];
      return name === undefined ? null : firstWord(sql, name);
    }
    case '01935': return afterKeyword(sql, /^\s*(?:create|drop)\s+user\s+(\S+)/i);
    case '06575': {
      const name = /\b([A-Za-z_][\w$#]*)\b(?=\s+is in an invalid state)/i.exec(message)?.[1] ?? /ORA-06575: Package or function (\S+)/i.exec(message)?.[1];
      if (name === undefined) return null;
      const call = new RegExp(`\\b${name}\\s*\\(`, 'i').exec(sql);
      return call === null ? null : call.index;
    }
    case '06553': case '06576': case '06577': {
      const match = /^\s*call\s+/i.exec(sql);
      if (match !== null) return match[0].length;
      const quoted = /'([^']+)'/.exec(message)?.[1];
      if (quoted !== undefined) {
        const member = new RegExp(`\\b[A-Za-z_][\\w$#]*\\s*\\.\\s*${quoted}\\b`, 'i').exec(sql);
        if (member !== null) return member.index;
        const standalone = new RegExp(`\\b${quoted}\\s*\\(`, 'i').exec(sql);
        if (standalone !== null) return standalone.index;
      }
      const call = /\b([A-Za-z_][\w$#]*\s*\.\s*[A-Za-z_][\w$#]*)\s*\(/.exec(sql);
      return call === null ? null : call.index;
    }
    case '01402': return afterKeyword(sql, /^\s*(?:insert\s+into|update)\s+(?:(?:"[^"]+"|[A-Za-z][\w$#]*)\.)?((?:"[^"]+"|[A-Za-z][\w$#]*))/i);
    case '08004': return /^\s*insert\b/i.test(sql) ? afterKeyword(sql, /\b(?:(?:"[^"]+"|[A-Za-z][\w$#]*)\.)?((?:"[^"]+"|[A-Za-z][\w$#]*))(?=\.nextval\b)/i) : null;
    case '02298': return afterKeyword(sql, /\bconstraint\s+((?:"[^"]+"|[A-Za-z][\w$#]*))/i) ?? 1;
    case '02299':
    case '02437': return /^\s*alter\s+table\s+\S+\s+enable\b/i.test(sql) ? 0 : afterKeyword(sql, /\bconstraint\s+((?:"[^"]+"|[A-Za-z][\w$#]*))/i) ?? 1;
    case '01449': return afterKeyword(sql, /\bprimary\s+key\s*\(\s*((?:"[^"]+"|[A-Za-z][\w$#]*))/i);
    case '02449': return afterKeyword(sql, /^\s*drop\s+(?:table|view)\s+(?:(?:"[^"]+"|[A-Za-z][\w$#]*)\.)?((?:"[^"]+"|[A-Za-z][\w$#]*))/i);
    case '04089': return afterKeyword(sql, /\btrigger\s+(?:(?:"[^"]+"|[A-Za-z][\w$#]*)\.)?((?:"[^"]+"|[A-Za-z][\w$#]*))/i);
    case '28154': return firstWord(sql, 'SYS');
    case '02275': return afterKeyword(sql, /\b(foreign\s+key)\b/i);
    case '02443': return afterKeyword(sql, /\bdrop\s+constraint\s+(\S+)/i) ?? 1;
    case '38104': {
      const name = /: ("[^"]+"(?:\."[^"]+")?)$/.exec(message)?.[1]?.replace(/"/g, '');
      const on = /\bon\s*\(/i.exec(sql);
      return name === undefined || on === null ? null : firstWord(sql, name, on.index);
    }
    case '30926': case '08006': return afterKeyword(sql, /^\s*merge\s+into\s+\S+(?:\s+(?!using\b)\S+)?\s+using\s+((?:"[^"]+"|[A-Za-z][\w$#]*))/i) ?? afterKeyword(sql, /^\s*merge\s+into\s+(?:(?:"[^"]+"|[A-Za-z][\w$#]*)\.)?((?:"[^"]+"|[A-Za-z][\w$#]*))/i);
    case '02011': return afterKeyword(sql, /^\s*create\s+(?:shared\s+)?(?:public\s+)?database\s+link\s+(\S+)/i);
    case '02024': return afterKeyword(sql, /^\s*drop\s+(?:public\s+)?database\s+link\s+(\S+)/i);
    case '12154': { const link = sql.indexOf('@'); return link < 0 ? null : link + 1; }
    case '32795': case '54013': return afterKeyword(sql, /^\s*insert\s+into\s+\S+\s*\(\s*((?:"[^"]+"|[A-Za-z][\w$#]*))/i);
    case '32796': case '54017': return afterKeyword(sql, /\bset\s+(?:\(\s*)?((?:"[^"]+"|[A-Za-z][\w$#]*))/i);
    case '25154': {
      const column = /\busing\s*\(\s*([A-Za-z_][\w$#]*)/i.exec(sql)?.[1];
      if (column === undefined) return null;
      const qualified = new RegExp(`\\b[A-Za-z_][\\w$#]*\\s*\\.\\s*${column}\\b`, 'i').exec(sql);
      return qualified === null ? null : qualified.index;
    }
    case '01788': return afterKeyword(sql, /\bfrom\s+((?:(?:"[^"]+"|[A-Za-z][\w$#]*)\.)?(?:"[^"]+"|[A-Za-z][\w$#]*))/i);
    case '12991': case '12992': return afterKeyword(sql, /^\s*alter\s+table\s+\S+\s+drop\s+column\s+(\S+)/i);
    case '01456': return afterKeyword(sql, /^\s*(?:insert\s+into|update|delete(?:\s+from)?)\s+(?:\/\*.*?\*\/\s*)?(?:(?:"[^"]+"|[A-Za-z][\w$#]*)\.)?((?:"[^"]+"|[A-Za-z][\w$#]*))/is);
    case '02030': return afterKeyword(sql, /^\s*(?:update|delete(?:\s+from)?|insert\s+into|merge\s+into)\s+(?:\/\*.*?\*\/\s*)?(?:(?:"[^"]+"|[A-Za-z][\w$#]*)\.)?((?:"[^"]+"|[A-Za-z][\w$#]*))/is);
    case '02261': return afterKeyword(sql, /\b(primary\s+key|unique)\b/i);
    case '02251': return afterKeyword(sql, /\bcheck\s*\(.*?\(\s*(select)\b/is);
    case '02268': return afterKeyword(sql, /\breferences\s+((?:(?:"[^"]+"|[A-Za-z][\w$#]*)\.)?(?:"[^"]+"|[A-Za-z][\w$#]*))/i);
    case '02270': return afterKeyword(sql, /\breferences\s+(?:(?:"[^"]+"|[A-Za-z][\w$#]*)\.)?(?:"[^"]+"|[A-Za-z][\w$#]*)\s*\(\s*((?:"[^"]+"|[A-Za-z][\w$#]*))/i);
    case '02260': return /^\s*alter\s+table\b/i.test(sql) ? nthMatch(sql, /\bprimary\s+key\b/gi, 1) : nthMatch(sql, /\bprimary\s+key\b/gi, 2);
    case '02267': return afterKeyword(sql, /\bforeign\s+key\s*\(\s*((?:"[^"]+"|[A-Za-z][\w$#]*))/i);
    case '02258': return nthMatch(sql, /\b(?:not\s+)?null\b/gi, 2);
    case '00906': {
      const bare = /\b(?:varchar2|nvarchar2|raw)(?=\s*[,)])/i.exec(sql);
      return bare === null || !/^\s*create\s+table\b/i.test(sql) ? null : bare.index + bare[0].length;
    }
    case '02019': {
      const link = /@\s*/.exec(sql);
      if (link !== null) return link.index + link[0].length;
      const from = /\bfrom\s+/i.exec(sql);
      return from === null ? null : from.index + from[0].length;
    }
    case '30562': {
      const percentage = /\bsample\s*(?:block\s*)?\(\s*/i.exec(sql);
      return percentage === null ? null : percentage.index + percentage[0].length;
    }
    case '01722': {
      const literal = /'(?:[^']|'')*'/g;
      const filterStart = /\bwhere\b/i.exec(sql)?.index ?? 0;
      for (const match of sql.slice(filterStart).matchAll(literal)) if (!Number.isFinite(Number(match[0].slice(1, -1).trim())) || match[0].slice(1, -1).trim() === '') return filterStart + match.index!;
      for (const match of sql.matchAll(literal)) if (!Number.isFinite(Number(match[0].slice(1, -1).trim())) || match[0].slice(1, -1).trim() === '') return match.index!;
      const filter = /\bwhere\s+/i.exec(sql);
      if (filter !== null) return filter.index + filter[0].length;
      const first = /^\s*select\s+(?:distinct\s+|unique\s+|all\s+)?/i.exec(sql);
      return first === null ? null : first[0].length;
    }
    case '01741': return /^\s*create\s+user\s+""/i.test(sql) ? sql.indexOf('"') : /^\s*alter\s+user\s+\S+\s+identified\s+by\s+""/i.test(sql) ? sql.search(/identified\s+by\s+"/i) + sql.slice(sql.search(/identified\s+by\s+"/i)).indexOf('"') : null;
    case '00931': return afterKeyword(sql, /^\s*drop\s+profile\s+(default\b)/i);
    case '00902': return typeNameOffset(sql);
    case '00910':
    case '01723':
    case '01724':
    case '01727':
    case '01728': return typeArgumentOffset(sql, code);
    case '00957': return /^\s*alter\s+table\b/i.test(sql) && droppedDuplicateOffset(sql) !== null ? droppedDuplicateOffset(sql) : /^\s*create\s+(?:unique\s+|bitmap\s+)?index\b/i.test(sql) ? duplicateIndexColumnOffset(sql) : /^\s*update\b/i.test(sql) ? duplicateAssignmentOffset(sql) : duplicateColumnOffset(sql);
    case '00947': return /^\s*select\b/i.test(sql) ? afterKeyword(sql, /(?:\b(?:in|all|any|some)|[=<>])\s*\(\s*(select\b)/i) : /^\s*update\b/i.test(sql) ? afterKeyword(sql, /=\s*\(\s*(select\b)/i) : /^\s*insert\s+into\s+\S+\s*\(/i.test(sql) && /\bvalues\b/i.test(sql) ? sql.search(/\bvalues\b/i) : afterKeyword(sql, /\binto\s+(?:(?:"[^"]+"|[A-Za-z][\w$#]*)\.)?((?:"[^"]+"|[A-Za-z][\w$#]*))/i);
    case '01408': return afterKeyword(sql, /\bon\s+\S+?\s*\(\s*((?:"[^"]+"|[A-Za-z][\w$#]*))/i);
    case '25194': return afterKeyword(sql, /\bcompress\s+(\d+)/i);
    case '01452': return afterKeyword(sql, /\bon\s+((?:(?:"[^"]+"|[A-Za-z][\w$#]*)\.)?(?:"[^"]+"|[A-Za-z][\w$#]*))(?=\s*\()/i);
    case '02000': return /^\s*select\b/i.test(sql) ? sql.trimEnd().length : null;
    case '00978': return nthMatch(sql, /\b[A-Za-z_]\w*\s*\(/g, 2);
    case '01785': return afterKeyword(sql, /\border\s+by\s+(?:[^,;]*,\s*)*?(\d+)\s*(?:asc|desc|nulls|,|;|$)/i);
    case '01791': return afterKeyword(sql, /\border\s+by\s+(\S+)/i);
    case '01786': return nthMatch(sql, /\bfor\s+update\b/gi, 1);
    case '01427': return afterKeyword(sql, /\(\s*(select\b)/i);
    case '12081': return afterKeyword(sql, /^\s*(?:insert\s+into|update|delete(?:\s+from)?|merge\s+into)\s+(?:(?:"[^"]+"|[A-Za-z][\w$#]*)\.)?((?:"[^"]+"|[A-Za-z][\w$#]*))/i);
    case '02293': return afterKeyword(sql, /\bconstraint\s+((?:"[^"]+"|[A-Za-z][\w$#]*))/i);
    case '02376': return afterKeyword(sql, /\blimit\s+(\S+)/i);
    case '02377': {
      const resource = /invalid profile limit (\w+)/.exec(message)?.[1];
      return resource === undefined ? null : afterKeyword(sql, new RegExp(`\\b${resource}\\s+(-|[A-Za-z_]\\w*)`, 'i'));
    }
    case '02096': return afterKeyword(sql, /^\s*alter\s+(?:session|system)\s+set\s+([^\s=]+)(?=\s*=)/i);
    case '02149': return afterKeyword(sql, /(?:\b(?:drop|exchange|truncate|rename|split|move|modify)\s+partition|\bmerge\s+partitions|\bpartition\s*\()\s*(\w+)/i);
    case '14074': return afterKeyword(sql, /\badd\s+partition\s+(\S+)/i);
    case '14400': return afterKeyword(sql, /^\s*insert\s+into\s+(?:(?:"[^"]+"|[A-Za-z][\w$#]*)\.)?((?:"[^"]+"|[A-Za-z][\w$#]*))/i);
    case '02264': return afterKeyword(sql, /\badd\s+constraint\s+(\S+)/i);
    case '01418': return /^\s*alter\s+index\b/i.test(sql) ? 0 : afterKeyword(sql, /^\s*drop\s+index\s+(?:(?:"[^"]+"|[\w$#]+)\.)?(\S+)/i) ?? 1;
    case '02429': return afterKeyword(sql, /^\s*drop\s+index\s+(?:(?:"[^"]+"|[\w$#]+)\.)?(\S+)/i);
    case '42399': return afterKeyword(sql, /^\s*delete\s+(?:from\s+)?(?:(?:"[^"]+"|[A-Za-z][\w$#]*)\.)?((?:"[^"]+"|[A-Za-z][\w$#]*))/i) ?? afterKeyword(sql, /^\s*update\s+\S+\s+(?:\w+\s+)?set\s+(\S+)/i);
    case '00959': {
      if (/^\s*(?:(?:drop|alter|purge)\s+tablespace|alter\s+database\s+default\s+(?:temporary\s+)?tablespace|(?:create|alter)\s+user)\b/i.test(sql)) return 0;
      const match = /\btablespace\s+/i.exec(sql);
      return match === null ? null : match.index + match[0].length;
    }
    case '08002': {
      const used = /\b([A-Za-z_][\w$#]*)\s*\.\s*currval\b/i.exec(sql);
      return used === null ? null : used.index;
    }
    case '02289': {
      const dropped = /^\s*drop\s+sequence\s+(?:(?:"[^"]+"|[A-Za-z][\w$#]*)\s*\.\s*)?/i.exec(sql);
      if (dropped !== null) return dropped[0].length;
      const used = /\b([A-Za-z_][\w$#]*)\s*\.\s*(?:nextval|currval)\b/i.exec(sql);
      return used === null ? null : used.index;
    }
    case '01027': return afterKeyword(sql, /\bfrom\s+(?:(?:"[^"]+"|[A-Za-z][\w$#]*)\.)?((?:"[^"]+"|[A-Za-z][\w$#]*))/i);
    case '04082': case '04084': case '04085': case '25001': return afterKeyword(sql, /^\s*create\s+(?:or\s+replace\s+)?trigger\s+(?:(?:"[^"]+"|[A-Za-z][\w$#]*)\.)?((?:"[^"]+"|[A-Za-z][\w$#]*))/i);
    case '30500': case '30501': case '30508': case '30509': return afterKeyword(sql, /^\s*create\s+(?:or\s+replace\s+)?trigger\s+(?:(?:"[^"]+"|[A-Za-z][\w$#]*)\.)?(?:"[^"]+"|[A-Za-z][\w$#]*)\s+(before|after)\b/i);
    case '25002': return afterKeyword(sql, /\bon\s+(?:(?:"[^"]+"|[A-Za-z][\w$#]*)\.)?((?:"[^"]+"|[A-Za-z][\w$#]*))/i);
    case '02201': return missingRelation(sql, exists) ?? afterKeyword(sql, /^\s*comment\s+on\s+table\s+(?:(?:"[^"]+"|[A-Za-z][\w$#]*)\.)?((?:"[^"]+"|[A-Za-z][\w$#]*))/i);
    case '14095': case '14096': case '14098': case '14099': case '14276': case '14277': case '14279': case '14280': case '14291': case '14292': case '14293': case '14294': return afterKeyword(sql, /\bwith\s+table\s+(?:(?:"[^"]+"|[A-Za-z][\w$#]*)\.)?((?:"[^"]+"|[A-Za-z][\w$#]*))/i);
    case '14251': case '14253': return afterKeyword(sql, /\bsubpartition\s+(\S)/i);
    case '12083': return afterKeyword(sql, /^\s*drop\s+table\s+(?:(?:"[^"]+"|[A-Za-z][\w$#]*)\.)?((?:"[^"]+"|[A-Za-z][\w$#]*))/i);
    case '30374': { const alter = /^\s*alter\s+materialized/i.exec(sql); return alter === null ? null : alter[0].length - 'materialized'.length + 3; }
    case '23413': return afterKeyword(sql, /\bfrom\s+(?:(?:"[^"]+"|[A-Za-z][\w$#]*)\.)?((?:"[^"]+"|[A-Za-z][\w$#]*))/i);
    case '14452': return afterKeyword(sql, /\bon\s+(?:(?:"[^"]+"|[A-Za-z][\w$#]*)\.)?((?:"[^"]+"|[A-Za-z][\w$#]*))/i);
    case '02283': return afterKeyword(sql, /^\s*alter\s+sequence\s+\S+\s+(start)\b/i);
    case '01430': return afterKeyword(sql, /\badd\s*\(?\s*((?:"[^"]+"|[A-Za-z][\w$#]*))/i);
    case '00955': if (/^\s*(?:alter\s+index|alter\s+table\b[\s\S]*\brename\s+to|rename)\b/i.test(sql)) return afterKeyword(sql, /\bto\s+(\S+)/i);
      return afterKeyword(sql, /^\s*create\s+(?:or\s+replace\s+)?(?:public\s+)?(?:table|synonym|sequence|view|index)\s+(?:(?:"[^"]+"|[A-Za-z][\w$#]*)\.)?((?:"[^"]+"|[A-Za-z][\w$#]*))/i);
    case '12006': return afterKeyword(sql, /\bfrom\s+(?:(?:"[^"]+"|[A-Za-z][\w$#]*)\.)?((?:"[^"]+"|[A-Za-z][\w$#]*))/i);
    case '04067': {
      const call = /\b([A-Za-z_][\w$#]*\s*\.\s*[A-Za-z_][\w$#]*)\s*\(/.exec(sql);
      return call === null ? null : call.index;
    }
    case '01434': case '01432': return afterKeyword(sql, /^\s*drop\s+(?:public\s+)?synonym\s+(?:(?:"[^"]+"|[\w$#]+)\.)?(\S+)/i);
    case '14037': {
      const name = /"([^"]+)"/.exec(message)?.[1];
      return name === undefined ? null : afterKeyword(sql, new RegExp(String.raw`\bpartition\s+("?${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}"?)(?=\s+values\b)`, 'i'));
    }
    case '14030': return afterKeyword(sql, /\bpartition\s+by\s+(?:range|list)\s*\(\s*((?:"[^"]+"|[\w$#]+))/i);
    case '14152': return afterKeyword(sql, /\bpartitions\s+(\d+)/i);
    case '01481': return afterKeyword(sql, /\bto_(?:char|number)\s*\((?:[^,()']|'[^']*'|\([^()]*\))*,\s*('[^']*')/i);
    case '30930': return afterKeyword(sql, /\bconnect\s+by\s+(?:nocycle\s+)?(prior)\b/i);
    case '14083': return afterKeyword(sql, /\bdrop\s+(?:sub)?partition\s+((?:"[^"]+"|[\w$#]+))/i);
    case '25022': return afterKeyword(sql, /^\s*create\s+(?:or\s+replace\s+)?trigger\s+(?:(?:"[^"]+"|[\w$#]+)\.)?(\S+)/i);
    case '02210': return sql.trimEnd().length;
    case '00937': case '00979': return firstSelectItem(sql);
    case '02003': { const from = /\bfrom\s+/i.exec(sql); return from === null ? null : from.index + from[0].length; }
    case '01476': { const zero = /\/\s*0+(?:\.0*)?(?![\d.])/.exec(sql); const slash = zero !== null ? zero.index : sql.indexOf('/'); return slash < 0 ? null : slash; }
    case '01438': return subject === undefined ? null : assignedValueOffset(sql, subject, columnsOf);
    case '01400': case '12899': {
      const column = /\."([^"]+)"\)\s*$/.exec(message)?.[1] ?? /\."([^"]+)" \(actual/.exec(message)?.[1];
      if (column === undefined) return null;
      if (code === '12899') {
        const rooted = assignedValueOffset(sql, column, columnsOf);
        if (rooted !== null) return rooted;
      }
      if (code === '12899' && /^\s*(?:update|merge)\b/i.test(sql)) {
        const assigned = new RegExp(`(?:\\bset|,)\\s*(?:"?[\\w$#]+"?\\.)?"?${column.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}"?\\s*=\\s*`, 'i').exec(sql);
        return assigned === null ? null : assigned.index + assigned[0].length;
      }
      const index = insertColumnIndex(sql, column, columnsOf);
      return index === null ? null : valueOffset(sql, index);
    }
    case '30076': {
      const source = /\bextract\s*\(\s*(?:hour|minute|second|timezone_\w+)\s+from\s+(date)\b/i.exec(sql);
      return source === null ? null : source.index + source[0].length - source[1].length;
    }
    case '00975': return nthMatch(sql, /\+/g, 1);
    case '01846': case '01821': {
      const call = /\b(?:next_day|trunc|round|to_char|to_date|to_timestamp)\s*\(/i.exec(sql);
      if (call === null) return null;
      const literal = /,\s*('(?:[^']|'')*')/.exec(sql.slice(call.index));
      return literal === null ? null : call.index + literal.index + literal[0].length - literal[1].length;
    }
    case '01428': {
      const argument = /^ORA-01428: argument '(-?[\d.]+)'/.exec(message)?.[1];
      return argument === undefined ? null : afterKeyword(sql, new RegExp(`\\w\\(\\s*(${argument.replace(/[.+*?^${}()|[\]\\]/g, '\\$&')})(?=\\s*[,)])`));
    }
    case '01730': return afterKeyword(sql, /^\s*create\s+(?:or\s+replace\s+)?(?:(?:no)?force\s+)?view\s+\S+\s*\(\s*((?:"[^"]+"|[A-Za-z][\w$#]*))/i);
    case '04098': return afterKeyword(sql, /^\s*(?:insert\s+into|update|delete\s+from)\s+(?:(?:"[^"]+"|[A-Za-z][\w$#]*)\.)?((?:"[^"]+"|[A-Za-z][\w$#]*))/i);
    case '01732': if (/^\s*(?:insert\s+into|update|delete\s+from)\s*\(\s*select\b[\s\S]*\b(?:union|intersect|minus)\b/i.test(sql)) return sql.indexOf('('); return afterKeyword(sql, /^\s*(?:insert\s+into|update|delete\s+from)\s+(?:(?:"[^"]+"|[A-Za-z][\w$#]*)\.)?((?:"[^"]+"|[A-Za-z][\w$#]*))/i);
    case '01733': return /^\s*insert\b/i.test(sql) ? 0 : afterKeyword(sql, /\bset\s+((?:"[^"]+"|[A-Za-z][\w$#]*))/i);
    case '00980': case '01775': return afterKeyword(sql, /\bfrom\s+(?:(?:"[^"]+"|[A-Za-z][\w$#]*)\.)?((?:"[^"]+"|[A-Za-z][\w$#]*))/i);
    case '01465': {
      for (let index = 0; index < 64; index++) {
        const start = valueOffset(sql, index);
        if (start === null) return null;
        const literal = /^'([^']*)'/.exec(sql.slice(start));
        if (literal !== null && /[^0-9A-Fa-f]/.test(literal[1])) return start;
      }
      return null;
    }
    case '01407': {
      const column = /\."([^"]+)"\)/.exec(message)?.[1];
      return column === undefined ? null : firstWord(sql, column);
    }
    default: return null;
  }
}

const MISSING_NAME_ERRORS: Readonly<Record<string, string>> = {
  [MISSING_TABLE_NAME]: ORACLE_ERRORS.ORA_00903,
  [INVALID_REJECT_LIMIT]: ORACLE_ERRORS.ORA_30645,
  [REJECT_WITHOUT_LIMIT]: ORACLE_ERRORS.ORA_30652,
  [INVALID_DATATYPE]: ORACLE_ERRORS.ORA_00902,
  [MISPLACED_CONSTRAINT]: ORACLE_ERRORS.ORA_02253,
  [MISSING_KEYWORD]: ORACLE_ERRORS.ORA_00905,
  [MISSING_COLUMN_NAME]: ORACLE_ERRORS.ORA_00904_UNNAMED,
  [MISSING_VIEW_NAME]: ORACLE_ERRORS.ORA_00999,
  [MISSING_INDEX_NAME]: ORACLE_ERRORS.ORA_00953,
  [MISSING_SEQUENCE_NAME]: ORACLE_ERRORS.ORA_02277,
  [MISSING_SYNONYM_NAME]: ORACLE_ERRORS.ORA_00995,
  [MISSING_TABLESPACE_NAME]: ORACLE_ERRORS.ORA_02216,
  [MISSING_DIRECTORY_NAME]: ORACLE_ERRORS.ORA_22929,
  [MISSING_TRIGGER_NAME]: ORACLE_ERRORS.ORA_04070,
  [MISSING_SELECT_KEYWORD]: ORACLE_ERRORS.ORA_00928,
  [INVALID_COLUMN_SPECIFICATION]: ORACLE_ERRORS.ORA_01747,
  [MISSING_OBJECT_NAME]: ORACLE_ERRORS.ORA_00931,
};

const ALTER_OBJECT_WORDS: ReadonlySet<string> = new Set([
  'ANALYTIC', 'ATTRIBUTE', 'AUDIT', 'CLUSTER', 'DATABASE', 'DIMENSION', 'DISKGROUP', 'EDITION', 'FLASHBACK', 'FUNCTION', 'HIERARCHY', 'INDEX', 'INDEXTYPE', 'INMEMORY', 'JAVA', 'LIBRARY',
  'LOCKDOWN', 'MATERIALIZED', 'OPERATOR', 'OUTLINE', 'PACKAGE', 'PLUGGABLE', 'PROCEDURE', 'PROFILE', 'RESOURCE', 'ROLE', 'ROLLBACK', 'SEQUENCE', 'SESSION', 'SHARED', 'SYNONYM', 'SYSTEM',
  'TABLE', 'TABLESPACE', 'TRIGGER', 'TYPE', 'USER', 'VIEW', 'PUBLIC',
]);

export function syntaxErrorMessage(parserMessage: string, statement: string, offset: number): string | null {
  const before = statement.slice(0, Math.max(0, offset)).trimEnd();
  const previousWord = /([A-Za-z_]+|[(,])$/.exec(before)?.[1]?.toUpperCase() ?? '';
  if (/^Expected keyword 'NULL'/.test(parserMessage) && previousWord === 'IS') return ORACLE_ERRORS.ORA_00908;
  if (/^Expected LPAREN/.test(parserMessage) && previousWord === 'IN' && /^\s*(?:select|with|update|delete)\b/i.test(statement)) return ORACLE_ERRORS.ORA_00936;
  if (/^Expected identifier/.test(parserMessage) && /^\s*with\s*$/i.test(before)) return ORACLE_ERRORS.ORA_00903;
  if (/^Unexpected token after statement: /.test(parserMessage)) return answerToStrayWordAfter(before);
  const missingFlushWord = /^Missing (\S.*) keyword$/.exec(parserMessage)?.[1];
  if (missingFlushWord !== undefined) return oracleError(ORACLE_ERRORS.ORA_02000, missingFlushWord);
  if (parserMessage === EXPLAINED_STATEMENT_MISSING) return ORACLE_ERRORS.ORA_00905;
  if (parserMessage === EXPLAINED_STATEMENT_REFUSED) return ORACLE_ERRORS.ORA_00900;
  if (/^Expected keyword '(?:PLAN|FOR)'/.test(parserMessage) && /^\s*explain\b/i.test(statement)) return ORACLE_ERRORS.ORA_00905;
  if (parserMessage === NO_SESSION_PARAMETER) return ORACLE_ERRORS.ORA_00922;
  if (parserMessage === FLUSH_GLOBAL_ALONE) return ORACLE_ERRORS.ORA_00921;
  if (/^Expected keyword 'TO'/.test(parserMessage) && /^\s*alter\s+system\s+flush\s+redo\b/i.test(statement)) return ORACLE_ERRORS.ORA_00946;
  if (/^Expected identifier/.test(parserMessage) && /^\s*alter\s+system\s+flush\s+redo\s+to\s*$/i.test(statement)) return ORACLE_ERRORS.ORA_00921;
  if (parserMessage === NO_ALTER_USER_OPTION) return ORACLE_ERRORS.ORA_02157;
  if (parserMessage.startsWith('Expected identifier') && /^\s*(?:no)?audit\s*$/i.test(statement)) return ORACLE_ERRORS.ORA_00956;
  if (parserMessage.startsWith('Expected identifier') && /^\s*(?:grant|revoke)\b[\s\S]*\b(?:to|from)(?:\b[^()]*,)?$/i.test(before)) return ORACLE_ERRORS.ORA_00987;
  if (parserMessage === INVALID_RELATIONAL_OPERATOR) return ORACLE_ERRORS.ORA_00920;
  const missingName = MISSING_NAME_ERRORS[parserMessage];
  if (missingName !== undefined) return missingName;
  if (parserMessage === MISSING_EXCEPT) return ORACLE_ERRORS.ORA_28160;
  if (parserMessage === MISSING_ROLE_NAME) return ORACLE_ERRORS.ORA_00931;
  if (parserMessage === MISSING_PRIVILEGE) return ORACLE_ERRORS.ORA_00990;
  if (parserMessage === MISSING_IDENTITY_AS) return oracleError(ORACLE_ERRORS.ORA_02000, 'AS');
  if (/^Expected keyword 'AS'/.test(parserMessage) && /^\s*create\s+(?:or\s+replace\s+)?(?:(?:no\s*)?force\s+)?(?:(?:non)?editionable\s+)?view\b/i.test(statement)) return ORACLE_ERRORS.ORA_00905;
  if (parserMessage === OPTION_REFUSED_BY_INDEX_ORGANIZATION) return ORACLE_ERRORS.ORA_25192;
  if (parserMessage === INVALID_PARALLEL_OPTION) return ORACLE_ERRORS.ORA_12818;
  if (parserMessage === MISSING_PARALLEL_OPTIONS) return ORACLE_ERRORS.ORA_12819;
  if (parserMessage === INVALID_PARALLEL_DEGREE) return ORACLE_ERRORS.ORA_12820;
  if (parserMessage === INVALID_PARALLEL_INSTANCES) return ORACLE_ERRORS.ORA_12821;
  if (parserMessage === INDEX_ORGANIZED_WITHOUT_KEY) return ORACLE_ERRORS.ORA_25175;
  if (parserMessage === INVALID_ANALYZE_COMMAND) return ORACLE_ERRORS.ORA_01490;
  if (parserMessage === MISSING_GRANT_DIRECTION) return ORACLE_ERRORS.ORA_00905;
  if (parserMessage === MISSING_LIMIT) return oracleError(ORACLE_ERRORS.ORA_02000, 'LIMIT');
  if (parserMessage === MISSING_SAVEPOINT_NAME) return ORACLE_ERRORS.ORA_03001;
  if (parserMessage.startsWith(MISSING_PROFILE_VALUE)) return oracleError(ORACLE_ERRORS.ORA_02377, parserMessage.slice(MISSING_PROFILE_VALUE.length));
  if (parserMessage === INVALID_TABLE_OPTION) return ORACLE_ERRORS.ORA_00922;
  if (parserMessage === MISSING_TABLE_OPTION_KEYWORD) return ORACLE_ERRORS.ORA_00905;
  if (parserMessage === MEMOPTIMIZED_ROWSTORE) return ORACLE_ERRORS.ORA_12754;
  if (/^Expected keyword 'BY'/.test(parserMessage)) return ORACLE_ERRORS.ORA_00924;
  if (/^Expected keyword 'IN'/.test(parserMessage) && /^\s*lock\s+table\b/i.test(statement)) return ORACLE_ERRORS.ORA_01738;
  if (/^Unexpected token: (?:NOT|DEFERRABLE)$/i.test(parserMessage) && /^\s*alter\s+table\b[\s\S]*\bmodify\s+constraint\s+\S+\s*$/i.test(before + ' ')) return ORACLE_ERRORS.ORA_00933;
  if (/^Expected keyword 'ON'/.test(parserMessage) && /^\s*alter\s+table\s+\S+\s+comment\b/i.test(statement)) return ORACLE_ERRORS.ORA_01735;
  if (/^Expected keyword 'ON'/.test(parserMessage) && /^\s*(?:grant|revoke)\b/i.test(statement)) return ORACLE_ERRORS.ORA_00969;
  if (/^Expected keyword 'USING'/.test(parserMessage) && /^\s*create\s+(?:or\s+replace\s+)?context\b/i.test(statement)) return ORACLE_ERRORS.ORA_02012;
  if (/^Expected keyword 'INTO'/.test(parserMessage)) return ORACLE_ERRORS.ORA_00925;
  if (/^Expected COMMA in VALUES/.test(parserMessage)) return ORACLE_ERRORS.ORA_00917;
  if (/^Expected RPAREN/.test(parserMessage)) return /^\s*insert\s+into\s+\S+\s*\(\s*[\w$#",\s]*$/i.test(before) ? ORACLE_ERRORS.ORA_00917 : ORACLE_ERRORS.ORA_00907;
  if (/^Expected keyword 'VALUES'/.test(parserMessage) && /^\s*insert\b/i.test(statement)) return ORACLE_ERRORS.ORA_00926;
  if (/^Expected keyword 'SET'/.test(parserMessage) && previousWord === 'VERSIONS' && /^\s*between\b/i.test(statement.slice(offset))) return ORACLE_ERRORS.ORA_30051;
  if (/^Expected keyword 'TIMESTAMP'/.test(parserMessage) && previousWord === 'BETWEEN') return ORACLE_ERRORS.ORA_00905;
  if (/^Expected keyword 'SET'/.test(parserMessage) && /^\s*update\b/i.test(statement)) return ORACLE_ERRORS.ORA_00971;
  if (/^Unsupported CREATE target: *$/.test(parserMessage)) return ORACLE_ERRORS.ORA_00921;
  if (/^Unsupported ALTER target: *$/.test(parserMessage)) return ORACLE_ERRORS.ORA_00921;
  if (/^Unsupported CREATE target: /.test(parserMessage)) return /^\s*create\s+or\s+replace\b/i.test(statement) ? ORACLE_ERRORS.ORA_00922 : ORACLE_ERRORS.ORA_00901;
  if (/^Expected keyword 'TABLE'/.test(parserMessage) && /^\s*lock\b/i.test(statement)) return ORACLE_ERRORS.ORA_00966;
  if (/^Expected keyword 'TABLE'/.test(parserMessage) && /^\s*truncate\b/i.test(statement)) return ORACLE_ERRORS.ORA_03290;
  if (/^Expected keyword 'TO'/.test(parserMessage) && /^\s*rename\b/i.test(statement)) return ORACLE_ERRORS.ORA_00946;
  if (/^Expected keyword 'ON'/.test(parserMessage) && /^\s*comment\b/i.test(statement)) return ORACLE_ERRORS.ORA_00969;
  if (/^Expected identifier/.test(parserMessage) && /^\s*delete\s*$/i.test(statement)) return ORACLE_ERRORS.ORA_00903;
  const alterTarget = /^Unsupported ALTER target: (\S+)$/.exec(parserMessage)?.[1];
  if (alterTarget !== undefined && !ALTER_OBJECT_WORDS.has(alterTarget.toUpperCase())) return ORACLE_ERRORS.ORA_00940;
  if (/^Expected identifier or keyword/.test(parserMessage) && /^\s*grant\s*$/i.test(statement)) return ORACLE_ERRORS.ORA_00990;
  if (/^Expected identifier/.test(parserMessage) && /^\s*(?:create|alter)\s+user\b[\s\S]*\bidentified\s+by\s*$/i.test(statement)) return ORACLE_ERRORS.ORA_00988;
  if (/^Expected keyword 'UPDATE'/.test(parserMessage) && /^\s*merge\b/i.test(statement)) return ORACLE_ERRORS.ORA_00905;
  if (/^Expected keyword '(?:AND|UPDATE)'/.test(parserMessage)) return ORACLE_ERRORS.ORA_00905;
  if (/^Expected keyword 'WHEN'/.test(parserMessage) && /^\s*merge\b/i.test(statement)) return ORACLE_ERRORS.ORA_00905;
  if (/^Expected keyword 'SELECT'/.test(parserMessage)) return ORACLE_ERRORS.ORA_00928;
  if (/^Expected keyword 'THEN'/.test(parserMessage) && (previousWord === 'WHEN' || previousWord === 'THEN')) return ORACLE_ERRORS.ORA_00936;
  if (/^Expected keyword '(?:TO|FROM)'/.test(parserMessage) && /^\s*(?:grant|revoke)\b/i.test(statement)) return /^\s*revoke\s+from\b/i.test(statement) ? ORACLE_ERRORS.ORA_00990 : ORACLE_ERRORS.ORA_00905;
  if (/^Unexpected token/.test(parserMessage) && /^\s*(?:grant|revoke)\b/i.test(statement)) return ORACLE_ERRORS.ORA_00933;
  if (/^Unexpected token: /.test(parserMessage) && /^\s*drop\s+table\b/i.test(statement)) return ORACLE_ERRORS.ORA_00933;
  if (/^Unexpected token: /.test(parserMessage) && /^\s*alter\s+system\s+(?:kill|disconnect)\s+session\b/i.test(statement)) return ORACLE_ERRORS.ORA_00933;
  if (parserMessage === SESSION_TIMEOUT_NOT_INTEGER) return ORACLE_ERRORS.ORA_02017;
  if (parserMessage === SESSION_TIMEOUT_NOT_NUMBER) return ORACLE_ERRORS.ORA_01722;
  if (/^Unexpected token: /.test(parserMessage) && /^\s*alter\s+tablespace\b/i.test(statement)) return /\bautoextend\b/i.test(statement) ? ORACLE_ERRORS.ORA_00900 : ORACLE_ERRORS.ORA_00933;
  if (parserMessage === 'Invalid ALTER TABLESPACE option') return ORACLE_ERRORS.ORA_02142;
  if (parserMessage === 'Missing ON or OFF in AUTOEXTEND clause') return ORACLE_ERRORS.ORA_02491;
  if (parserMessage === 'Invalid option after OR REPLACE') return ORACLE_ERRORS.ORA_00922;
  if (parserMessage === MISSING_FROM && /^\s*(?:with\b[\s\S]*|create\b[\s\S]*\bas\s+|insert\b[\s\S]*\s)?select\b/i.test(statement)) return ORACLE_ERRORS.ORA_00923;
  if (/^Expected LPAREN/.test(parserMessage) && /^\s*create\s+table\s+(?:(?:"[^"]+"|[\w$#]+)\.)?(?:"[^"]+"|[\w$#]+)\s+(?!(?:tablespace|pctfree|pctused|initrans|maxtrans|storage|logging|nologging|compress|nocompress|parallel|noparallel|organization|partition|segment)\b)[A-Za-z]/i.test(statement) && !/^\s*create\s+table\s+(?:(?:"[^"]+"|[\w$#]+)\.)?(?:"[^"]+"|[\w$#]+)\s*\(/i.test(statement)) return ORACLE_ERRORS.ORA_00922;
  if (/^Expected LPAREN/.test(parserMessage)) return previousWord === 'VALUES' ? ORACLE_ERRORS.ORA_00936 : ORACLE_ERRORS.ORA_00906;
  if (/^Expected '='/.test(parserMessage)) return ORACLE_ERRORS.ORA_00927;
  if (/^Unsupported DROP target/.test(parserMessage)) return ORACLE_ERRORS.ORA_00950;
  if (/^Unexpected token in expression/.test(parserMessage)) return ORACLE_ERRORS.ORA_00936;
  if (/^Unexpected token: \)/.test(parserMessage)) return ORACLE_ERRORS.ORA_00933;
  if (/^Expected identifier or key/.test(parserMessage) && /^\s*(?:create|alter)\s+table\b/i.test(statement)) return ORACLE_ERRORS.ORA_02263;
  if (/^Unexpected token: /.test(parserMessage) && /^\s*select\b/i.test(statement) && !/\bfrom\b/i.test(statement.slice(0, offset + 1))) return ORACLE_ERRORS.ORA_00923;
  const stray = /^Unexpected token: (\w+)$/.exec(parserMessage)?.[1];
  if (stray !== undefined && /^\s*alter\s+table\s+(?:(?:"[^"]+"|[A-Za-z][\w$#]*)\.)?(?:"[^"]+"|[A-Za-z][\w$#]*)\s*$/i.test(before)) return ORACLE_ERRORS.ORA_01735;
  if (stray?.toUpperCase() === 'ON' && /^\s*select\b[\s\S]*\bcross\s+join\b/i.test(statement)) return ORACLE_ERRORS.ORA_00933;
  if (stray !== undefined && /^(?:UN)?PIVOT$/i.test(stray) && /^\s*select\b/i.test(statement)) return ORACLE_ERRORS.ORA_00933;
  if (stray !== undefined && /^\s*select\b/i.test(statement)) return ORACLE_ERRORS.ORA_00933;
  if (parserMessage.startsWith('Expected') && /^\s*(?:create|alter|drop)\s+user\b/i.test(statement) && /^\s*(?:create|alter|drop)\s+user\s*$/i.test(before)) return ORACLE_ERRORS.ORA_01935;
  if (parserMessage.startsWith('Expected') && /^\s*(create|drop)\s+role\s*$/i.test(before)) return /^\s*create/i.test(before) ? ORACLE_ERRORS.ORA_01937 : ORACLE_ERRORS.ORA_01935;
  if (/^Expected identifier/.test(parserMessage)) {
    if (previousWord === 'SET') return ORACLE_ERRORS.ORA_00921;
    if (previousWord === 'TABLESPACE') return ORACLE_ERRORS.ORA_02216;
    if (statement[offset] === ')' && /\bcreate\s+(?:global\s+temporary\s+)?table\s+\S+\s*\($/i.test(before)) return ORACLE_ERRORS.ORA_00904_UNNAMED;
    if (previousWord === ',' || previousWord === '(' && /\bcreate\s+table\s+\S+\s*\($/i.test(before)) return ORACLE_ERRORS.ORA_00931;
    if (['FROM', 'JOIN', 'INTO', 'UPDATE', 'TABLE', 'USING'].includes(previousWord)) return ORACLE_ERRORS.ORA_00903;
    if (previousWord === 'ADD' && /^\s*alter\s+table\b/i.test(statement)) return ORACLE_ERRORS.ORA_00904_UNNAMED;
    if (previousWord === 'ADD') return ORACLE_ERRORS.ORA_00931;
  }
  return null;
}

export interface RelationCatalog {
  relationKnown(name: string): boolean;
  columnsOf(table: string): readonly string[];
}

export interface LocatedStatementError {
  readonly message: string;
  readonly offset: number | null;
  readonly parse: boolean;
}

export class LocatedStatementFailure extends Error {
  constructor(readonly located: LocatedStatementError) {
    super(located.message);
  }
}

export function locateStatementError(sql: string, statement: string, err: unknown, catalog: RelationCatalog): LocatedStatementError {
  if (err instanceof LocatedStatementFailure) return err.located;
  if (err instanceof ErrorTriggerRefusal) {
    const original = locateStatementError(sql, statement, err.original, catalog);
    return { ...original, message: `${err.refusal}\n${original.message}` };
  }
  const text = err instanceof Error ? err.message : String(err);
  let message = /^(?:ORA|PLS)-/.test(text) ? text : `${ORACLE_ERRORS.ORA_00900}: ${text}`;
  if (err instanceof PlsqlException) message += err.framesText();
  if (err instanceof ParserError) {
    const addColumn = /^\s*alter\s+table\s+(?:(?:"[^"]+"|[\w$#]+)\.)?(?:"[^"]+"|[\w$#]+)\s+add\s+(column)\b/i.exec(statement);
    if (addColumn !== null) return { message: ORACLE_ERRORS.ORA_00904_UNNAMED, offset: addColumn[0].length - addColumn[1].length, parse: true };
    const parsed = statement.trimStart();
    const lines = parsed.split('\n');
    const line = Math.min(Math.max(err.position.line, 1), lines.length);
    let offset = statement.length - parsed.length + lines.slice(0, line - 1).reduce((sum, entry) => sum + entry.length + 1, 0) + Math.max(err.position.column, 1) - 1;
    message = syntaxErrorMessage(text, statement, offset) ?? message;
    if (statement.slice(offset).trim() === '') offset = statement.length;
    if (message === ORACLE_ERRORS.ORA_00922 && /^\s*alter\s+view\b/i.test(statement) && offset === statement.length) offset = statement.trimEnd().length - 1;
    if (message === ORACLE_ERRORS.ORA_12754) offset = 0;
    if (message === ORACLE_ERRORS.ORA_02263 || (message === ORACLE_ERRORS.ORA_01735 && !/^Unexpected token/.test(text))) {
      const named = /([A-Za-z_][\w$#]*)\s*$/.exec(statement.slice(0, offset));
      if (named !== null) offset = named.index;
    }
    if (message === ORACLE_ERRORS.ORA_23290) offset = statement.length - parsed.length;
    if (message === ORACLE_ERRORS.ORA_00990 && text !== MISSING_PRIVILEGE) offset = afterKeyword(statement, /^\s*(?:grant|revoke)\s+(\S)/i) ?? offset;
    return { message, offset, parse: true };
  }
  if (err instanceof DatabaseError && typeof err.position === 'number') return { message, offset: err.position + (sql.length - sql.trimStart().length), parse: false };
  if (err instanceof PlsqlException && err.callPosition !== undefined) return { message, offset: err.callPosition + (sql.length - sql.trimStart().length), parse: false };
  const subject = err instanceof OracleError ? err.subject : undefined;
  return { message, offset: errorOffset(statement, message, name => catalog.relationKnown(name), table => catalog.columnsOf(table), subject), parse: false };
}
