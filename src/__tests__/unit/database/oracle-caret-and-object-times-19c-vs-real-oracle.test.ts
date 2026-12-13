/**
 * Measured on Oracle 19c EE 19.9 (container ora19, non-CDB), batteries b180-b182.
 * ORA-01438 and ORA-12899 put the caret under the value that overflows: the start of a
 * plain value, the root operator of an expression (the second '|' of '||'), the first select
 * item of a scalar subquery, the select item of an INSERT ... SELECT, the MERGE branches.
 * DBA_OBJECTS.CREATED is the creation instant (stable between two queries) and LAST_DDL_TIME
 * moves on ALTER; a flashback query older than the last DDL of the table is ORA-01466.
 * DBA_OBJECTS rows had two cells more than columns, so a join of two instances of USER_OBJECTS
 * read the second one shifted (b183). 10 of 11 cases fail before the fix; the WITNESS (an
 * in-range insert) passes either way.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { resetCounters, MACAddress } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';
import { OracleDatabase } from '@/database/oracle/OracleDatabase';
import { listRegisteredViews } from '@/database/oracle/views/registry';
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

const lab = (...lines: string[]) => sql('create user c##z_t identified by x quota unlimited on users;', 'grant create session, create table to c##z_t;', 'connect c##z_t/x', ...lines);
const t = (...lines: string[]) => lab('create table t (id number primary key, v varchar2(5), n number(2));', 'insert into t values (1, \'a\', 1);', ...lines);
const caretAt = (out: string, statement: string, token: string, nth = 0): void => {
  let at = -1;
  for (let i = 0; i <= nth; i++) at = statement.indexOf(token, at + 1);
  expect(out).toContain(`${statement}\n${' '.repeat(at)}*`);
};

describe('19c carets for overflowing values and object times', () => {
  it('WITNESS: an in-range value is accepted', async () => {
    expect(await t("insert into t values (2, 'b', 99);")).toContain('1 row created.');
  });
  it('INSERT with an arithmetic value points at the operator', async () => {
    const statement = "insert into t values (3, 'a', 10 * 10)";
    caretAt(await t(`${statement};`), statement, '*');
  });
  it('UPDATE points at the root operator', async () => {
    const statement = 'update t set n = 99 + n';
    caretAt(await t(`${statement};`), statement, '+');
  });
  it('UPDATE with a scalar subquery points at its select item', async () => {
    const statement = 'update t set n = (select 100 from dual)';
    caretAt(await t(`${statement};`), statement, '100');
  });
  it('INSERT ... SELECT points at the select item', async () => {
    const statement = "insert into t select 5, 'a', 100 from dual";
    caretAt(await t(`${statement};`), statement, '100');
  });
  it('MERGE UPDATE points at the assigned value', async () => {
    const statement = 'merge into t using dual on (t.id = 1) when matched then update set n = 100';
    caretAt(await t(`${statement};`), statement, '100');
  });
  it('ORA-12899 on a concatenation points at the second bar', async () => {
    const statement = "update t set v = 'abc' || 'defg'";
    expect(await t(`${statement};`)).toContain(`${statement}\n${' '.repeat(statement.indexOf('||') + 1)}*`);
  });
  it('CREATED is stable and LAST_DDL_TIME moves on ALTER', async () => {
    const out = await t('exec dbms_session.sleep(2);', 'alter table t add (x number);', "select 'C' || case when created = last_ddl_time then 'same' else 'diff' end from user_objects where object_name = 'T';", "select 'S' || case when a.created = b.created then 'same' else 'diff' end from user_objects a, user_objects b where a.object_name = 'T' and b.object_name = 'T';");
    expect(out).toContain('Cdiff');
    expect(out).toContain('Ssame');
  });
  it('a flashback query older than the last DDL is ORA-01466', async () => {
    const out = await t("select id from t as of timestamp (systimestamp - interval '1' hour);");
    expect(out).toContain('ORA-01466: unable to read data - table definition has changed');
  });
  it('a self-join of USER_OBJECTS filters on the second instance', async () => {
    const out = await lab('create table t (id number);', "select 'A' || count(*) from user_objects a, user_objects b where a.object_name = 'T' and b.object_name = 'T';", "select 'B' || count(*) from user_objects a, user_tables b where b.table_name = 'T';");
    expect(out).toContain('A1');
    expect(out).toContain('B1');
  });
  it('every dictionary view row is as wide as its column list', () => {
    const database = new OracleDatabase();
    const catalog = (database as unknown as { catalog: { queryCatalogView(name: string, user: string, roles: null, instance: unknown): { isQuery: boolean; columns: unknown[]; rows: unknown[][] } | null } }).catalog;
    const instance = (database as unknown as { instance: unknown }).instance;
    const misaligned: string[] = [];
    let checked = 0;
    for (const view of listRegisteredViews()) {
      const result = catalog.queryCatalogView(view.name, 'SYS', null, instance);
      if (result === null || !result.isQuery) continue;
      checked += result.rows.length;
      if (result.rows.some(row => row.length !== result.columns.length)) misaligned.push(view.name);
    }
    expect(checked).toBeGreaterThan(1000);
    expect(misaligned).toEqual([]);
  });
});
