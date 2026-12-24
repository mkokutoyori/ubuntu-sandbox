import type { RecordFile, SubordinateRange } from './AccountRecords';
import type { AccountSession } from './AccountSession';

export function freeRange(file: RecordFile<SubordinateRange>, min: number, max: number, count: number): number | null {
  if (count === 0 || max < min) return null;
  file.sortBy((a, b) => a.start - b.start || a.count - b.count || a.name.localeCompare(b.name));
  let low = min;
  for (const range of file.records) {
    const high = Math.min(range.start, max + 1);
    if (high > low && high - low >= count) return low;
    low = Math.max(low, range.start + range.count);
    if (low > max) return null;
  }
  return max - low + 1 >= count ? low : null;
}

export function newSubordinateRange(session: AccountSession, what: 'UID' | 'GID'): { start: number; count: number } | null {
  const min = session.number(`SUB_${what}_MIN`, 100000);
  const max = session.number(`SUB_${what}_MAX`, 600100000);
  const count = session.number(`SUB_${what}_COUNT`, 65536);
  if (min > max || count >= max || min + count - 1 > max) {
    session.complain(`Invalid configuration: SUB_${what}_MIN (${min}), SUB_${what}_MAX (${max}), SUB_${what}_COUNT (${count})`);
    return null;
  }
  const start = freeRange(what === 'UID' ? session.subuid : session.subgid, min, max, count);
  if (start === null) {
    session.complain(`Can't get unique subordinate ${what} range`);
    session.log(`no more available subordinate ${what}s on the system`, 'warning');
    return null;
  }
  return { start, count };
}

export function addRange(file: RecordFile<SubordinateRange>, name: string, start: number, count: number): void {
  const held = file.records.some((range) => range.name === name && range.start <= start && range.start + range.count >= start + count);
  if (!held) file.append({ name, start, count });
}

export function removeRange(file: RecordFile<SubordinateRange>, name: string, start: number, count: number): void {
  if (count === 0) return;
  const end = start + count - 1;
  for (const range of file.records) {
    const last = range.start + range.count - 1;
    if (range.name !== name || end < range.start || start > last) continue;
    file.remove(range);
    if (start > range.start) file.append({ name, start: range.start, count: start - range.start });
    if (end < last) file.append({ name, start: end + 1, count: last - end });
  }
}

export function rangeOf(text: string): { first: number; last: number } | null {
  const match = /^(\d+)-(\d+)$/.exec(text);
  if (match === null) return null;
  const first = Number(match[1]);
  const last = Number(match[2]);
  return first > last ? null : { first, last };
}
