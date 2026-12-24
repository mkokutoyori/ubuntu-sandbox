// Measured against Oracle 19.9: SQLERRM of a user exception bound by PRAGMA EXCEPTION_INIT to a standard code printed
// "ORA-01476: exception E" (real: the standard text), and SYS.ODCINUMBERLIST / ODCIVARCHAR2LIST / ODCIDATELIST were
// ORA-00904 in PL/SQL (constructor, EXTEND, subscript ORA-06533 past COUNT).
// 4 of 6 cases fail before the fix; two pass either way: the witness (a -20001 exception keeps its own text) and the constructor with COUNT.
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


const sql = (...lines: string[]) => server.executeCommand(`sqlplus -s / as sysdba <<'EOF'\nset linesize 150\nset serveroutput on\n${lines.join('\n')}\nEXIT\nEOF`);

describe('PRAGMA EXCEPTION_INIT message and ODCI collection types (19c)', () => {
  it('witness: a user code keeps the text of raise_application_error', async () => {
    expect(await sql("begin raise_application_error(-20001,'boom'); exception when others then dbms_output.put_line(sqlerrm); end;", '/')).toContain('ORA-20001: boom');
  });
  it('a bound standard code answers its standard text', async () => {
    const out = await sql("declare e exception; pragma exception_init(e,-1476); begin raise e; exception when e then dbms_output.put_line('caught '||sqlerrm); end;", '/');
    expect(out).toContain('caught ORA-01476: divisor is equal to zero');
  });
  it('another bound code answers its text', async () => {
    const out = await sql("declare e exception; pragma exception_init(e,-1722); begin raise e; exception when e then dbms_output.put_line(sqlerrm); end;", '/');
    expect(out).toContain('ORA-01722: invalid number');
  });
  it('SYS.ODCINUMBERLIST has a constructor and COUNT', async () => {
    const out = await sql('declare a sys.odcinumberlist := sys.odcinumberlist(1,2,3); begin dbms_output.put_line(a.count); end;', '/');
    expect(out).toContain('3');
  });
  it('EXTEND grows the list and a subscript past COUNT is ORA-06533', async () => {
    const out = await sql('declare a sys.odcinumberlist := sys.odcinumberlist(1,2,3); begin a.extend; a(4):=4; dbms_output.put_line(a(4)); dbms_output.put_line(a(5)); end;', '/');
    expect(out).toContain('4');
    expect(out).toContain('ORA-06533: Subscript beyond count');
  });
  it('ODCIVARCHAR2LIST holds strings', async () => {
    const out = await sql("declare a sys.odcivarchar2list := sys.odcivarchar2list('x','y'); begin dbms_output.put_line(a(2)||a.count); end;", '/');
    expect(out).toContain('y2');
  });
});
