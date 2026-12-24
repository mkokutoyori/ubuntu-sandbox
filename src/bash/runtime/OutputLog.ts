export type Newline = 'always' | 'terminal' | 'never';

export interface Chunk {
  readonly fd: 1 | 2;
  readonly text: string;
  readonly newline: Newline;
  readonly ambiguous: boolean;
  readonly held: boolean;
  readonly at?: number;
}

export interface WrittenChunk {
  readonly fd: 1 | 2;
  readonly text: string;
}

export function withTrailingNewline(text: string): string {
  return text.length === 0 || text.endsWith('\n') ? text : `${text}\n`;
}

export function shownOnTerminal(result: { readonly output: string; readonly stderr?: string; readonly interleaved?: string }): string {
  if (result.interleaved !== undefined) return result.interleaved;
  const stderr = result.stderr ?? '';
  const separator = result.output !== '' && stderr !== '' && !result.output.endsWith('\n') ? '\n' : '';
  return `${result.output}${separator}${stderr}`;
}

export function chunkText(chunk: Chunk): string {
  return chunk.newline === 'never' ? chunk.text : withTrailingNewline(chunk.text);
}

const ANY_STREAM: ReadonlySet<1 | 2> = new Set([1, 2]);

export class OutputLog {
  private readonly chunks: Chunk[] = [];

  constructor(private readonly clock?: () => number) {}

  write(fd: 1 | 2, text: string, newline: Newline = 'never', ambiguous = false, held = false, at = this.clock?.()): void {
    if (text !== '') this.chunks.push({ fd, text, newline, ambiguous, held, at });
  }

  takeFrom(index: number, streams: ReadonlySet<1 | 2>, evenHeld = false): OutputLog {
    const taken = new OutputLog();
    const kept = this.chunks.splice(index).filter((chunk) => {
      const goes = streams.has(chunk.fd) && (evenHeld || !chunk.held);
      if (goes) taken.chunks.push(chunk);
      return !goes;
    });
    this.chunks.push(...kept);
    return taken;
  }

  entries(): readonly Chunk[] {
    return this.chunks;
  }

  takeAll(): OutputLog {
    return this.takeFrom(0, ANY_STREAM, true);
  }

  written(): WrittenChunk[] {
    return this.chunks.map((chunk) => ({ fd: chunk.fd, text: chunk.newline === 'never' ? chunk.text : withTrailingNewline(chunk.text) }));
  }

  stream(fd: 1 | 2): string {
    return this.chunks.filter((chunk) => chunk.fd === fd).map(chunkText).join('');
  }

  terminal(): string {
    return this.chunks.map(chunkText).join('');
  }
}
