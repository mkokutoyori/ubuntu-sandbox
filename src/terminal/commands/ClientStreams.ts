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
  reply(lines: readonly string[], errorsFrom: number): void {
    const text = (part: readonly string[]): string => part.map((line) => `${line}\n`).join('');
    this.stdout(text(lines.slice(0, errorsFrom)));
    this.stderr(text(lines.slice(errorsFrom)));
  }

  exit(exitCode: number): ClientStreamsRun {
    const { stdout, stderr, interleaved, chunks } = this.result();
    return { output: stdout, stderr, interleaved, chunks, exitCode };
  }
}
