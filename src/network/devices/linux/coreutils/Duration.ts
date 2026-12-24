import { strtod } from '@/network/core/CRuntime';

const SUFFIX_SECONDS: Readonly<Record<string, number>> = { '': 1, s: 1, m: 60, h: 3600, d: 86400 };

export function parseDuration(text: string): number | null {
  const number = strtod(text);
  if (number === null || !(number.value >= 0)) return null;
  const factor = SUFFIX_SECONDS[text.slice(number.consumed)];
  return factor === undefined ? null : number.value * factor;
}
