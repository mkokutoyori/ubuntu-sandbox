/*
 * Measured on Oracle 19c EE 19.9 (q82): a package member that calls a sibling function bare (x := g;) runs it
 * (the simulator answered ORA-00904), a package error lists one "OWNER.PKG" frame per activation with absolute body
 * lines, and a trigger frame carries the line of the failing statement counted from the trigger body (BEGIN is line 1). Before the fix 3 of 4 cases fail;
 * the witness is the package call from SQL, which already raised the right error.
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


const lab = (...lines: string[]) => sql('create user c##z_f identified by x quota unlimited on users;', 'grant create session, create procedure, create table, create trigger to c##z_f;', 'connect c##z_f/x', ...lines);

const pack = ['create or replace package pk is', '  function g return number;', '  procedure q;', 'end;', '/',
  'create or replace package body pk is', '  function g return number is', '  begin', "    raise_application_error(-20003,'pk');", '  end;',
  '  procedure q is', '    x number;', '  begin', '    x := g;', '  end;', 'end;', '/'];

describe('package and trigger frames against 19c', () => {
  it('bare sibling function call in a package body runs', async () => {
    const out = await lab(...pack, 'begin pk.q; end;', '/');
    expect(out).not.toContain('ORA-00904');
    expect(out).toContain('ORA-20003: pk');
  });
  it('package frames', async () => {
    const out = await lab(...pack, 'begin pk.q; end;', '/');
    expect(out).toContain('ORA-06512: at "C##Z_F.PK", line 4\nORA-06512: at "C##Z_F.PK", line 9\nORA-06512: at line 1');
  });
  it('trigger frame line', async () => {
    const out = await lab('create table t (id number);', 'create or replace trigger tr before insert on t for each row', 'begin', "  raise_application_error(-20004,'trg');", 'end;', '/', 'insert into t values (1);');
    expect(out).toContain('ORA-06512: at "C##Z_F.TR", line 2');
  });
  it('package function from SQL (witness)', async () => {
    const out = await lab(...pack, 'select pk.g from dual;');
    expect(out).toContain('ORA-20003: pk');
  });
});
