/*
 * Measured on Oracle 19c (q313, q314): RAISE of an undeclared name and FETCH INTO an undeclared variable are PLS-00201 at compile
 * time; opening or looping over a parameterised cursor without its arguments is PLS-00306; a cursor parameter default is
 * evaluated (the simulator parsed and dropped it); a cursor %ISOPEN/%FOUND/%NOTFOUND is a BOOLEAN that DBMS_OUTPUT refuses.
 * 6 of 7 cases fail before; the witness (explicit argument) passes either way.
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

const block = (text: string) => `set serveroutput on\n${text}\n/`;

const table = ['create table t (id number, v varchar2(10));', "insert into t values (1, 'a');", "insert into t values (2, 'b');", "insert into t values (3, 'c');"];

describe('PL/SQL cursors and undeclared names', () => {
  it('RAISE of an undeclared name is PLS-00201 at the name', async () => {
    const out = await sql(block('begin raise zzz; end;'));
    expect(out).toContain("ORA-06550: line 1, column 13:\nPLS-00201: identifier 'ZZZ' must be declared\nORA-06550: line 1, column 7:\nPL/SQL: Statement ignored");
  });
  it('FETCH INTO an undeclared name is PLS-00201 before the cursor state', async () => {
    const out = await sql(block('declare c sys_refcursor; begin fetch c into id; end;'));
    expect(out).toContain("ORA-06550: line 1, column 45:\nPLS-00201: identifier 'ID' must be declared\nORA-06550: line 1, column 32:\nPL/SQL: SQL Statement ignored");
  });
  it('OPEN of a parameterised cursor without arguments is PLS-00306', async () => {
    const out = await sql(block('declare cursor c(p number) is select * from t; begin open c; end;'));
    expect(out).toContain("PLS-00306: wrong number or types of arguments in call to 'C'\nORA-06550: line 1, column 54:\nPL/SQL: SQL Statement ignored");
  });
  it('cursor FOR loop without arguments is PLS-00306 at the cursor', async () => {
    const out = await sql(block('declare cursor c(p number) is select * from t; begin for r in c loop null; end loop; end;'));
    expect(out).toContain("ORA-06550: line 1, column 63:\nPLS-00306: wrong number or types of arguments in call to 'C'\nORA-06550: line 1, column 54:\nPL/SQL: Statement ignored");
  });
  it('a cursor parameter default is evaluated', async () => {
    const out = await sql(...table, block('declare cursor c(p number default 2) is select id from t where id >= p order by id; x number; begin open c; fetch c into x; dbms_output.put_line(x); end;'));
    expect(out).toMatch(/^2$/m);
  });
  it('witness: explicit argument', async () => {
    const out = await sql(...table, block('declare cursor c(p number default 2) is select id from t where id >= p order by id; x number; begin open c(3); fetch c into x; dbms_output.put_line(x); end;'));
    expect(out).toMatch(/^3$/m);
  });
  it('%ISOPEN is a BOOLEAN that PUT_LINE refuses', async () => {
    const out = await sql(block('declare cursor c is select 1 from dual; begin dbms_output.put_line(c%isopen); end;'));
    expect(out).toContain("PLS-00306: wrong number or types of arguments in call to 'PUT_LINE'");
  });
});
