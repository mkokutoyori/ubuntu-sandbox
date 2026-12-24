import { scanfDouble, scanfUnsignedLong } from '@/network/core/CRuntime';

export const ADJTIME_PATH = '/etc/adjtime';

export type RtcScale = 'UTC' | 'LOCAL' | 'UNKNOWN';

export interface Adjtime {
  driftFactor: number;
  lastAdjustment: number;
  notAdjusted: number;
  lastCalibration: number;
  scale: RtcScale;
  dirty: boolean;
}

export const freshAdjtime = (): Adjtime => ({
  driftFactor: 0, lastAdjustment: 0, notAdjusted: 0, lastCalibration: 0, scale: 'UTC', dirty: false,
});

function scanNumbers(line: string, conversions: ReadonlyArray<(text: string) => { value: number; consumed: number } | null>): number[] {
  const values: number[] = [];
  let rest = line;
  for (const convert of conversions) {
    rest = rest.trimStart();
    const scanned = convert(rest);
    if (scanned === null) break;
    values.push(scanned.value);
    rest = rest.slice(scanned.consumed);
  }
  return values;
}

export function parseAdjtime(text: string): { readonly adjtime: Adjtime; readonly unrecognizedThirdLine: boolean } {
  const [first = '', second = '', third = '', ...rest] = text.split('\n');
  const [driftFactor = 0, lastAdjustment = 0, notAdjusted = 0] = scanNumbers(first, [scanfDouble, scanfUnsignedLong, scanfDouble]);
  const [lastCalibration = 0] = scanNumbers(second, [scanfUnsignedLong]);
  const terminated = rest.length > 0;
  const scale: RtcScale = terminated && (third === 'UTC' || third === 'LOCAL') ? third : 'UNKNOWN';
  return {
    adjtime: { driftFactor, lastAdjustment, notAdjusted, lastCalibration, scale, dirty: false },
    unrecognizedThirdLine: scale === 'UNKNOWN' && (third !== '' || terminated),
  };
}

export function formatAdjtime(adjtime: Adjtime): string {
  return `${adjtime.driftFactor.toFixed(6)} ${adjtime.lastAdjustment} ${adjtime.notAdjusted.toFixed(6)}\n`
    + `${adjtime.lastCalibration}\n${adjtime.scale === 'LOCAL' ? 'LOCAL' : 'UTC'}\n`;
}

export const rtcRunsOnLocalTime = (text: string | null): boolean => (text ?? '').split('\n')[2] === 'LOCAL';
