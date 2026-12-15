/*
 * Measured on Oracle 19c (q337-q339): dependencies on a table are fine-grained. ADD COLUMN or MODIFY of a datatype leaves
 * VALID a trigger or unit that names columns (:new.v, count(id), insert (id)) unless it names the changed one, and invalidates
 * those with a table-level dependency: no column named at all, T%ROWTYPE, select *, delete from T. A trigger depends on
 * SYS.STANDARD only when its body uses PL/SQL constructs (not for `begin null; end;`); T%ROWTYPE is a dependency on T.
 * 5 of 7 cases fail before; the witnesses (MODIFY of a named column, RENAME TABLE) pass either way. The earlier probe
 * oracle-invalidation-triggers-revoke measured a `begin null; end;` trigger, which is table-level, so it still holds.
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

const lab = ['create user u identified by x quota unlimited on users;', 'grant create session, create table, create procedure, create trigger to u;', 'connect u/x', 'create table t (id number primary key, v varchar2(10), z number);', 'create or replace trigger tr before insert on t for each row begin :new.v := \'x\'; end;', '/', 'create or replace function f1 return number as r t%rowtype; begin return 1; end;', '/'];
const lines = (out: string): string[] => out.split('\n').map(line => line.trim().replace(/\s+/g, ' ')).filter(line => line.length > 0);
const statusOf = (name: string) => `select '${name}:' || status from user_objects where object_name = '${name}';`;

describe('invalidation by ALTER TABLE', () => {
  it('ADD COLUMN keeps the trigger valid', async () => {
    expect(lines(await sql(...lab, 'alter table t add (w number);', statusOf('TR')))).toContain('TR:VALID');
  });
  it('ADD COLUMN invalidates a %ROWTYPE user', async () => {
    expect(lines(await sql(...lab, 'alter table t add (w number);', statusOf('F1')))).toContain('F1:INVALID');
  });
  it('MODIFY of an unrelated column keeps the trigger valid', async () => {
    expect(lines(await sql(...lab, 'alter table t modify (z number(5));', statusOf('TR')))).toContain('TR:VALID');
  });
  it('trigger depends on STANDARD', async () => {
    expect(lines(await sql(...lab, "select name || ':' || referenced_name from user_dependencies where name = 'TR' order by 1;"))).toContain('TR:STANDARD');
  });
  it('%ROWTYPE is a dependency on the table', async () => {
    expect(lines(await sql(...lab, "select name || ':' || referenced_name from user_dependencies where name = 'F1' order by 1;"))).toContain('F1:T');
  });
  it('witness: MODIFY of a column the trigger names', async () => {
    expect(lines(await sql(...lab, 'alter table t modify (v varchar2(20));', statusOf('TR')))).toContain('TR:INVALID');
  });
  it('witness: RENAME TABLE invalidates the trigger', async () => {
    expect(lines(await sql(...lab, 'alter table t rename to t2;', statusOf('TR')))).toContain('TR:INVALID');
  });
});
