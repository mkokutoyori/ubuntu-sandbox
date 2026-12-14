/*
 * Measured on Oracle 19c EE 19.9 (q183): a SELECT that calls a stored function left INVALID by a failed CREATE OR
 * REPLACE is ORA-06575 (Package or function F is in an invalid state), caret under the function name; the simulator
 * returned an empty column. Before the fix 1 of 2 fails; the witness is the valid function.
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

const USER = ['create user u1 identified by x;', 'grant create session, create procedure to u1;', 'connect u1/x', 'create or replace function f(a number) return number is begin return a * 2; end;', '/'];

describe('invalid function in a query', () => {
  it('WITNESS: a valid function is evaluated', async () => {
    expect(await sql(...USER, "select 'V=' || f(2) from dual;")).toMatch(/^V=4$/m);
  });
  it('an invalid function is ORA-06575', async () => {
    const out = await sql(...USER, 'create or replace function f(a number) return number is begin return a *; end;', '/', 'select f(1) from dual;');
    expect(out).toMatch(/^ORA-06575: Package or function F is in an invalid state$/m);
  });
});
