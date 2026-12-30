const IDLE_DEADLINE_MS = 1_000;
const FALLBACK_DELAY_MS = 200;

export class IdleQueue {
  private cancelPending: (() => void) | null = null;
  private stopped = false;

  turn(): Promise<void> {
    return new Promise((resolve) => {
      if (this.stopped) return;
      if (typeof globalThis.requestIdleCallback === 'function') {
        const handle = globalThis.requestIdleCallback(() => resolve(), { timeout: IDLE_DEADLINE_MS });
        this.cancelPending = () => globalThis.cancelIdleCallback(handle);
        return;
      }
      const handle = setTimeout(resolve, FALLBACK_DELAY_MS);
      this.cancelPending = () => clearTimeout(handle);
    });
  }

  stop(): void {
    this.stopped = true;
    this.cancelPending?.();
  }
}
