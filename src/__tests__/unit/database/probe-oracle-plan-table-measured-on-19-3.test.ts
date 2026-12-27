/**
 * Measured on a real 19.3 (container ora19). fixtures/oracle-19-3-plan-table holds what was typed at SQL*Plus and what the real server answered.
 * PLAN_TABLE is the public synonym of SYS.PLAN_TABLE$, a global temporary table: EXPLAIN PLAN inserts into it, DBMS_XPLAN.DISPLAY prints what it holds at that moment
 * (rows deleted, updated or rolled back change the answer), autotrace removes its own rows. The plan hash value is not compared: Oracle does not publish its algorithm.
 * index-of-a-temporary-table: DROP INDEX in use ORA-14452, REBUILD ORA-14456, UNUSABLE ORA-14451. sharing-clause: the clause utlxplan.sql writes.
 *
 * Discriminated in a worktree at the previous commit: 7 of 8 cases fail before. Passes either way: the WITNESS (the display of a plan just explained).
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { restoreProductionDefaults } from '../../support/productionDefaults';

const CAPTURES = join(__dirname, 'fixtures', 'oracle-19-3-plan-table');

let server: LinuxServer;

const sqlplus = async (script: string): Promise<string[]> =>
  String(await server.executeCommand(`su - oracle -c "sqlplus -s / as sysdba" <<'EOF'\nset pages 100 lines 160\n${script}\nEOF`)).split('\n');
const captured = (name: string): string => readFileSync(join(CAPTURES, name), 'utf8');
const comparable = (lines: readonly string[]): string[] => lines
  .map(line => line.replace(/\s+/g, ' ').replace(/^(Plan hash value: )\d+/, '$1n').trim()).filter(line => line !== '' && !/^-[- ]*$/.test(line));

beforeEach(() => {
  restoreProductionDefaults();
  server = new LinuxServer('linux-server', 'ORA', 0, 0);
});

describe('The plan table', () => {
  it.each(['one-plan-table-per-session', 'rows-and-display', 'required-columns', 'plan-into-another-schema', 'index-of-a-temporary-table', 'sharing-clause'])(
    '%s.sql gets the lines of the real 19.3', async (name) => {
      expect(comparable(await sqlplus(captured(`${name}.sql`)))).toEqual(comparable(captured(`${name}.txt`).split('\n')));
    });

  it('another session does not see the plan and keeps its own', async () => {
    await sqlplus('explain plan for select * from dual;\ncommit;');
    expect(comparable(await sqlplus('set heading off feedback off\nselect count(*) from plan_table;\nselect * from table(dbms_xplan.display);')))
      .toEqual(['0', 'Error: cannot fetch last explain plan from PLAN_TABLE']);
  });

  it('WITNESS: DBMS_XPLAN displays the plan just explained', async () => {
    const lines = await sqlplus("explain plan for select dummy from dual;\nselect * from table(dbms_xplan.display(format => 'basic'));");
    expect(lines.some(line => /TABLE ACCESS FULL\| DUAL/.test(line))).toBe(true);
  });
});
