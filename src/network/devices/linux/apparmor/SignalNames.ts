import { AUPARSE_TABLES } from '../audit/tools/AuparseTables';

const SPELLED_OTHERWISE: Readonly<Record<string, number>> = { stp: 20, emt: 32, exists: 0 };
const FIRST_REALTIME = 32;
const LAST_REALTIME = 32;

const NAMED = new Map<string, number>(AUPARSE_TABLES.signal
  .map(([number, name]) => [name.replace(/^SIG/, '').toLowerCase(), number] as const)
  .filter(([name, number]) => number > 0 && name !== 'tstp'));

export function signalNumber(name: string): number | null {
  const realtime = /^rtmin\+(\d+)$/.exec(name);
  if (realtime !== null) return Number(realtime[1]) <= LAST_REALTIME ? FIRST_REALTIME + Number(realtime[1]) : null;
  return SPELLED_OTHERWISE[name] ?? NAMED.get(name) ?? null;
}
