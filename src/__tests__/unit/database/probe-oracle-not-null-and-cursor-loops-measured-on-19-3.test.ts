/**
 * Measured on a real 19.3 (container ora19). fixtures/oracle-19-3-not-null-and-cursor-loops holds what was typed at SQL*Plus and what the real server answered: a CONSTRAINT name that no
 * constraint follows (ORA-00904, ORA-02263, ORA-00902, ORA-02253), NULL given to a NOT NULL formal or variable (PLS-00567, PLS-00382), the cursor of a FOR loop, its attributes and the
 * ORA-06512 frame the loop adds, an alias spelled like a variable, SCN_TO_TIMESTAMP and TIMESTAMP_TO_SCN refused, a function typed as a statement (PLS-00221), an error text cut at the client buffer, and a job action without its last ';'.
 *
 * Discriminated in a worktree at HEAD: 8 of 9 cases fail before. The one that passes either way is the WITNESS (named constraint, NOT NULL variable given a value, cursor loop).
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { restoreProductionDefaults } from '../../support/productionDefaults';

const CAPTURES = join(__dirname, 'fixtures', 'oracle-19-3-not-null-and-cursor-loops');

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
  it.each(['constraint-clauses', 'not-null-formals', 'cursor-loops', 'loop-frames', 'scheduler-and-forall', 'aliases-and-closed-cursors', 'scn-functions', 'functions-as-statements'])('%s.sql gets the same lines', async name => {
    expect(comparable(await sqlplus(`set pages 100 lines 160\n${captured(`${name}.sql`)}`))).toEqual(comparable(captured(`${name}.txt`).split('\n')));
  });
});

describe('what stays accepted', () => {
  it('WITNESS: a named constraint, a NOT NULL variable that gets a value and a cursor loop run', async () => {
    const lines = await sqlplus([
      'set serveroutput on feedback off', 'create table zw (a number, constraint zwpk primary key (a));',
      "declare x number not null := 1; cursor c is select dummy from dual; begin x := 2; for r in c loop dbms_output.put_line(r.dummy || x); end loop; end;", '/', 'drop table zw purge;',
    ].join('\n'));
    expect(comparable(lines)).toEqual(['X2']);
  });
});
