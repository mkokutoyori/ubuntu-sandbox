/**
 * PL/SQL runtime wording measured on Oracle Database 19c 19.9 (docker, doctorkirk/oracle-19c), battery b60: ORA-01422 reads "exact fetch returns more than requested number of rows" and is followed by ORA-06512, ORA-06502 reads "PL/SQL: numeric or value error: ...",
 * ORA-01001 reads "invalid cursor", COUNT of a nested table that was never initialised is ORA-06531, DBMS_OUTPUT.PUT_LINE(1,2) is PLS-00306 at the start of the call, DBMS_OUTPUT.NOSUCH is PLS-00302 with the caret under the member.
 * Discrimination (git stash -- src/database): 7 of 8 cases fail before; the witness (a PUT_LINE of one argument) passes either way.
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

describe('19c PL/SQL runtime', () => {
  it('WITNESS: PUT_LINE of one argument prints', async () => {
    expect(await sql("begin dbms_output.put_line('ok'); end;", '/')).toContain('ok');
  });
  it('ORA-01422 with its ORA-06512 frame', async () => {
    expect(await sql('declare v number; begin select 1 into v from dual connect by level<=2; end;', '/')).toContain('ORA-01422: exact fetch returns more than requested number of rows\nORA-06512: at line 1');
  });
  it('ORA-06502 conversion', async () => {
    expect(await sql("declare v number := 'a'; begin null; end;", '/')).toContain('ORA-06502: PL/SQL: numeric or value error: character to number conversion error');
  });
  it('ORA-06502 buffer', async () => {
    expect(await sql("declare v varchar2(2); begin v := 'abc'; end;", '/')).toContain('ORA-06502: PL/SQL: numeric or value error: character string buffer too small');
  });
  it('ORA-01001', async () => {
    expect(await sql('declare c sys_refcursor; begin open c for select 1 from dual; close c; close c; end;', '/')).toContain('ORA-01001: invalid cursor');
  });
  it('COUNT of an uninitialised nested table', async () => {
    expect(await sql('declare type t is table of number; v t; begin dbms_output.put_line(v.count); end;', '/')).toContain('ORA-06531: Reference to uninitialized collection\nORA-06512: at line 1');
  });
  it('PUT_LINE with two arguments', async () => {
    expect(await sql('begin dbms_output.put_line(1,2); end;', '/')).toContain("ORA-06550: line 1, column 7:\nPLS-00306: wrong number or types of arguments in call to 'PUT_LINE'\nORA-06550: line 1, column 7:\nPL/SQL: Statement ignored");
  });
  it('unknown member of DBMS_OUTPUT', async () => {
    expect(await sql('begin dbms_output.nosuch; end;', '/')).toContain("ORA-06550: line 1, column 19:\nPLS-00302: component 'NOSUCH' must be declared");
  });
});
