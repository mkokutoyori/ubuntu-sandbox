/**
 * Probe - DESCRIBE on a SQL*Plus session opened over Oracle Net asks the server, in one round trip, and answers what it answers
 * on the machine that holds the database. Measured on Oracle Free 23.26 (fixtures/oracle-23.26-describe-over-net, run with
 * `sqlplus -s /nolog @script < /dev/null`, the script connecting to SYSTEM through the listener).
 *
 * A table, a view, a synonym, an object type, a procedure (headed as typed), a function, a package (members by name), a
 * qualified name and a dictionary view are described; a circular synonym answers SP2-0749 with the name as typed, an unknown
 * name ORA-04043, and a sequence, directly, through a synonym or qualified, SP2-0381 followed by an empty line. The roundtrips
 * script reads `SQL*Net roundtrips to/from client` around a query alone and around a query followed by DESCRIBE: on 23.26 the
 * second interval is one round trip longer than the first, for a described table as for an unknown name.
 *
 * The probe replays each script on db1 (10.0.0.2, the database) through `localhost`, and from db2 (10.0.0.1, an instance of its
 * own, where none of the objects exists) through 10.0.0.2, with FREEPDB1 renamed ORCLPDB1, and compares the screens after three
 * reductions: the `Help: https://docs.oracle.com/error-help/...` lines are dropped, trailing blanks are cut and tabs expanded
 * (19c prints no help line; TRIMOUT is outside this probe), and the 23ai wording of ORA-04043 (`Object ... does not exist.`) is
 * read as its 19c text from the catalogue. The round trips are compared as the difference of the two intervals, since the
 * simulator counts one round trip per call where the real client fetches by ARRAYSIZE (TODO.md, SQL*Net counters).
 *
 * Discriminated with `git stash`: the four cases below the witness fail before the change (over Oracle Net every DESCRIBE threw
 * a TypeError on the missing local executor and the whole `sqlplus` command answered `sqlplus: error`; the object resolution
 * read the remote database object held in memory rather than the wire; and SP2-0381 was not followed by its empty line). The
 * witness passes either way: the first script, replayed on the machine that holds the database, never crosses the wire.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { readFileSync } from 'fs';
import { join } from 'path';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { Cable } from '@/network/hardware/Cable';
import { resetCounters, MACAddress } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';
import { EquipmentRegistry } from '@/network/equipment/EquipmentRegistry';
import { resetAllOracleInstances } from '@/terminal/commands/database';
import { ORACLE_ERRORS, oracleError } from '@/database/oracle/OracleConfig';

const FIXTURES = join(__dirname, 'fixtures', 'oracle-23.26-describe-over-net');

let db1: LinuxServer;
let db2: LinuxServer;

beforeEach(async () => {
  EquipmentRegistry.getInstance().clear(); resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); resetAllOracleInstances(); Logger.reset();
  db1 = new LinuxServer('linux-server', 'db1', 0, 0);
  db2 = new LinuxServer('linux-server', 'db2', 0, 0);
  db1.powerOn();
  db2.powerOn();
  new Cable('c').connect(db1.getPort('eth0') as never, db2.getPort('eth0') as never);
  for (const line of ['ip link set eth0 up', 'ip addr add 10.0.0.2/24 dev eth0']) await db1.executeCommand(line);
  for (const line of ['ip link set eth0 up', 'ip addr add 10.0.0.1/24 dev eth0']) await db2.executeCommand(line);
});

const expandTabs = (line: string): string => line.replace(/[^\t]*\t/g, chunk => chunk.slice(0, -1) + ' '.repeat(8 - ((chunk.length - 1) % 8)));

const as19c = (line: string): string => {
  const missing = /^ORA-04043: Object (.+) does not exist\.$/.exec(line);
  return missing === null ? line : oracleError(ORACLE_ERRORS.ORA_04043, missing[1]);
};

const screen = (text: string): string[] => text.replace(/\s+$/, '').split('\n')
  .filter(line => !line.startsWith('Help: https://docs.oracle.com/error-help/'))
  .map(line => as19c(expandTabs(line).replace(/ +$/, '')));

const captured = (name: string): string[] => screen(readFileSync(join(FIXTURES, `${name}.out`), 'utf8'));

const replay = async (server: LinuxServer, name: string, host: string): Promise<string[]> => {
  const script = readFileSync(join(FIXTURES, `${name}.sql`), 'utf8').replace(/FREEPDB1/g, 'ORCLPDB1').replace(/@localhost:/g, `@${host}:`);
  server.writeTextFile(`/tmp/${name}.sql`, script);
  return screen(String(await server.executeCommand(`sqlplus -s / as sysdba @/tmp/${name}.sql`)));
};

const describeCosts = (lines: readonly string[]): number[] => {
  const [alone, before, afterTable, afterMissing] = lines.filter(line => /^\s*\d+$/.test(line)).map(Number);
  return [(afterTable - before) - (before - alone), (afterMissing - afterTable) - (before - alone)];
};

describe('DESCRIBE over Oracle Net, as Oracle 23.26 answers it', () => {
  it('WITNESS: every kind of object, described on the machine that holds the database', async () => {
    expect(await replay(db1, 'describe', 'localhost')).toEqual(captured('describe'));
  }, 60_000);

  it('the same objects, described from another machine through the listener', async () => {
    expect(await replay(db2, 'describe', '10.0.0.2')).toEqual(captured('describe'));
  }, 60_000);

  it('a sequence is not describable, directly, through a synonym or qualified, and an empty line follows', async () => {
    expect(await replay(db1, 'sequence', 'localhost')).toEqual(captured('sequence'));
  }, 60_000);

  it('a sequence described from another machine answers the same', async () => {
    expect(await replay(db2, 'sequence', '10.0.0.2')).toEqual(captured('sequence'));
  }, 60_000);

  it('a DESCRIBE over the wire costs one round trip, found or not', async () => {
    const measured = describeCosts(captured('roundtrips'));
    expect(measured).toEqual([1, 1]);
    expect(describeCosts(await replay(db2, 'roundtrips', '10.0.0.2'))).toEqual(measured);
  }, 60_000);
});
