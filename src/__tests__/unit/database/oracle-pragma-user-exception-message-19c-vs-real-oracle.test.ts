/*
 * Measured on Oracle 19c (q289): an exception bound with PRAGMA EXCEPTION_INIT to a code in the user range (-20000..-20999)
 * and raised unhandled has an EMPTY message ("ORA-20002:"), not "exception E"; outside that range the message is the code's own.
 * 1 of 2 cases fails before; the witness (raise_application_error) passes either way.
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

describe('user range exception bound by pragma', () => {
  it('witness: raise_application_error', async () => {
    expect(await sql("begin raise_application_error(-20001, 'boom'); end;", '/')).toContain('ORA-20001: boom');
  });
  it('empty message', async () => {
    const out = await sql('declare e exception; pragma exception_init(e, -20002); begin raise e; end;', '/');
    expect(out).toMatch(/^ORA-20002:\s*$/m);
    expect(out).not.toContain('exception E');
  });
});
