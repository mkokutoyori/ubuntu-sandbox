/**
 * Measured on a real 19.3 (container ora19). fixtures/oracle-19-3-dbms-session holds what was typed at SQL*Plus and what the real server answered.
 * DBMS_SESSION enables roles, sets NLS, resets packages at the end of the call, names and finds sessions, traces them, lists contexts; SET ROLE is refused inside a definer-rights unit;
 * a SYSDBA session starts with no role; the constants of the supplied packages are read in PL/SQL; TO_CHAR with an X model keeps the zeros its model asks for;
 * a MAX, a GROUP BY and a window result keep the date type of what they read;
 * DROP MATERIALIZED VIEW LOG on a table that does not exist answers ORA-00942.
 *
 * Discriminated in a worktree at the previous commit: 10 of 11 cases fail before. Passes either way: the WITNESS (a context set and read back).
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { restoreProductionDefaults } from '../../support/productionDefaults';

const CAPTURES = join(__dirname, 'fixtures', 'oracle-19-3-dbms-session');

let server: LinuxServer;

const sqlplus = async (script: string): Promise<string[]> =>
  String(await server.executeCommand(`su - oracle -c "sqlplus -s / as sysdba" <<'EOF'\nset pages 100 lines 160\n${script}\nEOF`)).split('\n');
const captured = (name: string): string => readFileSync(join(CAPTURES, name), 'utf8');
const comparable = (lines: readonly string[]): string[] => lines
  .map(line => line.replace(/\s+/g, ' ').trim())
  .filter(line => line !== '' && !/^-[- ]*$/.test(line));

beforeEach(() => {
  restoreProductionDefaults();
  server = new LinuxServer('linux-server', 'ORA', 0, 0);
});

describe('DBMS_SESSION and the constants of the supplied packages', () => {
  it.each([
    'enabled-roles', 'every-routine', 'sql-trace-and-deferred-reset', 'deferred-edition-and-schema', 'set-role-syntax', 'package-constants', 'hexadecimal-and-fill-mode-widths',
    'duplicate-and-missing-mview-logs', 'aggregates-and-windows-keep-their-type',
  ])('%s.sql gets the lines of the real 19.3', async (name) => {
    expect(comparable(await sqlplus(captured(`${name}.sql`)))).toEqual(comparable(captured(`${name}.txt`).split('\n')));
  });

  it('a malformed session identifier ends with the process and session that asked', async () => {
    const lines = comparable(await sqlplus("exec if dbms_session.is_session_alive('zorg') then null; end if;"));
    expect(lines).toContain('ORA-00022: invalid session ID; access denied');
    expect(lines.at(-2)).toMatch(/^Process ID: \d+$/);
    expect(lines.at(-1)).toMatch(/^Session ID: \d+ Serial number: \d+$/);
  });

  it('WITNESS: a context set by its own procedure is read back', async () => {
    const lines = comparable(await sqlplus([
      'create or replace context zctx using sys.zsetc;',
      "create or replace procedure zsetc is begin dbms_session.set_context('zctx','a1','v1'); end;\n/",
      'exec zsetc', "select sys_context('zctx','a1') from dual;",
    ].join('\n')));
    expect(lines.at(-1)).toBe('v1');
  });
});
