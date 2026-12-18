/*
 * Measured on Oracle 19c (q281, q282, q284): "qual.*" where qual is a COLUMN of the FROM table (not a table or alias)
 * is ORA-00964 with the caret on the star; an unknown qualifier stays ORA-00904 "QUAL".
 * 1 of 3 cases fails before; the witnesses (unknown qualifier, plain star) pass either way.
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

const t = ['create table t (a number, b number);'];

describe('qualified star over a column name', () => {
  it('witness: unknown qualifier', async () => {
    expect(await sql(...t, 'select zz.* from t;')).toContain('ORA-00904: "ZZ": invalid identifier');
  });
  it('witness: plain star', async () => {
    expect(await sql(...t, 'insert into t values (1,2);', 'select * from t;')).toMatch(/^\s+1\s+2$/m);
  });
  it('column used as qualifier', async () => {
    const out = await sql(...t, 'select a.* from t;');
    expect(out).toContain('ORA-00964: table name not in FROM list');
    expect(out.split('\n').find(l => /^\s+\*$/.test(l))).toBe('         *');
  });
});
