/*
 * Measured on Oracle 19c EE 19.9: DBMS_UTILITY.FORMAT_ERROR_STACK returns "<SQLERRM>" followed by a newline
 * inside an exception handler (ORA-20001 raised by RAISE_APPLICATION_ERROR, ORA-00942 from EXECUTE IMMEDIATE,
 * ORA-01476) with or without parentheses, and an empty string outside a handler.
 * Before the fix 3 of 4 cases fail; the witness (outside a handler) passes either way.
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


const stack = async (body: string, call: string) => {
  const out = await sql('set serveroutput on', 'begin', body, `dbms_output.put_line('['||${call}||']');`, 'end;', '/');
  return out.replace(/\n/g, '|');
};

describe('FORMAT_ERROR_STACK against 19c', () => {
  it('empty outside a handler (witness)', async () => {
    expect(await stack('null;', 'dbms_utility.format_error_stack')).toContain('[]');
  });
  it('RAISE_APPLICATION_ERROR', async () => {
    const out = await sql('set serveroutput on', 'begin', "raise_application_error(-20001,'boom');", 'exception when others then', "dbms_output.put_line('['||dbms_utility.format_error_stack||']');", 'end;', '/');
    expect(out).toContain('[ORA-20001: boom\n]');
  });
  it('EXECUTE IMMEDIATE on a missing table, with parentheses', async () => {
    const out = await sql('set serveroutput on', 'begin', "execute immediate 'select 1 from nosuch';", 'exception when others then', "dbms_output.put_line('['||dbms_utility.format_error_stack()||']');", 'end;', '/');
    expect(out).toContain('[ORA-00942: table or view does not exist\n]');
  });
  it('division by zero', async () => {
    const out = await sql('set serveroutput on', 'declare x number; begin x:=1/0;', 'exception when others then', "dbms_output.put_line('['||dbms_utility.format_error_stack||']');", 'end;', '/');
    expect(out).toContain('[ORA-01476: divisor is equal to zero\n]');
  });
});
