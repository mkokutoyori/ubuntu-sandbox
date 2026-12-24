/**
 * Table rename and MODIFY DEFAULT against Oracle Database Free 23.26.4 (docker), b6 battery: ALTER TABLE RENAME TO carries the table comment and the column comments to the new name
 * (USER_TAB_COMMENTS, USER_COL_COMMENTS), and MODIFY col DEFAULT changes USER_TAB_COLUMNS.DATA_DEFAULT (DEFAULT NULL shows null) and the value later inserts receive.
 * Discrimination (git stash -- src/database): 3 of 4 cases fail before; the witness (comments readable before the rename) passes either way.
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

describe('rename table and modify default', () => {
  const setup = ["create table c##z_t(id number, v varchar2(10) default 'x');", "comment on table c##z_t is 'tab note';", "comment on column c##z_t.v is 'col note';"];
  it('WITNESS: the comments are readable before the rename', async () => {
    const out = await sql(...setup, "select comments from user_tab_comments where table_name = 'C##Z_T';");
    expect(out).toContain('tab note');
  });
  it('the table comment follows the rename', async () => {
    const out = await sql(...setup, 'alter table c##z_t rename to c##z_r;', "select comments from user_tab_comments where table_name = 'C##Z_R';");
    expect(out).toContain('tab note');
  });
  it('the column comments follow the rename', async () => {
    const out = await sql(...setup, 'alter table c##z_t rename to c##z_r;', "select comments from user_col_comments where table_name = 'C##Z_R' and column_name = 'V';");
    expect(out).toContain('col note');
  });
  it('MODIFY DEFAULT changes the dictionary and the inserted value', async () => {
    const out = await sql(...setup, "alter table c##z_t modify v default 'y';", "select data_default from user_tab_columns where table_name = 'C##Z_T' and column_name = 'V';", 'insert into c##z_t(id) values (1);', 'select v from c##z_t;');
    expect(out).toMatch(/DATA_DEFAULT\s+-+\s+'y'/);
    expect(out).toMatch(/V\s+-+\s+y\s/);
  });
});
