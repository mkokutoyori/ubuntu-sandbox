import type { RmanError } from './RmanError';
import { RmanStatementReader } from './statementReader';
import { databaseStatementText, describeSyntaxError, isDatabaseStatement } from './sqlStatement';
import { emptyBlockError, unterminatedStatementError } from './storedScriptSyntax';

export interface BodyStatement {
  readonly text: string;
  readonly source: string;
  readonly line: number;
  readonly column: number;
}

export type BodyCheck = (source: string, line: number, column: number) => RmanError | null;

export class BlockBody {
  private readonly _reader = new RmanStatementReader();
  private readonly _statements: string[] = [];
  private _line = 0;

  constructor(private readonly _check: BodyCheck) {}

  static openedAtFirstLine(check: BodyCheck): BlockBody {
    const body = new BlockBody(check);
    body._line = 1;
    return body;
  }

  get statements(): ReadonlyArray<string> { return this._statements; }

  get unfinished(): string { return this._reader.pendingText(); }

  add(typed: string): RmanError | null {
    this._line++;
    for (const statement of this._read(typed)) {
      const error = isDatabaseStatement(statement.source) ? describeSyntaxError(statement.source) : this._check(statement.source, statement.line, statement.column);
      if (error !== null) return error;
      if (statement.text !== '') this._statements.push(statement.text);
    }
    return null;
  }

  close(typed: string, brace: number): RmanError | null {
    const error = this.add(typed.slice(0, brace));
    if (error !== null) return error;
    if (this.unfinished !== '') return unterminatedStatementError(this.unfinished, this._line, brace + 1);
    return this._line === 1 && this._statements.length === 0 ? emptyBlockError(brace + 1) : null;
  }

  private _read(typed: string): BodyStatement[] {
    return this._reader.read(typed).map(unit => {
      if (unit.kind === 'line') return { text: withoutTerminator(unit.text), source: unit.text, line: this._line, column: 1 };
      const { pieces } = unit.statement;
      const [first] = pieces;
      const last = pieces[pieces.length - 1];
      if (isDatabaseStatement(unit.statement.text)) {
        return { text: databaseStatementText(unit.statement.text), source: unit.statement.text, line: this._line - Math.max(0, last.line - first.line), column: first.column };
      }
      const source = pieces.map((piece, index) => `${index === 0 ? '' : '\n'.repeat(Math.max(1, piece.line - pieces[index - 1].line))}${piece.text}`).join('');
      return { text: withoutTerminator(pieces.map(piece => piece.text.trim()).join(' ')), source, line: this._line - Math.max(0, last.line - first.line), column: first.column };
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

function withoutTerminator(text: string): string {
  const trimmed = text.trim();
  return trimmed.endsWith(';') ? trimmed.slice(0, -1).trim() : trimmed;
}
