/**
 * Probe - SYS.USER_HISTORY$ records a password only while the user's profile limits its reuse, and a password found there comes
 * back only once both limits are met. Measured on Oracle Free 23.26 (fixtures/oracle-23.26-password-history, run with
 * `sqlplus -s / as sysdba @script < /dev/null`).
 *
 * A password set, by CREATE USER or ALTER USER, under a profile whose PASSWORD_REUSE_MAX and PASSWORD_REUSE_TIME are both
 * UNLIMITED (DEFAULT) writes no row: U77H1 counts 0 rows after two passwords under DEFAULT and 1 after one under a profile
 * with PASSWORD_REUSE_MAX 3; U79C may set its current password again right after moving to a limiting profile, since that
 * password was never recorded. Under a limiting profile every password is recorded, the current one included. A recorded
 * password is refused with ORA-28007 until as many changes as PASSWORD_REUSE_MAX have followed it AND as many days as
 * PASSWORD_REUSE_TIME have passed; a limit left UNLIMITED is never met, so with one limit set and the other UNLIMITED a
 * recorded password never comes back (U79A, PASSWORD_REUSE_MAX 1: A, B, C, then A and C are both refused). Back under
 * DEFAULT any password is accepted and nothing more is recorded (U79E keeps 2 rows).
 *
 * The probe replays each script with FREEPDB1 renamed ORCLPDB1 and compares the screens after these reductions: the
 * `Help: https://docs.oracle.com/error-help/...` lines are dropped (19c prints none); a tab is expanded to the next multiple of
 * eight columns (23.26 pads with tabs, SET TAB ON); `ORA-28007: The password cannot be reused.` is read as the 19c text
 * `ORA-28007: the password cannot be reused` (Oracle Database 19c Error Messages, ORA-28007).
 *
 * Discriminated with `git stash`: the two cases below the witness fail before the change (every password was recorded
 * whatever the profile, so U77H1 counted 1, 2, 3 and U79C's current password was refused; with PASSWORD_REUSE_TIME UNLIMITED
 * only the last PASSWORD_REUSE_MAX passwords were refused, so U79A took A back). The witness passes either way: under
 * PASSWORD_REUSE_MAX 3 the first and the second passwords are refused and three rows are recorded, and under DEFAULT the same
 * password is accepted again.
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

const FIXTURES = join(__dirname, 'fixtures', 'oracle-23.26-password-history');

let server: LinuxServer;

beforeEach(() => {
  EquipmentRegistry.getInstance().clear(); resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); resetAllOracleInstances(); Logger.reset();
  server = new LinuxServer('linux-server', 'DB');
});

const expandTabs = (line: string): string => line.replace(/[^\t]*\t/g, chunk => chunk.slice(0, -1) + ' '.repeat(8 - ((chunk.length - 1) % 8)));

const screen = (text: string): string[] => text.replace(/\s+$/, '').split('\n')
  .filter(line => !line.startsWith('Help: https://docs.oracle.com/error-help/'))
  .map(line => expandTabs(line).replace(/ +$/, ''))
  .map(line => line.replace(/^ORA-28007: The password cannot be reused\.$/, 'ORA-28007: the password cannot be reused'));

const captured = (name: string): string[] => screen(readFileSync(join(FIXTURES, `${name}.out`), 'utf8'));

const run = async (name: string): Promise<string[]> => {
  server.writeTextFile(`/tmp/${name}.sql`, readFileSync(join(FIXTURES, `${name}.sql`), 'utf8').replace(/FREEPDB1/g, 'ORCLPDB1'));
  return screen(String(await server.executeCommand(`sqlplus -s / as sysdba @/tmp/${name}.sql`)));
};

describe('password history and reuse, as Oracle 23.26 answers them', () => {
  it('WITNESS: PASSWORD_REUSE_MAX 3 refuses the last passwords, DEFAULT accepts the same password again', async () => {
    expect(await run('witness')).toEqual(captured('witness'));
  }, 60_000);

  it('a password set under a profile that limits no reuse is not recorded', async () => {
    expect(await run('history')).toEqual(captured('history'));
  }, 60_000);

  it('a recorded password comes back only once both limits are met, never while one is UNLIMITED', async () => {
    expect(await run('reuse')).toEqual(captured('reuse'));
  }, 60_000);
});
