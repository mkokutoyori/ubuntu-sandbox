/*
 * Measured on Oracle 19c EE 19.9: an object or collection type has source lines in USER_SOURCE (TYPE, text without
 * "create"), and an object type depends on SYS.STANDARD (or on the user type of its attributes) in USER_DEPENDENCIES.
 * Before the fix 2 of 3 cases fail; the witness is the procedure source line, which passes either way.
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


const lab = (...lines: string[]) => sql('create user c##z_t identified by x quota unlimited on users;', 'grant create session, create type, create procedure to c##z_t;', 'connect c##z_t/x', ...lines);

describe('type source and dependencies against 19c', () => {
  it('procedure source (witness)', async () => {
    const out = await lab('create or replace procedure p is begin null; end;', '/', "select text from user_source where name='P';");
    expect(out).toContain('procedure p is begin null; end;');
  });
  it('type source in USER_SOURCE', async () => {
    const out = await lab('create type ty as object (a number, b varchar2(3));', '/', "select type, line, text from user_source where name='TY';");
    expect(out).toContain('TYPE');
    expect(out).toContain('type ty as object (a number, b varchar2(3));');
  });
  it('type dependency on STANDARD', async () => {
    const out = await lab('create type ty as object (a number);', '/', "select referenced_name, referenced_type from user_dependencies where name='TY';");
    expect(out).toContain('STANDARD');
    expect(out).toContain('PACKAGE');
  });
});
