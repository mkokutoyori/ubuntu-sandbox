/*
 * Measured on Oracle 19c EE 19.9: a procedure may name an existing stored function as a value (return f; x := h;)
 * without PLS-00201. Before the fix 2 of 3 cases fail; the witness is an undeclared name, which still gives PLS-00201.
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

describe('stored function named in an expression against 19c', () => {
  it('return of a stored function compiles', async () => {
    const out = await lab('create function f return number is begin return 1; end;', '/', 'create function h return number is begin return f; end;', '/', 'show errors');
    expect(out).toContain('Function created.');
    expect(out).not.toContain('PLS-00201');
  });
  it('assignment of a stored function compiles', async () => {
    const out = await lab('create function f return number is begin return 1; end;', '/', 'create procedure p is x number; begin x := f; end;', '/', 'show errors');
    expect(out).toContain('Procedure created.');
    expect(out).not.toContain('PLS-00201');
  });
  it('undeclared name still fails (witness)', async () => {
    const out = await lab('create procedure p is x number; begin x := zzz; end;', '/', 'show errors');
    expect(out).toContain('PLS-00201');
  });
});
