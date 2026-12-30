interface Attempts {
  failures: number;
  blockedUntil: number;
}

export class SslVpnLoginGuard {
  private readonly attempts = new Map<string, Attempts>();
  private limit = 0;
  private blockMs = 0;

  constructor(private readonly now: () => number) {}

  configure(limit: number, blockSeconds: number): void {
    this.limit = limit;
    this.blockMs = blockSeconds * 1000;
  }

  blocks(address: string): boolean {
    const held = this.attempts.get(address);
    return held !== undefined && held.blockedUntil > this.now();
  }

  noteFailure(address: string): void {
    if (this.limit <= 0) return;
    const held = this.attempts.get(address) ?? { failures: 0, blockedUntil: 0 };
    held.failures++;
    if (held.failures >= this.limit) {
      held.failures = 0;
      held.blockedUntil = this.now() + this.blockMs;
    }
    this.attempts.set(address, held);
  }

  noteSuccess(address: string): void { this.attempts.delete(address); }
}
