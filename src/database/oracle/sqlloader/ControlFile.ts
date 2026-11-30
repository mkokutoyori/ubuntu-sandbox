export type LoadMethod = 'INSERT' | 'APPEND' | 'REPLACE' | 'TRUNCATE';

export interface FieldSpec {
  name: string;
  filler: boolean;
  start: number | null;
  end: number | null;
  dataType: string;
  dateFormat: string | null;
  terminatedBy: string | null;
  enclosedBy: { open: string; close: string } | null;
  optionallyEnclosed: boolean;
  nullIf: { value: string } | null;
  constant: string | null;
  sysdate: boolean;
  sqlExpression: string | null;
}

export interface WhenCondition {
  start: number;
  end: number;
  value: string;
  negated: boolean;
}

export interface TableSpec {
  schema: string | null;
  name: string;
  method: LoadMethod | null;
  when: WhenCondition[];
  fieldsTerminatedBy: string | null;
  fieldsEnclosedBy: { open: string; close: string } | null;
  fieldsOptionallyEnclosed: boolean;
  trailingNullCols: boolean;
  fields: FieldSpec[];
}

export interface InfileSpec {
  name: string;
  badfile: string | null;
  discardfile: string | null;
}

export interface ControlFile {
  options: Map<string, string>;
  characterSet: string | null;
  infiles: InfileSpec[];
  method: LoadMethod;
  tables: TableSpec[];
  inlineData: string | null;
}

export class ControlFileError extends Error {
  constructor(readonly code: number, message: string, readonly detail?: string) {
    super(message);
  }
}

interface Token { kind: 'word' | 'string' | 'symbol' | 'number'; text: string }

