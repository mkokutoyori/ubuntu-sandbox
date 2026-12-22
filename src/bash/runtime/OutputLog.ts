export type Newline = 'always' | 'terminal' | 'never';

export interface Chunk {
  readonly fd: 1 | 2;
  readonly text: string;
  readonly newline: Newline;
  readonly ambiguous: boolean;
  readonly held: boolean;
}

export function withTrailingNewline(text: string): string {
  return text.length === 0 || text.endsWith('\n') ? text : `${text}\n`;
}

export function chunkText(chunk: Chunk): string {
  return chunk.newline === 'never' ? chunk.text : withTrailingNewline(chunk.text);
}

export class OutputLog {
  private readonly chunks: Chunk[] = [];

  write(fd: 1 | 2, text: string, newline: Newline = 'never', ambiguous = false, held = false): void {
    if (text !== '') this.chunks.push({ fd, text, newline, ambiguous, held });
  }

  takeFrom(index: number, streams: ReadonlySet<1 | 2>): OutputLog {
    const taken = new OutputLog();
    const kept = this.chunks.splice(index).filter((chunk) => {
      const goes = streams.has(chunk.fd) && !chunk.held;
      if (goes) taken.chunks.push(chunk);
      return !goes;
    });
    this.chunks.push(...kept);
    return taken;
  }

  entries(): readonly Chunk[] {
    return this.chunks;
  }

  stream(fd: 1 | 2): string {
    return this.chunks.filter((chunk) => chunk.fd === fd).map(chunkText).join('');
  }

  terminal(): string {
    return this.chunks.map(chunkText).join('');
  }
}
