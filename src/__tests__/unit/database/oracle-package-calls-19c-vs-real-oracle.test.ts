/**
 * Package calls from SQL measured on Oracle Database 19c 19.9 (docker, doctorkirk/oracle-19c), battery b74: pk.f('x') in a select is ORA-01722 (not the PL/SQL ORA-06502), pk.f(1,2) is ORA-06553 PLS-306 with the caret under the call, a call to a package whose body was dropped adds ORA-06512 and the caret, and USER_DEPENDENCIES lists the package, its body and SYS.STANDARD.
 * Discrimination (git stash -- src/database): 4 of 5 cases fail before; the witness (pk.f(2)) passes either way.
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


const sql = (...lines: string[]) => server.executeCommand(`sqlplus -s / as sysdba <<'EOF'\nset linesize 150\n${lines.join('\n')}\nEXIT\nEOF`);

const lab = (...lines: string[]) => sql('create user c##z_t identified by x quota unlimited on users;', 'grant create session, create procedure to c##z_t;', 'connect c##z_t/x',
  'create or replace package pk is function f(x number) return number; end;', '/',
  'create or replace package body pk is function f(x number) return number is begin return x*2; end; end;', '/', ...lines);

describe('19c package calls from SQL', () => {
  it('WITNESS: pk.f(2) answers 4', async () => {
    expect(await lab('select pk.f(2) from dual;')).toContain('         4');
  });
  it('a text argument that is not a number', async () => {
    expect(await lab("select pk.f('x') from dual;")).toContain("select pk.f('x') from dual\n" + ' '.repeat(12) + '*\nERROR at line 1:\nORA-01722: invalid number');
  });
  it('too many arguments', async () => {
    expect(await lab('select pk.f(1,2) from dual;')).toContain("select pk.f(1,2) from dual\n" + ' '.repeat(7) + "*\nERROR at line 1:\nORA-06553: PLS-306: wrong number or types of arguments in call to 'F'");
  });
  it('a dropped package body', async () => {
    expect(await lab('drop package body pk;', 'select pk.f(2) from dual;')).toContain('ORA-06508: PL/SQL: could not find program unit being called: "C##Z_T.PK"\nORA-06512: at line 1');
  });
  it('USER_DEPENDENCIES of a package', async () => {
    const out = await lab("select type || '>' || referenced_name || '>' || referenced_type from user_dependencies where name = 'PK' order by 1;");
    for (const row of ['PACKAGE>STANDARD>PACKAGE', 'PACKAGE BODY>PK>PACKAGE', 'PACKAGE BODY>STANDARD>PACKAGE']) expect(out).toContain(row);
  });
});
