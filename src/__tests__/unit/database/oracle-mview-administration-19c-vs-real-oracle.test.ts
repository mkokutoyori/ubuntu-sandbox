/*
 * Measured on Oracle 19c (19.9, q193, q197): ALTER MATERIALIZED VIEW (REFRESH, QUERY REWRITE, COMPILE, CONSIDER
 * FRESH, RENAME), ORA-01732 for DML on the container of a materialized view, ORA-12083 for DROP TABLE of one,
 * USER_MVIEW_COMMENTS with the default 'snapshot table for snapshot OWNER.NAME'. The ORA-23413 caret is checked by the transcript only.
 * 5 of 6 cases fail before; the witness (a plain table accepts DML) passes either way.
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

const setup = ['create user u1 identified by u1 quota unlimited on users;', 'grant create session, create table, create materialized view to u1;', 'connect u1/u1', 'create table t1 (id number primary key, v varchar2(10));', 'create materialized view mv1 as select id, v from t1;'];

describe('materialized view administration', () => {
  it('witness: a plain table accepts DML', async () => {
    expect(await sql(...setup, 'insert into t1 values (1, 1);')).toContain('1 row created.');
  });
  it('refuses DML on the container', async () => {
    const out = await sql(...setup, 'insert into mv1 values (1, 1);', 'update mv1 set v = 1;', 'delete from mv1;');
    expect(out.match(/ORA-01732/g)).toHaveLength(3);
  });
  it('ALTER MATERIALIZED VIEW changes the refresh method and the rewrite flag', async () => {
    const out = await sql(...setup, 'alter materialized view mv1 refresh complete on demand;', 'alter materialized view mv1 enable query rewrite;', 'select refresh_method || rewrite_enabled from user_mviews;');
    expect(out).toContain('COMPLETEY');
  });
  it('ALTER MATERIALIZED VIEW refuses a missing view, a rename and a fresh view', async () => {
    const out = await sql(...setup, 'alter materialized view mvx compile;', 'alter materialized view mv1 rename to mv2;', 'alter materialized view mv1 consider fresh;');
    expect(out).toMatch(/ORA-12003[\s\S]*ORA-32318[\s\S]*ORA-30374/);
  });
  it('DROP TABLE of a view container asks for DROP MATERIALIZED VIEW', async () => {
    expect(await sql(...setup, 'drop table mv1;')).toContain('ORA-12083: must use DROP MATERIALIZED VIEW to drop "U1"."MV1"');
  });
  it('USER_MVIEW_COMMENTS gives the default text and the comment set', async () => {
    const out = await sql(...setup, 'select mview_name || \'|\' || comments from user_mview_comments;', 'comment on materialized view mv1 is \'hello\';', 'select comments from user_mview_comments;');
    expect(out).toContain('MV1|snapshot table for snapshot U1.MV1');
    expect(out).toMatch(/\nhello/);
  });
});
