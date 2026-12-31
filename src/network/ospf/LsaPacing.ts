export interface OspfThrottle {
  readonly initial: number;
  readonly hold: number;
  readonly max: number;
}

export interface OspfPacing {
  readonly floodMs?: number;
  readonly retransmissionMs?: number;
  readonly lsaGroupSec?: number;
}

const QUIET_FACTOR = 2;

export function correctedThrottle({ initial, hold, max }: OspfThrottle): OspfThrottle {
  return { initial, hold: Math.max(hold, initial), max: Math.max(max, hold, initial) };
}

export class LsaOriginationThrottle {
  private readonly holds = new Map<string, number>();

  constructor(private readonly timers: OspfThrottle) {}

  delayBefore(key: string, lastAt: number | undefined, now: number): number {
    if (this.isQuiet(lastAt, now)) return this.timers.initial;
    return Math.max(0, lastAt! + (this.holds.get(key) ?? this.timers.hold) - now);
  }

  originated(key: string, lastAt: number | undefined, now: number): void {
    const held = this.isQuiet(lastAt, now) ? undefined : this.holds.get(key);
    this.holds.set(key, held === undefined ? this.timers.hold : Math.min(held * 2, this.timers.max));
  }

  private isQuiet(lastAt: number | undefined, now: number): boolean {
    return lastAt === undefined || now - lastAt >= QUIET_FACTOR * this.timers.max;
  }
}

export class PacketPacer {
  private readonly freeAt = new Map<string, number>();

  constructor(private readonly now: () => number, private readonly after: (milliseconds: number, emit: () => void) => void) {}

  send(queue: string, gapMs: number | undefined, emit: () => void): void {
    if (gapMs === undefined) { emit(); return; }
    const now = this.now();
    const at = Math.max(this.freeAt.get(queue) ?? now, now);
    this.freeAt.set(queue, at + gapMs);
    if (at === now) emit();
    else this.after(at - now, emit);
  }
}
