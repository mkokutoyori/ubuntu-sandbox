import { OrderedMultimap } from '../semantics/types';

export type Http1StreamFault = 'message' | 'chunk';

export type Http1StreamEvent =
  | { readonly kind: 'start'; readonly line: string }
  | { readonly kind: 'field'; readonly name: string; readonly value: string; readonly line: string; readonly from: number }
  | { readonly kind: 'head' }
  | { readonly kind: 'body'; readonly data: string }
  | { readonly kind: 'end' }
  | { readonly kind: 'fault'; readonly fault: Http1StreamFault };

type Phase = 'start' | 'fields' | 'counted' | 'chunk-size' | 'chunk-data' | 'chunk-end' | 'trailers' | 'endless' | 'released';

const REQUEST_LINE = /^[!#$%&'*+.^_`|~0-9A-Za-z-]+ \S+ HTTP\/\d\.\d$/;
const STATUS_LINE = /^HTTP\/\d\.\d \d{3}(?: .*)?$/;
const REQUEST_OPENING = /^\r?$|^[!#$%&'*+.^_`|~0-9A-Za-z-]+(?: .*)?$/;
const STATUS_OPENING = 'HTTP/';
const CHUNK_SIZE = /^([0-9a-fA-F]{1,8})[ \t]*(?:;.*)?$/;

export class Http1StreamReader {
  private phase: Phase = 'start';
  private line = '';
  private remaining = 0;
  private headers = new OrderedMultimap<string>();

  constructor(private readonly kind: 'request' | 'response', private readonly carriesNoBody: () => boolean = () => false) {}

  get unfinished(): string { return this.phase === 'fields' ? this.line : ''; }

  release(): void { this.phase = 'released'; }

  *read(text: string): Generator<Http1StreamEvent> {
    let at = 0;
    while (at < text.length && this.phase !== 'released') {
      if (this.phase === 'endless') { yield { kind: 'body', data: text.slice(at) }; return; }
      if (this.phase === 'counted' || this.phase === 'chunk-data') {
        const data = text.slice(at, at + this.remaining);
        at += data.length;
        this.remaining -= data.length;
        yield { kind: 'body', data };
        if (this.remaining > 0) return;
        if (this.phase === 'counted') yield* this.finish(); else this.phase = 'chunk-end';
        continue;
      }
      const newline = text.indexOf('\n', at);
      const from = at - this.line.length;
      const end = newline < 0 ? text.length : newline + 1;
      this.line += text.slice(at, end);
      at = end;
      if (newline < 0) {
        if (this.phase === 'start' && !this.opens(this.line)) yield* this.fail('message');
        return;
      }
      const line = this.line.replace(/\r?\n$/, '');
      this.line = '';
      yield* this.take(line, from);
    }
  }

  private opens(text: string): boolean {
    return this.kind === 'request' ? REQUEST_OPENING.test(text) : STATUS_OPENING.startsWith(text.slice(0, STATUS_OPENING.length));
  }

  private *take(line: string, from: number): Generator<Http1StreamEvent> {
    switch (this.phase) {
      case 'start': yield* this.start(line); return;
      case 'fields': yield* this.field(line, from); return;
      case 'chunk-size': yield* this.chunk(line); return;
      case 'chunk-end': if (line === '') this.phase = 'chunk-size'; else yield* this.fail('chunk'); return;
      default: if (line === '') yield* this.finish(); else if (line.indexOf(':') <= 0) yield* this.fail('chunk');
    }
  }

  private *start(line: string): Generator<Http1StreamEvent> {
    if (line === '') return;
    if (!(this.kind === 'request' ? REQUEST_LINE : STATUS_LINE).test(line)) { yield* this.fail('message'); return; }
    this.headers = new OrderedMultimap();
    this.phase = 'fields';
    yield { kind: 'start', line };
  }

  private *field(line: string, from: number): Generator<Http1StreamEvent> {
    if (line === '') { yield* this.head(); return; }
    const colon = line.indexOf(':');
    if (colon <= 0 || /[ \t]/.test(line[0])) { yield* this.fail('message'); return; }
    const name = line.slice(0, colon).trim();
    const value = line.slice(colon + 1).trim();
    this.headers.append(name, value);
    yield { kind: 'field', name, value, line, from };
  }

  private *head(): Generator<Http1StreamEvent> {
    const framing = this.framing();
    if (framing === undefined) { yield* this.fail('message'); return; }
    yield { kind: 'head' };
    if (this.phase === 'released') return;
    if (framing.phase === 'counted' && framing.length === 0) { yield* this.finish(); return; }
    this.phase = framing.phase;
    this.remaining = framing.length;
  }

  private framing(): { readonly phase: Phase; readonly length: number } | undefined {
    const codings = this.headers.getAll('Transfer-Encoding');
    const lengths = [...new Set(this.headers.getAll('Content-Length'))];
    if (codings.length > 0 && lengths.length > 0) return undefined;
    if (lengths.length > 1 || lengths.some((each) => !/^\d{1,15}$/.test(each))) return undefined;
    if (this.carriesNoBody()) return { phase: 'counted', length: 0 };
    if (codings.length > 0) {
      if (/(?:^|,)\s*chunked$/i.test(codings.join(','))) return { phase: 'chunk-size', length: 0 };
      return this.kind === 'request' ? undefined : { phase: 'endless', length: 0 };
    }
    if (lengths.length === 1) return { phase: 'counted', length: Number(lengths[0]) };
    return this.kind === 'request' ? { phase: 'counted', length: 0 } : { phase: 'endless', length: 0 };
  }

  private *chunk(line: string): Generator<Http1StreamEvent> {
    const size = CHUNK_SIZE.exec(line);
    if (size === null) { yield* this.fail('chunk'); return; }
    this.remaining = parseInt(size[1], 16);
    this.phase = this.remaining === 0 ? 'trailers' : 'chunk-data';
  }

  private *finish(): Generator<Http1StreamEvent> {
    this.phase = 'start';
    yield { kind: 'end' };
  }

  private *fail(fault: Http1StreamFault): Generator<Http1StreamEvent> {
    this.release();
    yield { kind: 'fault', fault };
  }
}
