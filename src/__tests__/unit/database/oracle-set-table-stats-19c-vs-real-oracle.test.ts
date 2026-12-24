/*
 * Measured on Oracle 19c EE 19.9 (q178-q181): DBMS_STATS.SET_TABLE_STATS takes its named parameters (numrows, numblks,
 * avgrlen), keeps what it is not given and starts a table without statistics at NUM_ROWS 2000, BLOCKS 100,
 * AVG_ROW_LEN 100, SAMPLE_SIZE 2000; a negative value is ORA-20001; ANALYZE TABLE ... LIST CHAINED ROWS without a
 * CHAINED_ROWS table is ORA-01495. The simulator printed NaN for numrows=>1000 and analysed the table. Before the fix
 * 5 of 5 fail (the positional numrows with NULL placeholders included); the lab itself is proved by the 19c batteries.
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

const LAB = ['create user u1 identified by x;', 'grant create session, create table to u1;', 'alter user u1 quota unlimited on users;', 'connect u1/x', 'create table t (a number);'];
const row = "select 'R=' || num_rows || ',' || blocks || ',' || avg_row_len || ',' || sample_size from user_tables where table_name = 'T';";

describe('DBMS_STATS.SET_TABLE_STATS', () => {
  it('positional numrows after NULL placeholders', async () => {
    expect(await sql(...LAB, "exec dbms_stats.set_table_stats(user, 'T', null, null, null, 5);", row)).toMatch(/^R=5,/m);
  });
  it('named numrows, numblks and avgrlen on a table without statistics', async () => {
    expect(await sql(...LAB, "exec dbms_stats.set_table_stats(user, 'T', numrows => 1000, numblks => 10, avgrlen => 7);", row)).toMatch(/^R=1000,10,7,2000$/m);
  });
  it('the other values start at their defaults', async () => {
    expect(await sql(...LAB, "exec dbms_stats.set_table_stats(user, 'T', numblks => 10);", row)).toMatch(/^R=2000,10,100,2000$/m);
  });
  it('a negative value is ORA-20001', async () => {
    expect(await sql(...LAB, "exec dbms_stats.set_table_stats(user, 'T', numrows => -5);")).toMatch(/^ORA-20001: Invalid or inconsistent input values$/m);
  });
  it('LIST CHAINED ROWS without CHAINED_ROWS is ORA-01495', async () => {
    expect(await sql(...LAB, 'analyze table t list chained rows;')).toMatch(/^ORA-01495: specified chain row table not found$/m);
  });
});
