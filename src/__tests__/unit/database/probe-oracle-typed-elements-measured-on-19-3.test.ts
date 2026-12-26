/**
 * Measured on a real 19.3 (container ora19). fixtures/oracle-19-3-typed-elements holds what was typed at SQL*Plus and what the real server answered.
 * elements-of-collections: the elements of a VARRAY or nested table and the attributes of an object take the type and the size that was declared (ORA-22814, ORA-01438, ORA-01401, ORA-22909, ORA-06502,
 * PLS-00382), in SQL and in PL/SQL, by constructor, assignment, EXTEND(n,i), BULK COLLECT and CAST(MULTISET(...)).
 * collections-and-objects-in-use: object variables, TABLE() on a constructor, a PL/SQL variable, a function, a pipelined function or a column of the previous source, VALUE(t), functions that return or
 * receive a collection.
 *
 * Discriminated in a worktree at the previous commit: 3 of 4 cases fail before. The one that passes either way is the WITNESS (a collection whose elements fit).
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { restoreProductionDefaults } from '../../support/productionDefaults';

const CAPTURES = join(__dirname, 'fixtures', 'oracle-19-3-typed-elements');

let server: LinuxServer;

const sqlplus = async (script: string): Promise<string[]> =>
  String(await server.executeCommand(`su - oracle -c "sqlplus -s / as sysdba" <<'EOF'\n${script}\nEOF`)).split('\n');
const captured = (name: string): string => readFileSync(join(CAPTURES, name), 'utf8');
const comparable = (lines: readonly string[]): string[] => lines.map(line => line.replace(/\s+/g, ' ').trim()).filter(line => line !== '' && !/^-[- ]*$/.test(line));

beforeEach(() => {
  restoreProductionDefaults();
  server = new LinuxServer('linux-server', 'ORA', 0, 0);
});

describe('typed elements of collections and objects', () => {
  it.each(['elements-of-collections', 'collections-and-objects-in-use'])('%s.sql gets the lines of the real 19.3', async (name) => {
    expect(comparable(await sqlplus(captured(`${name}.sql`)))).toEqual(comparable(captured(`${name}.txt`).split('\n')));
  });

  it('a function that returns a collection is a source of rows', async () => {
    const lines = comparable(await sqlplus(`set heading off feedback off
create type system.znums as table of number;
/
create function system.zfirst(p number) return system.znums is r system.znums := system.znums(); begin for i in 1 .. p loop r.extend; r(i) := i * i; end loop; return r; end;
/
select column_value from table(system.zfirst(3));`));
    expect(lines).toEqual(['1', '4', '9']);
  });

  it('WITNESS: elements that fit are kept as they are', async () => {
    const lines = comparable(await sqlplus(`set heading off feedback off serveroutput on
create type system.zwords as varray(3) of varchar2(5);
/
declare w system.zwords := system.zwords('ab', 'cde'); begin dbms_output.put_line(w.count || w(2)); end;
/`));
    expect(lines).toEqual(['2cde']);
  });
});
