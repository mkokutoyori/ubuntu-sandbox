import type { RmanError } from './RmanError';
import { RmanStatementReader, type ReadStatement } from './statementReader';
import { isPlsqlBlock } from './sqlStatement';
import { blockSyntaxError, braceSyntaxError, isRefusedBeforeItsEnd } from '../grammar/syntaxRefusal';

export interface BodyStatement {
  readonly text: string;
  readonly source: string;
  readonly line: number;
  readonly column: number;
  readonly endsWithTheLine?: boolean;
}

export class BlockBody {
  private readonly _reader = new RmanStatementReader(text => isRefusedBeforeItsEnd(text, 'block'));
  private readonly _statements: string[] = [];
  private _line = 0;

  static openedAtFirstLine(): BlockBody {
    const body = new BlockBody();
    body._line = 1;
    return body;
  }

  get statements(): ReadonlyArray<string> { return this._statements; }

  add(typed: string): RmanError | null {
    this._line++;
    for (const statement of this._read(typed)) {
      const error = blockSyntaxError(statement.source, statement.line, statement.column);
      if (error !== null) return error;
      if (statement.text !== '') this._statements.push(statement.text);
    }
    return null;
  }

  close(typed: string, brace: number): RmanError | null {
    this._line++;
    const inside = typed.slice(0, brace);
    const bracePosition = { line: this._line, column: brace + 1 };
    const statements = this._read(inside);
    for (const statement of statements) {
      const unterminated = statement.endsWithTheLine && inside.trim() !== '' && !statement.source.trimEnd().endsWith(';');
      const error = unterminated ? braceSyntaxError(statement.source, statement, bracePosition) : blockSyntaxError(statement.source, statement.line, statement.column);
      if (error !== null) return error;
      if (statement.text !== '') this._statements.push(statement.text);
    }
    const unfinished = this._reader.pendingStatement();
    if (unfinished.pieces.length > 0) {
      const statement = this._placed(unfinished, this._reader.nextLine - 1);
      return braceSyntaxError(statement.source, statement, bracePosition);
    }
    return this._line === 1 && this._statements.length === 0 ? braceSyntaxError('', bracePosition, bracePosition) : null;
  }

  private _placed({ pieces }: ReadStatement, currentLine = pieces[pieces.length - 1].line): BodyStatement {
    const [first] = pieces;
    const source = pieces.map((piece, index) => `${index === 0 ? '' : '\n'.repeat(Math.max(1, piece.line - pieces[index - 1].line))}${piece.text}`).join('');
    return { text: withoutTerminator(pieces.map(piece => piece.text.trim()).join(' ')), source, line: this._line - Math.max(0, currentLine - first.line), column: first.column };
  }

  private _read(typed: string): BodyStatement[] {
    return this._reader.read(typed).map(unit => {
      if (unit.kind === 'line') return { text: withoutTerminator(unit.text), source: unit.text, line: this._line, column: 1, endsWithTheLine: true };
      if (isPlsqlBlock(unit.statement.text)) return { text: unit.statement.text, source: '', line: this._line, column: 1 };
      return this._placed(unit.statement);
    });
  }
}

export function closingBraceAt(line: string): number {
  let quote: string | null = null;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (quote !== null) {
      if (ch === quote) quote = null;
    } else if (ch === "'" || ch === '"') {
      quote = ch;
    } else if (ch === '}') {
      return i;
    }
  }
  return -1;
}

export function withoutBlockOpening(line: string): string {
  const opening = /^\s*(?:RUN(?![\w$#])\s*)?\{?/i.exec(line)?.[0] ?? '';
  return ' '.repeat(opening.length) + line.slice(opening.length);
}

export function oneLineBlockStatements(line: string): ReadonlyArray<string> | null {
  if (!/^\s*RUN\s*\{/i.test(line)) return null;
  const inside = withoutBlockOpening(line);
  const brace = closingBraceAt(inside);
  if (brace < 0) return null;
  const body = new BlockBody();
  return body.close(inside, brace) === null ? body.statements : null;
}

function withoutTerminator(text: string): string {
  const trimmed = text.trim();
  return trimmed.endsWith(';') ? trimmed.slice(0, -1).trim() : trimmed;
}
