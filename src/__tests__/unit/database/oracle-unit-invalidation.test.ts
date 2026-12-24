/**
 * Invalidation of stored units against Oracle Database Free 23.26.4 (docker), b15/b17/b18 batteries: DROP TABLE or DROP PROCEDURE makes the units that depend on it INVALID (a caller, a package body), a unit created over an invalid one
 * is INVALID with PLS-00905, running an invalid unit is ORA-06550 / PLS-00905 under the unit name, a unit whose targets exist again recompiles when it is compiled or executed, a package body calling a dropped procedure is
 * "altered with compilation errors" with PLS-00201 at its column, and SHOW ERRORS accepts PACKAGE BODY.
 * Discrimination (git stash -- src/database): 4 of 7 cases fail before (the invalidation, the 06550/PLS-00905 run, the unit over an invalid one, the package body); the witness and the two recovery cases (compile / execute once the targets are back, already VALID in the simulator) pass either way.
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
const states = "select 'S:' || object_name || ':' || status from user_objects where object_name like 'C##Z\\_%' escape '\\' order by 1;";
const setup = ['create table c##z_t(id number);', 'create or replace procedure c##z_p as x number; begin select count(*) into x from c##z_t; end;', '/', 'create or replace procedure c##z_q as begin c##z_p; end;', '/'];
const packages = ['create or replace package c##z_k as procedure q; end;', '/', 'create or replace package body c##z_k as procedure q is begin c##z_p; end; end;', '/'];

describe('invalidation of stored units', () => {
  it('WITNESS: everything is VALID after creation', async () => {
    const out = await sql(...setup, states);
    expect(out).toContain('S:C##Z_P:VALID');
    expect(out).toContain('S:C##Z_Q:VALID');
  });
  it('DROP TABLE invalidates the procedure and its caller', async () => {
    const out = await sql(...setup, 'drop table c##z_t purge;', states);
    expect(out).toContain('S:C##Z_P:INVALID');
    expect(out).toContain('S:C##Z_Q:INVALID');
  });
  it('running an invalid unit is ORA-06550 with PLS-00905 under the name', async () => {
    const out = await sql(...setup, 'drop table c##z_t purge;', 'exec c##z_q');
    expect(out.replace(/\n+/g, '\n')).toContain('BEGIN c##z_q; END;\n      *\nERROR at line 1:\nORA-06550: line 1, column 7:\nPLS-00905: object SYS.C##Z_Q is invalid\nORA-06550: line 1, column 7:\nPL/SQL: Statement ignored');
  });
  it('ALTER PROCEDURE COMPILE of the caller recompiles the callee once the table is back', async () => {
    const out = await sql(...setup, 'drop table c##z_t purge;', 'create table c##z_t(id number);', 'alter procedure c##z_q compile;', states);
    expect(out).toContain('Procedure altered.');
    expect(out).toContain('S:C##Z_P:VALID');
    expect(out).toContain('S:C##Z_Q:VALID');
  });
  it('a unit created over an invalid one is INVALID with PLS-00905', async () => {
    const out = await sql(...setup, 'drop table c##z_t purge;', 'create or replace procedure c##z_r as begin c##z_p; end;', '/', 'show errors');
    expect(out).toContain('Warning: Procedure created with compilation errors.');
    expect(out).toMatch(/1\/27\s+PL\/SQL: Statement ignored\n1\/27\s+PLS-00905: object SYS\.C##Z_P is invalid/);
  });
  it('a package body on a dropped procedure is INVALID and compiles with PLS-00201', async () => {
    const out = await sql(...setup, ...packages, 'drop procedure c##z_q;', 'drop procedure c##z_p;', states, 'alter package c##z_k compile body;', 'show errors package body c##z_k');
    expect(out).toContain('S:C##Z_K:INVALID');
    expect(out).toContain('Warning: Package Body altered with compilation errors.');
    expect(out).toMatch(/Errors for PACKAGE BODY C##Z_K:[\s\S]*1\/45\s+PL\/SQL: Statement ignored\n1\/45\s+PLS-00201: identifier 'C##Z_P' must be declared/);
  });
  it('a package body recovers when its procedure is back and the package runs', async () => {
    const out = await sql(...setup, ...packages, 'drop table c##z_t purge;', 'create table c##z_t(id number);', 'exec c##z_k.q', states);
    expect(out).toContain('S:C##Z_P:VALID');
    expect(out).toContain('S:C##Z_K:VALID');
  });
});
