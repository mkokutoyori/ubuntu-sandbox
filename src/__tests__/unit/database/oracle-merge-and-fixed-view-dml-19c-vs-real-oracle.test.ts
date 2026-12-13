/**
 * Batteries b171/b172 against Oracle Database 19c 19.9 (docker, non-CDB): MERGE validates the INSERT column list (ORA-00904 under the column), a second WHEN MATCHED (or NOT MATCHED) is ORA-00905 under the word MATCHED/NOT,
 * MERGE accepts a hint, ORA-12899 of a MERGE update sits under the value, and DML on a V$/GV$/X$ fixed view is ORA-02030 (caret under the view name) for INSERT, UPDATE, DELETE and MERGE.
 * Discrimination (git stash -- src/database): 6 of 8 cases fail before; the witnesses (a plain merge, an unknown update column) pass either way.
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

const lab = (...lines: string[]) => sql('create user c##z_t identified by x quota unlimited on users;', 'grant create session, create table to c##z_t;', 'connect c##z_t/x',
  'create table t (id number primary key, v varchar2(10), n number);', 'create table s (id number, v varchar2(10), n number);', "insert into t values (1, 'a', 10);", "insert into s values (1, 'x', 100);", ...lines);

describe('19c MERGE and fixed views', () => {
  it('WITNESS: a plain merge updates', async () => {
    expect(await lab('merge into t using s on (t.id = s.id) when matched then update set t.n = s.n;')).toContain('1 row merged.');
  });
  it('WITNESS: an unknown update column is ORA-00904', async () => {
    expect(await lab('merge into t using s on (t.id = s.id) when matched then update set t.zz = 1;')).toContain('ORA-00904: "T"."ZZ": invalid identifier');
  });
  it('an unknown insert column is ORA-00904 under the column', async () => {
    const statement = 'merge into t using s on (t.id = s.id) when not matched then insert (zz) values (1)';
    expect(await lab(`${statement};`)).toContain(`${statement}\n${' '.repeat(statement.indexOf('zz'))}*\nERROR at line 1:\nORA-00904: "ZZ": invalid identifier`);
  });
  it('a second WHEN MATCHED is ORA-00905 under MATCHED', async () => {
    const statement = 'merge into t using s on (t.id = s.id) when matched then update set t.v = s.v when matched then update set t.n = 1';
    expect(await lab(`${statement};`)).toContain(`${statement}\n${' '.repeat(statement.lastIndexOf('matched'))}*\nERROR at line 1:\nORA-00905: missing keyword`);
  });
  it('a hint after MERGE is accepted', async () => {
    expect(await lab("merge /*+ append */ into t using s on (t.id = s.id) when matched then update set v = 'k';")).toContain('1 row merged.');
  });
  it('ORA-12899 of a merge update sits under the value', async () => {
    const statement = "merge into t using s on (t.id = s.id) when matched then update set v = 'abcdefghijklmnop'";
    expect(await lab(`${statement};`)).toContain(`${statement}\n${' '.repeat(statement.indexOf("'abc"))}*\nERROR at line 1:\nORA-12899`);
  });
  it('update, delete and insert on a V$ view are ORA-02030 under the name', async () => {
    const statement = 'update v$session set sid = 1';
    const out = await lab(`${statement};`, 'delete from v$session;', 'insert into v$session (sid) values (1);');
    expect(out).toContain(`${statement}\n${' '.repeat(statement.indexOf('v$session'))}*\nERROR at line 1:\nORA-02030: can only select from fixed tables/views`);
    expect(out.match(/ORA-02030/g)?.length).toBe(3);
  });
  it('merge into a GV$ view is ORA-02030', async () => {
    expect(await lab('merge into gv$session using dual on (1 = 1) when matched then update set sid = 1;')).toContain('ORA-02030');
  });
});
