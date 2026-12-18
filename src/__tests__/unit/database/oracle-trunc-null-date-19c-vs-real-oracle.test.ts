/*
 * Measured on Oracle 19c (q340/q341): TRUNC and ROUND of a NULL date with a format ('MM') give NULL; the simulator read the
 * format as the numeric second argument of a NULL and answered ORA-01722. 2 of 3 cases fail before; the witness (a non-NULL
 * date) passes either way.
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

const lab = ['create user u identified by x quota unlimited on users;', 'grant create session, create table to u;', 'connect u/x', 'create table t (id number, d date);', "insert into t values (1, date '2024-01-05');", 'insert into t values (2, null);'];

describe('TRUNC/ROUND of a NULL date with a format', () => {
  it('TRUNC', async () => {
    const out = await sql(...lab, "select count(*) from (select trunc(d, 'MM') x from t group by trunc(d, 'MM'));");
    expect(out).not.toContain('ORA-01722');
    expect(out.replace(/\s+/g, ' ')).toContain('2');
  });
  it('ROUND', async () => {
    expect(await sql(...lab, "select round(d, 'MM') from t order by id;")).not.toContain('ORA-01722');
  });
  it('witness: a date keeps working', async () => {
    expect(await sql(...lab, "select trunc(d, 'MM') from t where id = 1;")).toContain('01-JAN-24');
  });
});
