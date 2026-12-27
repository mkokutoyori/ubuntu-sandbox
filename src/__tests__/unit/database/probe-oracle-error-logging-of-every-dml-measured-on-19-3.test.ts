/**
 * Measured on a real 19.3 (container ora19). fixtures/oracle-19-3-error-logging-of-every-dml holds what was typed at SQL*Plus and what the real server answered: LOG ERRORS on UPDATE, DELETE, MERGE and each INTO
 * of INSERT ALL (operation, tag, new or old values, ROWID, limit, rows kept), the value logged when an expression fails, the errors of the clause itself (ORA-30645, ORA-30652, ORA-00903), a row refused by a trigger,
 * :OLD of an INSERT and :NEW of a DELETE read as NULL, ORA-04084 raised by a DELETE that assigns :NEW, and the owner and tablespace DBMS_ERRLOG gives the log table.
 *
 * Discriminated in a worktree at HEAD: 5 of 6 cases fail before. The one that passes either way is the WITNESS (LOG ERRORS on a single INSERT).
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { restoreProductionDefaults } from '../../support/productionDefaults';

const CAPTURES = join(__dirname, 'fixtures', 'oracle-19-3-error-logging-of-every-dml');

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
  it.each(['update-and-delete', 'merge-and-multi-insert', 'rejected-values', 'limits-and-syntax', 'triggers'])('%s.sql gets the same lines', async name => {
    expect(comparable(await sqlplus(`set pages 100 lines 160\n${captured(`${name}.sql`)}`))).toEqual(comparable(captured(`${name}.txt`).split('\n')));
  });
});

describe('what stays accepted', () => {
  it('WITNESS: a single INSERT logs the row it refuses', async () => {
    const lines = await sqlplus([
      'set heading off feedback off', 'create table zw (a number not null);', "exec dbms_errlog.create_error_log('ZW')",
      "insert into zw values (null) log errors ('w') reject limit unlimited;", 'select ora_err_number$, ora_err_optyp$, ora_err_tag$ from err$_zw;', 'drop table err$_zw purge;', 'drop table zw purge;',
    ].join('\n'));
    expect(comparable(lines).join(' ')).toBe('1400 I w');
  });
});
