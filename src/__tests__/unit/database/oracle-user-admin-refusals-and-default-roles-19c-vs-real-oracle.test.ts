/*
 * Measured on Oracle 19c EE 19.9 (q146-q148): IDENTIFIED BY VALUES accepts only a verifier (16 uppercase hex,
 * S: + 60 hex, ';' joining several) and answers ORA-02153 otherwise, in CREATE USER as in ALTER USER; PASSWORD EXPIRE
 * on a user with no password is ORA-28010; a proxy grant or revoke where SYS is the client or the proxy is ORA-28154
 * with the caret under SYS; a role with a password is never a default role (DBA_ROLE_PRIVS.DEFAULT_ROLE is NO after the
 * grant, after DEFAULT ROLE ALL and after ALL EXCEPT). Before the fix 5 of 5 fail, the witness of a valid verifier included (CREATE USER ... BY VALUES read VALUES as the password).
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

const lab = (...lines: string[]) => sql(...lines);

describe('user administration refusals and default roles', () => {
  it('witness: a valid verifier is accepted', async () => {
    const out = await lab('create user c##z_a identified by values \'0123456789ABCDEF\';', 'drop user c##z_a;');
    expect(out).toContain('User created.');
  });
  it('an invalid verifier is ORA-02153 in ALTER USER and CREATE USER', async () => {
    expect(await lab("create user c##z_a identified by values 'bad';")).toContain('ORA-02153: invalid VALUES password string');
    await lab('create user c##z_a identified by x;');
    expect(await lab("alter user c##z_a identified by values '0123456789abcdef';")).toContain('ORA-02153: invalid VALUES password string');
    expect(await lab("alter user c##z_a identified by values 'S:" + '0'.repeat(70) + "';")).toContain('ORA-02153');
  });
  it('PASSWORD EXPIRE on a user without a password is ORA-28010', async () => {
    await lab('create user c##z_a no authentication;');
    expect(await lab('alter user c##z_a password expire;')).toContain('ORA-28010: cannot expire external users, global users, or users with no authentication method');
  });
  it('SYS cannot be a proxy or a client', async () => {
    await lab('create user c##z_a identified by x;');
    expect(await lab('alter user c##z_a grant connect through sys;')).toContain("ORA-28154: Proxy user may not act as client 'SYS'");
    expect(await lab('alter user c##z_a revoke connect through sys;')).toContain("ORA-28154: Proxy user may not act as client 'SYS'");
    expect(await lab('alter user sys grant connect through c##z_a;')).toContain("ORA-28154: Proxy user may not act as client 'SYS'");
  });
  it('a role with a password is never a default role', async () => {
    await lab('create user c##z_a identified by x;', 'create role c##z_r1;', 'create role c##z_r2 identified by x;', 'grant c##z_r1 to c##z_a;', 'grant c##z_r2 to c##z_a;', 'alter user c##z_a default role all;');
    const out = await lab("select granted_role||' '||default_role from dba_role_privs where grantee='C##Z_A' order by 1;");
    expect(out).toContain('C##Z_R1 YES');
    expect(out).toContain('C##Z_R2 NO');
  });
});
