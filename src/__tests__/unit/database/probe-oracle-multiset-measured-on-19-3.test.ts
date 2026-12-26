/**
 * Measured on a real 19.3 (container ora19). fixtures/oracle-19-3-multiset holds what was typed at SQL*Plus and what the real server answered.
 * operators: MULTISET UNION|INTERSECT|EXCEPT, MEMBER OF, SUBMULTISET OF, IS EMPTY, IS A SET, SET, CARDINALITY, POWERMULTISET, COLLECT, equality of nested tables and objects, and the refusals
 * (ORA-00932, ORA-22950, ORA-22814) of a collection used as a key or as text.
 * attributes-and-plsql: an attribute read behind a constructor or a column (alias.column.attribute), collections in CASE, WHERE and CONNECT BY, and the same operators in PL/SQL.
 *
 * Discriminated in a worktree at the previous commit: 3 of 4 cases fail before. The one that passes either way is the WITNESS (a nested table that is only displayed).
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { restoreProductionDefaults } from '../../support/productionDefaults';

const CAPTURES = join(__dirname, 'fixtures', 'oracle-19-3-multiset');

let server: LinuxServer;

const sqlplus = async (script: string): Promise<string[]> =>
  String(await server.executeCommand(`su - oracle -c "sqlplus -s / as sysdba" <<'EOF'\n${script}\nEOF`)).split('\n');
const captured = (name: string): string => readFileSync(join(CAPTURES, name), 'utf8');
const comparable = (lines: readonly string[]): string[] => lines.map(line => line.replace(/\s+/g, ' ').trim()).filter(line => line !== '' && !/^-[- ]*$/.test(line));

beforeEach(() => {
  restoreProductionDefaults();
  server = new LinuxServer('linux-server', 'ORA', 0, 0);
});

describe('multiset operators in SQL and PL/SQL', () => {
  it.each(['operators', 'attributes-and-plsql'])('%s.sql gets the lines of the real 19.3', async (name) => {
    expect(comparable(await sqlplus(captured(`${name}.sql`)))).toEqual(comparable(captured(`${name}.txt`).split('\n')));
  });

  it('SQL and PL/SQL give the same answer to the same operation', async () => {
    const lines = comparable(await sqlplus(`set heading off feedback off serveroutput on
create type system.znums as table of number;
/
select count(*) from dual where system.znums(1, 2, 2) multiset except system.znums(2) = system.znums(2, 1);
begin
  dbms_output.put_line(case when system.znums(1, 2, 2) multiset except system.znums(2) = system.znums(2, 1) then 1 else 0 end);
end;
/`));
    expect(lines).toEqual(['1', '1']);
  });

  it('WITNESS: a nested table is displayed element by element', async () => {
    const lines = comparable(await sqlplus(`set heading off feedback off
create type system.znums as table of number;
/
select system.znums(1, null, 3) from dual;`));
    expect(lines).toEqual(['ZNUMS(1, NULL, 3)']);
  });
});
