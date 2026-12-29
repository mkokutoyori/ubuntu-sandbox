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
