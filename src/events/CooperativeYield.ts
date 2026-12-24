const SLICE_MS = 12;

let sliceStartedMs = performance.now();

function nextMacrotask(): Promise<void> {
  return new Promise<void>((resolve) => {
    if (typeof globalThis.MessageChannel === 'function') {
      const channel = new globalThis.MessageChannel();
      channel.port1.onmessage = () => {
        channel.port1.close();
        resolve();
      };
      channel.port2.postMessage(null);
    } else {
      globalThis.setTimeout(resolve, 0);
    }
  });
}

const LOCK_RETRY_MS = 50;

export function pauseBeforeRetry(): Promise<void> {
  return new Promise<void>((resolve) => { globalThis.setTimeout(resolve, LOCK_RETRY_MS); });
}

export async function yieldToEventLoop(): Promise<void> {
  await nextMacrotask();
  sliceStartedMs = performance.now();
}

export async function yieldWhenSliceIsSpent(): Promise<void> {
  if (performance.now() - sliceStartedMs < SLICE_MS) return;
  await nextMacrotask();
  sliceStartedMs = performance.now();
}
