/**
 * Invalidation of dependents and a stored function called without parentheses, against a real Oracle 19.9 (non-CDB ORCLCDB):
 * MODIFY of a column to another size invalidates the views that use it (or select *) and the PL/SQL that names it, not the ones that do not;
 * ADD or DISABLE of a primary key invalidates the dependent views only; RENAME of a table invalidates PL/SQL too; ADD COLUMN and the other
 * constraints invalidate nothing; a zero-argument stored function is a valid expression without "()". 6 of 8 fail before; the unrelated
 * dependents of a MODIFY, the ADD COLUMN and the UNIQUE cases are witnesses.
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


const sql = (...lines: string[]) => server.executeCommand(`sqlplus -s / as sysdba <<'EOF'\nset linesize 150\nset pagesize 0\nset serveroutput on\n${lines.join('\n').replace(/^(connect .*)$/gim, '$1\nset serveroutput on')}\nEXIT\nEOF`);
const setup = [
  'create user c##z_t identified by x quota unlimited on users;',
  'grant create session, create table, create view, create procedure to c##z_t;',
  'connect c##z_t/x',
  'create table a (id number, n varchar2(10), m number);',
  'create view v_n as select id, n from a;',
  'create view v_all as select * from a;',
  'create function f_count return number as r number; begin select count(*) into r from a; return r; end;',
  '/',
  'create procedure p_m as r number; begin select m into r from a where rownum = 1; exception when no_data_found then null; end;',
  '/',
  'create or replace procedure show_status as begin for r in (select object_name, status from user_objects where object_type in (\'VIEW\',\'FUNCTION\',\'PROCEDURE\') and object_name <> \'SHOW_STATUS\' order by 1) loop dbms_output.put_line(r.object_name || \' \' || r.status); end loop; end;',
  '/',
];
const statuses = async (...changes: string[]): Promise<Record<string, string>> => {
  const out = await sql(...setup, ...changes, 'exec show_status');
  return Object.fromEntries(out.split('\n').map(line => /^([A-Z_]+) (VALID|INVALID)$/.exec(line.trim())).filter((m): m is RegExpExecArray => m !== null).map(m => [m[1], m[2]]));
};

describe('dependents and bare function calls as 19c', () => {
  it('witness: ADD COLUMN invalidates nothing', async () => {
    expect(Object.values(await statuses('alter table a add (z number);'))).not.toContain('INVALID');
  });
  it('witness: ADD UNIQUE invalidates nothing', async () => {
    expect(Object.values(await statuses('alter table a add constraint a_uk unique (id);'))).not.toContain('INVALID');
  });
  it('MODIFY n invalidates the views using n and select *, not the function nor the procedure on m', async () => {
    expect(await statuses('alter table a modify (n varchar2(30));')).toMatchObject({ V_N: 'INVALID', V_ALL: 'INVALID', F_COUNT: 'VALID', P_M: 'VALID' });
  });
  it('MODIFY m invalidates the procedure naming m and select *, not the view on id, n', async () => {
    expect(await statuses('alter table a modify (m number(5));')).toMatchObject({ V_N: 'VALID', V_ALL: 'INVALID', P_M: 'INVALID', F_COUNT: 'VALID' });
  });
  it('ADD PRIMARY KEY invalidates the views only', async () => {
    expect(await statuses('alter table a add constraint a_pk primary key (id);')).toMatchObject({ V_N: 'INVALID', V_ALL: 'INVALID', F_COUNT: 'VALID', P_M: 'VALID' });
  });
  it('DISABLE of the primary key invalidates the views again', async () => {
    expect(await statuses('alter table a add constraint a_pk primary key (id);', 'select * from v_n;', 'alter table a disable constraint a_pk;')).toMatchObject({ V_N: 'INVALID' });
  });
  it('RENAME of the table invalidates the PL/SQL too', async () => {
    expect(await statuses('alter table a rename to a2;')).toMatchObject({ P_M: 'INVALID', F_COUNT: 'INVALID' });
  });
  it('a zero-argument stored function is an expression without parentheses', async () => {
    const out = await sql(...setup, 'insert into a values (1, \'x\', 1);', 'select f_count from dual;', 'create view v_f as select f_count x from dual;');
    expect(out).toMatch(/^\s+1\s*$/m);
    expect(out).not.toContain('ORA-00904');
  });
});
