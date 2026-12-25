import type { FirewallLogRecord } from './FirewallLogStore';

const PASSES_PER_WAKE = 2;

export class DeferredLogRelay {
  private waiting: FirewallLogRecord[] = [];
  private awake = false;

  constructor(private readonly deliver: (record: FirewallLogRecord) => void) {}

  accept(record: FirewallLogRecord): void {
    this.waiting.push(record);
    if (this.awake) return;
    this.awake = true;
    queueMicrotask(() => this.drain());
  }

  private drain(): void {
    try {
      for (let pass = 0; pass < PASSES_PER_WAKE && this.waiting.length > 0; pass++) {
        const batch = this.waiting;
        this.waiting = [];
        for (const record of batch) this.deliver(record);
      }
    } finally {
      this.awake = false;
    }
  }
}
