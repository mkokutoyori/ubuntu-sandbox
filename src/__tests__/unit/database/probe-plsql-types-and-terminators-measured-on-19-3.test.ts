/**
 * Measured on a real 19.3 (container ora19). fixtures/oracle-19-3-plsql-types-and-terminators holds blocks typed at SQL*Plus and what the real server answered: a condition that is not
 * a BOOLEAN, a BOOLEAN where a value is expected (PLS-00382 and PLS-00306 with their columns), the fields of a cursor record (PLS-00302), SELECT INTO without its list (ORA-00936, ORA-00923),
 * a block, a procedure, a function or a package without its last ';' (PLS-00103), the source kept in USER_SOURCE and DBMS_METADATA, and stored functions that return a BOOLEAN.
 *
 * Discriminated in a worktree at HEAD: 5 of 6 cases fail before. The one that passes either way is the WITNESS (well formed booleans, cursor record and dynamic block).
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { restoreProductionDefaults } from '../../support/productionDefaults';

const CAPTURES = join(__dirname, 'fixtures', 'oracle-19-3-plsql-types-and-terminators');

let server: LinuxServer;

const sqlplus = async (script: string): Promise<string[]> =>
  String(await server.executeCommand(`su - oracle -c "sqlplus -s / as sysdba" <<'EOF'\n${script}\nEOF`)).split('\n');
const captured = (name: string): string => readFileSync(join(CAPTURES, name), 'utf8');
const comparable = (lines: readonly string[]): string[] => lines.map(line => line.replace(/\s+/g, ' ').trim()).filter(line => line !== '' && !/^-[- ]*$/.test(line));

beforeEach(() => {
  restoreProductionDefaults();
  server = new LinuxServer('linux-server', 'ORA', 0, 0);
});

describe('the blocks answered by the real 19.3', () => {
  it.each(['value-types', 'conditions-records-and-into', 'missing-terminator', 'stored-source', 'stored-boolean-functions'])('%s.sql gets the same lines', async name => {
    expect(comparable(await sqlplus(`set pages 100 lines 160\n${captured(`${name}.sql`)}`))).toEqual(comparable(captured(`${name}.txt`).split('\n')));
  });
});

describe('what stays accepted', () => {
  it('WITNESS: booleans, a cursor record and a dynamic block that are well formed run', async () => {
    const lines = await sqlplus([
      'set serveroutput on feedback off',
      "declare b boolean := 1 = 1; n number; begin select 7 into n from dual; if b and n > 6 then dbms_output.put_line('yes'); end if;",
      "for r in (select dummy as d from dual) loop dbms_output.put_line(r.d); end loop; execute immediate 'begin null; end;'; end;", '/',
    ].join('\n'));
    expect(comparable(lines)).toEqual(['yes', 'X']);
  });
});
