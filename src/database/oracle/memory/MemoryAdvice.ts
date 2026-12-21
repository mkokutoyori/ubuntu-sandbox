const MB = 1024 * 1024;
const CACHE_ADVICE_STEPS = 20;
const CACHE_ADVICE_STEP_SHARE = 0.1;
const POOL_ADVICE_GRANULES_BELOW = 10;
const POOL_ADVICE_GRANULES_ABOVE = 9;
const POOL_ADVICE_COARSE_FACTORS = [0.5, 0.625, 0.75, 0.875, 1, 1.125, 1.25, 1.375, 1.5, 1.625, 1.75, 1.875, 2];
export const SGA_TARGET_ADVICE_FACTORS = [0.5, 0.75, 1, 1.25, 1.5, 1.75, 2];
export const PGA_TARGET_ADVICE_FACTORS = [0.125, 0.25, 0.5, 0.75, 1, 1.2, 1.4, 1.6, 1.8, 2, 3, 4, 6, 8];

export function toMegabytes(bytes: number): number {
  return Math.round(bytes / MB);
}

export function adviceFactor(size: number, current: number): number {
  return Math.round(size / current * 10000) / 10000;
}

export function cacheAdviceSizes(current: number, granule: number): number[] {
  const step = Math.max(granule, Math.floor(current * CACHE_ADVICE_STEP_SHARE / granule) * granule);
  const sizes = new Set<number>([current]);
  for (let multiple = 1; multiple <= CACHE_ADVICE_STEPS && multiple * step <= 2 * current; multiple += 1) sizes.add(multiple * step);
  return [...sizes].sort((a, b) => a - b);
}

export function poolAdviceSizes(current: number, granule: number): number[] {
  const sizes = new Set<number>();
  for (let granules = -POOL_ADVICE_GRANULES_BELOW; granules <= POOL_ADVICE_GRANULES_ABOVE; granules += 1) {
    const size = current + granules * granule;
    if (size > 0) sizes.add(size);
  }
  for (const factor of POOL_ADVICE_COARSE_FACTORS) sizes.add(Math.max(granule, Math.round(current * factor / granule) * granule));
  return [...sizes].sort((a, b) => a - b);
}

export function pgaAdviceTarget(target: number, factor: number): number {
  return Math.floor(target * factor / 1024) * 1024;
}
