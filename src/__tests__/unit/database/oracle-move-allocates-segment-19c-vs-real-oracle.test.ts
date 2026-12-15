/*
 * Measured on Oracle 19c (q316): ALTER TABLE ... MOVE creates the segment of a deferred-segment table, so a later SHRINK SPACE
 * without row movement is ORA-10636 even though the table is empty. 1 of 3 cases fails before; the witnesses (row movement
 * enabled, untouched deferred segment) pass either way.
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

const owner = ['create user u identified by x quota unlimited on users;', 'grant create session, create table to u;', 'connect u/x'];

describe('SHRINK SPACE after MOVE', () => {
  it('MOVE allocates the segment, so SHRINK SPACE needs row movement', async () => {
    expect(await sql(...owner, 'create table t (id number);', 'alter table t move;', 'alter table t shrink space;')).toContain('ORA-10636: ROW MOVEMENT is not enabled');
  });
  it('witness: row movement enabled', async () => {
    expect(await sql(...owner, 'create table t (id number);', 'alter table t move;', 'alter table t enable row movement;', 'alter table t shrink space;')).not.toContain('ORA-10636');
  });
  it('witness: deferred segment, empty table', async () => {
    expect(await sql(...owner, 'create table t (id number);', 'alter table t shrink space;')).not.toContain('ORA-10636');
  });
});
