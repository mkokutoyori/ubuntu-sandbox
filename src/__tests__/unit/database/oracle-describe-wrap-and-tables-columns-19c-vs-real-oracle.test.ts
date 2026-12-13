/**
 * DESCRIBE and dictionary column lists against a real Oracle 19.9 (non-CDB ORCLCDB): the type column of DESC wraps by characters at its
 * width and continues indented (an INTERVAL DAY(9) TO SECOND(9) at linesize 50), UROWID(4000) prints ROWID, CREATE TYPE ended by ';' then '/'
 * runs once, USER_TABLES has the 83 columns of 19c and DBA_OBJECTS the 26 (the 23ai SYNCHRONOUS_DUPLICATED, IMPORTED_OBJECT, STAGING,
 * POSTCOMMIT_DUPLICATED… do not exist there). 4 of 5 fail before; the witness (a short DESC) passes either way.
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

describe('DESCRIBE and dictionary columns as 19c', () => {
  it('witness: a short column type is printed on one line', async () => {
    const out = await sql('create table c##z_a (n number(5), v varchar2(10));', 'desc c##z_a');
    expect(out).toMatch(/V\s+VARCHAR2\(10\)/);
  });
  it('wraps a long type at the type column width', async () => {
    const out = await sql('set linesize 50', 'create table c##z_a (i interval day(9) to second(9));', 'desc c##z_a');
    const lines = out.split('\n').filter(l => /INTERVAL|SECOND|^\s{20,}\S/.test(l));
    expect(lines.length).toBeGreaterThan(1);
  });
  it('prints UROWID(4000) as ROWID', async () => {
    const out = await sql('create table c##z_a (u urowid);', 'desc c##z_a');
    expect(out).toMatch(/U\s+ROWID/);
    expect(out).not.toContain('UROWID');
  });
  it('runs CREATE TYPE terminated by ; and / once', async () => {
    const out = await sql("create type c##z_ty as object (a number);", '/');
    expect(out.match(/Type created\./g)).toHaveLength(1);
  });
  it('USER_TABLES has 83 columns and DBA_OBJECTS 26', async () => {
    const tables = await sql('desc user_tables');
    expect(tables.split('\n').filter(l => /^ [A-Z_0-9]+ /.test(l))).toHaveLength(83);
    const objects = await sql('desc dba_objects');
    expect(objects.split('\n').filter(l => /^ [A-Z_0-9]+ /.test(l))).toHaveLength(26);
  });
});
