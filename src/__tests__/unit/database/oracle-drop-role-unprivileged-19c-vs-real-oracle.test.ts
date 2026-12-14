/*
 * Measured on Oracle 19c EE 19.9 (q109): DROP ROLE of a role that does not exist is ORA-01924 (caret under the
 * name) for a user without DROP ANY ROLE, where ORA-01031 was answered; a DBA still gets ORA-01919.
 * Before the fix 1 of 2 cases fails; the witness is the DBA answer.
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


const sql = (...lines: string[]) => server.executeCommand(`sqlplus -s / as sysdba <<'EOF'\nset linesize 150\nset pagesize 0\n${lines.join('\n')}\nEXIT\nEOF`);

describe('DROP ROLE of an unknown role against 19c', () => {
  it('DBA (witness)', async () => {
    const out = await sql('drop role c##z_nor;');
    expect(out).toContain("ORA-01919: role 'C##Z_NOR' does not exist");
  });
  it('user without DROP ANY ROLE', async () => {
    const out = await sql('create user c##z_u identified by x;', 'grant create session to c##z_u;', 'connect c##z_u/x', 'drop role c##z_nor;');
    expect(out).toMatch(/drop role c##z_nor\n {10}\*\nERROR at line 1:\nORA-01924: role 'C##Z_NOR' not granted or does not exist/);
  });
});
