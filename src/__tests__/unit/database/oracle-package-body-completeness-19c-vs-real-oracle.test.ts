/*
 * Measured on Oracle 19c (q278, q280): a package body that omits a subprogram declared in the specification is
 * "created with compilation errors" with PLS-00323 at the line/column of the name in the SPECIFICATION (column of
 * line 1 counted from the PACKAGE keyword); a SQL call of a standalone function with a non numeric argument for a
 * NUMBER parameter is ORA-01722, not ORA-06502.
 * 3 of 4 cases fail before; the witness (a body defining everything) passes either way.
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

const spec = ['create or replace package pk is', ' procedure q;', ' function g return number;', 'end;', '/'];

describe('package body completeness and SQL argument conversion', () => {
  it('witness: complete body', async () => {
    expect(await sql(...spec, 'create or replace package body pk is procedure q is begin null; end; function g return number is begin return 1; end; end;', '/')).toContain('Package body created.');
  });
  it('missing subprogram is a compilation error', async () => {
    expect(await sql(...spec, 'create or replace package body pk is procedure q is begin null; end; end;', '/')).toContain('Warning: Package Body created with compilation errors.');
  });
  it('PLS-00323 position is the name in the specification', async () => {
    const out = await sql(...spec, 'create or replace package body pk is procedure q is begin null; end; procedure z is begin null; end; end;', '/', 'select line, position, text from user_errors;');
    expect(out).toMatch(/^\s+3\s+11$/m);
    expect(out).toContain("PLS-00323: subprogram or cursor 'G' is declared in a package specification and must be defined in the package body");
  });
  it('non numeric argument is ORA-01722', async () => {
    expect(await sql('create or replace function f (x number) return number is begin return x+1; end;', '/', "select f('a') from dual;")).toContain('ORA-01722: invalid number');
  });
});