function tokenize(source: string): Token[] {
  const tokens: Token[] = [];
  let i = 0;
  while (i < source.length) {
    const c = source[i];
    if (/\s/.test(c)) { i += 1; continue; }
    if (c === '-' && source[i + 1] === '-') {
      while (i < source.length && source[i] !== '\n') i += 1;
      continue;
    }
    if (c === "'" || c === '"') {
      let j = i + 1;
      let text = '';
      while (j < source.length) {
        if (source[j] === c && source[j + 1] === c) { text += c; j += 2; continue; }
        if (source[j] === c) break;
        text += source[j];
        j += 1;
      }
      tokens.push({ kind: 'string', text });
      i = j + 1;
      continue;
    }
    if (/[0-9]/.test(c)) {
      let j = i;
      while (j < source.length && /[0-9]/.test(source[j])) j += 1;
      tokens.push({ kind: 'number', text: source.slice(i, j) });
      i = j;
      continue;
    }
    if (/[A-Za-z_*$#]/.test(c)) {
      let j = i;
      while (j < source.length && /[A-Za-z0-9_$#.*]/.test(source[j])) j += 1;
      tokens.push({ kind: 'word', text: source.slice(i, j) });
      i = j;
      continue;
    }
    tokens.push({ kind: 'symbol', text: c });
    i += 1;
  }
  return tokens;
}

const SPEC_TYPES = ['CHAR', 'INTEGER', 'DECIMAL', 'ZONED', 'FLOAT', 'DOUBLE', 'DATE', 'TIMESTAMP', 'VARCHAR', 'RAW', 'BYTEINT', 'SMALLINT'];

class Cursor {
  index = 0;
  constructor(readonly tokens: Token[]) {}
  peek(offset = 0): Token | undefined { return this.tokens[this.index + offset]; }
  next(): Token | undefined { return this.tokens[this.index++]; }
  atEnd(): boolean { return this.index >= this.tokens.length; }
  isWord(text: string, offset = 0): boolean { return this.peek(offset)?.kind === 'word' && this.peek(offset)!.text.toUpperCase() === text; }
  eatWord(text: string): boolean { if (this.isWord(text)) { this.index += 1; return true; } return false; }
  eatSymbol(text: string): boolean { const t = this.peek(); if (t?.kind === 'symbol' && t.text === text) { this.index += 1; return true; } return false; }
}

function syntaxError(token: Token | undefined): ControlFileError {
  return new ControlFileError(350, 'SQL*Loader-350: Syntax error at line 1.', `Expecting valid keyword, found "${token?.text ?? 'end of file'}".`);
}

function stringOrWord(c: Cursor): string {
  const t = c.next();
  if (!t || (t.kind !== 'string' && t.kind !== 'word')) throw syntaxError(t);
  return t.text;
}

export function parseControlFile(source: string): ControlFile {
  const dataMarker = /(^|\n)\s*BEGINDATA\s*(\r?\n|$)/i.exec(source);
  const inlineData = dataMarker ? source.slice(dataMarker.index + dataMarker[0].length) : null;
  const head = dataMarker ? source.slice(0, dataMarker.index) : source;
  const c = new Cursor(tokenize(head));
  const result: ControlFile = { options: new Map(), characterSet: null, infiles: [], method: 'INSERT', tables: [], inlineData };

  if (c.eatWord('OPTIONS')) {
    if (!c.eatSymbol('(')) throw syntaxError(c.peek());
    while (!c.eatSymbol(')')) {
      const key = stringOrWord(c).toUpperCase();
      if (!c.eatSymbol('=')) throw syntaxError(c.peek());
      result.options.set(key, stringOrWord(c));
      c.eatSymbol(',');
    }
  }
  if (c.eatWord('UNRECOVERABLE') || c.eatWord('RECOVERABLE')) { /* logging clause */ }
  if (!c.eatWord('LOAD')) throw syntaxError(c.peek());
  c.eatWord('DATA');
  if (c.eatWord('CHARACTERSET')) result.characterSet = stringOrWord(c);

  while (c.isWord('INFILE') || c.isWord('INDDN')) {
    c.next();
    const infile: InfileSpec = { name: stringOrWord(c), badfile: null, discardfile: null };
    for (;;) {
      if (c.eatWord('BADFILE') || c.eatWord('BADDN')) infile.badfile = stringOrWord(c);
      else if (c.eatWord('DISCARDFILE') || c.eatWord('DISCARDDN')) infile.discardfile = stringOrWord(c);
      else if (c.eatWord('DISCARDMAX')) c.next();
      else break;
    }
    result.infiles.push(infile);
  }
  if (c.eatWord('BADFILE') && result.infiles[0]) result.infiles[0].badfile = stringOrWord(c);
  if (c.eatWord('DISCARDFILE') && result.infiles[0]) result.infiles[0].discardfile = stringOrWord(c);

  const method = parseMethod(c);
  if (method) result.method = method;

  while (c.isWord('INTO')) result.tables.push(parseTable(c));
  if (!c.atEnd()) throw syntaxError(c.peek());
  if (result.tables.length === 0) throw syntaxError(c.peek());
  return result;
}

function parseMethod(c: Cursor): LoadMethod | null {
  for (const word of ['INSERT', 'APPEND', 'REPLACE', 'TRUNCATE'] as const) if (c.eatWord(word)) return word;
  return null;
}

function parseDelimiter(c: Cursor): string {
  const t = c.next();
  if (!t) throw syntaxError(t);
  if (t.kind === 'string') return t.text;
  if (t.kind === 'word' && t.text.toUpperCase() === 'WHITESPACE') return 'WHITESPACE';
  if (t.kind === 'word' && /^X$/i.test(t.text) && c.peek()?.kind === 'string') {
    return String.fromCharCode(parseInt(c.next()!.text, 16));
  }
  throw syntaxError(t);
}

function parseTable(c: Cursor): TableSpec {
  c.next();
  c.eatWord('TABLE');
  const raw = stringOrWord(c);
  const dot = raw.indexOf('.');
  const table: TableSpec = {
    schema: dot > 0 ? raw.slice(0, dot).toUpperCase() : null, name: (dot > 0 ? raw.slice(dot + 1) : raw).toUpperCase(),
    method: null, when: [], fieldsTerminatedBy: null, fieldsEnclosedBy: null, fieldsOptionallyEnclosed: false,
    trailingNullCols: false, fields: [],
  };
  table.method = parseMethod(c);
  for (;;) {
    if (c.eatWord('WHEN')) { table.when.push(...parseWhen(c)); continue; }
    if (c.isWord('FIELDS') || c.isWord('TRAILING') || c.isWord('OPTIONALLY') || c.isWord('TERMINATED') || c.isWord('ENCLOSED')) {
      parseFieldsClause(c, table);
      continue;
    }
    if (c.isWord('INSERT') || c.isWord('APPEND') || c.isWord('REPLACE') || c.isWord('TRUNCATE')) { table.method = parseMethod(c); continue; }
    break;
  }
  if (!c.eatSymbol('(')) throw syntaxError(c.peek());
  while (!c.eatSymbol(')')) {
    table.fields.push(parseField(c, table));
    c.eatSymbol(',');
    if (c.atEnd()) throw syntaxError(undefined);
  }
  return table;
}

function parseWhen(c: Cursor): WhenCondition[] {
  const conditions: WhenCondition[] = [];
  do {
    const paren = c.eatSymbol('(');
    const start = Number(c.next()?.text);
    let end = start;
    if (c.eatSymbol(':')) end = Number(c.next()?.text);
    else if (c.eatSymbol('-')) end = Number(c.next()?.text);
    if (!c.eatSymbol(')') && paren) throw syntaxError(c.peek());
    let negated = false;
    if (c.eatSymbol('=')) negated = false;
    else if (c.eatSymbol('<') && c.eatSymbol('>')) negated = true;
    else if (c.eatSymbol('!') && c.eatSymbol('=')) negated = true;
    else throw syntaxError(c.peek());
    conditions.push({ start, end, value: stringOrWord(c), negated });
  } while (c.eatWord('AND'));
  return conditions;
}

function parseFieldsClause(c: Cursor, table: TableSpec): void {
  if (c.eatWord('TRAILING')) { c.eatWord('NULLCOLS'); table.trailingNullCols = true; return; }
  c.eatWord('FIELDS');
  for (;;) {
    if (c.eatWord('TRAILING')) { c.eatWord('NULLCOLS'); table.trailingNullCols = true; continue; }
    if (c.eatWord('TERMINATED')) { c.eatWord('BY'); table.fieldsTerminatedBy = parseDelimiter(c); continue; }
    if (c.isWord('OPTIONALLY')) {
      c.next();
      c.eatWord('ENCLOSED');
      c.eatWord('BY');
      const open = parseDelimiter(c);
      table.fieldsEnclosedBy = { open, close: c.eatWord('AND') ? parseDelimiter(c) : open };
      table.fieldsOptionallyEnclosed = true;
      continue;
    }
    if (c.eatWord('ENCLOSED')) {
      c.eatWord('BY');
      const open = parseDelimiter(c);
      table.fieldsEnclosedBy = { open, close: c.eatWord('AND') ? parseDelimiter(c) : open };
      continue;
    }
    break;
  }
}

function parseField(c: Cursor, table: TableSpec): FieldSpec {
  const name = stringOrWord(c).toUpperCase();
  const field: FieldSpec = {
    name, filler: false, start: null, end: null, dataType: 'CHAR', dateFormat: null, terminatedBy: null, enclosedBy: null,
    optionallyEnclosed: false, nullIf: null, constant: null, sysdate: false, sqlExpression: null,
  };
  if (name === 'FILLER') { field.filler = true; field.name = stringOrWord(c).toUpperCase(); }
  for (;;) {
    const t = c.peek();
    if (!t || (t.kind === 'symbol' && (t.text === ',' || t.text === ')'))) break;
    if (c.eatWord('FILLER')) { field.filler = true; continue; }
    if (c.eatWord('POSITION')) {
      if (!c.eatSymbol('(')) throw syntaxError(c.peek());
      const first = c.next()?.text ?? '';
      if (first === '*') field.start = -1;
      else field.start = Number(first);
      if (c.eatSymbol(':') || c.eatSymbol('-')) field.end = Number(c.next()?.text);
      else if (c.eatSymbol('+')) field.end = (field.start ?? 0) + Number(c.next()?.text) - 1;
      else field.end = field.start;
      if (!c.eatSymbol(')')) throw syntaxError(c.peek());
      continue;
    }
    if (c.eatWord('CONSTANT')) { field.constant = stringOrWord(c); continue; }
    if (c.eatWord('SYSDATE')) { field.sysdate = true; continue; }
    if (c.eatWord('TERMINATED')) { c.eatWord('BY'); field.terminatedBy = parseDelimiter(c); continue; }
    if (c.isWord('OPTIONALLY')) {
      c.next(); c.eatWord('ENCLOSED'); c.eatWord('BY');
      const open = parseDelimiter(c);
      field.enclosedBy = { open, close: c.eatWord('AND') ? parseDelimiter(c) : open };
      field.optionallyEnclosed = true;
      continue;
    }
    if (c.eatWord('ENCLOSED')) {
      c.eatWord('BY');
      const open = parseDelimiter(c);
      field.enclosedBy = { open, close: c.eatWord('AND') ? parseDelimiter(c) : open };
      continue;
    }
    if (c.eatWord('NULLIF')) {
      if (c.eatSymbol('(')) { c.next(); c.eatSymbol(')'); }
      c.eatSymbol('=');
      field.nullIf = { value: stringOrWord(c) };
      continue;
    }
    if (c.eatWord('DEFAULTIF')) { c.eatSymbol('('); c.next(); c.eatSymbol(')'); c.eatSymbol('='); stringOrWord(c); continue; }
    if (t.kind === 'string' && c.peek()?.kind === 'string') { field.sqlExpression = c.next()!.text; continue; }
    if (t.kind === 'string') { field.sqlExpression = c.next()!.text; continue; }
    if (t.kind === 'word' && SPEC_TYPES.includes(t.text.toUpperCase())) {
      field.dataType = c.next()!.text.toUpperCase();
      if (c.eatWord('EXTERNAL')) field.dataType += ' EXTERNAL';
      if (c.eatSymbol('(')) { c.next(); c.eatSymbol(')'); }
      if (field.dataType === 'DATE' && c.peek()?.kind === 'string') field.dateFormat = c.next()!.text;
      continue;
    }
    throw syntaxError(t);
  }
  if (field.terminatedBy === null && field.start === null && table.fieldsTerminatedBy !== null) field.terminatedBy = table.fieldsTerminatedBy;
  return field;
}
