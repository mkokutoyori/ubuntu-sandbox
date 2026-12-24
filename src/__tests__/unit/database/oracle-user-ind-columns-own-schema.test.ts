/**
 * Battery b26 (indexes) against Oracle Database Free 23.26.4 (docker): USER_IND_COLUMNS and the other USER_ views whose owner column is dropped (INDEX_OWNER, TABLE_OWNER...) list only the current user's rows; the simulator listed the SYS indexes of the sample schemas too.
 * Discrimination (git stash -- src/database): 1 of 2 cases fails before; the witness (the user's own index column is listed) passes either way.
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

const sql = (...lines: string[]) => server.executeCommand(`sqlplus -s / as sysdba <<'EOF'\n${lines.join('\n')}\nEXIT\nEOF`);
const flat = (text: string) => text.replace(/\n+/g, '\n').replace(/virtual column\nexpression/, 'virtual column expression');


describe('USER_IND_COLUMNS scope', () => {
  const lab = ['create user c##z_u identified by "Abcd#1234" quota unlimited on users;', 'grant create session, create table to c##z_u;', 'connect c##z_u/"Abcd#1234"', 'create table t (id number, v varchar2(10));', 'create index i1 on t(v);'];
  it('WITNESS: the own index column is listed', async () => {
    expect(await sql(...lab, "select 'X'||index_name||'X' from user_ind_columns;")).toContain('XI1X');
  });
  it('indexes of other schemas are not listed', async () => {
    const out = await sql(...lab, "select 'X'||count(*)||'X' from user_ind_columns where index_name <> 'I1';");
    expect(out).toContain('X0X');
  });
});
