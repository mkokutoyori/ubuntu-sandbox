/**
 * Probe - the SYS base tables are read through SELECT ANY DICTIONARY or a grant on them, GLOBAL_NAME names the container, and a
 * session opened through a PDB service lands in that PDB. Measured on Oracle Free 23.26 (fixtures/oracle-23.26-sys-base-tables,
 * run with `sqlplus -s / as sysdba @script < /dev/null`; login.sql with `sqlplus -s u77s/u77s@localhost:1521/FREEPDB1 @login.sql`).
 *
 * SYS.OBJ$, TAB$, COL$, IND$, TS$, AUD$, USER$ and USER_HISTORY$ answer ORA-00942 to a user holding only CREATE SESSION,
 * SELECT_CATALOG_ROLE or SELECT ANY TABLE; SELECT ANY DICTIONARY reads all of them but USER$ and USER_HISTORY$, which answer
 * ORA-01031 (23.26 wording ORA-41900), to SYSTEM too; a direct `GRANT SELECT ON SYS.OBJ$` reads it, and its REVOKE takes it back.
 * EXPLAIN PLAN applies the same rule except that exclusion: SYS.USER$ is explained for a holder of SELECT ANY DICTIONARY.
 * `desc sys.obj$` by an unprivileged user is ORA-04043. GLOBAL_NAME is one VARCHAR2(4000) column holding the database name in
 * CDB$ROOT and the PDB name inside a PDB, through SYS.GLOBAL_NAME too. A session opened with `user/password@host:1521/FREEPDB1`,
 * by CONNECT or on the command line, is in FREEPDB1 (CON_NAME, GLOBAL_NAME, SYS_CONTEXT('USERENV','CON_NAME')).
 *
 * The capture ran on one machine, where the simulator serves a local identifier in memory, so the service cases are replayed
 * in a lab of two servers too, db1 (10.0.0.2) serving the database and db2 (10.0.0.1) running SQL*Plus, where the session is
 * opened by a Logon call on the wire and only the server can put it in the PDB; SHOW CON_NAME then asks the server, and the
 * column description (type, length, precision, scale) crosses the wire with the rows, so GLOBAL_NAME is 80 columns wide there too.
 *
 * The probe replays each script with FREEPDB1 renamed ORCLPDB1 (and the database name FREE read as ORCL) and compares the screens
 * after these reductions: the `Help: https://docs.oracle.com/error-help/...` lines are dropped (19c prints none); a tab is
 * expanded to the next multiple of eight columns (23.26 pads with tabs, SET TAB ON); an ORA-00942 line keeps its code only and
 * ORA-41900 is read as ORA-01031; `ORA-04043: Object x does not exist.` is read as the 19c `ORA-04043: object x does not exist`.
 *
 * Discriminated with `git stash`: the six cases below the witness fail before the change (every SYS base table was readable by
 * anyone and the GRANT on one was refused with ORA-00942; GLOBAL_NAME answered ORA-00942; a session opened by CONNECT through a
 * PDB service stayed in CDB$ROOT, on one machine and over the wire; on the command line the client moved itself with an ALTER
 * SESSION, but GLOBAL_NAME was missing; over the wire SHOW CON_NAME read the client's own state and every column arrived as a
 * bare type name, so its width came from the data). The witness passes either way: SELECT ANY DICTIONARY reads OBJ$, TAB$, COL$, IND$, TS$
 * and AUD$, SYS reads USER$, and SYS moves into the PDB with ALTER SESSION SET CONTAINER.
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

const FIXTURES = join(__dirname, 'fixtures', 'oracle-23.26-sys-base-tables');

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

const screen = (text: string): string[] => text.replace(/\s+$/, '').split('\n')
  .filter(line => !line.startsWith('Help: https://docs.oracle.com/error-help/'))
  .map(line => expandTabs(line).replace(/ +$/, ''))
  .map(line => line.replace(/^ORA-00942: .*$/, 'ORA-00942').replace(/^ORA-(?:41900|01031): .*$/, 'ORA-01031')
    .replace(/^ORA-04043: Object (.*) does not exist\.$/, 'ORA-04043: object $1 does not exist'));

const captured = (name: string): string[] =>
  screen(readFileSync(join(FIXTURES, `${name}.out`), 'utf8').replace(/FREEPDB1/g, 'ORCLPDB1')).map(line => (line === 'FREE' ? 'ORCL' : line));

const script = (name: string, host: string): string =>
  readFileSync(join(FIXTURES, `${name}.sql`), 'utf8').replace(/FREEPDB1/g, 'ORCLPDB1').replace(/@localhost:/g, `@${host}:`);

const run = async (server: LinuxServer, name: string, host = 'localhost'): Promise<string[]> => {
  server.writeTextFile(`/tmp/${name}.sql`, script(name, host));
  return screen(String(await server.executeCommand(`sqlplus -s / as sysdba @/tmp/${name}.sql`)));
};

describe('SYS base tables, GLOBAL_NAME and the container of a PDB service, as Oracle 23.26 answers them', () => {
  it('WITNESS: SELECT ANY DICTIONARY reads the base tables, SYS reads USER$ and moves into the PDB', async () => {
    expect(await run(db1, 'witness')).toEqual(captured('witness'));
  }, 60_000);

  it('CREATE SESSION, SELECT_CATALOG_ROLE and SELECT ANY TABLE answer ORA-00942, USER$ and USER_HISTORY$ ORA-01031 under SELECT ANY DICTIONARY', async () => {
    expect(await run(db1, 'access')).toEqual(captured('access'));
  }, 60_000);

  it('a grant on SYS.OBJ$ reads it and its revoke takes it back', async () => {
    expect(await run(db1, 'grant')).toEqual(captured('grant'));
  }, 60_000);

  it('GLOBAL_NAME names the database in CDB$ROOT and the PDB inside it, and an unprivileged DESCRIBE of SYS.OBJ$ is ORA-04043', async () => {
    expect(await run(db1, 'global')).toEqual(captured('global'));
  }, 60_000);

  it('CONNECT through a PDB service lands in that PDB on the same machine', async () => {
    expect(await run(db1, 'service-setup')).toEqual(captured('service-setup'));
    expect(await run(db1, 'service')).toEqual(captured('service'));
  }, 60_000);

  it('CONNECT through a PDB service lands in that PDB over Oracle Net', async () => {
    expect(await run(db1, 'service-setup')).toEqual(captured('service-setup'));
    expect(await run(db2, 'service', '10.0.0.2')).toEqual(captured('service'));
  }, 60_000);

  it('a command-line login through a PDB service lands in that PDB over Oracle Net', async () => {
    expect(await run(db1, 'service-setup')).toEqual(captured('service-setup'));
    db2.writeTextFile('/tmp/login.sql', script('login', '10.0.0.2'));
    expect(screen(String(await db2.executeCommand('sqlplus -s u77s/u77s@10.0.0.2:1521/ORCLPDB1 @/tmp/login.sql')))).toEqual(captured('login'));
  }, 60_000);
});
