/**
 * Synonym of a dropped table against Oracle Database Free 23.26.4 (docker), b2 battery: after DROP TABLE the synonym is INVALID in USER_OBJECTS (as the view over it) and selecting it is ORA-00980.
 * Discrimination (git stash -- src/database): 1 of 2 cases fails before (the status); the witness (VALID while the table exists) passes either way.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { resetCounters, MACAddress } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';
import { EquipmentRegistry } from '@/network/equipment/EquipmentRegistry';
import { resetAllOracleInstances } from '@/terminal/commands/database';
import { __setSuperuserIsOsdba } from '@/network/devices/linux/OracleOsAuthentication';

let server: LinuxServer;

beforeEach(() => {
  __setSuperuserIsOsdba(true);
  EquipmentRegistry.getInstance().clear(); resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); resetAllOracleInstances(); Logger.reset();
  server = new LinuxServer('linux-server', 'ORA');
});

const sql = (...lines: string[]) => server.executeCommand(`sqlplus -s / as sysdba <<'EOF'\n${lines.join('\n')}\nEXIT\nEOF`);
const setup = ['create table c##z_t(id number);', 'create synonym c##z_s for c##z_t;'];
const status = "select status from user_objects where object_name = 'C##Z_S';";

describe('synonym of a dropped table', () => {
  it('WITNESS: the synonym is VALID while the table exists', async () => {
    expect(await sql(...setup, status)).toContain('VALID');
  });
  it('dropping the table invalidates the synonym and selecting it is ORA-00980', async () => {
    const out = await sql(...setup, 'drop table c##z_t purge;', status, 'select * from c##z_s;');
    expect(out).toContain('INVALID');
    expect(out).toContain('ORA-00980: synonym translation is no longer valid');
  });
});
