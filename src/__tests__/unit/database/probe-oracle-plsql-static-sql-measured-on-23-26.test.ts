/**
 * Probe - the text under which PL/SQL sends its static SQL, and the session cursor while a block runs, measured on Oracle Free
 * 23.26 (fixtures/oracle-23.26-plsql-static-sql, run once each with `sqlplus -s / as sysdba @script < /dev/null`; every SQL_ID
 * of the captures was recomputed from the candidate text, which is how the trailing blanks below were settled).
 *
 * The text of a static statement is the source uppercased outside string literals, quoted identifiers and hints (a hint keeps
 * its case: `SELECT /*+ FULL(t88t) *\/ COUNT(*)`); a comment becomes one blank; each run of blanks and newlines becomes one
 * blank; the leading blank goes and a trailing one stays; the INTO list of a SELECT goes. A PL/SQL variable, a record field
 * (`r.n`), a cursor parameter and a collection element (`a(j)`, `a(2)`, `a(i)`) become `:Bn` followed by one blank, which a
 * blank of the source then joins (`VALUES (:B1 , 'ins')`, `N=:B1 +1 `); a SQL*Plus bind becomes `:Bn` with no blank
 * (`N=:B1+1`). The SQL*Plus binds are numbered first, then the variables; within each group, the name whose LAST occurrence
 * comes latest takes the lowest number, and a name keeps its number (`S = :B1 AND N < :B2 AND S = :B1 `,
 * `UPPER(:B2 ) AND N <> :B1 `, `S = :B2 AND N = :B1 AND S = :B3 ` for `:x`, `:y`, `v`). RETURNING keeps its keyword as written
 * (`RETURN N INTO :O0 `), drops BULK COLLECT and numbers its targets `:O0 ,:O1 `. EXECUTE IMMEDIATE keeps its text as written;
 * COMMIT, ROLLBACK TO and SAVEPOINT leave no cursor. While a block runs, V$SESSION.SQL_ID is the inner statement being executed
 * and PREV_SQL_ID the last statement that completed (the one before the block for the first inner statement, then the previous
 * inner statement); after the block, PREV_SQL_ID is the block.
 *
 * Discriminated with `git stash`: the five cases below the witness fail before the change (V$SQL held the statement with the
 * values of the variables inlined and the source's comments and blanks, a record field in a DML statement was ORA-00904
 * `"R"."S"`, RETURN was not a keyword of the returning clause, EXECUTE IMMEDIATE was stored with its USING values, and the
 * block stayed the session cursor for its whole run, PREV_SQL_ID unchanged). The witness passes either way: top-level
 * statements keep their text as typed, comments and blanks included.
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

const FIXTURES = join(__dirname, 'fixtures', 'oracle-23.26-plsql-static-sql');

let server: LinuxServer;

beforeEach(() => {
  EquipmentRegistry.getInstance().clear(); resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); resetAllOracleInstances(); Logger.reset();
  server = new LinuxServer('linux-server', 'db1', 0, 0);
  server.powerOn();
});

const screen = (text: string): string[] => text.replace(/\s+$/, '').split('\n').map(line => line.replace(/ +$/, ''));

const captured = (name: string): string[] => screen(readFileSync(join(FIXTURES, `${name}.out`), 'utf8'));

const replay = async (name: string): Promise<string[]> => {
  server.writeTextFile(`/tmp/${name}.sql`, readFileSync(join(FIXTURES, `${name}.sql`), 'utf8'));
  return screen(String(await server.executeCommand(`sqlplus -s / as sysdba @/tmp/${name}.sql`)));
};

describe('PL/SQL static SQL is sent and tracked as Oracle 23.26 sends and tracks it', () => {
  it('WITNESS: a top-level statement keeps its text as typed', async () => {
    expect(await replay('witness')).toEqual(captured('witness'));
  }, 60_000);

  it('the static SQL of a block and of a procedure is normalised, its variables numbered :Bn', async () => {
    expect(await replay('text')).toEqual(captured('text'));
  }, 60_000);

  it('while a block runs, the inner statement is the session cursor and the previous one is PREV_SQL_ID', async () => {
    expect(await replay('session')).toEqual(captured('session'));
  }, 60_000);

  it('RETURNING targets are :On, EXECUTE IMMEDIATE keeps its text, COMMIT and SAVEPOINT leave no cursor', async () => {
    expect(await replay('other')).toEqual(captured('other'));
  }, 60_000);

  it('SQL*Plus binds are numbered before the variables and take no trailing blank', async () => {
    expect(await replay('mix')).toEqual(captured('mix'));
  }, 60_000);

  it('FORALL and collection elements bind, RETURN keeps its keyword and BULK COLLECT is dropped', async () => {
    expect(await replay('coll')).toEqual(captured('coll'));
  }, 60_000);
});
