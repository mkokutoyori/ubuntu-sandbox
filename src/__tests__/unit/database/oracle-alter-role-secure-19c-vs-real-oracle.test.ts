/*
 * Measured on Oracle 19c (q290, q291): ALTER ROLE ... IDENTIFIED BY (a secure role) on a role that is granted to another role
 * is ORA-28404 "role cannot be altered", until the role is revoked from every role (the mirror of ORA-28405 on GRANT).
 * 1 of 3 cases fails before; the witness (alter of a role granted to nobody) and the alter after the revoke pass either way.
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


const sql = async (...lines: string[]) => server.executeCommand(`sqlplus -s / as sysdba <<'EOF'\nset linesize 150\nset pagesize 0\n${lines.join('\n')}\nEXIT\nEOF`);

const roles = ['create role r_a;', 'create role r_b;', 'create role r_c;', 'grant r_a to r_b;'];

describe('ALTER ROLE of a role held by a role', () => {
  it('witness: free role', async () => {
    expect(await sql(...roles, 'alter role r_c identified by x;')).toContain('Role altered.');
  });
  it('refused while granted to a role', async () => {
    expect(await sql(...roles, 'alter role r_a identified by x;')).toContain('ORA-28404: role cannot be altered');
  });
  it('allowed after the revoke', async () => {
    const out = await sql(...roles, 'revoke r_a from r_b;', 'alter role r_a identified by x;');
    expect(out).toContain('Role altered.');
    expect(out).not.toContain('ORA-28404');
  });
});
