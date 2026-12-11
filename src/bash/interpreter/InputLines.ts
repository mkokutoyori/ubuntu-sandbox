import type { Program } from '@/bash/parser/ASTNode';

export class InputLines {
  private consumed: number;

  private constructor(private readonly firstLine: number, private readonly lines: readonly string[]) {
    this.consumed = firstLine - 1;
  }

  static of(program: Program): InputLines | null {
    return program.input === undefined ? null : new InputLines(program.input.firstLine, program.input.lines);
  }

  readThrough(line: number): string {
    const last = Math.min(line, this.firstLine + this.lines.length - 1);
    if (last <= this.consumed) return '';
    const read = this.lines.slice(this.consumed + 1 - this.firstLine, last + 1 - this.firstLine);
    this.consumed = last;
    return read.map((text) => `${text}\n`).join('');
  }
}
