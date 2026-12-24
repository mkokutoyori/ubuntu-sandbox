import { sipHash24 } from '@/crypto/mac/sipHash';

export const TIMER_STAMP_DIRECTORY = '/var/lib/systemd/timers';

const FIXED_DELAY_KEY = Uint8Array.of(0x51, 0x0a, 0xdb, 0x76, 0x29, 0x51, 0x42, 0xc2, 0x80, 0x35, 0xea, 0xe6, 0x8e, 0x3a, 0x37, 0xbd);
const SYSTEM_MANAGER = 1;
const ROOT_UID = [0, 0, 0, 0];

export function timerStampPath(unit: string): string {
  return `${TIMER_STAMP_DIRECTORY}/stamp-${unit}`;
}

function machineIdBytes(machineId: string): number[] {
  return Array.from({ length: 16 }, (_, index) => parseInt(machineId.slice(index * 2, index * 2 + 2), 16) || 0);
}

export function timerRandomDelayMs(machineId: string, unit: string, rangeMs: number, drawnFor: number | null): number {
  const rangeUsec = BigInt(Math.floor(rangeMs * 1000));
  if (rangeUsec <= 0n) return 0;
  const hashed = Uint8Array.from([
    ...machineIdBytes(machineId), SYSTEM_MANAGER, ...ROOT_UID, ...new TextEncoder().encode(drawnFor === null ? unit : `${unit}@${drawnFor}`),
  ]);
  const digest = new DataView(sipHash24(hashed, FIXED_DELAY_KEY).buffer).getBigUint64(0, true);
  return Number(digest % rangeUsec) / 1000;
}
