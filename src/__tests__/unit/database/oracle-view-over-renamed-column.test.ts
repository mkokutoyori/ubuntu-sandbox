/**
 * Dependent view of a renamed column against Oracle Database Free 23.26.4 (docker), b1 battery: after ALTER TABLE RENAME COLUMN the view is INVALID in USER_OBJECTS,
 * selecting it answers ORA-04063 view "SYS.C##Z_V" has errors, and renaming the column back lets the next select recompile it (VALID).
 * Discrimination (git stash -- src/database): 1 of 3 cases fails before (the invalidation); the witness (the view works before the rename) and the rename-back case (non-regression) pass either way.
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
const setup = ['create table c##z_t(id number, v number);', 'create view c##z_v as select id, v from c##z_t;'];
const status = "select status from user_objects where object_name = 'C##Z_V';";

describe('view over a renamed column', () => {
  it('WITNESS: the view is valid and answers before the rename', async () => {
    const out = await sql(...setup, 'select * from c##z_v;', status);
    expect(out).toContain('no rows selected');
    expect(out).toContain('VALID');
  });
  it('the rename invalidates the view and selecting it is ORA-04063', async () => {
    const out = await sql(...setup, 'alter table c##z_t rename column v to w;', status, 'select * from c##z_v;');
    expect(out).toContain('INVALID');
    expect(out).toContain('ORA-04063: view "SYS.C##Z_V" has errors');
  });
  it('renaming back lets the view recompile', async () => {
    const out = await sql(...setup, 'alter table c##z_t rename column v to w;', 'alter table c##z_t rename column w to v;', 'select * from c##z_v;', status);
    expect(out).toContain('no rows selected');
    expect(out).not.toContain('INVALID');
  });
});
