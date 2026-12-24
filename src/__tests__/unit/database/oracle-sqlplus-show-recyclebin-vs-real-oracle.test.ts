/**
 * SHOW SQLCODE / SPOOL / RECYCLEBIN and the recycle bin against Oracle Database Free 23.26.4 (docker): SHOW SQLCODE reads the code of the last statement (942 after a missing table, 0 after a success); SHOW SPOOL answers `spool ON|OFF`;
 * SHOW RECYCLEBIN lists the dropped TABLES of the current schema (never indexes, sorted by name) with the ORIGINAL NAME / RECYCLEBIN NAME / OBJECT TYPE / DROP TIME layout and prints nothing when the bin is empty; a table is created in the
 * DEFAULT TABLESPACE OF ITS OWNER (SYS: SYSTEM, not USERS) and a table of the SYSTEM or SYSAUX tablespace is never recycled; DBA_RECYCLEBIN.DROPTIME reads YYYY-MM-DD:HH24:MI:SS.
 * Not closed (TODO.md): the other SHOW options (TAB, SQLCASE, SQLTERMINATOR, SCAN, ESCAPE, CMDSEP, ARRAYSIZE, COPYCOMMIT, MARKUP...) and their SET counterparts.
 * Discrimination (git stash -- src/database): 6 of 7 cases fail before; the witness (SHOW SQLCODE after a success) passes either way.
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

describe('SHOW SQLCODE and SHOW SPOOL', () => {
  it('witness: SQLCODE is 0 after a success', async () => {
    expect(await sql('SELECT 1 FROM dual;', 'SHOW SQLCODE')).toContain('sqlcode 0');
  });
  it('SQLCODE is the code of the last failure, then 0 again', async () => {
    const out = await sql('SELECT * FROM nonexist;', 'SHOW SQLCODE', 'SELECT 1 FROM dual;', 'SHOW SQLCODE');
    expect(out).toContain('sqlcode 942');
    expect(out.lastIndexOf('sqlcode 0')).toBeGreaterThan(out.indexOf('sqlcode 942'));
  });
  it('SHOW SPOOL follows SPOOL', async () => {
    const out = await sql('SHOW SPOOL', 'SPOOL /tmp/zz.lst', 'SHOW SPOOL', 'SPOOL OFF', 'SHOW SPOOL');
    expect(out.match(/spool (ON|OFF)/g)).toEqual(['spool OFF', 'spool ON', 'spool OFF']);
  });
});

describe('the recycle bin', () => {
  it('a table of SYS is created in SYSTEM and is not recycled: SHOW RECYCLEBIN stays silent', async () => {
    const out = await sql('CREATE TABLE zt (a NUMBER);', "SELECT tablespace_name FROM dba_tables WHERE table_name = 'ZT';", 'DROP TABLE zt;', 'SHOW RECYCLEBIN', 'SELECT COUNT(*) FROM dba_recyclebin;');
    expect(flat(out)).toContain('TABLESPACE_NAME ------------------------------ SYSTEM');
    expect(out).not.toContain('ORIGINAL NAME');
    expect(flat(out)).toContain('COUNT(*) ---------- 0');
  });
  it('SHOW RECYCLEBIN lists the tables of a user of USERS, by name, with the real layout', async () => {
    const out = await sql('CREATE USER c##rbu IDENTIFIED BY x QUOTA UNLIMITED ON users;', 'GRANT CREATE SESSION, CREATE TABLE TO c##rbu;', 'CONNECT c##rbu/x', 'CREATE TABLE rb2 (a NUMBER PRIMARY KEY);', 'CREATE TABLE rb1 (a NUMBER);', 'DROP TABLE rb2;', 'DROP TABLE rb1;', 'SHOW RECYCLEBIN');
    expect(out).toContain('ORIGINAL NAME    RECYCLEBIN NAME                OBJECT TYPE  DROP TIME');
    expect(out).toContain('---------------- ------------------------------ ------------ -------------------');
    const rows = out.split('\n').filter(line => /^RB\d /.test(line));
    expect(rows.map(line => line.slice(0, 3))).toEqual(['RB1', 'RB2']);
    expect(rows[0]).toMatch(/^RB1 {14}BIN\$\S+==\$0 +TABLE {8}\d{4}-\d\d-\d\d:\d\d:\d\d:\d\d$/);
    expect(out).not.toContain('SYS_C');
  });
  it('DBA_RECYCLEBIN.DROPTIME reads YYYY-MM-DD:HH24:MI:SS', async () => {
    const out = await sql('CREATE USER c##rbu IDENTIFIED BY x QUOTA UNLIMITED ON users;', 'GRANT CREATE SESSION, CREATE TABLE TO c##rbu;', 'CONNECT c##rbu/x', 'CREATE TABLE rb1 (a NUMBER);', 'DROP TABLE rb1;', 'SELECT droptime FROM user_recyclebin;');
    expect(out).toMatch(/\d{4}-\d\d-\d\d:\d\d:\d\d:\d\d/);
  });
  it('a table of a user is created in the default tablespace of that user', async () => {
    const out = await sql('CREATE USER c##rbu IDENTIFIED BY x DEFAULT TABLESPACE users QUOTA UNLIMITED ON users;', 'GRANT CREATE SESSION, CREATE TABLE TO c##rbu;', 'CONNECT c##rbu/x', 'CREATE TABLE rb1 (a NUMBER);', "SELECT tablespace_name FROM user_tables WHERE table_name = 'RB1';");
    expect(flat(out)).toContain('TABLESPACE_NAME ------------------------------ USERS');
  });
});
