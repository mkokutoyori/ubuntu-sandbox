/*
 * BOOLEAN misuse in an anonymous block against Oracle 19c 19.9 (battery q249):
 * DBMS_OUTPUT.PUT_LINE/PUT of a boolean, boolean assigned to a NUMBER or
 * VARCHAR2 variable, || and TO_CHAR on a boolean are compile errors
 * (PLS-00306 / PLS-00382) raised before anything runs, with the caret on the
 * offending expression. The simulator printed TRUE. 5 of 6 cases fail before
 * the fix; the witness (a boolean used in IF) passes either way.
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


const sql = async (...lines: string[]) => server.executeCommand(`sqlplus -s / as sysdba <<'EOF'\nset linesize 150\nset pagesize 0\n${lines.join('\n')}\nEXIT\nEOF`);

describe('BOOLEAN misuse 19c', () => {
  it('witness: boolean in IF runs', async () => {
    expect(await sql("set serveroutput on\ndeclare b boolean := true; begin if b then dbms_output.put_line('ok'); end if; end;\n/")).toContain('ok');
  });
  it('put_line of a boolean variable', async () => {
    const out = await sql("declare b boolean := true; begin dbms_output.put_line(b); end;\n/");
    expect(out).toContain("PLS-00306: wrong number or types of arguments in call to 'PUT_LINE'");
    expect(out).toContain('ORA-06550: line 1, column 34:');
  });
  it('put_line of a comparison', async () => {
    expect(await sql("begin dbms_output.put_line(1>0); end;\n/")).toContain("PLS-00306");
  });
  it('boolean assigned to a number', async () => {
    const out = await sql("declare b boolean := true; n number; begin n := b; end;\n/");
    expect(out).toContain('PLS-00382: expression is of wrong type');
    expect(out).toContain('ORA-06550: line 1, column 49:');
    expect(out).toContain('ORA-06550: line 1, column 44:');
  });
  it('concatenation with a boolean', async () => {
    const out = await sql("declare b boolean := true; begin dbms_output.put_line('x'||b); end;\n/");
    expect(out).toContain("call to '||'");
    expect(out).toContain('ORA-06550: line 1, column 55:');
  });
  it('to_char of a boolean', async () => {
    expect(await sql("declare b boolean := true; begin dbms_output.put_line(to_char(b)); end;\n/")).toContain("call to 'TO_CHAR'");
  });
});
