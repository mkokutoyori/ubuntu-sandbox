/**
 * Anonymous-block compile diagnostics against Oracle Database Free 23.26.4 (docker), b175 battery: calling a package member that does not exist is ORA-06550 / PLS-00302 with the caret under the member and a
 * "Statement ignored" line, a literal passed to an OUT parameter is PLS-00363, and a block error longer than the line size wraps like every other SQL*Plus error text.
 * Discrimination (git stash -- src/database): 3 of 4 cases fail before; the witness (a valid call) passes either way.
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

const sql = (...lines: string[]) => server.executeCommand(`sqlplus -s / as sysdba <<'EOF'\nset serveroutput on\n${lines.join('\n')}\nEXIT\nEOF`);
const PACKAGE = [
  'create or replace package c##z_p as procedure p(x in out number); end;', '/',
  'create or replace package body c##z_p as procedure p(x in out number) is begin x := x + 1; end; end;', '/',
];

describe('anonymous block compile diagnostics', () => {
  it('WITNESS: a valid package call', async () => {
    expect(await sql(...PACKAGE, 'declare n number := 1; begin c##z_p.p(n); dbms_output.put_line(n); end;', '/')).toContain('2');
  });
  it('a missing package member is PLS-00302 under the member', async () => {
    const out = await sql(...PACKAGE, 'begin c##z_p.nope; end;', '/');
    expect(out).toContain('begin c##z_p.nope; end;\n             *\nERROR at line 1:\nORA-06550: line 1, column 14:\nPLS-00302: component \'NOPE\' must be declared\nORA-06550: line 1, column 7:\nPL/SQL: Statement ignored');
  });
  it('a literal for an OUT parameter is PLS-00363', async () => {
    const out = await sql(...PACKAGE, 'begin c##z_p.p(5); end;', '/');
    expect(out).toContain('begin c##z_p.p(5); end;\n               *\nERROR at line 1:\nORA-06550: line 1, column 16:\nPLS-00363: expression \'5\' cannot be used as an assignment target\nORA-06550: line 1, column 7:\nPL/SQL: Statement ignored');
  });
  it('a block error that fits the line size is not wrapped', async () => {
    const out = await sql('declare x number; begin x := \'abc\'; end;', '/');
    expect(out).toContain('ORA-06502: PL/SQL: numeric or value error: character to number conversion error');
  });
});
