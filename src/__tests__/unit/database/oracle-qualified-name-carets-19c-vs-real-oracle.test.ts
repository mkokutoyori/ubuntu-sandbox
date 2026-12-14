/**
 * Carets under a schema-qualified name (measured on Oracle 19c, ora19): ORA-01400 puts the caret under the NULL value of an
 * INSERT into a qualified table (the simulator looked the column list up in the current schema and put it at column 1), and
 * ORA-00942 of DROP TABLE schema.t puts it under the table name after the dot (the simulator put it under the schema).
 * 2 of 3 cases fail before the change; the witness (unqualified INSERT) passes either way.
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

const lab = (...lines: string[]) => sql('create user c##z_t identified by x quota unlimited on users;', 'grant create session, create table, create view to c##z_t;', 'connect c##z_t/x', ...lines);

const caretColumn = (out: string, statementStart: string) => {
  const lines = out.split('\n');
  const at = lines.findIndex(line => line.startsWith(statementStart));
  return lines[at + 1].indexOf('*');
};

describe('carets under qualified names', () => {
  it('ORA-01400 on a qualified INSERT: under the NULL value', async () => {
    await lab('CREATE TABLE zc (a NUMBER, b NUMBER NOT NULL);');
    const out = await sql('INSERT INTO c##z_t.zc VALUES (1, NULL);');
    expect(out).toContain('ORA-01400');
    expect(caretColumn(out, 'INSERT INTO')).toBe(out.split('\n').find(line => line.startsWith('INSERT INTO'))!.indexOf('NULL'));
  });
  it('witness: unqualified INSERT, under the NULL value', async () => {
    const out = await lab('CREATE TABLE zc (a NUMBER, b NUMBER NOT NULL);', 'INSERT INTO zc VALUES (1, NULL);');
    expect(out).toContain('ORA-01400');
    expect(caretColumn(out, 'INSERT INTO zc')).toBe(out.split('\n').find(line => line.startsWith('INSERT INTO zc'))!.indexOf('NULL'));
  });
  it('ORA-00942 on DROP TABLE schema.t: under the table name', async () => {
    const out = await sql('DROP TABLE c##z_t.zmissing CASCADE CONSTRAINTS;');
    expect(out).toContain('ORA-00942');
    expect(caretColumn(out, 'DROP TABLE')).toBe(out.split('\n').find(line => line.startsWith('DROP TABLE'))!.indexOf('zmissing'));
  });
});
