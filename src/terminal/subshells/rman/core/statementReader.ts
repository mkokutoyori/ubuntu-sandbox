import { closesPlsqlBlock, isPlsqlBlock, isSqlStatement } from './sqlStatement';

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

const LINE_COMMAND = /^(?:@|(?:STARTUP|SHUTDOWN|CONNECT|SPOOL|DEBUG|DESC(?:RIBE)?|EXIT|QUIT|SET\s+(?:ECHO|DBID))(?![\w$#]))/i;
const BLOCK_OPENING = /^(?:\{|RUN(?![\w$#])|(?:CREATE(?:\s+OR\s+REPLACE)?|REPLACE)\s+(?:GLOBAL\s+)?SCRIPT(?![\w$#]))/i;

function isInsideAName(line: string, index: number): boolean {
  return index > 0 && /[\w$#]/.test(line[index - 1]);
}

export function commentStart(line: string, quote: string | null): number {
  let open = quote;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (open !== null) {
      if (ch === open) open = null;
    } else if (ch === "'" || ch === '"') {
      open = ch;
    } else if (ch === '#' && !isInsideAName(line, i)) {
      return i;
    }
  }
  return line.length;
}

export function opensABlock(line: string): boolean {
  return BLOCK_OPENING.test(line.slice(0, commentStart(line, null)).trim());
}

export function isLineCommand(text: string): boolean {
  return LINE_COMMAND.test(text.trim());
}

export class RmanStatementReader {
  private _pieces: StatementPiece[] = [];
  private _quote: string | null = null;
  private _blankLines = 0;
  private _inPlsqlBlock = false;

  constructor(private readonly _alreadyWrong: (text: string) => boolean = () => false) {}

  get pending(): boolean { return this._pieces.length > 0; }

  get nextLine(): number { return this._pieces.length === 0 ? 1 : this._pieces[this._pieces.length - 1].line + 1; }

  pendingText(): string { return this._pieces.map(piece => piece.text.trim()).filter(text => text !== '').join(' '); }

  pendingStatement(): ReadStatement {
    const pieces = this._pieces.filter(piece => piece.text.trim() !== '');
    return { text: pieces.map(piece => piece.text).join(' '), pieces };
  }

  clear(): void {
    this._pieces = [];
    this._quote = null;
    this._blankLines = 0;
    this._inPlsqlBlock = false;
  }

  private _takePieces(): StatementPiece[] {
    const skipped = this._blankLines;
    const pieces = this._pieces.filter(piece => piece.text.trim() !== '').map(piece => (piece.line === 0 ? piece : { ...piece, line: piece.line + skipped }));
    this._pieces = [];
    this._blankLines = 0;
    return pieces;
  }

  private _readPlsqlLine(line: string): ReadUnit[] {
    if (!closesPlsqlBlock(line)) {
      this._inPlsqlBlock = true;
      this._pieces.push({ text: line, line: this.nextLine, column: 1 });
      return [];
    }
    const pieces = this._pieces;
    this.clear();
    return [{ kind: 'statement', statement: { text: pieces.map(piece => piece.text).join('\n'), pieces } }];
  }

  read(line: string): ReadUnit[] {
    if (this._inPlsqlBlock || (this._pieces.length === 0 && isPlsqlBlock(line))) return this._readPlsqlLine(line);
    if (this._pieces.length === 0) {
      const statementStart = line.slice(0, commentStart(line, null)).trim();
      if (line.trim() === '') {
        this._blankLines += 1;
        return [];
      }
      if (LINE_COMMAND.test(statementStart) || BLOCK_OPENING.test(statementStart)) {
        this._blankLines = 0;
        return [{ kind: 'line', text: line }];
      }
    }
    const units: ReadUnit[] = [];
    let lineNumber = this.nextLine;
    let start = 0;
    let end = line.length;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (this._quote !== null) {
        if (ch === this._quote) this._quote = null;
        continue;
      }
      if (ch === "'" || ch === '"') { this._quote = ch; continue; }
      if (ch === '#' && !isInsideAName(line, i)) { end = i; break; }
      if (ch === '-' && line[i + 1] === '-' && isSqlStatement(`${this.pendingText()} ${line}`)) { end = i; break; }
      if (ch !== ';') continue;
      this._pieces.push({ text: line.slice(start, i + 1), line: lineNumber, column: start + 1 });
      const pieces = this._takePieces();
      units.push({ kind: 'statement', statement: { text: pieces.map(piece => piece.text).join(' '), pieces } });
      start = i + 1;
      lineNumber = 0;
      if (isPlsqlBlock(line.slice(start))) return [...units, ...this._readPlsqlLine(line.slice(start).trimStart())];
    }
    const rest = line.slice(start, end);
    if (units.length > 0 && rest.trim() === '') return units;
    if (units.length > 0 && LINE_COMMAND.test(rest.trim())) return [...units, { kind: 'line', text: rest.trim() }];
    this._pieces.push({ text: rest, line: lineNumber, column: start + 1 });
    const pendingText = this.pendingText();
    if (pendingText === '' || !this._alreadyWrong(pendingText)) return units;
    const pieces = this._takePieces();
    this.clear();
    return [...units, { kind: 'statement', statement: { text: pieces.map(piece => piece.text).join(' '), pieces } }];
  }
}

export function statementEnds(line: string): number[] {
  const ends: number[] = [];
  const end = commentStart(line, null);
  let quote: string | null = null;
  for (let i = 0; i < end; i++) {
    const ch = line[i];
    if (quote !== null) quote = ch === quote ? null : quote;
    else if (ch === "'" || ch === '"') quote = ch;
    else if (ch === ';') ends.push(i + 1);
  }
  return ends;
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
