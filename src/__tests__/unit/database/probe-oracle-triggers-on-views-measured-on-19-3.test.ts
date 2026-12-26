/**
 * Measured on a real 19.3 (container ora19). fixtures/oracle-19-3-triggers-on-views holds what was typed at SQL*Plus and what the real server answered: INSERT ... SELECT into a view with an INSTEAD OF trigger
 * fires it for each row; INSERT ALL refuses any view (ORA-01702); MERGE goes through an updatable view (renamed columns, WHERE, WITH CHECK OPTION, privileges on the view) and is refused with ORA-38106,
 * ORA-42399 or ORA-01446; in every branch of a MERGE, UPDATING('col') is true for the columns its update clause sets.
 * Left out: on the real server a MERGE ... INSERT VALUES without a column list into a view with a computed column ends the session (ORA-03113).
 *
 * Discriminated by stashing the engine changes: 3 of 4 cases fail before. The one that passes either way is the WITNESS (INSERT ... VALUES through the trigger, MERGE into a table).
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { restoreProductionDefaults } from '../../support/productionDefaults';

const CAPTURES = join(__dirname, 'fixtures', 'oracle-19-3-triggers-on-views');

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
  it.each(['selected-into-a-view', 'not-appropriate-here', 'merge-through-a-view'])('%s.sql gets the same lines', async name => {
    expect(comparable(await sqlplus(`set pages 100 lines 160\n${captured(`${name}.sql`)}`))).toEqual(comparable(captured(`${name}.txt`).split('\n')));
  });
});

describe('what was already accepted', () => {
  it('WITNESS: INSERT ... VALUES fires the INSTEAD OF trigger and MERGE changes a table', async () => {
    const lines = await sqlplus([
      'set serveroutput on', 'create table system.wt (id number, n number);', 'create view system.wv as select id, n from system.wt;',
      "create trigger system.wtr instead of insert on system.wv for each row begin dbms_output.put_line('row ' || :new.id); insert into system.wt values (:new.id, 1); end;", '/',
      'insert into system.wv values (1, 5);', 'merge into system.wt using dual on (wt.id = 1) when matched then update set n = 7;', "select 'n ' || n from system.wt;",
    ].join('\n'));
    expect(comparable(lines).filter(line => /^(?:row|n) \d/.test(line))).toEqual(['row 1', 'n 7']);
  });
});
