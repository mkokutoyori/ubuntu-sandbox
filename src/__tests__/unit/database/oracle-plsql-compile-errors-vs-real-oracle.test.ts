/**
 * Stored unit compile errors against Oracle Database Free 23.26.4 (docker), battery b48: a missing ";" after a number, string or ")" lists the expression continuations in PLS-00103,
 * a row trigger naming a column that does not exist (:new.zz) is created with compilation errors (PLS-00049, INVALID),
 * and DROP FUNCTION on a procedure is ORA-04043.
 * Discrimination (git stash -- src/database): 3 of 4 cases fail before; the witness (a valid procedure compiles) passes either way.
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

const sql = (...lines: string[]) => server.executeCommand(`sqlplus -s / as sysdba <<'EOF'\n${lines.join('\n')}\nEXIT\nEOF`);
const flat = (text: string) => text.replace(/\n+/g, '\n').replace(/virtual column\nexpression/, 'virtual column expression');


const lab = (...lines: string[]) => sql('create user c##z_t identified by x quota unlimited on users;', 'grant create session, create table, create procedure, create trigger to c##z_t;', 'connect c##z_t/x', ...lines);

describe('stored unit compile errors', () => {
  it('WITNESS: a valid procedure compiles', async () => {
    const out = await lab('create or replace procedure p1 as begin null; end;', '/', 'select status from user_objects where object_name = \'P1\';');
    expect(out).toContain('Procedure created.');
    expect(out).toMatch(/^VALID\s*$/m);
  });
  it('a missing semicolon after a number lists the expression continuations', async () => {
    const out = await lab('create or replace function f1 return number as begin return 1 end;', '/', 'show errors function f1');
    expect(out).toContain('* & = - + ; < / > at in is mod remainder not rem');
    expect(out).toContain('<an exponent (**)> <> or != or ~= >= <= <> and or like like2');
    expect(out).toContain('like4 likec between || multiset member submultiset <=> <->');
  });
  it('a row trigger on a missing column is created with compilation errors', async () => {
    const out = await lab('create table t(a number);', 'create or replace trigger tr1 before insert on t for each row begin :new.zz := 1; end;', '/', 'show errors trigger tr1', "select status from user_objects where object_name = 'TR1';");
    expect(out).toContain('Warning: Trigger created with compilation errors.');
    expect(out).toContain("PLS-00049: bad bind variable 'NEW.ZZ'");
    expect(out).toMatch(/^INVALID\s*$/m);
  });
  it('DROP FUNCTION of a procedure is ORA-04043 and keeps the procedure', async () => {
    const out = await lab('create or replace procedure p1 as begin null; end;', '/', 'drop function p1;', "select count(*) from user_source where name = 'P1';");
    expect(out).toContain('ORA-04043: Object P1 does not exist.');
    expect(out).toMatch(/^\s*1\s*$/m);
  });
});
