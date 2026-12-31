export interface TrafficCount {
  readonly framesIn: number;
  readonly bytesIn: number;
  readonly framesOut: number;
  readonly bytesOut: number;
}

const NOTHING: TrafficCount = { framesIn: 0, bytesIn: 0, framesOut: 0, bytesOut: 0 };

export class AsaTrafficWindow {
  private readonly marks = new Map<string, TrafficCount>();
  startedAt?: number;

  mark(atMs: number, counts: Iterable<readonly [string, TrafficCount]>): void {
    this.startedAt = atMs;
    this.marks.clear();
    for (const [port, { framesIn, bytesIn, framesOut, bytesOut }] of counts) this.marks.set(port, { framesIn, bytesIn, framesOut, bytesOut });
  }

  since(port: string, now: TrafficCount): TrafficCount {
    const mark = this.marks.get(port) ?? NOTHING;
    return { framesIn: now.framesIn - mark.framesIn, bytesIn: now.bytesIn - mark.bytesIn, framesOut: now.framesOut - mark.framesOut, bytesOut: now.bytesOut - mark.bytesOut };
  }

  clear(): void { this.marks.clear(); this.startedAt = undefined; }
}
