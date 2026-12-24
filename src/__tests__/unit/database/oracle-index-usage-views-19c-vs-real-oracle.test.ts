/*
 * Measured on Oracle 19c EE 19.9 (q169, q170): V$OBJECT_USAGE is readable by any user and shows only the indexes the
 * user owns; START_MONITORING / END_MONITORING are 19-character strings 'MM/DD/YYYY HH24:MI:SS' (the simulator
 * printed an ISO timestamp, 30 wide) and there is no ALL_OBJECT_USAGE. Before the fix 3 of 4 fail; the witness is
 * USER_OBJECT_USAGE, which already worked.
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

const LAB = [
  'create user u1 identified by x;', 'grant create session, create table to u1;', 'alter user u1 quota unlimited on users;',
  'connect u1/x', 'create table t (a number, b number);', 'create index i on t(b);', 'alter index i monitoring usage;',
];

describe('index usage views', () => {
  it('WITNESS: USER_OBJECT_USAGE lists the monitored index', async () => {
    expect(await sql(...LAB, "select 'U=' || index_name || monitoring from user_object_usage;")).toMatch(/^U=IYES$/m);
  });
  it('V$OBJECT_USAGE is readable by an ordinary user', async () => {
    expect(await sql(...LAB, "select 'V=' || index_name || monitoring from v$object_usage;")).toMatch(/^V=IYES$/m);
  });
  it('the start stamp is MM/DD/YYYY HH24:MI:SS', async () => {
    expect(await sql(...LAB, "select 'S=' || start_monitoring from v$object_usage;")).toMatch(/^S=\d\d\/\d\d\/\d{4} \d\d:\d\d:\d\d$/m);
  });
  it('ALL_OBJECT_USAGE does not exist', async () => {
    expect(await sql(...LAB, 'select * from all_object_usage;')).toMatch(/ORA-00942: table or view does not exist/);
  });
});
