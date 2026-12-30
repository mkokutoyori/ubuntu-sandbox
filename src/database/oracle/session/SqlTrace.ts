export interface SqlTraceSettings {
  readonly waits: boolean;
  readonly binds: boolean;
  readonly planStatistics: 'FIRST EXEC' | 'ALL EXEC' | 'NEVER';
}

const shown = (flag: boolean): string => (flag ? 'TRUE' : 'FALSE');

export function sqlTraceColumns(trace: SqlTraceSettings | null | undefined): [string, string, string, string] {
  if (trace === null || trace === undefined) return ['DISABLED', 'FALSE', 'FALSE', 'FIRST EXEC'];
  return ['ENABLED', shown(trace.waits), shown(trace.binds), trace.planStatistics];
}
