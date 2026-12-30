export function asaClock(totalSeconds: number): string {
  const total = Math.max(0, Math.floor(totalSeconds));
  const padded = (value: number): string => String(value).padStart(2, '0');
  return `${Math.floor(total / 3600)}:${padded(Math.floor((total % 3600) / 60))}:${padded(total % 60)}`;
}

export function parseAsaClock(word: string): number | undefined {
  if (word === '0') return 0;
  const typed = /^(\d{1,4}):(\d{1,2}):(\d{1,2})$/.exec(word);
  if (typed === null) return undefined;
  const [hours, minutes, seconds] = typed.slice(1).map(Number);
  return minutes > 59 || seconds > 59 ? undefined : hours * 3600 + minutes * 60 + seconds;
}

const SPAN_UNITS: readonly (readonly [string, number])[] = [['D', 86400], ['h', 3600], ['m', 60], ['s', 1]];

export function asaSpan(totalSeconds: number): string {
  const total = Math.max(0, Math.floor(totalSeconds));
  const at = SPAN_UNITS.findIndex(([, size]) => total >= size);
  if (at < 0) return '0s';
  const [unit, size] = SPAN_UNITS[at];
  const next = SPAN_UNITS[at + 1];
  return `${Math.floor(total / size)}${unit}${next === undefined ? '' : `${Math.floor((total % size) / next[1])}${next[0]}`}`;
}

export function asaTimestamp(epochMs: number): string {
  const [, day, month, year, time] = new Date(epochMs).toUTCString().split(' ');
  return `${time} UTC ${month} ${Number(day)} ${year}`;
}
