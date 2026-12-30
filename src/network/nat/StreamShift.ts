import { seqLt, type TcpSegment } from '../tcp/types';

export type StreamSide = 'c2s' | 's2c';

interface Shift { readonly start: number; readonly end: number; readonly delta: number }

const wrap = (value: number): number => value >>> 0;

export class StreamShift {
  private readonly shifts: Record<StreamSide, Shift[]> = { c2s: [], s2c: [] };

  resized(direction: StreamSide, sequence: number, before: number, after: number): void {
    const known = this.shifts[direction];
    if (before === after || known.some((shift) => shift.start === sequence)) return;
    known.push({ start: sequence, end: wrap(sequence + before), delta: after - before });
  }

  carry(segment: TcpSegment, direction: StreamSide): TcpSegment {
    const sequence = wrap(segment.sequence + this.before(direction, segment.sequence));
    const acknowledgement = segment.flags.ack ? this.original(direction === 'c2s' ? 's2c' : 'c2s', segment.acknowledgement) : segment.acknowledgement;
    return sequence === segment.sequence && acknowledgement === segment.acknowledgement ? segment : { ...segment, sequence, acknowledgement };
  }

  private before(direction: StreamSide, sequence: number): number {
    return this.shifts[direction].reduce((total, shift) => (seqLt(sequence, shift.end) ? total : total + shift.delta), 0);
  }

  private original(direction: StreamSide, acknowledgement: number): number {
    let total = 0;
    for (const shift of this.shifts[direction]) {
      if (seqLt(acknowledgement, wrap(shift.end + total + shift.delta))) break;
      total += shift.delta;
    }
    return wrap(acknowledgement - total);
  }
}
