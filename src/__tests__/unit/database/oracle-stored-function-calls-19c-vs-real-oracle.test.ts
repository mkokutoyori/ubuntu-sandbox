/*
 * Measured on Oracle 19c (q317): the value of RETURN is converted to the declared type (ORA-06502 with the unit frame), a
 * function that ends without RETURN is ORA-06503, SQL calls accept named notation (an unknown name is ORA-06553), a function
 * name used without arguments carries its caret, a stored NUMBER function has a NUMBER column width, and the caret of an
 * ORA-06550 follows the call that failed rather than the first call of the same name.
 * 7 of 8 cases fail before; the witness (positional call) passes either way.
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


const sql = async (...lines: string[]) => server.executeCommand(`sqlplus -s / as sysdba <<'EOF'\nset linesize 150\nset pagesize 100\n${lines.join('\n')}\nEXIT\nEOF`);

const owner = ['create user u identified by x quota unlimited on users;', 'grant create session, create table, create procedure to u;', 'connect u/x'];
const unit = (text: string) => `${text}\n/`;

describe('stored functions called from SQL and PL/SQL', () => {
  it('RETURN of a character in a NUMBER function is ORA-06502 with the unit frame', async () => {
    const out = await sql(...owner, unit("create or replace function f2 return number is begin return 'x'; end;"), 'select f2 from dual;');
    expect(out).toContain('ORA-06502: PL/SQL: numeric or value error: character to number conversion error\nORA-06512: at "U.F2", line 1');
  });
  it('a function that ends without RETURN is ORA-06503', async () => {
    const out = await sql(...owner, unit('create or replace function f3 return number is begin null; end;'), 'select f3 from dual;');
    expect(out).toContain('ORA-06503: PL/SQL: Function returned without value\nORA-06512: at "U.F3", line 1');
  });
  it('named notation in a SQL call', async () => {
    const out = await sql(...owner, unit('create or replace function f4(a number default 3) return number is begin return a; end;'), 'select f4(a => 7) x from dual;');
    expect(out).toMatch(/^\s+7$/m);
  });
  it('an unknown parameter name is ORA-06553 on the function', async () => {
    const out = await sql(...owner, unit('create or replace function f4(a number default 3) return number is begin return a; end;'), 'select f4(b => 7) from dual;');
    expect(out).toContain("ORA-06553: PLS-306: wrong number or types of arguments in call to 'F4'");
  });
  it('a function name without its argument carries a caret on the name', async () => {
    const out = await sql(...owner, unit('create or replace function f1(a number) return number is begin return a; end;'), 'select f1 from dual;');
    expect(out).toContain('select f1 from dual\n       *');
  });
  it('a NUMBER function has a NUMBER column width', async () => {
    const out = await sql(...owner, unit('create or replace function f1(a number) return number is begin return a; end;'), 'select f1(null) from dual;');
    expect(out).toContain('  F1(NULL)\n----------');
  });
  it('the caret of PLS-00306 follows the failing call, not the first call of the same name', async () => {
    const out = await sql(...owner, unit('create or replace procedure p1(a in out number) is begin a := a + 1; end;'), 'set serveroutput on', unit('declare x number := 1; begin p1(a => x); p1(b => x); end;'));
    expect(out).toContain('ORA-06550: line 1, column 42:\nPLS-00306');
  });
  it('witness: a valid positional call', async () => {
    const out = await sql(...owner, unit('create or replace function f1(a number) return number is begin return a * 2; end;'), 'select f1(4) from dual;');
    expect(out).toMatch(/^\s+8$/m);
  });
});
