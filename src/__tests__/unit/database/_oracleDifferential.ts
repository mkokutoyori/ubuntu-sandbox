import { LinuxServer } from '@/network/devices/LinuxServer';
import { SqlPlusSubShell } from '@/terminal/subshells/SqlPlusSubShell';
import { getOracleDatabase } from '@/terminal/commands/database';

export interface CorpusStatement { id: number; kind: 'ddl' | 'query'; sql: string }

export interface Outcome { error: string | null; message: string | null; header: string[] | null; rows: string[][] }

export interface Fixture { reference: string; corpus: CorpusStatement[]; real: Record<string, Outcome> }

export function runCorpusOnSimulator(corpus: readonly CorpusStatement[], deviceName: string): Record<string, Outcome> {
  const server = new LinuxServer('linux-server', deviceName);
  SqlPlusSubShell.create(server, ['/', 'as', 'sysdba']);
  const db = getOracleDatabase(server.getId());
  const { executor } = db.connect('SYS', 'oracle', undefined as never);
  const outcomes: Record<string, Outcome> = {};
  for (const statement of corpus) {
    try {
      const result = db.executeSql(executor, statement.sql.replace(/;\s*$/, ''));
      if (/^ORA-\d+/.test(result.message ?? '')) {
        outcomes[statement.id] = { error: (result.message ?? '').split('\n')[0], message: null, header: null, rows: [] };
        continue;
      }
      outcomes[statement.id] = {
        error: null,
        message: statement.kind === 'ddl' ? (result.message ?? '') : null,
        header: result.isQuery ? result.columns.map(c => c.name) : null,
        rows: result.isQuery ? result.rows.map(r => r.map(v => (v === null || v === undefined ? '' : v instanceof Date ? v.toISOString() : String(v)))) : [],
      };
    } catch (error) {
      outcomes[statement.id] = { error: String((error as Error).message).split('\n')[0], message: null, header: null, rows: [] };
    }
  }
  return outcomes;
}

const trimmed = (rows: string[][]): string[][] => rows.map(row => row.map(cell => cell.trim()));

export function differences(statement: CorpusStatement, real: Outcome, simulated: Outcome): string[] {
  if (real.error || simulated.error) {
    return (real.error ?? '').slice(0, 9) === (simulated.error ?? '').slice(0, 9)
      ? [] : [`error: real ${JSON.stringify(real.error)} simulator ${JSON.stringify(simulated.error)}`];
  }
  if (statement.kind === 'ddl') {
    return (real.message ?? '').trim() === (simulated.message ?? '').trim()
      ? [] : [`message: real ${JSON.stringify(real.message)} simulator ${JSON.stringify(simulated.message)}`];
  }
  if (real.rows.length === 0 && simulated.rows.length === 0) return [];
  if (JSON.stringify(real.header) !== JSON.stringify(simulated.header)) {
    return [`columns: real ${JSON.stringify(real.header)} simulator ${JSON.stringify(simulated.header)}`];
  }
  return JSON.stringify(trimmed(real.rows)) === JSON.stringify(trimmed(simulated.rows))
    ? [] : [`rows: real ${JSON.stringify(trimmed(real.rows))} simulator ${JSON.stringify(trimmed(simulated.rows))}`];
}
