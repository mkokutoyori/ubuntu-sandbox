/*
 * Measured on Oracle 19c EE 19.9: an error raised in stored functions/procedures carries one ORA-06512 line per stored
 * frame ("OWNER.NAME", absolute source line), innermost first, in a block and in a SELECT; in a SELECT the caret sits
 * under the outermost function name. Before the fix 3 of 4 cases fail; the witness is the anonymous-block line.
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


const lab = (...lines: string[]) => sql('create user c##z_f identified by x quota unlimited on users;', 'grant create session, create procedure to c##z_f;', 'connect c##z_f/x', ...lines);

const units = ['create function f return number is', 'begin', "  raise_application_error(-20002,'x');", 'end;', '/',
  'create function h return number is', 'begin', '  return f;', 'end;', '/'];

describe('ORA-06512 frames of stored code against 19c', () => {
  it('block calling a function lists both frames', async () => {
    const out = await lab(...units, 'declare x number; begin x := h; end;', '/');
    expect(out).toContain('ORA-06512: at "C##Z_F.F", line 3\nORA-06512: at "C##Z_F.H", line 3\nORA-06512: at line 1');
  });
  it('select lists the frames', async () => {
    const out = await lab(...units, 'select h from dual;');
    expect(out).toContain('ORA-06512: at "C##Z_F.F", line 3\nORA-06512: at "C##Z_F.H", line 3');
  });
  it('select caret under the function', async () => {
    const out = await lab(...units, 'select h from dual;');
    expect(out).toMatch(/select h from dual\n {7}\*/);
  });
  it('anonymous block line (witness)', async () => {
    const out = await lab('begin raise_application_error(-20001,\'y\'); end;', '/');
    expect(out).toContain('ORA-06512: at line 1');
  });
});
