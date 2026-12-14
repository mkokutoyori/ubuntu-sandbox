/*
 * Measured on Oracle 19c EE 19.9 (q106, q107, q108): CREATE TRIGGER on a table owned by SYS is ORA-04089 with
 * the caret under the trigger name; a stored procedure or trigger whose static SQL names an unknown column
 * (select list on DUAL, WHERE of a select or update, SET of an update on a table whose name carries '#') is
 * created "with compilation errors" (ORA-00904 + SQL Statement ignored), and a PL/SQL variable in a
 * WHERE clause is not a column; an insert that fires such a trigger is ORA-04098, the object being INVALID.
 * Before the fix 6 of 7 cases fail; the witness is a procedure whose WHERE uses a declared variable.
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

const lab = (...lines: string[]) => sql('create user c##z_f identified by x quota unlimited on users;', 'grant create session, create procedure, create table, create trigger to c##z_f;', 'connect c##z_f/x', 'create table t (a number);', ...lines);

describe('static SQL compilation of stored code against 19c', () => {
  it('declared variable in a WHERE (witness)', async () => {
    const out = await lab('create or replace procedure p as v number := 1; x number; begin select a into x from t where a = v; end;', '/', 'show errors');
    expect(out).toContain('No errors.');
  });
  it('unknown column in a select on DUAL', async () => {
    const out = await lab('create or replace procedure p as begin select nothing from dual; end;', '/', 'show errors');
    expect(out).toContain('PL/SQL: ORA-00904: "NOTHING": invalid identifier');
  });
  it('unknown column in a WHERE', async () => {
    const out = await lab('create or replace procedure p as x number; begin select a into x from t where zz=1; end;', '/', 'show errors');
    expect(out).toContain('PL/SQL: ORA-00904: "ZZ": invalid identifier');
  });
  it('unknown column in an update of a table with # in its name', async () => {
    const out = await lab('create table c##z_t (a number);', 'create or replace procedure p as begin update c##z_t set zz=1; end;', '/', 'show errors');
    expect(out).toContain('PL/SQL: ORA-00904: "ZZ": invalid identifier');
  });
  it('trigger with an unknown column compiles with errors and fails on use', async () => {
    const out = await lab('create or replace trigger g before insert on t begin select nothing from dual; end;', '/', 'show errors', 'insert into t values (1);');
    expect(out).toContain('1/14     PL/SQL: ORA-00904: "NOTHING": invalid identifier');
    expect(out).toContain("ORA-04098: trigger 'C##Z_F.G' is invalid and failed re-validation");
  });
  it('a trigger owned by another schema fires on the table of its target', async () => {
    const out = await lab('create table l (v number);', 'grant all on t to public;', 'grant all on l to public;', 'connect / as sysdba', 'create or replace trigger c##z_g after insert on c##z_f.t begin insert into c##z_f.l values (1); end;', '/', 'insert into c##z_f.t values (1);', "select 'logged='||count(*) from c##z_f.l;");
    expect(out).toContain('logged=1');
  });
  it('trigger on a SYS table', async () => {
    const out = await sql('create or replace trigger c##z_g before insert on sys.dual begin null; end;', '/');
    expect(out).toContain('ORA-04089: cannot create triggers on objects owned by SYS');
  });
});
