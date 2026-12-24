/**
 * Batteries b27/b28/b29 against Oracle Database Free 23.26.4 (docker): ALTER TABLE MOVE makes the table's indexes UNUSABLE (not with ONLINE), SHRINK SPACE without row movement is ORA-10636, plain COMPRESS is ENABLED BASIC,
 * STORAGE (INITIAL ...) is ORA-02203 under INITIAL, SEGMENT CREATION IMMEDIATE allocates the segment at once, statistics appear in USER_TAB_COLUMNS with LOW_VALUE/HIGH_VALUE as raw internal hex (numbers C1.., text bytes, DATE 7 bytes)
 * and the real minimum and maximum (numeric, not textual), ANALYZE gives GLOBAL_STATS NO and an AVG_COL_LEN one byte shorter than DBMS_STATS, and USER_TS_QUOTAS reports the extents of the user's segments.
 * Discrimination (git stash -- src/database): 8 of 10 cases fail before; the witness (the table is created and queried) and MOVE ONLINE (the index stays valid) pass either way.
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


const lab = ['create user c##z_u identified by "Abcd#1234" quota 10m on users;', 'grant create session, create table to c##z_u;', 'connect c##z_u/"Abcd#1234"'];

describe('segments, statistics and quota', () => {
  it('WITNESS: a table is created and queried', async () => {
    expect(await sql(...lab, 'create table t (id number primary key, v varchar2(10));', 'insert into t values (1,1);', 'select count(*) from t;')).toContain('1');
  });
  it('MOVE makes the primary key index UNUSABLE', async () => {
    const out = await sql(...lab, 'create table t (id number primary key, v varchar2(10));', 'alter table t move;', "select 'X'||status||'X' from user_indexes;");
    expect(out).toContain('XUNUSABLEX');
  });
  it('MOVE ONLINE keeps the index valid', async () => {
    const out = await sql(...lab, 'create table t (id number primary key, v varchar2(10));', 'alter table t move online;', "select 'X'||status||'X' from user_indexes;");
    expect(out).toContain('XVALIDX');
  });
  it('SHRINK SPACE without row movement is ORA-10636', async () => {
    const out = await sql(...lab, 'create table t (id number);', 'insert into t values (1);', 'alter table t shrink space;');
    expect(out).toContain('ORA-10636: ROW MOVEMENT is not enabled');
  });
  it('plain COMPRESS is ENABLED BASIC', async () => {
    const out = await sql(...lab, 'create table t (id number);', 'alter table t compress;', "select 'X'||compression||compress_for||'X' from user_tables;");
    expect(out).toContain('XENABLEDBASICX');
  });
  it('STORAGE (INITIAL) is ORA-02203 under INITIAL', async () => {
    const statement = 'alter table t storage (initial 1m)';
    const out = await sql(...lab, 'create table t (id number);', `${statement};`);
    expect(out).toContain(`${statement}\n${' '.repeat(statement.indexOf('initial'))}*\nERROR at line 1:\nORA-02203: INITIAL storage options not allowed`);
  });
  it('SEGMENT CREATION IMMEDIATE allocates the segment', async () => {
    const out = await sql(...lab, 'create table t (id number) segment creation immediate;', 'create table u (id number) segment creation deferred;', "select 'X'||segment_name||'X' from user_segments;");
    expect(out).toContain('XTX');
    expect(out).not.toContain('XUX');
  });
  it('statistics reach USER_TAB_COLUMNS with raw minimum and maximum', async () => {
    const out = await sql(...lab, 'create table t (id number, v varchar2(10));', "insert into t select level, 'v'||level from dual connect by level <= 20;", "exec dbms_stats.gather_table_stats(user,'T')",
      "select 'X'||column_name||'|'||num_distinct||'|'||low_value||'|'||high_value||'|'||global_stats||'|'||avg_col_len||'X' from user_tab_columns order by column_id;");
    expect(out).toContain('XID|20|C102|C115|YES|3X');
    expect(out).toContain('XV|20|7631|7639|YES|4X');
  });
  it('ANALYZE gives GLOBAL_STATS NO and a shorter AVG_COL_LEN', async () => {
    const out = await sql(...lab, 'create table t (id number);', 'insert into t select level from dual connect by level <= 20;', 'analyze table t compute statistics;',
      "select 'X'||column_name||'|'||global_stats||'|'||avg_col_len||'X' from user_tab_columns;");
    expect(out).toContain('XID|NO|2X');
  });
  it('USER_TS_QUOTAS reports the segments of the user', async () => {
    const out = await sql(...lab, 'create table t (id number primary key);', 'insert into t values (1);', "select 'X'||bytes||'X' from user_ts_quotas;");
    expect(out).toContain('X131072X');
  });
});
