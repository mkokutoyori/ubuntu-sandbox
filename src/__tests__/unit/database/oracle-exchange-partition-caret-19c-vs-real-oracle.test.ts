/*
 * Measured on Oracle 19c (19.9, q192): ORA-14095 on EXCHANGE PARTITION puts the caret under the
 * table named after WITH TABLE. 1 of 2 cases fails before; the witness (the message itself) passes either way.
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

describe('exchange partition error position', () => {
  const run = () => sql('create user u1 identified by u1 quota unlimited on users;', 'grant create session, create table to u1;', 'connect u1/u1', 'create table p2 (id number) partition by list (id) (partition pl1 values (1));', 'create table p3 (id number) partition by hash (id) partitions 2;', 'alter table p2 exchange partition pl1 with table p3;');
  it('witness: refuses a partitioned table', async () => {
    expect(await run()).toMatch(/ORA-14095/);
  });
  it('puts the caret under the table name', async () => {
    const out = await run();
    expect(out).toMatch(/with table p3\n {49}\*\nERROR at line 1:/);
  });
});
