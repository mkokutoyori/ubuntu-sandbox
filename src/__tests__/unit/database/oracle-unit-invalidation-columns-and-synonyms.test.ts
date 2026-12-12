/**
 * Column and synonym invalidation of stored units against Oracle Database Free 23.26.4 (docker), b19 battery (as a non-SYS user): ALTER TABLE DROP COLUMN invalidates only the units that use that column (a dropped column nobody reads
 * leaves them VALID), a unit that reads the table through a synonym depends on the synonym, not on the table, so DROP SYNONYM invalidates it and a dropped column does not, running an invalid caller is PLS-00905 on the caller,
 * and running a package whose body stays invalid is ORA-04063 + ORA-06508 with the owner-qualified name.
 * Discrimination (git stash -- src/database): 4 of 5 cases fail before; the witness (everything VALID, an unused column dropped) passes either way.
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
const asUser = ['create user c##z_u identified by "Abcd#1234" quota unlimited on users;', 'grant create session, create table, create procedure, create synonym to c##z_u container=all;', 'connect c##z_u/"Abcd#1234"',
  'create table z_t(id number, v number, w number);',
  'create or replace procedure z_p as x number; begin select v into x from z_t where rownum = 1; exception when no_data_found then null; end;', '/',
  'create or replace procedure z_q as begin z_p; end;', '/',
  'create or replace package z_k as procedure q; end;', '/', 'create or replace package body z_k as procedure q is begin z_p; end; end;', '/',
  'create synonym z_s for z_t;', 'create or replace procedure z_r as x number; begin select count(*) into x from z_s; end;', '/'];
const states = "select 'S:' || object_name || ':' || object_type || ':' || status from user_objects where object_type in ('PROCEDURE', 'PACKAGE BODY') order by 1;";

describe('invalidation by column and by synonym', () => {
  it('WITNESS: dropping a column no unit reads leaves every unit VALID', async () => {
    const out = await sql(...asUser, 'alter table z_t drop column w;', states);
    expect(out).toContain('S:Z_P:PROCEDURE:VALID');
    expect(out).toContain('S:Z_K:PACKAGE BODY:VALID');
  });
  it('dropping the column a procedure reads invalidates it, its caller and the package body', async () => {
    const out = await sql(...asUser, 'alter table z_t drop column v;', states);
    expect(out).toContain('S:Z_P:PROCEDURE:INVALID');
    expect(out).toContain('S:Z_Q:PROCEDURE:INVALID');
    expect(out).toContain('S:Z_K:PACKAGE BODY:INVALID');
    expect(out).toContain('S:Z_R:PROCEDURE:VALID');
  });
  it('running the invalid caller is PLS-00905 on the caller', async () => {
    const out = await sql(...asUser, 'alter table z_t drop column v;', 'exec z_q');
    expect(out.replace(/\n+/g, '\n')).toContain('ORA-06550: line 1, column 7:\nPLS-00905: object C##Z_U.Z_Q is invalid');
  });
  it('DROP SYNONYM invalidates the unit that reads through it', async () => {
    const out = await sql(...asUser, 'drop synonym z_s;', states);
    expect(out).toContain('S:Z_R:PROCEDURE:INVALID');
    expect(out).toContain('S:Z_P:PROCEDURE:VALID');
  });
  it('running a package whose body stays invalid is ORA-04063 and ORA-06508', async () => {
    const out = await sql(...asUser, 'drop table z_t purge;', 'exec z_k.q');
    expect(out).toContain('ORA-04063: package body "C##Z_U.Z_K" has errors');
    expect(out).toContain('ORA-06508: PL/SQL: could not find program unit being called: "C##Z_U.Z_K"');
  });
});
