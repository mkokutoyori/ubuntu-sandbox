/**
 * Probe - the instance names the machine it runs on. Measured on Oracle Free 23.26 (fixtures/oracle-23.26-host-name, run with
 * `sqlplus -s / as sysdba @script < /dev/null` in a container whose hostname is 053d65bd3d7c and address 172.17.0.2):
 * V$INSTANCE.HOST_NAME, SYS_CONTEXT('USERENV','SERVER_HOST'), the MACHINE of a background session, the PROGRAM
 * `oracle@<host> (PMON)` of a background session and of its process, DBA_HIST_DATABASE_INSTANCE.HOST_NAME and the HOST_ID of
 * an alert log line all answer the hostname, HOST_ADDRESS the machine's address; a server process is
 * `oracle@<host> (TNS V1-V3)` for a bequeath session and `oracle@<host>` for one that came through the listener, and the
 * TERMINAL of a background or server process is UNKNOWN. The probe replays the scripts on a LinuxServer given that hostname
 * and that address, with FREEPDB1 renamed ORCLPDB1, and compares the screens after one reduction: a run of tabs and spaces
 * becomes one space, because SQL*Plus 23.26 wrote its padding with tabs (SET TAB ON) where the simulator writes spaces.
 *
 * Discriminated with `git stash`: the server-host case fails before the change (every one of those columns answered
 * `localhost`, `127.0.0.1`, `oracle@ORCL (PMON)` or `pts/0`). The witness passes either way: the MACHINE of the user's own
 * session is the client's hostname, which the simulator already took from the machine running SQL*Plus.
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

const FIXTURES = join(__dirname, 'fixtures', 'oracle-23.26-host-name');

let server: LinuxServer;

beforeEach(async () => {
  EquipmentRegistry.getInstance().clear(); resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); resetAllOracleInstances(); Logger.reset();
  server = new LinuxServer('linux-server', '053d65bd3d7c', 0, 0);
  server.powerOn();
  for (const line of ['ip link set eth0 up', 'ip addr add 172.17.0.2/16 dev eth0']) await server.executeCommand(line);
});

const screen = (text: string): string[] => text.replace(/\s+$/, '').split('\n')
  .filter(line => !line.startsWith('Help: https://docs.oracle.com/error-help/'))
  .map(line => line.replace(/[ \t]+/g, ' ').replace(/ $/, ''));

const captured = (name: string): string[] => screen(readFileSync(join(FIXTURES, `${name}.out`), 'utf8'));

const run = async (name: string): Promise<string[]> => {
  server.writeTextFile(`/tmp/${name}.sql`, readFileSync(join(FIXTURES, `${name}.sql`), 'utf8').replace(/FREEPDB1/g, 'ORCLPDB1'));
  return screen(String(await server.executeCommand(`sqlplus -s / as sysdba @/tmp/${name}.sql`)));
};

describe('the instance names the machine it runs on, as Oracle 23.26 does', () => {
  it('WITNESS: the MACHINE of the user session is the client hostname', async () => {
    expect(await run('witness')).toEqual(captured('witness'));
  });

  it('HOST_NAME, SERVER_HOST, background and server processes, AWR and the alert log name the server', async () => {
    expect(await run('server-host')).toEqual(captured('server-host'));
  });
});
