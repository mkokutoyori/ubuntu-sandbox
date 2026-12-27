/**
 * Measured on a real 19.3 (container ora19). fixtures/oracle-19-3-display-cursor holds seven scripts typed at SQL*Plus and what the real server
 * answered: DBMS_XPLAN.DISPLAY_CURSOR (formats, rights, wrapping of the text and of the predicates, previous cursor, SERVEROUTPUT), the plan of a table
 * function and V$SQL. Only the figure after "Plan hash value:" is left out: Oracle does not publish the function that computes it.
 *
 * Discriminated in a worktree at HEAD: 8 of the 9 cases fall before the change. The one that passes either way is the WITNESS, a plain query that proves the
 * server and SQL*Plus of the lab answer.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { restoreProductionDefaults } from '../../support/productionDefaults';

const CAPTURES = join(__dirname, 'fixtures', 'oracle-19-3-display-cursor');

let server: LinuxServer;

async function sqlplus(script: string): Promise<string[]> {
  return String(await server.executeCommand(`su - oracle -c "sqlplus -s / as sysdba" <<'EOF'\n${script}\nEOF`)).split('\n');
}

const captured = (name: string): string => readFileSync(join(CAPTURES, name), 'utf8');
const comparable = (lines: readonly string[]): string[] => lines
  .map(line => line.replace(/^(?: +\d+ )+ /, '').replace(/(Plan hash value:) \d+/, '$1 <hash>').trimEnd())
  .filter(line => line !== '');

beforeEach(() => {
  restoreProductionDefaults();
  server = new LinuxServer('linux-server', 'ORA', 0, 0);
});

describe('the scripts answered by the real 19.3', () => {
  it.each(['cursor-text-and-rights', 'formats', 'plans-of-collections', 'predicates', 'previous-cursor', 'statements', 'v-sql'])('%s.sql gets the same lines', async name => {
    expect(comparable(await sqlplus(`set pages 100 lines 160\n${captured(`${name}.sql`)}`))).toEqual(comparable(captured(`${name}.txt`).split('\n')));
  });
});

describe('one plan, one hash', () => {
  const PLAN_OF = (text: string): string => `select plan_hash_value from v$sql where sql_text = '${text}';`;

  it('gives two texts with the same plan the same hash, in V$SQL, V$SQL_PLAN and EXPLAIN PLAN', async () => {
    const out = await sqlplus(`set pages 0 feedback off tab off
create table one_plan(x number);
select /* a */ x from one_plan;
select /* b */ x from one_plan;
${PLAN_OF('select /* a */ x from one_plan')}
${PLAN_OF('select /* b */ x from one_plan')}
select distinct p.plan_hash_value from v$sql_plan p join v$sql s using (sql_id) where s.sql_text = 'select /* a */ x from one_plan';
explain plan for select x from one_plan;
select substr(plan_table_output, 18) from table(dbms_xplan.display(format => 'BASIC')) where rownum = 1;`);
    const hashes = out.map(line => line.trim()).filter(line => /^\d+$/.test(line));
    expect(hashes).toHaveLength(4);
    expect(new Set(hashes).size).toBe(1);
  });

  it('WITNESS: the statement itself answers its rows', async () => {
    expect((await sqlplus('set pages 0 feedback off tab off\nselect 6*7 from dual;')).map(line => line.trim())).toContain('42');
  });
});
