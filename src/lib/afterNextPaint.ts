const HIDDEN_PAGE_DELAY_MS = 100;

export function afterNextPaint(run: () => void): void {
  if (typeof globalThis.requestAnimationFrame !== 'function') {
    run();
    return;
  }
  let started = false;
  const start = (): void => {
    if (started) return;
    started = true;
    clearTimeout(unpainted);
    run();
  };
  const unpainted = setTimeout(start, HIDDEN_PAGE_DELAY_MS);
  globalThis.requestAnimationFrame(() => { setTimeout(start, 0); });
}
