/*
 * Measured on Oracle 19c EE 19.9 (q177): the creator of a role holds it WITH ADMIN OPTION and may ALTER and DROP it
 * without ALTER ANY ROLE / DROP ANY ROLE (the simulator answered ORA-01031); a user without the privilege nor the admin
 * option gets ORA-01924 (caret at the start), also for ALTER ROLE of a role that does not exist; a role IDENTIFIED
 * EXTERNALLY is not a default role and SET ROLE ALL does not enable it. Before the fix 4 of 5 fail; the witness is the
 * creation of the role itself.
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

const USER = ['create user u1 identified by x;', 'grant create session, create role to u1;', 'connect u1/x'];

describe('role administration', () => {
  it('WITNESS: a user with CREATE ROLE creates a role', async () => {
    expect(await sql(...USER, 'create role r1;')).toMatch(/^Role created\.$/m);
  });
  it('the creator alters its role', async () => {
    expect(await sql(...USER, 'create role r1;', 'alter role r1 identified by pw;')).toMatch(/^Role altered\.$/m);
  });
  it('the creator drops its role', async () => {
    expect(await sql(...USER, 'create role r1;', 'drop role r1;')).toMatch(/^Role dropped\.$/m);
  });
  it('dropping a role one does not administer is ORA-01924', async () => {
    expect(await sql(...USER, 'drop role dba;')).toMatch(/^ORA-01924: role 'DBA' not granted or does not exist$/m);
  });
  it('an EXTERNAL role is not default and not enabled by SET ROLE ALL', async () => {
    const out = await sql(...USER, 'create role r4 identified externally;', "select 'D=' || default_role from user_role_privs where granted_role = 'R4';", 'set role all;', "select 'S=' || count(*) from session_roles where role = 'R4';");
    expect(out).toMatch(/^D=NO$/m);
    expect(out).toMatch(/^S=0$/m);
  });
});
