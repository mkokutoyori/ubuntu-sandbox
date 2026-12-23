const MS_PER_SECOND = 1000;

export class RealTimeClock {
  private offsetMs: number;

  constructor(private readonly monotonicMs: () => number, wallMs: number) {
    this.offsetMs = wallMs - monotonicMs();
  }

  readMs(): number { return this.monotonicMs() + this.offsetMs; }

  readSeconds(): number { return Math.floor(this.readMs() / MS_PER_SECOND); }

  untilNextUpdateMs(): number {
    const now = this.readMs();
    return (Math.floor(now / MS_PER_SECOND) + 1) * MS_PER_SECOND - now;
  }

  setMs(fieldsMs: number): void { this.offsetMs = fieldsMs - this.monotonicMs(); }
}
