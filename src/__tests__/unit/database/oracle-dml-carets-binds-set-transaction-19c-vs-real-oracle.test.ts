/*
 * Measured on Oracle 19c EE 19.9 and SQL*Plus 19.9 (battery b219: inserts, updates, deletes, returning, locks,
 * savepoints): ORA-01438 on an INSERT into a schema-qualified table without a column list puts the caret under
 * the offending value; SP2-0552 names the LAST undeclared bind variable of a statement; a stray word in
 * SET TRANSACTION is ORA-00900 with the caret under it.
 * Before the fix 3 of 4 cases fail; the witness (a valid SET TRANSACTION) passes either way.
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


describe('DML carets, bind names and SET TRANSACTION against 19c', () => {
  it('valid SET TRANSACTION (witness)', async () => {
    expect(await sql('set transaction read only;', 'commit;')).toContain('Transaction set.');
  });
  it('ORA-01438 caret under the value', async () => {
    const statement = 'insert into c##z_u.t values (1000);';
    const out = await sql('create user c##z_u identified by x quota unlimited on users;', 'create table c##z_u.t (id number(3));', statement);
    const lines = out.split('\n');
    const at = lines.findIndex(line => line.startsWith('insert into c##z_u.t'));
    expect(lines[at + 1].indexOf('*')).toBe(statement.indexOf('1000'));
    expect(out).toContain('ORA-01438');
  });
  it('last undeclared bind', async () => {
    expect(await sql('select :x, :y from dual;')).toContain('SP2-0552: Bind variable "Y" not declared.');
  });
  it('stray word after SET TRANSACTION', async () => {
    const out = await sql('set transaction nosuch;');
    const lines = out.split('\n');
    const at = lines.findIndex(line => line.startsWith('set transaction nosuch'));
    expect(lines[at + 1].indexOf('*')).toBe('set transaction '.length);
    expect(out).toContain('ORA-00900: invalid SQL statement\n');
  });
  it('USE ROLLBACK SEGMENT is accepted and starts no transaction (19c, automatic undo)', async () => {
    const out = await sql('set transaction use rollback segment rbs;', 'set transaction read write;');
    expect(out).not.toContain('ORA-');
    expect(out.match(/Transaction set\./g)?.length).toBe(2);
  });
});
