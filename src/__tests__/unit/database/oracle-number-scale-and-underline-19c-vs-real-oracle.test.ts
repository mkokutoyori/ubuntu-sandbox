/*
 * Measured on Oracle 19c EE 19.9 (q184-q187): a NUMBER(p,s) column rounds what it stores to its scale (123.456 in
 * NUMBER(5,2) is 123.46, 1234 in NUMBER(4,-2) is 1200, 0.0000123 in NUMBER(2,5) is .00001) and refuses a rounded value
 * that needs more than p-s integer digits (ORA-01438); a PL/SQL NUMBER(5,2) variable rounds too. SET UNDERLINE takes a
 * single character: ON/OFF are accepted, anything longer is "string ... is too long" (beginning "first 10..." past ten
 * characters) and an alphanumeric one is SP2-0272. The simulator stored 123.456 unrounded and accepted any underline
 * string. Before the fix 6 of 7 fail; the witness is a value that already fits its scale.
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



const sql = (...lines: string[]) => server.executeCommand(`sqlplus -s / as sysdba <<'EOF'\nset linesize 150\nset pagesize 0\nset serveroutput on\n${lines.join('\n')}\nEXIT\nEOF`);

const LAB = ['create user u1 identified by x;', 'grant create session, create table to u1;', 'alter user u1 quota unlimited on users;', 'connect u1/x', 'create table t (d number(5,2), f number(4,-2), g number(2,5));'];

describe('NUMBER scale and SET UNDERLINE', () => {
  it('WITNESS: a value that fits its scale is stored as is', async () => {
    expect(await sql(...LAB, 'insert into t(d) values (1.25);', "select 'D=' || d from t;")).toMatch(/^D=1\.25$/m);
  });
  it('the value is rounded to the scale', async () => {
    expect(await sql(...LAB, 'insert into t(d) values (123.456);', "select 'D=' || d from t;")).toMatch(/^D=123\.46$/m);
  });
  it('a negative scale rounds to hundreds', async () => {
    expect(await sql(...LAB, 'insert into t(f) values (1250);', "select 'F=' || f from t;")).toMatch(/^F=1300$/m);
  });
  it('a rounded value that needs too many digits is ORA-01438', async () => {
    expect(await sql(...LAB, 'insert into t(d) values (999.995);')).toMatch(/^ORA-01438: value larger than specified precision allowed for this column$/m);
  });
  it('an UPDATE rounds as well', async () => {
    expect(await sql(...LAB, 'insert into t(d) values (1);', 'update t set d = 7.891;', "select 'D=' || d from t;")).toMatch(/^D=7\.89$/m);
  });
  it('a PL/SQL NUMBER(5,2) variable rounds', async () => {
    expect(await sql("declare v number(5,2); begin v := 1.239; dbms_output.put_line('V=' || v); end;", '/')).toMatch(/^V=1\.24$/m);
  });
  it('SET UNDERLINE refuses a long string and an alphanumeric character', async () => {
    const out = await sql('set underline abcdefghijk', 'set underline x');
    expect(out).toMatch(/^string beginning "abcdefghij\.\.\." is too long\. maximum size is 1 character\.$/m);
    expect(out).toMatch(/^SP2-0272: underline character cannot be alphanumeric or whitespace$/m);
  });
});
