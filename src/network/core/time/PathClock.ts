let horizonMs = 0;
let cursorMs = 0;
let carriedDepth = 0;
let cascadeCounter = 0;
let currentCascade = 0;
let anchorMs: number | null = null;
let lastRealMs = 0;
let openDetachedTimelines = 0;
let detachedSpentMs = 0;

export interface DetachedTimeline {
  close(): number;
}

const PAUSE_MS = 100;
const MAX_DRIFT_MS = 1000;

export const PathClock = {
  now(): number {
    return carriedDepth === 0 ? horizonMs : cursorMs;
  },

  horizon(): number {
    return horizonMs;
  },

  cascadeId(): number | null {
    return carriedDepth === 0 ? null : currentCascade;
  },

  carry<T>(delayMs: number, deliver: () => T): T {
    const departure = PathClock.now();
    const arrival = departure + Math.max(0, delayMs);
    cursorMs = arrival;
    if (carriedDepth === 0) currentCascade = ++cascadeCounter;
    carriedDepth++;
    if (arrival > horizonMs) horizonMs = arrival;
    try {
      return deliver();
    } finally {
      carriedDepth--;
      cursorMs = departure;
    }
  },

  detach(): DetachedTimeline {
    openDetachedTimelines++;
    const spentAtOpen = detachedSpentMs;
    let spent: number | null = null;
    return {
      close(): number {
        if (spent === null) {
          spent = detachedSpentMs - spentAtOpen;
          openDetachedTimelines--;
        }
        return spent;
      },
    };
  },

  wait(delayMs: number): void {
    if (openDetachedTimelines > 0) {
      detachedSpentMs += Math.max(0, delayMs);
      return;
    }
    const resumedAt = PathClock.now() + Math.max(0, delayMs);
    if (carriedDepth > 0) cursorMs = resumedAt;
    if (resumedAt > horizonMs) horizonMs = resumedAt;
  },

  wallAnchor(realMs: number): number {
    if (anchorMs === null || realMs < anchorMs || realMs - lastRealMs > PAUSE_MS || realMs - anchorMs > MAX_DRIFT_MS) {
      anchorMs = realMs;
    }
    lastRealMs = realMs;
    return anchorMs;
  },

  reset(): void {
    anchorMs = null;
    lastRealMs = 0;
    horizonMs = 0;
    cursorMs = 0;
    carriedDepth = 0;
    cascadeCounter = 0;
    currentCascade = 0;
    openDetachedTimelines = 0;
    detachedSpentMs = 0;
  },
};
