/**
 * Measured on Oracle 19c EE 19.9 (container ora19, non-CDB), battery b176.
 * 19c keeps the final ';' of a trigger body in USER_TRIGGERS.TRIGGER_BODY;
 * a package function without parentheses is callable from SQL
 * (select pk.get from dual); a package variable in SQL is
 * ORA-06553 PLS-221 with the caret under the package (a package procedure is ORA-00904, remeasured q320); a wrong-arity call of a
 * stored function in SQL is ORA-06553 PLS-306 with the caret under the name.
 * 5 of 6 cases fail before the fix; the WITNESS (a correct call) passes
 * either way and proves the lab is sound.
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

const lab = (...lines: string[]) => sql('create user c##z_t identified by x quota unlimited on users;', 'grant create session, create table, create trigger, create procedure to c##z_t;', 'connect c##z_t/x', ...lines);
const objects = (...lines: string[]) => lab('create function f1(a number) return number is begin return a; end;', '/', 'create package pk as g_count number := 5; function get return number; procedure pr; end;', '/', 'create package body pk as function get return number is begin return 7; end; procedure pr is begin null; end; end;', '/', ...lines);

describe('19c package members in SQL and trigger body', () => {
  it('WITNESS: a stored function is called with the right arity', async () => {
    expect(await objects("select 'R' || f1(3) from dual;")).toContain('R3');
  });
  it('a package function without parentheses is called', async () => {
    expect(await objects("select 'R' || pk.get from dual;")).toContain('R7');
  });
  it('a package variable in SQL is PLS-221 under the package name', async () => {
    const out = await objects('select pk.g_count from dual;');
    expect(out).toContain("ORA-06553: PLS-221: 'G_COUNT' is not a procedure or is undefined");
    expect(out).toContain('select pk.g_count from dual\n       *');
  });
  it('a package procedure in SQL is ORA-00904 (remeasured on 19c, q319/q320)', async () => {
    expect(await objects('select pk.pr from dual;')).toContain('ORA-00904: "PK"."PR": invalid identifier');
  });
  it('a wrong-arity stored function in SQL is ORA-06553 PLS-306 under the name', async () => {
    const out = await objects('select f1(3, 4) from dual;');
    expect(out).toContain("ORA-06553: PLS-306: wrong number or types of arguments in call to 'F1'");
    expect(out).toContain('select f1(3, 4) from dual\n       *');
  });
  it('USER_TRIGGERS keeps the final semicolon of the body', async () => {
    const out = await lab('create table t(v varchar2(10));', 'create trigger tg before insert on t for each row begin :new.v := upper(:new.v); end;', '/', "insert into t values('a');", "select 'B' || v from t;", 'select trigger_body from user_triggers;');
    expect(out).toContain('BA');
    expect(out).toContain('begin :new.v := upper(:new.v); end;');
  });
});
