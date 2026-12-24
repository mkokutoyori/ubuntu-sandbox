/**
 * Probe - the identity of a cursor as Oracle Free 23.26 gives it (fixtures/oracle-23.26-sql-identity, run with
 * `sqlplus -s / as sysdba @script < /dev/null` and read with `cat -A`).
 *
 * SQL_ID and HASH_VALUE come from the MD5 of the text exactly as the client sent it followed by one NUL byte: bytes 8 to 15 of
 * the digest read as two little-endian 32-bit words give a 64-bit value written in 13 base-32 digits over
 * `0123456789abcdfghjkmnpqrstuvwxyz`, and HASH_VALUE is the low word. Every measured identity was recomputed from its text
 * this way: leading blanks, a blank before the terminator, a newline and a tab all change the identity, and the case of the
 * keywords too. SQL_TEXT holds the first 1000 characters with newlines and tabs written as blanks, SQL_FULLTEXT the whole text
 * as sent. Only shareable cursors stay in the shared pool: queries, INSERT, UPDATE, DELETE, MERGE, LOCK TABLE,
 * SET TRANSACTION and EXPLAIN PLAN, with COMMAND_TYPE 3, 2, 6, 7, 189, 26, 48 and 50; CREATE, ALTER, GRANT, TRUNCATE,
 * COMMENT, COMMIT, ROLLBACK, SAVEPOINT and ALTER SESSION leave nothing in V$SQL. V$SQLTEXT cuts the text into pieces of 64
 * characters (18 for a 1109-character statement) with newlines as blanks, V$SQLTEXT_WITH_NEWLINES keeps them, and the name
 * V$SQL_TEXT does not exist. Two identities measured outside the fixtures are pinned on the function itself: an anonymous
 * block as SQL*Plus sends it after `/`, and the text SQL*Plus builds for `exec null`.
 *
 * The probe replays each script and compares the screens line for line, the `Help: https://docs.oracle.com/error-help/...`
 * lines dropped (19c prints none) and the 23ai wording of ORA-00942 (the object named) reduced to the catalogue's 19c text.
 *
 * Discriminated with `git stash`: 4 of the 5 cases fail before the change. Run on a copy without the function case, 3 of the 4
 * screens fail (identity: SQL_IDs from a private hash, HASH_VALUE absent and the leading blanks trimmed; kinds: every DDL and
 * transaction statement listed, COMMAND_TYPE empty; pieces: V$SQLTEXT did not exist while V$SQL_TEXT did), and the function
 * case cannot pass, `sqlIdentity` not existing before. The witness passes either way: the executions of one cursor were already
 * counted against its text.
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
import { sqlIdentity } from '@/database/oracle/views/sqlId';

const FIXTURES = join(__dirname, 'fixtures', 'oracle-23.26-sql-identity');

let server: LinuxServer;

beforeEach(() => {
  EquipmentRegistry.getInstance().clear(); resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); resetAllOracleInstances(); Logger.reset();
  server = new LinuxServer('linux-server', 'DB');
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

describe('the identity of a cursor, as Oracle 23.26 gives it', () => {
  it('WITNESS: the executions of one text are counted on its cursor', async () => {
    expect(await run('witness')).toEqual(captured('witness'));
  }, 60_000);

  it('SQL_ID and HASH_VALUE come from the text as sent; SQL_TEXT on one line, SQL_FULLTEXT as sent', async () => {
    expect(await run('identity')).toEqual(captured('identity'));
  }, 60_000);

  it('only shareable cursors stay in V$SQL, each with its COMMAND_TYPE', async () => {
    expect(await run('kinds')).toEqual(captured('kinds'));
  }, 60_000);

  it('SQL_TEXT keeps 1000 characters, V$SQLTEXT cuts 64-character pieces, V$SQL_TEXT does not exist', async () => {
    expect(await run('pieces')).toEqual(captured('pieces'));
  }, 60_000);

  it('the identity of an anonymous block and of the text EXEC builds', () => {
    expect(sqlIdentity('begin\n  null; -- q83f\nend;')).toEqual({ sqlId: '7bmsgp2tw8w05', hashValue: 3015995397 });
    expect(sqlIdentity('BEGIN null; END;\n')).toEqual({ sqlId: '1dpdukwxc641b', hashValue: 985862187 });
    expect(sqlIdentity("BEGIN dbms_output.put_line('q83j'); END;\n")).toEqual({ sqlId: '2gx4d2qafqkca', hashValue: 2498447754 });
  });
});
