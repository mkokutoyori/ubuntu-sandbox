/*
 * Measured on Oracle 19c (19.9, q198): CREATE INDEX on a global temporary table that holds rows is
 * ORA-14452 with the caret under the table name. 1 of 2 cases fails before; the witness (an index on an
 * empty temporary table) passes either way.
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

describe('index on a temporary table in use', () => {
  const prefix = ['create user u1 identified by u1;', 'grant create session, create table to u1;', 'connect u1/u1', 'create global temporary table g1 (id number) on commit preserve rows;'];
  it('witness: an empty temporary table takes an index', async () => {
    expect(await sql(...prefix, 'create index g1i on g1(id);')).toContain('Index created.');
  });
  it('refuses the index once the session holds rows', async () => {
    const out = await sql(...prefix, 'insert into g1 values (1);', 'create index g1i on g1(id);');
    expect(out).toMatch(/on g1\(id\)\n {20}\*\nERROR at line 1:\nORA-14452/);
  });
});
