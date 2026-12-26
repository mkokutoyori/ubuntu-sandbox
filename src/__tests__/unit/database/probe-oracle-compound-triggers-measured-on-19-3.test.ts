/**
 * Measured on a real 19.3 (container ora19). fixtures/oracle-19-3-compound-triggers holds what was typed at SQL*Plus and what the real server answered: REFERENCING renames NEW and OLD in the body and in WHEN;
 * a compound trigger keeps one state per statement and per event (MERGE opens two), shared by its timing sections and reset by the next statement; PLS-00103, PLS-00113, PLS-00363, PLS-00676, PLS-00679,
 * ORA-25026 and ORA-25028; DBA_TRIGGERS says COMPOUND and flags the declared timing points; a record of a collection is inserted with VALUES collection(i).
 * Not reproduced: on the real server UPDATING('N') answers TRUE in the insert branch of a MERGE whose update branch sets N; the MERGE of the script sets another column.
 *
 * Discriminated by stashing the engine changes: 2 of 3 cases fail before. The one that passes either way is the WITNESS (an ordinary trigger with a WHEN clause).
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { restoreProductionDefaults } from '../../support/productionDefaults';

const CAPTURES = join(__dirname, 'fixtures', 'oracle-19-3-compound-triggers');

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
  it.each(['sections-and-names', 'shared-state'])('%s.sql gets the same lines', async name => {
    expect(comparable(await sqlplus(`set pages 100 lines 160\n${captured(`${name}.sql`)}`))).toEqual(comparable(captured(`${name}.txt`).split('\n')));
  });
});

describe('what an ordinary trigger keeps', () => {
  it('WITNESS: NEW and OLD keep their names without REFERENCING', async () => {
    const lines = await sqlplus([
      'set serveroutput on', 'create table system.wt (n number);', 'insert into system.wt values (1);',
      "create trigger system.wtr before update on system.wt for each row when (new.n > old.n) begin dbms_output.put_line('row ' || :old.n || ' ' || :new.n); end;", '/',
      'update system.wt set n = 2;', 'update system.wt set n = 0;',
    ].join('\n'));
    expect(comparable(lines).filter(line => line.startsWith('row '))).toEqual(['row 1 2']);
  });
});
