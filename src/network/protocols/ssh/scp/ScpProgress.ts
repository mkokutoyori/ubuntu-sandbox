import { padToWidth } from '@/network/devices/shells/cli/TextTable';

const NAME_COLUMNS = 44;
const UNITS = [' ', 'K', 'M', 'G', 'T', 'P', 'E'] as const;

const shrunk = (amount: number): number => Math.floor((amount + 512) / 1024);

export function scpProgressLine(name: string, bytes: number, limitKbit: number | null = null): string {
  const seconds = limitKbit === null ? 0 : Math.round((bytes * 8) / (limitKbit * 1000));
  const rate = limitKbit === null ? bytes : Math.floor(bytes / Math.max(seconds, 1));
  const elapsed = `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`;
  return `${padToWidth(name.slice(0, NAME_COLUMNS), NAME_COLUMNS)} 100% ${formatSize(bytes)} ${formatRate(rate)}/s   ${elapsed}`;
}

function formatSize(bytes: number): string {
  let amount = bytes;
  let unit = 0;
  for (; amount >= 10_000 && UNITS[unit] !== 'T'; unit++) amount = shrunk(amount);
  return `${String(amount).padStart(4)}${UNITS[unit]}${unit === 0 ? ' ' : 'B'}`;
}

function formatRate(bytesPerSecond: number): string {
  let hundredths = bytesPerSecond * 100;
  let unit = 0;
  for (; hundredths >= 100_000 && UNITS[unit] !== 'T'; unit++) hundredths = shrunk(hundredths);
  if (unit === 0) {
    unit = 1;
    hundredths = shrunk(hundredths);
  }
  const rounded = hundredths + 5;
  return `${String(Math.floor(rounded / 100)).padStart(3)}.${Math.floor(rounded / 10) % 10}${UNITS[unit]}B`;
}
