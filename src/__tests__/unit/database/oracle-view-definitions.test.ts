/**
 * Views against Oracle Database Free 23.26.4 (docker), b170 battery: a view column list of the wrong width is ORA-01730, a duplicate view column ORA-00957 and an unnamed expression ORA-00998 (carets under the list,
 * the second column and the expression); CREATE VIEW ... SELECT * freezes the column list (USER_VIEWS.TEXT reads select "ID","V","N" from z_t and a column added later does not appear); ALTER TABLE ... DROP COLUMN
 * on a SYS table is ORA-12988.
 * Discrimination (git stash -- src/database): 6 of 6 cases fail before.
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

const CAPTION = 'ERROR at line 1:';
const refusal = (statement: string, caret: number, message: string) => `${statement}\n${' '.repeat(caret)}*\n${CAPTION}\n${message}`;
const TABLE = ['create table z_t (id number, v varchar2(10), n number);'];

describe('view definitions', () => {
  it('a column list of the wrong width', async () => {
    const statement = 'create view z_v3 (a) as select id, v from z_t';
    expect(await sql(...TABLE, `${statement};`)).toContain(refusal(statement, 18, 'ORA-01730: invalid number of column names specified'));
  });
  it('a duplicate view column', async () => {
    const statement = 'create view z_v4 as select id, id from z_t';
    expect(await sql(...TABLE, `${statement};`)).toContain(refusal(statement, 31, 'ORA-00957: duplicate column name'));
  });
  it('an unnamed expression', async () => {
    const statement = 'create view z_v5 as select id + 1 from z_t';
    expect(await sql(...TABLE, `${statement};`)).toContain(refusal(statement, 30, 'ORA-00998: must name this expression with a column alias'));
  });
  it('SELECT * is frozen at creation', async () => {
    const out = await sql('SET PAGESIZE 100 LINESIZE 150', ...TABLE, 'insert into z_t values (1, 1, 1);', 'create view z_v6 as select * from z_t;', 'alter table z_t add (w number);', "select text, text_length from user_views where view_name = 'Z_V6';", 'select * from z_v6;');
    expect(out).toContain('select "ID","V","N" from z_t');
    expect(flat(out)).toMatch(/ID V N -+ -+ -+ 1 1 1/);
    expect(flat(out)).not.toMatch(/ID V N W/);
  });
  it('the frozen text is 28 characters long', async () => {
    const out = await sql('SET PAGESIZE 100 LINESIZE 150', ...TABLE, 'create view z_v6 as select * from z_t;', "select text_length from user_views where view_name = 'Z_V6';");
    expect(flat(out)).toContain('TEXT_LENGTH ----------- 28');
  });
  it('DROP COLUMN on a table owned by SYS', async () => {
    const statement = 'alter table z_t drop column v';
    expect(await sql(...TABLE, `${statement};`)).toContain(refusal(statement, 0, 'ORA-12988: cannot drop column from table owned by SYS'));
  });
});
