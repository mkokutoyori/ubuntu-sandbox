import type { GawkRegex } from './GawkRegex';
import type { OutputKind } from './GawkAst';

export interface GawkRecord {
  readonly text: string;
  readonly terminator: string;
}

export type RecordSeparator =
  | { readonly kind: 'character'; readonly character: string }
  | { readonly kind: 'paragraph' }
  | { readonly kind: 'regex'; readonly regex: GawkRegex };

export class RecordReader {
  private at = 0;

  constructor(private readonly text: string) {}

  get isAtEnd(): boolean {
    return this.at >= this.text.length;
  }

  private cut(end: number, next: number): GawkRecord {
    const record = { text: this.text.slice(this.at, end), terminator: this.text.slice(end, next) };
    this.at = next;
    return record;
  }

  next(separator: RecordSeparator): GawkRecord | null {
    if (separator.kind === 'paragraph') while (this.text[this.at] === '\n') this.at++;
    if (this.isAtEnd) return null;
    const { length } = this.text;
    if (separator.kind === 'character') {
      const found = this.text.indexOf(separator.character, this.at);
      return found < 0 ? this.cut(length, length) : this.cut(found, found + separator.character.length);
    }
    if (separator.kind === 'paragraph') {
      const found = this.text.indexOf('\n\n', this.at);
      if (found < 0) return this.cut(this.text.endsWith('\n') ? length - 1 : length, length);
      let next = found;
      while (this.text[next] === '\n') next++;
      return this.cut(found, next);
    }
    const found = separator.regex.search(this.text, this.at, this.at > 0);
    return found === null || found.end === found.index ? this.cut(length, length) : this.cut(found.index, found.end);
  }
}

export interface CommandResult {
  readonly stdout: string;
  readonly stderr: string;
  readonly status: number;
}

export interface GawkHost {
  readonly name: string;
  readonly environment: Readonly<Record<string, string>>;
  readonly process: { readonly pid: number; readonly ppid: number; readonly uid: number; readonly euid: number; readonly gid: number; readonly egid: number; readonly pgrp: number; readonly groups: readonly number[] };
  readonly standardInput: string;
  readonly thousands: string;
  read(path: string): { readonly text: string } | { readonly problem: string };
  write(path: string, content: string, append: boolean): string | null;
  replace(path: string, content: string, backup: string | null): string | null;
  run(command: string, input: string | null): CommandResult;
  nowMs(): number;
  formatTime(format: string, epochSeconds: number, utc: boolean): string;
  localEpoch(year: number, month: number, day: number, hour: number, minute: number, second: number, daylight: number, utc: boolean): number;
}

export const ERROR_NUMBERS: Readonly<Record<string, number>> = {
  'No such file or directory': 2, 'Permission denied': 13, 'Is a directory': 21, 'Not a directory': 20, 'File exists': 17, 'No space left on device': 28, 'Read-only file system': 30,
  'Bad file descriptor': 9, 'Operation not permitted': 1,
};

const STANDARD_OUTPUTS: Readonly<Record<string, 'stdout' | 'stderr'>> = { '-': 'stdout', '/dev/stdout': 'stdout', '/dev/fd/1': 'stdout', '/dev/stderr': 'stderr', '/dev/fd/2': 'stderr' };

const LARGEST_OUTPUT = 32 * 1024 * 1024;

export class BrokenPipe extends Error {}

export class OutputSink {
  stdout = '';
  stderr = '';
  transcript = '';
  redirected: string[] | null = null;

  write(channel: 'stdout' | 'stderr', text: string): void {
    if (channel === 'stdout' && this.redirected !== null) this.redirected.push(text);
    else {
      this[channel] += text;
      this.transcript += text;
    }
    if (this[channel].length > LARGEST_OUTPUT) throw new BrokenPipe();
  }
}

interface Stream {
  readonly kind: OutputKind | 'input' | 'command';
  readonly name: string;
  readonly channel: 'stdout' | 'stderr' | null;
  buffer: string[];
  sent: string;
  reader: RecordReader | null;
  delivered: number;
  status: number;
  hasEnded: boolean;
  writes: boolean;
  reads: boolean;
}

export class RedirectionProblem extends Error {
  constructor(readonly reason: string) {
    super(reason);
  }
}

const matches = (stream: Stream, kind: Stream['kind']): boolean => stream.kind === kind || ((stream.kind === 'file' || stream.kind === 'append') && (kind === 'file' || kind === 'append'));

export class GawkStreams {
  private readonly open: Stream[] = [];

  constructor(private readonly host: GawkHost, private readonly sink: OutputSink) {}

  private find(name: string, kind: Stream['kind']): Stream | undefined {
    return this.open.find((stream) => stream.name === name && matches(stream, kind));
  }

