/**
 * Probe - a SQL*Plus session opened over Oracle Net ends on the server when the client leaves it. Measured on Oracle Free 23.26
 * (fixtures/sqlplus-23.26-disconnect, `sqlplus -s / as sysdba @script < /dev/null`): a user connected through the listener
 * counts one row in V$SESSION while connected, still one after a second CONNECT to the same identifier (the first session
 * is gone), one after DISCONNECT and a new CONNECT, none once SYS connects locally; and `connect / as sysdba` after a
 * remote CONNECT is a bequeath connection to the local instance (CDB$ROOT, where the remote session was in FREEPDB1).
 *
 * The simulator ran that capture on one machine without crossing the wire (a local identifier is served in memory), so
 * the probe replays it as the WITNESS and asks the same questions in a lab of two servers, db1 (10.0.0.2) serving the
 * database and db2 (10.0.0.1) running SQL*Plus with an instance of its own: after DISCONNECT, after a second CONNECT,
 * after EXIT and at the end of the input without EXIT, db1 must count only the sessions still open (the counting
 * session is SYSTEM's own in the first two, SYS's in the last two); a CONNECT without identifier after a remote session
 * must reach db2's instance, where the table created on db1 does not exist. db1 can only learn that a session ended from a Logoff
 * call on the wire, since the client holds no reference to its sessions.
 *
 * Discriminated with `git stash`: the five lab cases fail before the change (SQLPlusSession.disconnect sent no Logoff and
 * left the Oracle Net session open, so db1 kept every remote session; `connect / as sysdba` went on over the remote
 * session, where SYS has no password, and answered ORA-01017). The witness passes either way: it never leaves the machine.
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

const FIXTURES = join(__dirname, 'fixtures', 'sqlplus-23.26-disconnect');
const REMOTE = 'system/oracle@10.0.0.2:1521/ORCL';
const SYSTEM_SESSIONS = "select count(*) from v$session where username = 'SYSTEM';";
const MARKER_TABLES = "select count(*) from dba_tables where table_name = 'ONLY_ON_DB1';";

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

const screen = (text: string): string[] => text.replace(/\s+$/, '').split('\n')
  .filter(line => !line.startsWith('Help: https://docs.oracle.com/error-help/'))
  .map(line => line.replace(/\s+$/, '').replace(/^\t/, '        '));

const sqlplus = async (server: LinuxServer, name: string, lines: readonly string[]): Promise<string[]> => {
  server.writeTextFile(`/tmp/${name}.sql`, `${lines.join('\n')}\n`);
  return screen(String(await server.executeCommand(`sqlplus -s / as sysdba @/tmp/${name}.sql`)));
};

const systemSessionsOnDb1 = async (): Promise<string[]> =>
  sqlplus(db1, 'count', ['set heading off feedback off', SYSTEM_SESSIONS, 'exit']);

describe('a SQL*Plus session opened over Oracle Net ends on the server', () => {
  it('WITNESS: the 23.26 capture, replayed on one machine', async () => {
    db1.writeTextFile('/tmp/witness.sql', readFileSync(join(FIXTURES, 'witness.sql'), 'utf8').replace(/FREEPDB1/g, 'ORCLPDB1'));
    const replayed = screen(String(await db1.executeCommand('sqlplus -s / as sysdba @/tmp/witness.sql')));
    expect(replayed).toEqual(screen(readFileSync(join(FIXTURES, 'witness.out'), 'utf8')));
  });

  it('DISCONNECT logs the remote session off', async () => {
    expect(await sqlplus(db2, 'disc', [
      'set heading off feedback off', `connect ${REMOTE}`, 'disconnect', `connect ${REMOTE}`, SYSTEM_SESSIONS, 'exit',
    ])).toEqual(['', '         1']);
  });

  it('a second CONNECT ends the first remote session', async () => {
    expect(await sqlplus(db2, 'reconnect', [
      'set heading off feedback off', `connect ${REMOTE}`, `connect ${REMOTE}`, SYSTEM_SESSIONS, 'exit',
    ])).toEqual(['', '         1']);
  });

  it('EXIT logs the remote session off', async () => {
    await sqlplus(db2, 'exit', [`connect ${REMOTE}`, 'select 1 from dual;', 'exit']);
    expect(await systemSessionsOnDb1()).toEqual(['', '         0']);
  });

  it('the end of the input logs the remote session off', async () => {
    await sqlplus(db2, 'eof', [`connect ${REMOTE}`, 'select 1 from dual;']);
    expect(await systemSessionsOnDb1()).toEqual(['', '         0']);
  });

  it('a CONNECT without identifier after a remote session reaches the local instance', async () => {
    await sqlplus(db1, 'marker', ['create table system.only_on_db1 (x number);', 'exit']);
    expect(await sqlplus(db2, 'local', [
      'set heading off feedback off',
      `connect ${REMOTE}`, MARKER_TABLES,
      'connect / as sysdba', MARKER_TABLES, 'exit',
    ])).toEqual(['', '         1', '', '         0']);
  });
});
