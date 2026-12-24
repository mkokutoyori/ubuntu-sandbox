/**
 * Coherence between DROP ROLE / DROP USER / ALTER USER QUOTA and DBA_SYS_PRIVS, DBA_TAB_PRIVS, DBA_ROLE_PRIVS and DBA_TS_QUOTAS, measured on Oracle Database Free 23.26.4 (docker)
 * with one script run on both sides: a dropped role kept every system privilege granted to it (re-creating the role gave them back), a dropped user kept its system, object and role
 * grants (a new user of the same name inherited them), and QUOTA 0 left a row with MAX_BYTES 0 where Oracle lists no row for a quota of zero on a tablespace the user holds no
 * segment in. Discrimination (git stash of the tracked sources, 6 cases): 5 fall before the fix; the single witness is a quota of a non-zero size staying listed with its limit.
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
const count = async (query: string) => Number(/\d+/.exec((await sql(query)).replace(/-+/g, ''))![0]);

describe('dropping a role', () => {
  it('removes the grants of the role to users and the system privileges granted to the role', async () => {
    await sql('CREATE ROLE zzr;', 'CREATE USER zzu IDENTIFIED BY "Pw_12345";', 'GRANT CREATE TABLE, SELECT ANY TABLE TO zzr;', 'GRANT zzr TO zzu;');
    expect(await count("SELECT COUNT(*) FROM dba_role_privs WHERE granted_role = 'ZZR';")).toBe(2);
    expect(await count("SELECT COUNT(*) FROM dba_sys_privs WHERE grantee = 'ZZR';")).toBe(2);
    await sql('DROP ROLE zzr;');
    expect(await count("SELECT COUNT(*) FROM dba_role_privs WHERE granted_role = 'ZZR';")).toBe(0);
    expect(await count("SELECT COUNT(*) FROM dba_sys_privs WHERE grantee = 'ZZR';")).toBe(0);
  });

  it('a role created again under the same name starts without privileges', async () => {
    await sql('CREATE ROLE zzr;', 'GRANT CREATE TABLE TO zzr;', 'DROP ROLE zzr;', 'CREATE ROLE zzr;');
    expect(await count("SELECT COUNT(*) FROM dba_sys_privs WHERE grantee = 'ZZR';")).toBe(0);
  });

  it('object privileges granted to the role go with it', async () => {
    await sql('CREATE ROLE zzr;', 'GRANT SELECT ON sys.dual TO zzr;', 'DROP ROLE zzr;');
    expect(await count("SELECT COUNT(*) FROM dba_tab_privs WHERE grantee = 'ZZR';")).toBe(0);
  });
});

describe('dropping a user', () => {
  it('removes its system, object and role grants, so a user created again under the name starts clean', async () => {
    await sql('CREATE ROLE zzr;', 'CREATE USER zzu IDENTIFIED BY "Pw_12345";', 'GRANT CREATE SESSION, CREATE TABLE TO zzu;', 'GRANT SELECT ON sys.dual TO zzu;', 'GRANT zzr TO zzu;');
    await sql('DROP USER zzu;', 'CREATE USER zzu IDENTIFIED BY "Pw_12345";');
    expect(await count("SELECT COUNT(*) FROM dba_sys_privs WHERE grantee = 'ZZU';")).toBe(0);
    expect(await count("SELECT COUNT(*) FROM dba_tab_privs WHERE grantee = 'ZZU';")).toBe(0);
    expect(await count("SELECT COUNT(*) FROM dba_role_privs WHERE grantee = 'ZZU';")).toBe(0);
  });
});

describe('quota', () => {
  it('a quota of a size stays listed with its limit (witness)', async () => {
    await sql('CREATE USER zzu IDENTIFIED BY "Pw_12345" QUOTA 5M ON users;');
    expect(await count("SELECT max_bytes FROM dba_ts_quotas WHERE username = 'ZZU';")).toBe(5242880);
  });

  it('QUOTA 0 on a tablespace the user holds nothing in leaves no row', async () => {
    await sql('CREATE USER zzu IDENTIFIED BY "Pw_12345" QUOTA 5M ON users;', 'ALTER USER zzu QUOTA 0 ON users;');
    expect(await count("SELECT COUNT(*) FROM dba_ts_quotas WHERE username = 'ZZU';")).toBe(0);
  });
});
