/**
 * Measured on a real 19.3 (container ora19). fixtures/oracle-19-3-mutating-tables holds what was typed at SQL*Plus and what the real server answered: a row trigger, or a function called by the statement, may not
 * read nor change the table being changed (ORA-04091), except before a single-row INSERT ... VALUES; an autonomous transaction reads the committed rows and meets ORA-00060 on the row being changed; ON DELETE CASCADE
 * and SET NULL fire the triggers of the child tables, down to the grandchildren; a foreign key is checked once the whole statement is applied, also when a table references itself; ORA-04095.
 *
 * Discriminated in a worktree at HEAD: 5 of 6 cases fail before. The one that passes either way is the WITNESS (a statement trigger, and a row trigger on another table, may read the table).
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { restoreProductionDefaults } from '../../support/productionDefaults';

const CAPTURES = join(__dirname, 'fixtures', 'oracle-19-3-mutating-tables');

let server: LinuxServer;

const sqlplus = async (script: string): Promise<string[]> =>
  String(await server.executeCommand(`su - oracle -c "sqlplus -s / as sysdba" <<'EOF'\n${script}\nEOF`)).split('\n');
const captured = (name: string): string => readFileSync(join(CAPTURES, name), 'utf8');
const comparable = (lines: readonly string[]): string[] => lines.map(line => line.replace(/\s+/g, ' ').trim()).filter(line => line !== '' && !/^-[- ]*$/.test(line));

beforeEach(() => {
  restoreProductionDefaults();
  server = new LinuxServer('linux-server', 'ORA', 0, 0);
});

describe('the statements answered by the real 19.3', () => {
  it.each(['mutating-table', 'mutating-for-every-row', 'cascaded-deletes', 'keys-checked-at-the-end', 'key-to-the-same-table'])('%s.sql gets the same lines', async name => {
    expect(comparable(await sqlplus(`set pages 100 lines 160\n${captured(`${name}.sql`)}`))).toEqual(comparable(captured(`${name}.txt`).split('\n')));
  });
});

describe('what stays accepted', () => {
  it('WITNESS: a statement trigger and a trigger on another table read the table', async () => {
    const lines = await sqlplus([
      'set serveroutput on',
      'create table system.wt (id number);', 'create table system.wu (id number);',
      "create trigger system.wts after insert on system.wt declare n number; begin select count(*) into n from system.wt; dbms_output.put_line('statement ' || n); end;", '/',
      "create trigger system.wur before insert on system.wu for each row declare n number; begin select count(*) into n from system.wt; dbms_output.put_line('other ' || n); end;", '/',
      'insert into system.wt select level from dual connect by level < 4;', 'insert into system.wu select 1 from dual;',
    ].join('\n'));
    expect(comparable(lines).filter(line => /^(statement|other) /.test(line))).toEqual(['statement 3', 'other 3']);
  });
});
