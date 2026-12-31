import { binaryStringToBytes, bytesToBinaryString } from '@/crypto/encoding';
import { segmentPayloadSize } from '../../../tcp/TcpStack';
import { seqLt, type TcpSegment } from '../../../tcp/types';
import type { InspectionCounters } from './FlowTreatment';
import type { FirewallSession } from './SessionTable';
import type { FlowDirection } from './TcpStateMachine';

export type StreamRuling =
  | { readonly kind: 'pass'; readonly payload: string }
  | { readonly kind: 'withhold' }
  | { readonly kind: 'close'; readonly resets: boolean };

export interface StreamInspector { inspect(direction: FlowDirection, payload: string): StreamRuling }

export interface StreamInspection {
  readonly counters: InspectionCounters;
  open(session: FirewallSession): StreamInspector;
}

export type SegmentRuling =
  | { readonly kind: 'pass'; readonly payload: unknown; readonly rewritten: boolean }
  | { readonly kind: 'withhold' }
  | { readonly kind: 'close'; readonly resets: boolean };

interface Way { expected?: number; readonly rewritten: Map<number, { readonly size: number; readonly payload: unknown }> }

const WITHHELD: SegmentRuling = Object.freeze({ kind: 'withhold' });

const advance = (sequence: number, size: number): number => (sequence + size) >>> 0;
const opposite = (direction: FlowDirection): FlowDirection => (direction === 'c2s' ? 's2c' : 'c2s');

export class InspectedStream {
  private readonly ways: Record<FlowDirection, Way> = { c2s: { rewritten: new Map() }, s2c: { rewritten: new Map() } };
  private readonly inspectors: readonly { readonly counters: InspectionCounters; readonly inspector: StreamInspector }[];

  constructor(inspections: readonly StreamInspection[], session: FirewallSession) {
    this.inspectors = inspections.map((each) => ({ counters: each.counters, inspector: each.open(session) }));
  }

  examine(direction: FlowDirection, segment: TcpSegment, acknowledged: number): SegmentRuling {
    const way = this.ways[direction];
    if (segment.flags.ack) this.forgetAcknowledged(direction, acknowledged);
    const size = segmentPayloadSize(segment);
    if (segment.flags.syn) way.expected = advance(segment.sequence, 1);
    if (size === 0 || segment.flags.syn) return { kind: 'pass', payload: segment.payload, rewritten: false };
    way.expected ??= segment.sequence;
    if (seqLt(segment.sequence, way.expected)) return this.repeated(way, segment, size);
    if (segment.sequence !== way.expected) return WITHHELD;
    const ruling = this.submit(direction, segment.payload);
    if (ruling.kind !== 'pass') return ruling;
    way.expected = advance(segment.sequence, size);
    if (ruling.rewritten) way.rewritten.set(segment.sequence, { size, payload: ruling.payload });
    return ruling;
  }

  private submit(direction: FlowDirection, payload: unknown): SegmentRuling {
    if (typeof payload !== 'string' && !(payload instanceof Uint8Array)) return { kind: 'pass', payload, rewritten: false };
    const arrived = typeof payload === 'string' ? payload : bytesToBinaryString(payload);
    let text = arrived;
    for (const { counters, inspector } of this.inspectors) {
      const ruling = inspector.inspect(direction, text);
      if (ruling.kind === 'pass') { text = ruling.payload; continue; }
      counters.drops++;
      if (ruling.kind === 'close' && ruling.resets) counters.resetDrops++;
      return ruling;
    }
    if (text === arrived) return { kind: 'pass', payload, rewritten: false };
    return { kind: 'pass', payload: typeof payload === 'string' ? text : binaryStringToBytes(text), rewritten: true };
  }

  private repeated(way: Way, segment: TcpSegment, size: number): SegmentRuling {
    const known = way.rewritten.get(segment.sequence);
    if (known?.size === size) return { kind: 'pass', payload: known.payload, rewritten: true };
    const end = advance(segment.sequence, size);
    if (seqLt(way.expected!, end)) return WITHHELD;
    const touched = [...way.rewritten].some(([start, each]) => seqLt(start, end) && seqLt(segment.sequence, advance(start, each.size)));
    return touched ? WITHHELD : { kind: 'pass', payload: segment.payload, rewritten: false };
  }

  private forgetAcknowledged(direction: FlowDirection, acknowledged: number): void {
    const { rewritten } = this.ways[opposite(direction)];
    for (const [start, { size }] of rewritten) if (!seqLt(acknowledged, advance(start, size))) rewritten.delete(start);
  }
}
