import type { SourcePosition } from '@/powershell/lexer/PSToken';

export function renderParseFailure(reason: string, position: SourcePosition, length: number, source: string): string {
  const lineText = (source.split('\n')[position.line - 1] ?? '').replace(/\r$/, '');
  const marker = `${' '.repeat(Math.max(0, position.column - 1))}${'~'.repeat(Math.max(1, length))}`;
  const number = String(position.line);
  const gutter = ' '.repeat(Math.max(0, 4 - number.length));
  return [
    'ParserError:',
    'Line |',
    `${gutter}${number} | ${lineText}`,
    `     | ${marker}`,
    `     | ${reason}`,
  ].join('\n');
}

export class PSParserError extends Error {
  constructor(
    readonly reason: string,
    public readonly position?: SourcePosition,
    readonly length: number = 1,
    readonly errorId: string = 'ParseException',
  ) {
    const loc = position ? ` at line ${position.line}, col ${position.column}` : '';
    super(`PSParserError${loc}: ${reason}`);
    this.name = 'PSParserError';
  }

  render(source: string): string {
    const position = this.position;
    if (position === undefined) return this.reason;
    const lineText = source.split('\n')[position.line - 1]?.replace(/\r$/, '') ?? '';
    const marker = `${' '.repeat(Math.max(0, position.column - 1))}${'~'.repeat(Math.max(1, this.length))}`;
    return [
      `At line:${position.line} char:${position.column}`,
      `+ ${lineText}`,
      `+ ${marker}`,
      this.reason,
      '    + CategoryInfo          : ParserError: (:) [], ParentContainsErrorRecordException',
      `    + FullyQualifiedErrorId : ${this.errorId}`,
    ].join('\n');
  }

  renderConcise(source: string): string {
    if (this.position === undefined) return `ParserError: ${this.reason}`;
    return renderParseFailure(this.reason, this.position, this.length, source);
  }
}
