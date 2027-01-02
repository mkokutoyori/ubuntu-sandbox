import { checksumAfterChange } from '../layers/transport/L4Checksum';
import { seqLt, type TcpOption, type TcpSegment } from '../tcp/types';

export type StreamSide = 'c2s' | 's2c';

interface Shift { readonly start: number; readonly end: number; readonly delta: number }

export interface StreamNumbering {
  readonly offsets: Readonly<Partial<Record<StreamSide, number>>>;
  readonly shifts: Readonly<Record<StreamSide, readonly Shift[]>>;
}

const wrap = (value: number): number => value >>> 0;
const opposite = (side: StreamSide): StreamSide => (side === 'c2s' ? 's2c' : 'c2s');
const wordsOf = (...values: readonly number[]): number[] => values.flatMap((value) => [value >>> 16, value & 0xffff]);

export class StreamShift {
  private readonly offsets: Partial<Record<StreamSide, number>>;
  private readonly shifts: Record<StreamSide, Shift[]>;

  constructor({ offsets, shifts }: StreamNumbering = { offsets: {}, shifts: { c2s: [], s2c: [] } }) {
    this.offsets = { ...offsets };
    this.shifts = { c2s: [...shifts.c2s], s2c: [...shifts.s2c] };
  }

  numbering(): StreamNumbering {
    return { offsets: { ...this.offsets }, shifts: { c2s: [...this.shifts.c2s], s2c: [...this.shifts.s2c] } };
  }

  renumbered(direction: StreamSide, sequence: number, chosen: () => number): void {
    this.offsets[direction] ??= wrap(chosen() - sequence);
  }

  resized(direction: StreamSide, sequence: number, before: number, after: number): void {
    const known = this.shifts[direction];
    if (before === after || known.some((shift) => shift.start === sequence)) return;
    known.push({ start: sequence, end: wrap(sequence + before), delta: after - before });
  }

  carry(segment: TcpSegment, direction: StreamSide): TcpSegment {
    const answered = opposite(direction);
    return this.rewritten(segment, this.shifted(direction, segment.sequence),
      segment.flags.ack ? this.original(answered, segment.acknowledgement) : segment.acknowledgement,
      (edge) => this.original(answered, edge));
  }

  restored(segment: TcpSegment, direction: StreamSide): TcpSegment {
    const answered = opposite(direction);
    return this.rewritten(segment, this.original(direction, segment.sequence),
      segment.flags.ack ? this.shifted(answered, segment.acknowledgement) : segment.acknowledgement,
      (edge) => this.shifted(answered, edge));
  }

  private rewritten(segment: TcpSegment, sequence: number, acknowledgement: number, edge: (value: number) => number): TcpSegment {
    if (sequence === segment.sequence && acknowledgement === segment.acknowledgement) return segment;
    const option = (each: TcpOption): TcpOption => (each.kind === 'sack' ? { kind: 'sack', blocks: each.blocks.map(({ start, end }) => ({ start: edge(start), end: edge(end) })) } : each);
    return {
      ...segment, sequence, acknowledgement,
      checksum: checksumAfterChange(segment.checksum, wordsOf(segment.sequence, segment.acknowledgement), wordsOf(sequence, acknowledgement)),
      options: segment.options.some(({ kind }) => kind === 'sack') ? segment.options.map(option) : segment.options,
    };
  }

  shifted(direction: StreamSide, sequence: number): number {
    return wrap(this.shifts[direction].reduce((total, shift) => (seqLt(sequence, shift.end) ? total : total + shift.delta), sequence + (this.offsets[direction] ?? 0)));
  }

  original(direction: StreamSide, acknowledgement: number): number {
    const numbered = wrap(acknowledgement - (this.offsets[direction] ?? 0));
    let total = 0;
    for (const shift of this.shifts[direction]) {
      if (seqLt(numbered, wrap(shift.end + total + shift.delta))) break;
      total += shift.delta;
    }
    return wrap(numbered - total);
  }
}
