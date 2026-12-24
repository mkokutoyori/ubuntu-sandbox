/*
 * Measured on Oracle 19c (q308): uniqueness is checked at the END of an UPDATE statement, so UPDATE t SET id = id + 1 over the
 * consecutive keys 11, 12, 13 succeeds (3 rows updated) where a row-by-row check collides; a genuine duplicate still fails.
 * 1 of 3 cases fails before; the witnesses (genuine duplicate, single-row update) pass either way.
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

const fill = ['create table t (id number primary key);', 'insert into t values (11);', 'insert into t values (12);', 'insert into t values (13);'];

describe('statement-level uniqueness in UPDATE', () => {
  it('witness: single row', async () => {
    expect(await sql(...fill, 'update t set id = 20 where id = 11;')).toContain('1 row updated.');
  });
  it('witness: genuine duplicate', async () => {
    expect(await sql(...fill, 'update t set id = 12 where id = 11;')).toContain('ORA-00001: unique constraint');
  });
  it('shifted keys', async () => {
    expect(await sql(...fill, 'update t set id = id + 1;')).toContain('3 rows updated.');
  });
});
