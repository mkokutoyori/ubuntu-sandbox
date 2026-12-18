/**
 * Probe - the cursor of a session as Oracle Free 23.26 shows it in V$SQL and V$SESSION
 * (fixtures/oracle-23.26-session-cursor, run with `sqlplus -s / as sysdba @script < /dev/null`, each script tagged with its
 * own marker so that no earlier cursor pollutes the listing).
 *
 * V$SQL. An anonymous block is a cursor of COMMAND_TYPE 47 whose text is the block exactly as sent, final `;` included and no
 * newline after it. EXEC sends `BEGIN <statement>; END;` followed by a newline: the blanks after the keyword are dropped, one
 * final `;` is removed and the blanks before it are kept (`execute  null /* i86h *\/  ;` is a 30-character text). CALL is a
 * cursor of COMMAND_TYPE 170 holding the text without its `;`, and `/` after it runs it again (PARSE_CALLS 2, EXECUTIONS 2).
 * A statement that fails at parse leaves no cursor (ORA-00942, ORA-00904, ORA-06550 of a block that does not compile); one
 * that fails while it runs keeps its cursor with one execution (ORA-01476, ORA-20086 raised by an EXEC). EXEC leaves the
 * SQL buffer as it was: LIST still shows the query before it and `/` runs that query again, where CALL replaces it.
 *
 * V$SESSION. During a call the session is ACTIVE, SQL_ID and SQL_HASH_VALUE name the statement running, SQL_CHILD_NUMBER is 0,
 * SQL_EXEC_START is set and SQL_EXEC_ID is 16777216 plus the executions that cursor already had; PREV_* name the statement of
 * the call before, with its start and its execution id. Watched from another session between two calls, the session is
 * INACTIVE, PREV_* still name the last statement parsed and SQL_EXEC_START / SQL_EXEC_ID are empty. SQL_ID is kept after a
 * query that returned exactly one row (child 0) and after ALTER TABLE (child empty); it is cleared after a query of two rows, a
 * block, CALL, CREATE TABLE and a statement that failed while it ran. COMMIT and a statement that fails at parse open no
 * cursor: SQL_ID is cleared and PREV_* stay on the statement before.
 *
 * The probe replays each script and compares the screens line for line, the `Help: https://docs.oracle.com/error-help/...`
 * lines dropped (19c prints none) and the 23ai wording of ORA-00942 (the object named) reduced to the catalogue's 19c text.
 * The idle session is watched by a second `sqlplus` started with HOST from the script itself, on the same machine.
 *
 * Discriminated with `git stash`: 6 of the 7 cases fail before the change. Run on a copy without the function case, 5 of the
 * 6 screens fail (buffer: LIST showed `exec null` and `/` ran it again; current: SQL_ID and PREV_SQL_ID empty,
 * SQL_HASH_VALUE 0; cursors: no block, no EXEC text and no CALL in V$SQL; fails: the failed parses listed with no execution
 * and the failure at run time with none, the EXEC that raised absent; idle: the session ACTIVE and every cursor column
 * empty), and the function case cannot pass, `anonymousBlockOfExecute` not existing before. The witness passes either way: two runs of one query were already counted
 * on one cursor and the session reading itself is ACTIVE.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { readFileSync } from 'fs';
import { join } from 'path';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { resetCounters, MACAddress } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';
import { EquipmentRegistry } from '@/network/equipment/EquipmentRegistry';
import { resetAllOracleInstances } from '@/terminal/commands/database';
import { ORACLE_ERRORS } from '@/database/oracle/OracleConfig';
import { anonymousBlockOfExecute } from '@/database/oracle/cursor/cursorLifecycle';
import { sqlIdentity } from '@/database/oracle/views/sqlId';

const FIXTURES = join(__dirname, 'fixtures', 'oracle-23.26-session-cursor');

let server: LinuxServer;

beforeEach(() => {
  EquipmentRegistry.getInstance().clear(); resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); resetAllOracleInstances(); Logger.reset();
  server = new LinuxServer('linux-server', 'DB');
  server.writeTextFile('/tmp/m86watch.sql', readFileSync(join(FIXTURES, 'watch.sql'), 'utf8'));
});

const nineteenC = (line: string): string => (line.startsWith('ORA-00942: ') ? ORACLE_ERRORS.ORA_00942 : line);

const screen = (text: string): string[] => text.replace(/\n+$/, '').split('\n')
  .filter(line => !line.startsWith('Help: https://docs.oracle.com/error-help/'))
  .map(nineteenC);

const captured = (name: string): string[] => screen(readFileSync(join(FIXTURES, `${name}.out`), 'utf8'));

const run = async (name: string): Promise<string[]> => {
  server.writeTextFile(`/tmp/${name}.sql`, readFileSync(join(FIXTURES, `${name}.sql`), 'utf8'));
  return screen(String(await server.executeCommand(`sqlplus -s / as sysdba @/tmp/${name}.sql`)));
};

describe('the cursor of a session, as Oracle 23.26 shows it', () => {
  it('WITNESS: two runs of one query count on one cursor, and the session reading itself is ACTIVE', async () => {
    expect(await run('witness')).toEqual(captured('witness'));
  }, 60_000);

  it('during a call, SQL_ID names the statement running and PREV_SQL_ID the one before', async () => {
    expect(await run('current')).toEqual(captured('current'));
  }, 60_000);

  it('a block, the text EXEC sends and CALL are cursors of V$SQL, with their parse calls', async () => {
    expect(await run('cursors')).toEqual(captured('cursors'));
  }, 60_000);

  it('a failed parse leaves no cursor, a failure while running keeps one execution', async () => {
    expect(await run('fails')).toEqual(captured('fails'));
  }, 60_000);

  it('between two calls the session is INACTIVE and keeps or releases its cursor by statement', async () => {
    expect(await run('idle')).toEqual(captured('idle'));
  }, 120_000);

  it('EXEC leaves the SQL buffer to the statement before it, CALL replaces it', async () => {
    expect(await run('buffer')).toEqual(captured('buffer'));
  }, 60_000);

  it('the block EXEC sends keeps the blanks before the final semicolon', () => {
    expect(anonymousBlockOfExecute('execute  null /* i86h */  ;')).toBe('BEGIN null /* i86h */  ; END;\n');
    expect(anonymousBlockOfExecute('exec null /* i86g */')).toBe('BEGIN null /* i86g */; END;\n');
    expect(sqlIdentity('BEGIN null /* i86h */  ; END;\n')).toEqual({ sqlId: 'fwhjwn00jsj3c', hashValue: 18629740 });
    expect(anonymousBlockOfExecute('select 1 from dual')).toBeNull();
  });
});
