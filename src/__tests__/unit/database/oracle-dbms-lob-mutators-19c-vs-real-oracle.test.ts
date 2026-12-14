/*
 * Measured on Oracle 19c EE 19.9 (q118): DBMS_LOB.CREATETEMPORARY, WRITEAPPEND, APPEND, WRITE and TRIM called as
 * statements update the LOB variable passed as first argument ('hello world', 'HELlo world', 'HELl'); the simulator
 * ran them as no-ops, leaving the variable NULL.
 * Before the fix 3 of 4 cases fail; the witness is DBMS_LOB.SUBSTR on a literal.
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

const block = (...lines: string[]) => sql('set serveroutput on', 'declare c clob;', 'begin', 'dbms_lob.createtemporary(c, true);', ...lines, 'end;', '/');

describe('DBMS_LOB mutators against 19c', () => {
  it('SUBSTR on a literal (witness)', async () => {
    const out = await sql("select 'w='||dbms_lob.substr('hello world',5,7) from dual;");
    expect(out).toContain('w=world');
  });
  it('writeappend and append', async () => {
    const out = await block("dbms_lob.writeappend(c, 5, 'hello');", "dbms_lob.append(c, to_clob(' world'));", "dbms_output.put_line(dbms_lob.getlength(c)||':'||dbms_lob.substr(c,5,7)||':'||dbms_lob.instr(c,'o',1,2));");
    expect(out).toContain('11:world:8');
  });
  it('write overlays', async () => {
    const out = await block("dbms_lob.writeappend(c, 11, 'hello world');", "dbms_lob.write(c, 3, 1, 'HEL');", "dbms_output.put_line('o='||c);");
    expect(out).toContain('o=HELlo world');
  });
  it('trim shortens', async () => {
    const out = await block("dbms_lob.writeappend(c, 11, 'hello world');", "dbms_lob.write(c, 3, 1, 'HEL');", 'dbms_lob.trim(c, 4);', "dbms_output.put_line('t='||c||'|'||dbms_lob.getlength(c));");
    expect(out).toContain('t=HELl|4');
  });
});
