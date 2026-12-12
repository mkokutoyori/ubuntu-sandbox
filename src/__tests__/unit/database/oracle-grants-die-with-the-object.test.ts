/**
 * Object privileges of a dropped object against Oracle Database Free 23.26.4 (docker), b8/b9/b10 batteries: DROP TABLE, DROP VIEW and DROP SEQUENCE remove every grant on the object (table, column and role grants:
 * DBA_TAB_PRIVS, DBA_COL_PRIVS) so a table created again under the same name starts without them, while CREATE OR REPLACE VIEW keeps them.
 * Discrimination (git stash -- src/database): 3 of 4 cases fail before; the witness (grants visible while the object exists, replace keeps them) passes either way.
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
const grants = "select 'G:' || count(*) from dba_tab_privs where table_name like 'C##Z\\_%' escape '\\' and privilege <> 'INHERIT PRIVILEGES';";
const columnGrants = "select 'C:' || count(*) from dba_col_privs where table_name like 'C##Z\\_%' escape '\\';";
const setup = ['create user c##z_a identified by "Abcd#1234";', 'create role c##z_r;', 'create table c##z_t(id number, v number);', 'create view c##z_v as select * from c##z_t;', 'create sequence c##z_s;',
  'grant select on c##z_t to c##z_a;', 'grant insert on c##z_t to c##z_r;', 'grant update (v) on c##z_t to c##z_a;', 'grant select on c##z_v to c##z_a;', 'grant select on c##z_s to c##z_a;'];
const cleanup = ['drop user c##z_a;', 'drop role c##z_r;'];

describe('grants die with the object', () => {
  it('WITNESS: the grants are visible while the objects exist and survive CREATE OR REPLACE VIEW', async () => {
    const out = await sql(...setup, 'create or replace view c##z_v as select id from c##z_t;', grants, columnGrants);
    expect(out).toContain('G:4');
    expect(out).toContain('C:1');
  });
  it('DROP TABLE removes the table and column grants, role grants included', async () => {
    const out = await sql(...setup, 'drop table c##z_t purge;', grants, columnGrants);
    expect(out).toContain('G:2');
    expect(out).toContain('C:0');
  });
  it('a table created again under the same name has no grants', async () => {
    const out = await sql(...setup, 'drop table c##z_t purge;', 'create table c##z_t(id number, v number);', "select 'T:' || count(*) from dba_tab_privs where table_name = 'C##Z_T';");
    expect(out).toContain('T:0');
  });
  it('DROP VIEW and DROP SEQUENCE remove their grants', async () => {
    const out = await sql(...setup, 'drop view c##z_v;', 'drop sequence c##z_s;', grants);
    expect(out).toContain('G:2');
  });
});