  private add(name: string, kind: Stream['kind'], fields: Partial<Stream>): Stream {
    const stream: Stream = {
      kind, name, channel: null, buffer: [], sent: '', reader: null, delivered: 0, status: 0, hasEnded: false, writes: ['file', 'append', 'pipe', 'coprocess'].includes(kind),
      reads: ['input', 'command', 'coprocess'].includes(kind), ...fields,
    };
    this.open.unshift(stream);
    return stream;
  }

  private outputOf(name: string, kind: OutputKind): Stream {
    const known = this.find(name, kind);
    if (known !== undefined) return known;
    if (kind === 'pipe') this.flush();
    if (kind !== 'file' && kind !== 'append') return this.add(name, kind, {});
    const channel = STANDARD_OUTPUTS[name] ?? null;
    if (channel === null) {
      const problem = this.host.write(name, '', kind === 'append');
      if (problem !== null) throw new RedirectionProblem(problem);
    }
    return this.add(name, kind, { channel });
  }

  print(name: string, kind: OutputKind, text: string): 'written' | 'closed' {
    const stream = this.outputOf(name, kind);
    if (!stream.writes) return 'closed';
    if (stream.channel !== null) this.sink.write(stream.channel, text);
    else stream.buffer.push(text);
    return 'written';
  }

  private flushStream(stream: Stream): void {
    if ((stream.kind !== 'file' && stream.kind !== 'append') || stream.buffer.length === 0) return;
    this.host.write(stream.name, stream.buffer.join(''), true);
    stream.buffer = [];
  }

  flush(name?: string): 'flushed' | 'input' | 'closed' | 'unknown' {
    if (name === undefined) {
      this.open.forEach((stream) => this.flushStream(stream));
      return 'flushed';
    }
    const stream = this.open.find((candidate) => candidate.name === name);
    if (stream === undefined) return 'unknown';
    if (!stream.writes) return stream.kind === 'coprocess' ? 'closed' : 'input';
    this.flushStream(stream);
    return 'flushed';
  }

  runCommand(command: string, input: string | null): number {
    this.flush();
    const { stdout, stderr, status } = this.host.run(command, input);
    this.sink.write('stdout', stdout);
    this.sink.write('stderr', stderr);
    return status;
  }

  private converse(stream: Stream): void {
    const { buffer } = stream;
    if (stream.reader !== null && buffer.length === 0) return;
    stream.buffer = [];
    stream.sent += buffer.join('');
    this.flush();
    const { stdout, stderr, status } = this.host.run(stream.name, stream.sent);
    this.sink.write('stderr', stderr);
    stream.status = status;
    stream.reader = new RecordReader(stdout.slice(stream.delivered));
  }

  read(name: string, kind: 'file' | 'command' | 'coprocess', separator: RecordSeparator): GawkRecord | null | 'closed' {
    const wanted = kind === 'file' ? 'input' : kind;
    let stream = this.find(name, wanted);
    if (stream === undefined) {
      if (kind === 'command') {
        this.flush();
        const { stdout, stderr, status } = this.host.run(name, null);
        this.sink.write('stderr', stderr);
        stream = this.add(name, wanted, { reader: new RecordReader(stdout), status });
      } else if (kind === 'file') stream = this.add(name, wanted, { reader: new RecordReader(this.contentOf(name)) });
      else stream = this.add(name, wanted, {});
    }
    if (!stream.reads) return 'closed';
    if (kind === 'coprocess') this.converse(stream);
    if (stream.hasEnded || stream.reader === null) return null;
    const record = stream.reader.next(separator);
    if (record === null) stream.hasEnded = kind !== 'coprocess';
    else stream.delivered += record.text.length + record.terminator.length;
    return record;
  }

  private contentOf(name: string): string {
    if (name === '-' || name === '/dev/stdin' || name === '/dev/fd/0') return this.host.standardInput;
    this.flush();
    const found = this.host.read(name);
    if ('problem' in found) throw new RedirectionProblem(found.problem);
    return found.text;
  }

  close(name: string, end: 'all' | 'to' | 'from' = 'all'): number | null {
    const stream = this.open.find((candidate) => candidate.name === name);
    if (stream === undefined) return null;
    if (stream.kind === 'coprocess' && end === 'to') {
      stream.writes = false;
      this.converse(stream);
      return 0;
    }
    if (stream.kind === 'coprocess') {
      if (stream.reader === null || stream.buffer.length > 0) this.converse(stream);
    } else if (stream.kind === 'pipe') stream.status = this.runCommand(stream.name, stream.buffer.join(''));
    else this.flushStream(stream);
    this.open.splice(this.open.indexOf(stream), 1);
    return stream.status;
  }

  closeEverything(): void {
    while (this.open.length > 0) this.close(this.open[0].name);
  }
}
