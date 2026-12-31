const BUCKET_MS = 10_000;
const LONGEST_MS = 30 * 60_000;

export class CounterWindow {
  private readonly buckets = new Map<number, number>();

  constructor(private readonly now: () => number, private readonly bucketMs = BUCKET_MS, private readonly longestMs = LONGEST_MS) {}

  add(amount: number): void {
    const slot = Math.floor(this.now() / this.bucketMs);
    this.buckets.set(slot, (this.buckets.get(slot) ?? 0) + amount);
    this.forget();
  }

  total(withinMs: number): number {
    const oldest = Math.floor((this.now() - withinMs) / this.bucketMs);
    let sum = 0;
    for (const [slot, amount] of this.buckets) {
      if (slot >= oldest) sum += amount;
    }
    return sum;
  }

  ratePerSecond(withinMs: number): number {
    return this.total(withinMs) / (withinMs / 1000);
  }

  private forget(): void {
    const oldest = Math.floor((this.now() - this.longestMs) / this.bucketMs);
    for (const slot of this.buckets.keys()) {
      if (slot >= oldest) return;
      this.buckets.delete(slot);
    }
  }
}
