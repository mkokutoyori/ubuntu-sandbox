/**
 * Measured on a real 19.3 (container ora19). fixtures/oracle-19-3-sql-tuning holds what was typed at SQL*Plus and what the real server answered.
 * reports: the whole report of 17 statements (statistics, index and restructuring findings, plans before and after); indexes: the index recommended for 38 statements;
 * task-views: the DBA_ADVISOR_* and USER_ADVISOR_* views of a task; refusals: the error stacks of every task call; by-sql-id: a cursor of V$SQL, SCRIPT_TUNING_TASK, ADVISOR.
 * fixtures/oracle-19-3-plan-costs: the CPU cost, the rows and the predicates of 37 conditions, the whole index read when it is cheaper than a range, cartesian joins and UNION; TIMESTAMP(n) rounds.
 *
 * Discriminated in a worktree at the previous commit: 12 of 13 cases fail before. Passes either way: the WITNESS (the statement that the task tunes runs).
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { restoreProductionDefaults } from '../../support/productionDefaults';

const FIXTURES = join(__dirname, 'fixtures');

let server: LinuxServer;

const sqlplus = async (script: string): Promise<string[]> =>
  String(await server.executeCommand(`su - oracle -c "sqlplus -s / as sysdba" <<'EOF'\nset pages 100 lines 160\n${script}\nEOF`)).split('\n');
const captured = (name: string): string => readFileSync(join(FIXTURES, name), 'utf8');
const comparable = (lines: readonly string[]): string[] => lines
  .map(line => line.replace(/\s+/g, ' ').trim())
  .filter(line => line !== '' && !/^-[- ]*$/.test(line));

beforeEach(() => {
  restoreProductionDefaults();
  server = new LinuxServer('linux-server', 'ORA', 0, 0);
});

describe('the SQL Tuning Advisor and the costs it compares', () => {
  it.each([
    'sql-tuning/reports', 'sql-tuning/indexes', 'sql-tuning/task-views', 'sql-tuning/refusals', 'sql-tuning/by-sql-id',
    'plan-costs/conditions', 'plan-costs/whole-index-or-range', 'plan-costs/joins', 'plan-costs/set-operators', 'plan-costs/abbreviated-numbers', 'plan-costs/stored-lengths', 'plan-costs/rounded-fractions',
  ])('%s.sql gets the lines of the real 19.3', async (name) => {
    expect(comparable(await sqlplus(captured(`oracle-19-3-${name}.sql`)))).toEqual(comparable(captured(`oracle-19-3-${name}.txt`).split('\n')));
  }, 60_000);

  it('WITNESS: the statement that the task tunes runs', async () => {
    expect(comparable(await sqlplus('create table zt (id number);\ninsert into zt values (42);\nselect * from zt where id = 42;')).at(-1)).toBe('42');
  });
});
