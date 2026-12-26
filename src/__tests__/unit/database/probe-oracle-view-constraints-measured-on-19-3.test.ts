/**
 * Measured on a real 19.3 (container ora19). fixtures/oracle-19-3-view-constraints holds what was typed at SQL*Plus and what the real server answered: constraints of a view (ALTER VIEW ADD | MODIFY | DROP, CREATE VIEW with
 * its columns, DBA_CONSTRAINTS and DBA_CONS_COLUMNS, foreign keys from and to a view, DROP VIEW CASCADE CONSTRAINTS), DBA_TRIGGER_COLS with the use of each column, triggers whose action is CALL,
 * DROP COLUMN of a column that a virtual column reads (ORA-54031),
 * a generated name SYS_Cnnnnnn that skips those a restored database already holds, and EXECUTE IMMEDIATE of a query with no INTO, which opens it and fetches nothing (SQL%ROWCOUNT 0, NEXTVAL not drawn, ORA-01008 without USING).
 * Left out: the caret of ORA-25158 (RELY foreign key on a NORELY key), which the server puts inside the word REFERENCES.
 *
 * Discriminated by stashing the engine changes: 8 of 9 cases fail before. The one that passes either way is the WITNESS (a constraint of a table reads the same in the dictionary).
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { generatedConstraintName } from '@/database/oracle/storage/ConstraintHolders';
import { OracleStorage } from '@/database/oracle/OracleStorage';
import { restoreProductionDefaults } from '../../support/productionDefaults';

const CAPTURES = join(__dirname, 'fixtures', 'oracle-19-3-view-constraints');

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
  it.each(['what-the-server-says', 'names-and-keys', 'referenced-from-views', 'trigger-columns', 'call-triggers', 'columns-of-virtual-columns'])('%s.sql gets the same lines', async name => {
    expect(comparable(await sqlplus(captured(`${name}.sql`)))).toEqual(comparable(captured(`${name}.txt`).split('\n')));
  });
});

describe('what a view constraint leaves alone', () => {
  it('a failed CREATE VIEW with constraints leaves no view behind', async () => {
    const lines = await sqlplus(['create view system.vv (x unique disable, constraint vq unique (nope) disable) as select dummy from dual;', "select 'n ' || count(*) from dba_views where view_name = 'VV';"].join('\n'));
    expect(comparable(lines).filter(line => /^(?:n \d|ORA-)/.test(line))).toEqual(['ORA-00904: "NOPE": invalid identifier', 'n 0']);
  });

  it('WITNESS: a constraint of a table reads the same in the dictionary', async () => {
    const lines = await sqlplus(['create table system.wt (a number constraint wpk primary key);', "select 'c ' || constraint_type || ' ' || status || ' ' || nvl(view_related, '-') from dba_constraints where constraint_name = 'WPK';"].join('\n'));
    expect(comparable(lines).filter(line => /^c /.test(line))).toEqual(['c P ENABLED -']);
  });

  it('a generated name skips the ones a restored database already holds', () => {
    const storage = new OracleStorage();
    storage.createTable({ schema: 'SYSTEM', name: 'RESTORED', columns: [], rowCount: 0, constraints: [{ name: 'SYS_C0010000', type: 'PRIMARY_KEY', columns: [] }] });
    let next = 0;
    expect(generatedConstraintName(storage, () => next++)).toBe('SYS_C0010001');
  });
});
