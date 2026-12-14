/*
 * Measured on Oracle 19c EE 19.9 (q126, q127, q128): SET UNUSED leaves the column in USER_TAB_COLS as a hidden
 * SYS_C<internal id>_<yymmddhh24:mi:ss>$ (HIDDEN_COLUMN YES, COLUMN_ID NULL, its INTERNAL_COLUMN_ID kept, the
 * following columns keep theirs) until DROP UNUSED COLUMNS; a second LONG column is ORA-01754 in CREATE TABLE and
 * ALTER TABLE ADD (caret under the column name); MODIFY of a LONG to CLOB is accepted.
 * Before the fix 3 of 5 cases fail; the witnesses are a plain DROP COLUMN and DROP UNUSED COLUMNS.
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

const lab = (...lines: string[]) => sql('create user c##z_f identified by x quota unlimited on users;', 'grant create session, create table to c##z_f;', 'connect c##z_f/x', ...lines);

describe('unused columns and LONG against 19c', () => {
  it('DROP COLUMN (witness)', async () => {
    const out = await lab('create table t (a number, b number, c number);', 'alter table t drop column b;', "select 'n='||count(*) from user_tab_cols where table_name='T';");
    expect(out).toContain('n=2');
  });
  it('hidden column of SET UNUSED', async () => {
    const out = await lab('create table t (a number, b varchar2(5), c date);', 'alter table t set unused column b;', "select 'n='||count(*)||':'||max(hidden_column)||':'||min(internal_column_id)||max(internal_column_id) from user_tab_cols where table_name='T';", "select 'name='||regexp_replace(column_name,'[0-9]{8}:[0-9]{2}:[0-9]{2}','STAMP') from user_tab_cols where hidden_column='YES';", "select 'ids='||column_name||column_id||internal_column_id from user_tab_cols where table_name='T' and hidden_column='NO' order by internal_column_id;");
    expect(out).toContain('n=3:YES:13');
    expect(out).toContain('name=SYS_C00002_STAMP$');
    expect(out).toContain('ids=C23');
  });
  it('DROP UNUSED COLUMNS removes it', async () => {
    const out = await lab('create table t (a number, b number, c number);', 'alter table t set unused column b;', 'alter table t drop unused columns;', "select 'n='||count(*)||':'||max(internal_column_id) from user_tab_cols where table_name='T';");
    expect(out).toContain('n=2:2');
  });
  it('second LONG column', async () => {
    const out = await lab('create table t (a long, b long);', 'create table u (a long);', 'alter table u add (b long);');
    expect(out.match(/ORA-01754: a table may contain only one column of type LONG/g)?.length).toBe(2);
  });
  it('LONG to CLOB', async () => {
    const out = await lab('create table t (a long);', 'alter table t modify a clob;', "select 'type='||data_type from user_tab_columns where table_name='T';");
    expect(out).toContain('type=CLOB');
  });
});
