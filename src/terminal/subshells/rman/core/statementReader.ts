import { PLSQL_TERMINATOR, sqlOpeningOf, type SqlOpening } from './sqlStatement';

export interface StatementPiece {
  readonly text: string;
  readonly line: number;
  readonly column: number;
}

export interface ReadStatement {
  readonly text: string;
  readonly pieces: readonly StatementPiece[];
}

export type ReadUnit =
  | { readonly kind: 'line'; readonly text: string }
  | { readonly kind: 'statement'; readonly statement: ReadStatement };

const LINE_COMMAND = /^(?:@|\/$|DESC(?:RIBE)?(?![\w$#])(?!\s+CATALOG\b)|(?:STARTUP|SHUTDOWN|CONNECT|SPOOL|DEBUG|EXIT|QUIT|SET\s+(?:ECHO|DBID))(?![\w$#]))/i;
const BLOCK_OPENING = /^(?:\{|RUN(?![\w$#])|(?:CREATE|REPLACE)\s+(?:GLOBAL\s+)?SCRIPT(?![\w$#]))/i;

function commentStart(line: string, quote: string | null): number {
  if (sqlOpeningOf(line) !== null) return line.length;
  let open = quote;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (open !== null) {
      if (ch === open) open = null;
    } else if (ch === "'" || ch === '"') {
      open = ch;
    } else if (ch === '#') {
      return i;
    }
  }
  return line.length;
}

export function isLineCommand(text: string): boolean {
  return LINE_COMMAND.test(text.trim());
}

export class RmanStatementReader {
  private _pieces: StatementPiece[] = [];
  private _quote: string | null = null;
  private _sql: SqlOpening | null = null;
  private _inComment = false;

  constructor(private readonly _alreadyWrong: (text: string) => boolean = () => false) {}

  get pending(): boolean { return this._pieces.length > 0; }

  get nextLine(): number { return this._pieces.length === 0 ? 1 : this._pieces[this._pieces.length - 1].line + 1; }

  pendingText(): string { return this._pieces.map(piece => (this._sql === null ? piece.text.trim() : piece.text)).filter(text => text.trim() !== '').join(this._sql === null ? ' ' : '\n').trim(); }

  clear(): void {
    this._pieces = [];
    this._quote = null;
    this._sql = null;
    this._inComment = false;
  }

  read(line: string): ReadUnit[] {
    if (this._pieces.length === 0) {
      const statementStart = line.slice(0, commentStart(line, null)).trim();
      if (line.trim() === '') return [];
      if (LINE_COMMAND.test(statementStart) || BLOCK_OPENING.test(statementStart)) return [{ kind: 'line', text: line }];
    }
    if (this._sql !== null && line.trim() === PLSQL_TERMINATOR) return [this._finished()];
    const units: ReadUnit[] = [];
    let lineNumber = this.nextLine;
    let start = 0;
    let end = line.length;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (this._pieces.length === 0 && /\S/.test(ch) && line.slice(start, i).trim() === '') this._sql = sqlOpeningOf(line.slice(i));
      if (this._inComment) {
        if (ch === '*' && line[i + 1] === '/') { this._inComment = false; i++; }
        continue;
      }
      if (this._quote !== null) {
        if (ch === this._quote) this._quote = null;
        continue;
      }
      if (ch === "'" || ch === '"') { this._quote = ch; continue; }
      if (this._sql !== null && ch === '/' && line[i + 1] === '*') { this._inComment = true; i++; continue; }
      if (this._sql !== null && ch === '-' && line[i + 1] === '-') { end = i; break; }
      if (this._sql === null && ch === '#') { end = i; break; }
      if (ch !== ';' || this._sql === 'block') continue;
      this._pieces.push({ text: line.slice(start, i + 1), line: lineNumber, column: start + 1 });
      units.push(this._finished());
      start = i + 1;
      lineNumber = 0;
    }
    const rest = line.slice(start, end);
    if (units.length > 0 && rest.trim() === '') return units;
    if (units.length > 0 && LINE_COMMAND.test(rest.trim())) return [...units, { kind: 'line', text: rest.trim() }];
    this._pieces.push({ text: rest, line: lineNumber, column: start + 1 });
    const pendingText = this.pendingText();
    if (pendingText === '' || this._sql !== null || !this._alreadyWrong(pendingText)) return units;
    return [...units, this._finished()];
  }

  private _finished(): ReadUnit {
    const pieces = this._pieces.filter(piece => piece.text.trim() !== '');
    const text = pieces.map(piece => piece.text).join(this._sql === null ? ' ' : '\n');
    this.clear();
    return { kind: 'statement', statement: { text, pieces } };
  }
}

export function positionInStatement(statement: ReadStatement, column: number): { readonly line: number; readonly column: number } {
  const lead = statement.text.length - statement.text.trimStart().length;
  const index = column - 1 + lead;
  let offset = 0;
  let found = statement.pieces[0];
  let at = 0;
  for (const piece of statement.pieces) {
    if (offset > index) break;
    found = piece;
    at = offset;
    offset += piece.text.length + 1;
  }
  return { line: found.line, column: found.column + Math.max(0, index - at) };
}
