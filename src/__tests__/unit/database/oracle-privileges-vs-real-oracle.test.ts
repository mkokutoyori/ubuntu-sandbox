/**
 * Privileges and views against Oracle Database Free 23.26.4 (docker): a view was resolved in the schema of whoever queried it (`select * from c##zu.v1` by another user, or by SYS, answered ORA-04063 because
 * `t1` was looked for in the invoker's schema) - the stored query now runs with its owner's schema and rights, as definer's rights views do; USER_COL_PRIVS, USER_COL_PRIVS_MADE, USER_COL_PRIVS_RECD, ALL_COL_PRIVS,
 * ALL_COL_PRIVS_MADE and ALL_COL_PRIVS_RECD did not exist (ORA-00942) although DBA_COL_PRIVS did; ALL_TAB_PRIVS carried the DBA_ layout (OWNER) where Oracle has GRANTOR, GRANTEE, TABLE_SCHEMA, TABLE_NAME, ...;
 * DBA_USERS.COMMON and DBA_ROLES.COMMON are YES for the users and roles of the root container (C## names, Oracle-maintained).
 * Not closed (TODO.md): the PUBLIC INHERIT PRIVILEGES grant every real user carries is not modelled; ORA-41900 (missing UPDATE privilege on ...) is the 23ai wording of ORA-01031, the simulator keeps the 19c one.
 * Discrimination (git stash -- src/database): 7 of 8 cases fail before; the witness (a view queried by its owner) passes either way.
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
const LAB = [
  'CREATE USER c##zu IDENTIFIED BY x QUOTA UNLIMITED ON users;', 'CREATE USER c##zv IDENTIFIED BY x;',
  'GRANT CREATE SESSION, CREATE TABLE, CREATE VIEW TO c##zu;', 'GRANT CREATE SESSION TO c##zv;',
  'CONN c##zu/x', 'CREATE TABLE t1 (a NUMBER, b NUMBER, c NUMBER);', 'INSERT INTO t1 VALUES (1, 2, 3);', 'COMMIT;',
  'CREATE VIEW v1 AS SELECT a FROM t1;', 'GRANT SELECT ON v1 TO c##zv;',
  'GRANT UPDATE (b, c) ON t1 TO c##zv;', 'GRANT INSERT (a) ON t1 TO c##zv WITH GRANT OPTION;',
];

describe('views run with their owner', () => {
  it('witness: the owner reads the view', async () => {
    expect(flat(await sql(...LAB, 'SELECT * FROM v1;'))).toContain('A ---------- 1');
  });
  it('another user reads the view without any privilege on the base table', async () => {
    expect(flat(await sql(...LAB, 'CONN c##zv/x', 'SELECT * FROM c##zu.v1;'))).toContain('A ---------- 1');
  });
  it('SYS reads it too', async () => {
    expect(flat(await sql(...LAB, 'CONN / AS SYSDBA', 'SELECT * FROM c##zu.v1;'))).toContain('A ---------- 1');
  });
});

describe('column privilege views', () => {
  const COLUMNS = 'SET LINESIZE 200\nCOLUMN column_name FORMAT a6\nCOLUMN table_name FORMAT a6\nCOLUMN grantee FORMAT a6\nCOLUMN grantor FORMAT a6\nCOLUMN owner FORMAT a6\nCOLUMN table_schema FORMAT a6\nCOLUMN privilege FORMAT a8';
  it('USER_COL_PRIVS_MADE lists what the owner granted', async () => {
    const out = flat(await sql(...LAB, COLUMNS, 'SELECT grantee, table_name, column_name, privilege, grantable FROM user_col_privs_made ORDER BY 3, 4;'));
    expect(out).toContain('C##ZV T1 A INSERT YES C##ZV T1 B UPDATE NO C##ZV T1 C UPDATE NO');
  });
  it('USER_COL_PRIVS_RECD lists what the grantee received', async () => {
    const out = flat(await sql(...LAB, 'CONN c##zv/x', COLUMNS, 'SELECT owner, table_name, column_name, privilege, grantable FROM user_col_privs_recd ORDER BY 3, 4;'));
    expect(out).toContain('C##ZU T1 A INSERT YES C##ZU T1 B UPDATE NO C##ZU T1 C UPDATE NO');
  });
  it('ALL_COL_PRIVS has TABLE_SCHEMA', async () => {
    expect(flat(await sql(...LAB, COLUMNS, "SELECT grantor, grantee, table_schema, column_name FROM all_col_privs WHERE privilege = 'INSERT';"))).toContain('C##ZU C##ZV C##ZU A');
  });
  it('ALL_TAB_PRIVS uses TABLE_SCHEMA, not OWNER', async () => {
    const out = flat(await sql(...LAB, COLUMNS, "SELECT grantor, grantee, table_schema, table_name FROM all_tab_privs WHERE grantee = 'C##ZV';"));
    expect(out).toContain('C##ZU C##ZV C##ZU V1');
  });
});

describe('root container users', () => {
  it('a C## user is COMMON', async () => {
    expect(flat(await sql('CREATE USER c##zu IDENTIFIED BY x;', 'CREATE ROLE c##zr;', "SELECT common FROM dba_users WHERE username = 'C##ZU';", "SELECT common FROM dba_roles WHERE role = 'C##ZR';"))).toContain('COM --- YES');
  });
});
