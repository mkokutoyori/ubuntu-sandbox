import { v, type SnmpValue } from '../types';

const UCD = '1.3.6.1.4.1.2021';
const LA_TABLE = `${UCD}.10.1`;
const MEMORY = `${UCD}.4`;
const HR_SYSTEM_UPTIME = '1.3.6.1.2.1.25.1.1.0';
const LOAD_NAMES = ['Load-1', 'Load-5', 'Load-15'];

export interface ProcReader {
  read(path: string): string | null;
}

function loads(proc: ProcReader): number[] | null {
  const text = proc.read('/proc/loadavg');
  if (text === null) return null;
  const parts = text.trim().split(/\s+/).slice(0, 3).map(Number);
  return parts.length === 3 && parts.every(Number.isFinite) ? parts : null;
}

function meminfo(proc: ProcReader): Map<string, number> {
  const out = new Map<string, number>();
  for (const line of (proc.read('/proc/meminfo') ?? '').split('\n')) {
    const match = /^(\w+):\s+(\d+)/.exec(line);
    if (match !== null) out.set(match[1], Number(match[2]));
  }
  return out;
}

export function ucdRows(proc: ProcReader): ReadonlyMap<string, () => SnmpValue> {
  const rows = new Map<string, () => SnmpValue>();
  for (let row = 1; row <= 3; row++) {
    const load = (): number => loads(proc)?.[row - 1] ?? 0;
    rows.set(`${LA_TABLE}.1.${row}`, () => v('integer', row));
    rows.set(`${LA_TABLE}.2.${row}`, () => v('octet-string', LOAD_NAMES[row - 1]));
    rows.set(`${LA_TABLE}.3.${row}`, () => v('octet-string', load().toFixed(2)));
    rows.set(`${LA_TABLE}.4.${row}`, () => v('octet-string', (0).toFixed(2)));
    rows.set(`${LA_TABLE}.5.${row}`, () => v('integer', Math.trunc(load() * 100)));
    rows.set(`${LA_TABLE}.100.${row}`, () => v('integer', 0));
    rows.set(`${LA_TABLE}.101.${row}`, () => v('octet-string', ''));
  }
  const kilobytes = (key: string): number => meminfo(proc).get(key) ?? 0;
  const memory: ReadonlyArray<[number, () => SnmpValue]> = [
    [1, () => v('integer', 0)],
    [2, () => v('octet-string', 'swap')],
    [3, () => v('integer', kilobytes('SwapTotal'))],
    [4, () => v('integer', kilobytes('SwapFree'))],
    [5, () => v('integer', kilobytes('MemTotal'))],
    [6, () => v('integer', kilobytes('MemFree'))],
    [11, () => v('integer', kilobytes('SwapFree') + kilobytes('MemFree'))],
    [13, () => v('integer', kilobytes('Shmem'))],
    [14, () => v('integer', kilobytes('Buffers'))],
    [15, () => v('integer', kilobytes('Cached'))],
  ];
  for (const [column, read] of memory) rows.set(`${MEMORY}.${column}.0`, read);
  rows.set(HR_SYSTEM_UPTIME, () => {
    const seconds = Number.parseFloat((proc.read('/proc/uptime') ?? '0').split(' ')[0] ?? '0');
    return v('timeticks', Math.floor(seconds * 100));
  });
  return rows;
}
