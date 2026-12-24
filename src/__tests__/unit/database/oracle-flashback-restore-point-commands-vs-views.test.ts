/**
 * Flashback features against their queries, measured on Oracle Database Free 23.26.4 (docker) with one script run on both sides: CREATE/DROP RESTORE POINT and V$RESTORE_POINT did not
 * exist (ORA-00900 / ORA-00942), FLASHBACK ... TO RESTORE POINT was refused, FLASHBACK TABLE ... TO BEFORE DROP RENAME TO ignored its RENAME clause (the table came back under its
 * old name, and over an existing table instead of ORA-38312), DBMS_FLASHBACK.GET_SYSTEM_CHANGE_NUMBER answered NULL (and an undefined name in a SQL*Plus script only in its parenthesised
 * form is a function call), and COLUMN ... NEW_VALUE stored nothing, so "&var" stayed empty after "SELECT ... col". Discrimination (git stash of the tracked sources, 9 cases): all 9 fall before the fix; there is no pass-either-way witness because every case needs a feature that did not exist, the lab itself being proven by the SQL*Plus and user/table setup that the other probes of this series run unchanged.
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
const count = async (query: string) => Number(/\d+/.exec((await sql(query)).replace(/-+/g, ''))![0]);

describe('restore points', () => {
  it('CREATE RESTORE POINT shows in V$RESTORE_POINT with an SCN, DROP removes it', async () => {
    expect(await sql('CREATE RESTORE POINT zzrp;')).toContain('Restore point created.');
    expect(flat(await sql("SELECT name, guarantee_flashback_database FROM v$restore_point;"))).toMatch(/ZZRP NO/);
    expect(Number(/\d+/.exec((await sql("SELECT scn FROM v$restore_point WHERE name = 'ZZRP';")).replace(/-+/g, ''))![0])).toBeGreaterThan(0);
    expect(await sql('DROP RESTORE POINT zzrp;')).toContain('Restore point dropped.');
    expect(await count('SELECT COUNT(*) FROM v$restore_point;')).toBe(0);
  });

  it('a guaranteed restore point is listed as such', async () => {
    await sql('SHUTDOWN IMMEDIATE', 'STARTUP MOUNT', 'ALTER DATABASE ARCHIVELOG;', 'ALTER DATABASE OPEN;');
    await sql('CREATE RESTORE POINT zzg GUARANTEE FLASHBACK DATABASE;');
    expect(flat(await sql("SELECT guarantee_flashback_database, preserved FROM v$restore_point WHERE name = 'ZZG';"))).toMatch(/YES YES/);
  });

  it('a duplicate is ORA-38778 and an unknown one ORA-38780', async () => {
    await sql('CREATE RESTORE POINT zzrp;');
    expect(await sql('CREATE RESTORE POINT zzrp;')).toMatch(/ORA-38778: Restore point 'ZZRP' already exists\./);
    expect(await sql('DROP RESTORE POINT nosuch;')).toMatch(/ORA-38780: Restore point 'NOSUCH' does not exist\./);
  });

  it('FLASHBACK TABLE TO RESTORE POINT puts back the rows of that moment', async () => {
    await sql('CREATE USER zzf IDENTIFIED BY "Pw_12345" QUOTA UNLIMITED ON users;', 'CREATE TABLE zzf.t (a NUMBER) ENABLE ROW MOVEMENT;', 'INSERT INTO zzf.t VALUES (1);', 'COMMIT;', 'CREATE RESTORE POINT zzrp;', 'INSERT INTO zzf.t VALUES (2);', 'COMMIT;');
    expect(await count('SELECT COUNT(*) FROM zzf.t;')).toBe(2);
    expect(await sql('FLASHBACK TABLE zzf.t TO RESTORE POINT zzrp;')).toContain('Flashback complete.');
    expect(await count('SELECT COUNT(*) FROM zzf.t;')).toBe(1);
  });

  it('FLASHBACK DATABASE needs a mounted database (ORA-38757) before it looks for the restore point (ORA-38780), as on 19.3', async () => {
    expect(await sql('FLASHBACK DATABASE TO RESTORE POINT nosuch;')).toMatch(/ORA-38757/);
    await sql('CREATE RESTORE POINT zzrp;');
    expect(await sql('FLASHBACK DATABASE TO RESTORE POINT zzrp;')).toMatch(/ORA-38757/);
    expect(await sql('SHUTDOWN IMMEDIATE', 'STARTUP MOUNT', 'FLASHBACK DATABASE TO RESTORE POINT nosuch;')).toMatch(/ORA-38780/);
  });
});

describe('recycle bin', () => {
  it('TO BEFORE DROP RENAME TO brings the table back under the new name', async () => {
    await sql('CREATE USER zzf IDENTIFIED BY "Pw_12345" QUOTA UNLIMITED ON users;', 'CREATE TABLE zzf.t (a NUMBER);', 'INSERT INTO zzf.t VALUES (7);', 'COMMIT;', 'DROP TABLE zzf.t;');
    await sql('FLASHBACK TABLE zzf.t TO BEFORE DROP RENAME TO t_back;');
    expect(flat(await sql("SELECT table_name FROM dba_tables WHERE owner = 'ZZF';"))).toContain('T_BACK');
    expect(flat(await sql('SELECT a FROM zzf.t_back;'))).toMatch(/\b7\b/);
    expect(await count("SELECT COUNT(*) FROM dba_recyclebin WHERE owner = 'ZZF';")).toBe(0);
  });

  it('restoring over an existing table is ORA-38312 (an existing table is never overwritten)', async () => {
    await sql('CREATE USER zzf IDENTIFIED BY "Pw_12345" QUOTA UNLIMITED ON users;', 'CREATE TABLE zzf.t (a NUMBER);', 'DROP TABLE zzf.t;', 'CREATE TABLE zzf.t (a NUMBER);');
    expect(await sql('FLASHBACK TABLE zzf.t TO BEFORE DROP;')).toMatch(/ORA-38312/);
  });
});

describe('DBMS_FLASHBACK and COLUMN NEW_VALUE', () => {
  it('GET_SYSTEM_CHANGE_NUMBER answers the current SCN with or without parentheses', async () => {
    const current = Number(/\d+/.exec((await sql('SELECT current_scn FROM v$database;')).replace(/-+/g, ''))![0]);
    const withParens = Number(/\d+/.exec((await sql('SELECT dbms_flashback.get_system_change_number() FROM dual;')).replace(/-+/g, '').replace(/DBMS_FLASHBACK[^\n]*/i, ''))![0]);
    const bare = Number(/\d+/.exec((await sql('SELECT dbms_flashback.get_system_change_number FROM dual;')).replace(/-+/g, '').replace(/DBMS_FLASHBACK[^\n]*/i, ''))![0]);
    expect(withParens).toBeGreaterThanOrEqual(current);
    expect(bare).toBeGreaterThanOrEqual(current);
  });

  it('a value read with COLUMN NEW_VALUE substitutes in the next statement', async () => {
    const output = await sql('COLUMN scn NEW_VALUE s1', 'SELECT dbms_flashback.get_system_change_number scn FROM dual;', 'SELECT &s1 + 1 AS next_scn FROM dual;');
    const next = Number(/NEXT_SCN\s*-+\s*(\d+)/.exec(output)?.[1]);
    expect(next).toBeGreaterThan(1);
    expect(output).not.toMatch(/ORA-009/);
  });
});
