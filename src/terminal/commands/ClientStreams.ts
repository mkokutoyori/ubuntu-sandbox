import type { WrittenChunk } from '@/bash/runtime/OutputLog';
import { Streams } from '@/network/devices/linux/coreutils/CoreutilsKit';

export interface ClientStreamsRun {
  readonly output: string;
  readonly stderr: string;
  readonly interleaved: string;
  readonly chunks: readonly WrittenChunk[];
  readonly exitCode: number;
}

export class ClientStreams extends Streams {
  private readonly chunks: WrittenChunk[] = [];

  override stdout(text: string): void {
    super.stdout(text);
    if (text !== '') this.chunks.push({ fd: 1, text });
  }

  override stderr(text: string): void {
    super.stderr(text);
    if (text !== '') this.chunks.push({ fd: 2, text });
  }

  reply(lines: readonly string[], errorsFrom: number): void {
    const text = (part: readonly string[]): string => part.map((line) => `${line}\n`).join('');
    this.stdout(text(lines.slice(0, errorsFrom)));
    this.stderr(text(lines.slice(errorsFrom)));
  }

  exit(exitCode: number): ClientStreamsRun {
    const { stdout, stderr, interleaved } = this.result();
    return { output: stdout, stderr, interleaved, chunks: this.chunks, exitCode };
  }
}
