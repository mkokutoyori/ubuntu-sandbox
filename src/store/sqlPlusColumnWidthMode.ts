export type SqlPlusColumnWidthMode = 'realistic' | 'compact';

export const SQLPLUS_COLUMN_WIDTH_MODES: readonly SqlPlusColumnWidthMode[] = ['realistic', 'compact'];

const STORAGE_KEY = 'oracle.sqlplus.columnWidthMode';

const listeners = new Set<() => void>();
let chosen: SqlPlusColumnWidthMode | null = null;

const isMode = (value: unknown): value is SqlPlusColumnWidthMode => value === 'realistic' || value === 'compact';

export function getSqlPlusColumnWidthMode(): SqlPlusColumnWidthMode {
  if (chosen !== null) return chosen;
  try {
    const stored = globalThis.localStorage?.getItem(STORAGE_KEY);
    if (isMode(stored)) return stored;
  } catch {
    return 'realistic';
  }
  return 'realistic';
}

export function setSqlPlusColumnWidthMode(mode: SqlPlusColumnWidthMode): void {
  chosen = mode;
  try {
    globalThis.localStorage?.setItem(STORAGE_KEY, mode);
  } catch {
    chosen = mode;
  }
  for (const listener of [...listeners]) listener();
}

export function subscribeSqlPlusColumnWidthMode(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}
