/**
 * DROP COLUMN and a second PRIMARY KEY against Oracle Database Free 23.26.4 (docker), batteries b41/b42: ALTER TABLE ... ADD PRIMARY KEY on a table that has one is ORA-02260 (caret under PRIMARY),
 * a foreign key of unequal type has its caret under the first column (ORA-02267), DROP COLUMN drops the single-column constraints and the indexes holding the column, refuses a parent key column (ORA-12992)
 * and a multi-column constraint (ORA-12991) with the caret under the column, and CASCADE CONSTRAINTS drops those constraints and the foreign keys that reference them.
 * Discrimination (git stash -- src/database): 5 of 7 cases fail before; the witness (a plain column drops) and the unknown-column ORA-00904 pass either way (non-regression).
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
const flat = (text: string) => text.replace(/\n+/g, '\n').replace(/virtual column\nexpression/, 'virtual column expression');


const lab = (...lines: string[]) => sql('create user c##z_t identified by x quota unlimited on users;', 'grant create session, create table to c##z_t;', 'connect c##z_t/x', ...lines);

describe('drop column and primary keys', () => {
  it('WITNESS: a plain column drops', async () => {
    const out = await lab('create table c##z_w(a number, b number);', 'alter table c##z_w drop column b;', "select column_name from user_tab_columns where table_name = 'C##Z_W';");
    expect(out).toMatch(/^A\s*$/m);
    expect(out).not.toMatch(/^B\s*$/m);
  });
  it('a second primary key is ORA-02260 with the caret under PRIMARY', async () => {
    const out = await lab('create table c##z_p(id number primary key, u number);', 'alter table c##z_p add constraint pk3 primary key (u);');
    expect(out).toContain('alter table c##z_p add constraint pk3 primary key (u)\n' + ' '.repeat(38) + '*\nERROR at line 1:\nORA-02260: table can have only one primary key');
  });
  it('a single-column constraint goes with its column', async () => {
    const out = await lab('create table c##z_s(a number constraint c_a check (a > 0), b number);', 'alter table c##z_s drop column a;', "select count(*) from user_constraints where constraint_name = 'C_A';");
    expect(out).toMatch(/^\s*0\s*$/m);
  });
  it('a multi-column constraint refuses with ORA-12991 under the column', async () => {
    const out = await lab('create table c##z_m(b number, c number, constraint c##z_u unique (b, c));', 'alter table c##z_m drop column b;');
    expect(out).toContain('alter table c##z_m drop column b\n' + ' '.repeat(31) + '*\nERROR at line 1:\nORA-12991: column is referenced in a multi-column constraint');
  });
  it('a referenced parent key column refuses with ORA-12992', async () => {
    const out = await lab('create table c##z_pp(a number primary key, b number);', 'create table c##z_cc(x number references c##z_pp(a));', 'alter table c##z_pp drop column a;');
    expect(out).toContain('ORA-12992: cannot drop parent key column');
  });
  it('CASCADE CONSTRAINTS drops the key, the foreign key and the index', async () => {
    const out = await lab('create table c##z_q(a number primary key, b number, c number);', 'create index c##z_ib on c##z_q(b);', 'create table c##z_r(x number references c##z_q(a));', 'alter table c##z_q drop column a cascade constraints;', 'alter table c##z_q drop column b;', "select count(*) from user_constraints where table_name in ('C##Z_Q', 'C##Z_R');", "select count(*) from user_indexes where table_name = 'C##Z_Q';");
    expect(out).toContain('Table altered.');
    expect(out.match(/^\s*0\s*$/gm)).toHaveLength(2);
  });
  it('DROP COLUMN of an unknown column is ORA-00904', async () => {
    const out = await lab('create table c##z_u(a number, b number);', 'alter table c##z_u drop column zz;');
    expect(out).toContain('ORA-00904: "ZZ": invalid identifier');
  });
});
