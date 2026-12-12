/**
 * Triggers and their table against Oracle Database Free 23.26.4 (docker), b11/b12 batteries: ALTER TABLE RENAME TO moves USER_TRIGGERS.TABLE_NAME to the new name,
 * and DROP TABLE of the renamed table drops its triggers (USER_TRIGGERS, USER_OBJECTS).
 * Discrimination (git stash -- src/database): 2 of 3 cases fail before (the rename, the drop after a rename that left the trigger on the old name); the witness passes either way.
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
const asUser = ['create user c##z_u identified by "Abcd#1234" quota unlimited on users;', 'grant create session, create table, create trigger to c##z_u container=all;', 'connect c##z_u/"Abcd#1234"',
  'create table c##z_t(id number, v number);', 'create table c##z_l(msg varchar2(30));',
  'create or replace trigger c##z_trg before insert on c##z_t for each row', 'begin insert into c##z_l values (\'t\'); end;', '/'];
const listing = "select 'TR:' || table_name || ':' || status from user_triggers where trigger_name = 'C##Z_TRG';";

describe('triggers follow their table', () => {
  it('WITNESS: the trigger is listed on its table', async () => {
    expect(await sql(...asUser, listing)).toContain('TR:C##Z_T:ENABLED');
  });
  it('RENAME TO moves the trigger to the new table name', async () => {
    expect(await sql(...asUser, 'alter table c##z_t rename to c##z_r;', listing)).toContain('TR:C##Z_R:ENABLED');
  });
  it('DROP TABLE drops its triggers', async () => {
    const out = await sql(...asUser, 'alter table c##z_t rename to c##z_r;', 'drop table c##z_r purge;', listing, "select 'OB:' || count(*) from user_objects where object_name = 'C##Z_TRG';");
    expect(out).toContain('OB:0');
    expect(out).not.toContain('TR:');
  });
});
