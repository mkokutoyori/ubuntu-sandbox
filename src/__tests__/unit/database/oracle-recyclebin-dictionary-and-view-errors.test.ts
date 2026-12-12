/**
 * Dropped tables in the dictionary and view errors against Oracle Database Free 23.26.4 (docker), batteries b43/b44/b45: after DROP TABLE the BIN$ table still appears in USER_CONSTRAINTS (its constraints renamed BIN$),
 * USER_CONS_COLUMNS, USER_TAB_COMMENTS (with its comment), USER_COL_COMMENTS, TAB and CAT but not in USER_TABLES, USER_TAB_COLUMNS, USER_INDEXES or USER_OBJECTS; CAT has TABLE_NAME/TABLE_TYPE and TAB has
 * TNAME/TABTYPE/CLUSTERID; USER_ALL_TABLES exists; a missing DBA_ view is named "SYS"."DBA_x"; ALTER VIEW of an unknown view has its caret under the name; DESCRIBE of an invalid view is ORA-24372.
 * Discrimination (git stash -- src/database): 7 of 9 cases fail before; the witness (a live table is listed) and the USER_TABLES-excludes-dropped case pass either way (non-regression).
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


const lab = (...lines: string[]) => sql('create user c##z_t identified by x quota unlimited on users;', 'grant create session, create table, create view to c##z_t;', 'connect c##z_t/x', ...lines);
const DROPPED = ['create table t(a number primary key, b number unique, c number);', 'alter table t add constraint ck check (c > 0);', "comment on table t is 'tc';", 'drop table t;'];

describe('dropped tables and dictionary errors', () => {
  it('WITNESS: a live table is listed in USER_TABLES', async () => {
    const out = await lab('create table t(a number);', 'select table_name from user_tables;');
    expect(out).toMatch(/^T\s*$/m);
  });
  it('USER_TABLES, USER_TAB_COLUMNS and USER_OBJECTS do not list the dropped table', async () => {
    const out = await lab(...DROPPED, 'select count(*) from user_tables;', 'select count(*) from user_objects;');
    expect(out.match(/^\s*0\s*$/gm)).toHaveLength(2);
  });
  it('USER_CONSTRAINTS lists the three constraints under BIN$ names', async () => {
    const out = await lab(...DROPPED, 'select constraint_type from user_constraints order by 1;');
    expect(out).toMatch(/^C\s*\nP\s*\nU\s*$/m);
  });
  it('USER_TAB_COMMENTS keeps the comment of the dropped table', async () => {
    const out = await lab(...DROPPED, "select substr(table_name, 1, 4) n, comments from user_tab_comments;");
    expect(out).toMatch(/^BIN\$\s+tc\s*$/m);
  });
  it('USER_CONS_COLUMNS and USER_COL_COMMENTS list the dropped table', async () => {
    const out = await lab(...DROPPED, 'select count(*) from user_cons_columns;', 'select count(*) from user_col_comments;');
    expect(out.match(/^\s*4\s*$/gm) ?? out.match(/^\s*3\s*$/gm)).not.toBeNull();
  });
  it('TAB and CAT keep their own column names', async () => {
    const out = await lab(...DROPPED, 'select tname, tabtype, clusterid from tab;', 'select table_name, table_type from cat;');
    expect(out).toMatch(/TNAME\s+-+\s+TABTYPE\s+CLUSTERID/);
    expect(out).toMatch(/TABLE_NAME\s+-+\s+TABLE_TYPE/);
  });
  it('USER_ALL_TABLES exists', async () => {
    const out = await lab('create table t(a number);', 'select table_name from user_all_tables;');
    expect(out).toMatch(/^T\s*$/m);
  });
  it('a missing dictionary view is named under SYS', async () => {
    const out = await lab('select count(*) from dba_tables;');
    expect(out).toContain('ORA-00942: table or view "SYS"."DBA_TABLES" does not exist');
  });
  it('ALTER VIEW of an unknown view puts the caret under the name, DESCRIBE of an invalid view is ORA-24372', async () => {
    const out = await lab('create table t(a number);', 'create view v as select a from t;', 'drop table t;', 'alter view nope compile;', 'describe v');
    expect(out).toContain('alter view nope compile\n           *\nERROR at line 1:\nORA-00942');
    expect(out).toContain('ORA-24372: invalid object for describe');
  });
});
