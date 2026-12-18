/*
 * Measured on Oracle 19c (19.9, q218): ROWNUM in the WHERE of an UPDATE or DELETE counts the rows that satisfy it
 * so far (rownum = 1 touches one row, rownum <= 2 two, rownum = 2 none); the simulator gave every row ROWNUM 1.
 * 2 of 4 cases fail before; the witness (plain SELECT with ROWNUM) and rownum = 2 (never true when every row is 1) pass either way.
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

const fill = ['create table t (id number, v number);', 'insert into t values (1, 0);', 'insert into t values (2, 0);', 'insert into t values (3, 0);'];

describe('ROWNUM in UPDATE and DELETE', () => {
  it('witness: SELECT with rownum = 1', async () => {
    expect(await sql(...fill, 'select count(*) from t where rownum = 1;')).toMatch(/^\s+1$/m);
  });
  it('DELETE with rownum = 1 deletes one row', async () => {
    expect(await sql(...fill, 'delete from t where rownum = 1;')).toContain('1 row deleted.');
  });
  it('UPDATE with rownum <= 2 updates two rows', async () => {
    expect(await sql(...fill, 'update t set v = 1 where rownum <= 2;')).toContain('2 rows updated.');
  });
  it('DELETE with rownum = 2 deletes nothing', async () => {
    expect(await sql(...fill, 'delete from t where rownum = 2;')).toContain('0 rows deleted.');
  });
});
