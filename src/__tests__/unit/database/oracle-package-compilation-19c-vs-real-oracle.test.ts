/*
 * Measured on Oracle 19c (q319): package body subprograms are compared with the specification by signature (name, parameters,
 * return type) so a mismatch is PLS-00323; a subprogram defined twice is PLS-00305; an undeclared identifier in a specification
 * initialiser is PLS-00201 behind "Compilation unit analysis terminated"; assigning a package constant quotes the name as
 * typed with the caret on the member; a package procedure used as a column is ORA-00904.
 * 6 of 8 cases fail before; the witnesses (variable as column, matching body) pass either way.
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
const spec = unit('create or replace package pk is g number := 1; procedure inc; function get return number; c constant number := 5; end;');
const body = unit('create or replace package body pk is procedure inc is begin g := g + 1; end; function get return number is begin return g; end; end;');

describe('package compilation', () => {
  it('a body subprogram with another signature leaves the spec one undefined (PLS-00323)', async () => {
    const out = await sql(...owner, unit('create or replace package pk2 is procedure p; end;'), unit('create or replace package body pk2 is procedure p(a number) is begin null; end; end;'), 'show errors');
    expect(out).toContain("PLS-00323: subprogram or cursor 'P' is declared in a package");
  });
  it('a body function with another return type is PLS-00323', async () => {
    const out = await sql(...owner, unit('create or replace package pk4 is function f return number; end;'), unit("create or replace package body pk4 is function f return varchar2 is begin return 'a'; end; end;"), 'show errors');
    expect(out).toContain("PLS-00323: subprogram or cursor 'F'");
  });
  it('the same subprogram defined twice is PLS-00305', async () => {
    const out = await sql(...owner, unit('create or replace package pk2 is procedure p; end;'), unit('create or replace package body pk2 is procedure p is begin null; end; procedure p is begin null; end; end;'), 'show errors');
    expect(out).toContain("1/53     PL/SQL: Item ignored\n1/53     PLS-00305: previous use of 'P' (at line 1) conflicts with this\n         use");
  });
  it('an undeclared identifier in a spec initialiser is PLS-00201', async () => {
    const out = await sql(...owner, unit('create or replace package pk3 is x number := nosuch; end;'), 'show errors');
    expect(out).toContain("0/0      PL/SQL: Compilation unit analysis terminated\n1/28     PLS-00201: identifier 'NOSUCH' must be declared");
  });
  it('assigning a package constant quotes the name as typed, caret on the member', async () => {
    const out = await sql(...owner, spec, body, 'set serveroutput on', unit('begin pk.c := 10; end;'));
    expect(out).toContain("ORA-06550: line 1, column 10:\nPLS-00363: expression 'PK.C' cannot be used as an assignment target\nORA-06550: line 1, column 7:");
  });
  it('a procedure used as a column is ORA-00904', async () => {
    const out = await sql(...owner, spec, body, 'select pk.inc from dual;');
    expect(out).toContain('ORA-00904: "PK"."INC": invalid identifier');
  });
  it('witness: a variable used as a column stays PLS-221', async () => {
    const out = await sql(...owner, spec, body, 'select pk.g from dual;');
    expect(out).toContain("ORA-06553: PLS-221: 'G' is not a procedure or is undefined");
  });
  it('witness: a matching body compiles', async () => {
    const out = await sql(...owner, spec, body, 'select pk.get from dual;');
    expect(out).toMatch(/^\s+1$/m);
  });
});
