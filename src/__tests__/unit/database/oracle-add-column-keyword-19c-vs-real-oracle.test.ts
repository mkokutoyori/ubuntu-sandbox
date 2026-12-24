/*
 * Measured on Oracle 19c (q309): ALTER TABLE ... ADD COLUMN x number (COLUMN is not Oracle syntax there) is
 * "ORA-00904: : invalid identifier" with the caret on COLUMN; the simulator answered ORA-00900 with a parser message.
 * 1 of 2 cases fails before; the witness (ADD (x number)) passes either way.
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

describe('ALTER TABLE ADD COLUMN', () => {
  it('witness: ADD with a column list', async () => {
    expect(await sql('create table t (id number);', 'alter table t add (x number);')).toContain('Table altered.');
  });
  it('ADD COLUMN is ORA-00904 on COLUMN', async () => {
    const statement = 'alter table t add column q number';
    const out = (await sql('create table t (id number);', statement + ';')).split('\n');
    expect(out.join('\n')).toContain('ORA-00904: : invalid identifier');
    expect(out[out.indexOf(statement) + 1].indexOf('*')).toBe(statement.indexOf('column'));
  });
});
