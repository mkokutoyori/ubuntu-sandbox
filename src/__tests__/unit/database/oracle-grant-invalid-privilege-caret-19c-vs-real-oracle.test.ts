/*
 * Measured on Oracle 19c EE 19.9: GRANT/REVOKE of a multi-word name that is not a system privilege
 * ("create index") answers ORA-00990 with the caret under the start of that name, and REVOKE checks the
 * privilege names before the grantee (ORA-00990 for a grantee that does not exist, not ORA-01917).
 * Before the fix 2 of 4 cases fail; the witness (a valid grant) and the single-privilege caret (same column as the old rule) pass either way.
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


const caretColumn = (out: string, statement: string) => {
  const lines = out.split('\n');
  const at = lines.findIndex(line => line.startsWith(statement.slice(0, 20)));
  return lines[at + 1].indexOf('*');
};

describe('invalid privilege name against 19c', () => {
  it('a valid grant succeeds (witness)', async () => {
    expect(await sql('create user c##z_u identified by x;', 'grant create session to c##z_u;')).toContain('Grant succeeded.');
  });
  it('caret under the second privilege', async () => {
    const statement = 'grant create session, create index to c##z_u;';
    const out = await sql('create user c##z_u identified by x;', statement);
    expect(out).toContain('ORA-00990: missing or invalid privilege');
    expect(caretColumn(out, statement)).toBe(statement.indexOf('create index'));
  });
  it('caret under the only privilege', async () => {
    const statement = 'grant create index to c##z_u;';
    const out = await sql('create user c##z_u identified by x;', statement);
    expect(caretColumn(out, statement)).toBe(statement.indexOf('create index'));
  });
  it('revoke checks the privilege before the grantee', async () => {
    expect(await sql('revoke create index from c##z_nobody;')).toContain('ORA-00990: missing or invalid privilege');
  });
});
