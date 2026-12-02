export interface SdwanRateSource {
  bytesOut(iface: string): number;
  nowMs(): number;
}

interface Reading {
  readonly at: number;
  readonly bytes: number;
}

const WINDOW_MS = 10_000;
const MINIMUM_SPAN_MS = 1_000;

export class SdwanRateMeter {
  private readonly readings = new Map<string, Reading[]>();

  constructor(private readonly source: SdwanRateSource) {}

  baseline(iface: string): void {
    this.readings.set(iface, [{ at: this.source.nowMs(), bytes: this.source.bytesOut(iface) }]);
  }

  kbps(iface: string): number {
    const now = this.source.nowMs();
    const bytes = this.source.bytesOut(iface);
    const held = (this.readings.get(iface) ?? []).filter((reading) => now - reading.at <= WINDOW_MS);
    if (held.length === 0) held.push({ at: now, bytes });
    this.readings.set(iface, [...held, { at: now, bytes }]);
    const oldest = held[0];
    const span = Math.max(now - oldest.at, MINIMUM_SPAN_MS);
    return ((bytes - oldest.bytes) * 8) / span;
  }
}
