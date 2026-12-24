const PERFECT_RATING = 93.2;
const CODEC_DELAY_MS = 10;
const INTERACTIVE_DELAY_MS = 160;
const INTERACTIVITY_ALLOWANCE_MS = 120;
const LOSS_WEIGHT = 2.5;

export function meanOpinionScore(latencyMs: number, jitterMs: number, lossPercent: number): number {
  const delay = latencyMs + 2 * jitterMs + CODEC_DELAY_MS;
  const impairment = delay < INTERACTIVE_DELAY_MS ? delay / 40 : (delay - INTERACTIVITY_ALLOWANCE_MS) / 10;
  const rating = Math.min(100, Math.max(0, PERFECT_RATING - impairment - LOSS_WEIGHT * lossPercent));
  return 1 + 0.035 * rating + 0.000007 * rating * (rating - 60) * (100 - rating);
}
