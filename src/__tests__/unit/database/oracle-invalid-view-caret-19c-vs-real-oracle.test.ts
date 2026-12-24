/**
 * ORA-04063 on a schema-qualified view: the caret sits under the view name, after the schema and the dot (measured on Oracle 19c,
 * ora19: `select * from u.v1` puts it under v1). The simulator put it under the schema. 1 of 2 cases fail before the change; the
 * witness (an unqualified view) passes either way.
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

const broken = async (select: string) => {
  await sql('CREATE TABLE c##z_t.zt1 (id NUMBER);', 'CREATE VIEW c##z_t.v1 AS SELECT id FROM c##z_t.zt1;', 'DROP TABLE c##z_t.zt1;');
  return sql(select);
};

describe('ORA-04063 caret', () => {
  it('qualified: under the view name', async () => {
    const out = (await broken('SELECT * FROM c##z_t.v1;')).split('\n');
    const at = out.findIndex(line => line.startsWith('SELECT * FROM'));
    expect(out[at + 1].indexOf('*')).toBe(out[at].indexOf('v1'));
  });
  it('witness: unqualified, under the view name', async () => {
    await lab('CREATE TABLE zt2 (id NUMBER);', 'CREATE VIEW v2 AS SELECT id FROM zt2;', 'DROP TABLE zt2;');
    const out = (await lab('SELECT * FROM v2;')).split('\n');
    const at = out.findIndex(line => line.startsWith('SELECT * FROM'));
    expect(out[at + 1].indexOf('*')).toBe(out[at].indexOf('v2'));
  });
});
