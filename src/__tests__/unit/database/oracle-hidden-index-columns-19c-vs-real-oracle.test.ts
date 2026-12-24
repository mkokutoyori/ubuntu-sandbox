/*
 * Measured on Oracle 19c (q333-q336): CREATE INDEX accepts an arithmetic expression (id + 1, d); the hidden virtual columns
 * SYS_NCnnnnn$ of a function-based or DESC index are listed by USER_TAB_COLS (HIDDEN_COLUMN YES, USER_GENERATED NO, the
 * expression as DATA_DEFAULT) and not by USER_TAB_COLUMNS; LOB indexes SYS_IL...$$ are listed by USER_INDEXES (type LOB)
 * and not by USER_IND_COLUMNS; USER_IND_EXPRESSIONS prints TO_CHAR("D",'YYYY') without spaces; dropping a column drops the
 * function-based indexes on it and the surviving hidden columns are renumbered. 6 of 8 cases fail before; the witnesses
 * (USER_TAB_COLUMNS hides them, LOB index absent from USER_IND_COLUMNS) pass either way.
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

const table = ['create user u identified by x quota unlimited on users;', 'grant create session, create table to u;', 'connect u/x', 'create table t (id number, v varchar2(10), d date, c clob);'];
const lines = (out: string): string[] => out.split('\n').map(line => line.trim().replace(/\s+/g, ' ')).filter(line => line.length > 0);

describe('hidden columns of function-based indexes and LOB indexes', () => {
  it('an arithmetic expression is a valid index key', async () => {
    const out = await sql(...table, 'create index i2 on t (id + 1, d);', "select column_expression from user_ind_expressions where index_name = 'I2';");
    expect(out).not.toContain('ORA-00907');
    expect(lines(out)).toContain('"ID"+1');
  });
  it('USER_TAB_COLS lists the hidden columns', async () => {
    const out = await sql(...table, 'create index i1 on t (upper(v));', 'create index i3 on t (v desc);', "select column_name || ':' || hidden_column || ':' || virtual_column || ':' || user_generated || ':' || internal_column_id from user_tab_cols where hidden_column = 'YES' order by internal_column_id;");
    expect(lines(out)).toEqual(expect.arrayContaining(['SYS_NC00005$:YES:YES:NO:5', 'SYS_NC00006$:YES:YES:NO:6']));
  });
  it('the expression is the hidden column default', async () => {
    const out = await sql(...table, 'create index i1 on t (upper(v));', "select data_default from user_tab_cols where column_name = 'SYS_NC00005$';");
    expect(lines(out)).toContain('UPPER("V")');
  });
  it('a LOB index is listed by USER_INDEXES', async () => {
    const out = await sql(...table, "select index_type || ':' || uniqueness from user_indexes where index_type = 'LOB';");
    expect(lines(out)).toContain('LOB:UNIQUE');
  });
  it('TO_CHAR expression text', async () => {
    const out = await sql(...table, "create index i4 on t (to_char(d, 'YYYY'));", 'select column_expression from user_ind_expressions;');
    expect(lines(out)).toContain('TO_CHAR("D",\'YYYY\')');
  });
  it('dropping a column drops the function-based indexes on it and renumbers', async () => {
    const out = await sql(...table, 'create index i1 on t (upper(v));', 'create index i2 on t (id + 1);', 'alter table t drop column v;', "select index_name || ':' || column_name from user_ind_columns order by 1;");
    expect(lines(out)).toContain('I2:SYS_NC00004$');
    expect(lines(out).filter(line => line.startsWith('I1:'))).toEqual([]);
  });
  it('witness: USER_TAB_COLUMNS hides them', async () => {
    const out = await sql(...table, 'create index i1 on t (upper(v));', "select count(*) from user_tab_columns where column_name like 'SYS_NC%';");
    expect(lines(out)).toContain('0');
  });
  it('witness: LOB index absent from USER_IND_COLUMNS', async () => {
    const out = await sql(...table, "select count(*) from user_ind_columns where index_name like 'SYS_IL%';");
    expect(lines(out)).toContain('0');
  });
});
