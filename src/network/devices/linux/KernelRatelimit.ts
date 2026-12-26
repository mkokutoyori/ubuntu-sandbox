export class KernelRatelimit {
  private begin: number | null = null;
  private printed = 0;
  private missed = 0;

  constructor(
    private intervalMs: number,
    private burst: number,
    private readonly now: () => number,
  ) {}

  configure(intervalMs: number, burst: number): void {
    this.intervalMs = intervalMs;
    this.burst = burst;
  }

  admit(reportSuppressed: (missed: number) => void): boolean {
    if (this.intervalMs === 0) return true;
    const now = this.now();
    if (this.begin === null) this.begin = now;
    if (now > this.begin + this.intervalMs) {
      if (this.missed > 0) {
        reportSuppressed(this.missed);
        this.missed = 0;
      }
      this.begin = now;
      this.printed = 0;
    }
    if (this.burst > 0 && this.burst > this.printed) {
      this.printed++;
      return true;
    }
    this.missed++;
    return false;
  }
}
