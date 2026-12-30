import type { PendingStream, StreamAttempt } from './Host';

export class StreamOpening {
  private pending: PendingStream | null = null;
  private startedAtMs = 0;

  constructor(private readonly nowMs: () => number, private readonly limitMs = Infinity) {}

  advance(start: () => StreamAttempt | PendingStream): StreamAttempt | 'wait' {
    if (this.pending === null) {
      const attempt = start();
      if (!('poll' in attempt)) return attempt;
      this.pending = attempt;
      this.startedAtMs = this.nowMs();
      return 'wait';
    }
    const settled = this.pending.poll();
    if (settled !== null) {
      this.pending = null;
      return settled;
    }
    if (this.nowMs() - this.startedAtMs < this.limitMs) return 'wait';
    this.abandon();
    return { errno: 'ETIMEDOUT' };
  }

  abandon(): void {
    this.pending?.abandon();
    this.pending = null;
  }
}
