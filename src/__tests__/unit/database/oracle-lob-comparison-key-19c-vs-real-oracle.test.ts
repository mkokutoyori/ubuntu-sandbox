/*
 * Measured on Oracle 19c (19.9, q286-q288): a CLOB or BLOB used as a comparison key, in an aggregate, in DISTINCT / GROUP BY /
 * ORDER BY / UNION / PARTITION BY is ORA-00932 "inconsistent datatypes: expected - got CLOB" (BLOB likewise), caret on the operand;
 * Free 23ai says ORA-22848 / ORA-22849. oracle-lob-and-raw-restrictions.test.ts pinned the 23ai text and is corrected.
 * 3 of 4 cases fail before; the witness (LIKE on a CLOB) passes either way.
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

const t = ['create table t (id number, c clob, b blob);'];

describe('LOB comparison keys on 19c', () => {
  it('witness: LIKE is allowed', async () => {
    expect(await sql(...t, "select id from t where c like 'x%';")).not.toContain('ORA-');
  });
  it('CLOB equality', async () => {
    expect(await sql(...t, "select id from t where c = 'x';")).toContain('ORA-00932: inconsistent datatypes: expected - got CLOB');
  });
  it('BLOB aggregate', async () => {
    expect(await sql(...t, 'select min(b) from t;')).toContain('ORA-00932: inconsistent datatypes: expected - got BLOB');
  });
  it('CLOB group by', async () => {
    expect(await sql(...t, 'select count(*) from t group by c;')).toContain('ORA-00932: inconsistent datatypes: expected - got CLOB');
  });
});
