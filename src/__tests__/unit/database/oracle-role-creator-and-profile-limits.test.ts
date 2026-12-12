/**
 * Roles and profiles against Oracle Database Free 23.26.4 (docker), b176-b178 batteries: CREATE ROLE grants the role to its creator WITH ADMIN OPTION (DBA_ROLE_PRIVS shows it, SET ROLE works),
 * REVOKE of a role the grantee does not hold is ORA-01951 `ROLE 'R' not granted to 'U'` (19c wording), and the caret of ORA-02377 sits under a non-numeric profile limit.
 * Discrimination (git stash -- src/database): 4 of 5 cases fail before; the witness (CREATE ROLE) passes either way.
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
const flat = (text: string) => text.replace(/\s+/g, ' ');

describe('role creator and profile limits', () => {
  it('WITNESS: CREATE ROLE succeeds', async () => {
    expect(await sql('create role c##k_r;')).toContain('Role created.');
  });
  it('the creator holds the new role with ADMIN OPTION', async () => {
    const out = flat(await sql('create role c##k_r;', "select grantee, granted_role, admin_option from dba_role_privs where granted_role = 'C##K_R';"));
    expect(out).toContain('SYS C##K_R YES');
  });
  it('SET ROLE of the created role works', async () => {
    expect(await sql('create role c##k_r;', 'set role c##k_r;')).toContain('Role set.');
  });
  it('REVOKE of a role not held is ORA-01951', async () => {
    const out = await sql('create role c##k_r;', 'create user c##k_u identified by "Abc#12345";', 'revoke c##k_r from c##k_u;');
    expect(out).toContain("ORA-01951: ROLE 'C##K_R' not granted to 'C##K_U'");
  });
  it('ORA-02377 points at a non-numeric limit', async () => {
    const out = await sql('create profile c##k_p limit sessions_per_user 1;', 'alter profile c##k_p limit sessions_per_user bogus;');
    expect(out).toContain('alter profile c##k_p limit sessions_per_user bogus\n                                             *\nERROR at line 1:\nORA-02377');
  });
});
