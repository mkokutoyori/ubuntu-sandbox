/**
 * Measured on Oracle Database 19c 19.9 (docker, doctorkirk/oracle-19c), batteries b139-b141: a source row updates EVERY target row its ON condition accepts (ON (1=1) over two rows is "2 rows merged.", the simulator stopped at the first), a target row met twice is ORA-30926 "unable to get a stable set of rows in the source tables" (the 23ai text carried a rowid), met again after the DELETE clause removed it is ORA-08006, and the caret of both stands under a plain source table, under the target when the source is a subquery.
 * Discrimination (git stash -- src/database): 4 of 7 cases fail before; the witness, the subquery caret and the failed-MERGE rollback pass either way.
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
const flat = (text: string) => text.replace(/\s+/g, ' ');
const lab = ['create user c##z_t identified by x quota unlimited on users;', 'grant create session, create table to c##z_t;', 'connect c##z_t/x', 'create table a (id number, v varchar2(10));', 'create table b (id number, v varchar2(10));', "insert into a values (1, 'a');", "insert into a values (2, 'b');", "insert into b values (1, 'x');", "insert into b values (1, 'y');"];
const caretOf = (out: string, statement: string) => out.split('\n')[out.split('\n').findIndex(line => line === statement) + 1];

describe('19c MERGE matches', () => {
  it('WITNESS: one source row on one target row', async () => {
    expect(flat(await sql(...lab, "merge into a t using (select 2 id from dual) s on (t.id = s.id) when matched then update set t.v = 'q';"))).toContain('1 row merged.');
  });

  it('ON (1=1) updates every target row', async () => {
    const out = flat(await sql(...lab, "merge into a t using dual on (1=1) when matched then update set t.v = 'x';", 'select id, v from a order by id;'));
    expect(out).toContain('2 rows merged.');
    expect(out).toMatch(/1 x 2 x/);
  });

  it('a source with two matches is the 19c ORA-30926, caret under the source table', async () => {
    const statement = 'merge into a t using b s on (t.id = s.id) when matched then update set t.v = s.v';
    const out = await sql(...lab, `${statement};`);
    expect(out).toContain('ORA-30926: unable to get a stable set of rows in the source tables');
    expect(caretOf(out, statement)).toBe(`${' '.repeat(21)}*`);
  });

  it('with a DELETE clause the second match is ORA-08006', async () => {
    const out = await sql(...lab, "merge into a t using b s on (t.id = s.id) when matched then update set t.v = s.v delete where t.v = 'x';");
    expect(out).toContain('ORA-08006: specified row no longer exists');
  });

  it('a subquery source puts the caret under the target', async () => {
    const statement = 'merge into a t using (select * from b) s on (t.id = s.id) when matched then update set t.v = s.v';
    const out = await sql(...lab, `${statement};`);
    expect(caretOf(out, statement)).toBe(`${' '.repeat(11)}*`);
  });

  it('a failed MERGE leaves the rows as they were', async () => {
    expect(flat(await sql(...lab, 'merge into a t using b s on (t.id = s.id) when matched then update set t.v = s.v;', 'select id, v from a order by id;'))).toMatch(/1 a 2 b/);
  });

  it('ON (1=1) with a NOT MATCHED branch does not insert when rows matched', async () => {
    const out = flat(await sql(...lab, "merge into a t using dual on (1=1) when matched then update set t.v = 'y' when not matched then insert (id) values (9);", 'select count(*) from a;'));
    expect(out).toContain('2 rows merged.');
    expect(out).toMatch(/ 2 $/);
  });
});
