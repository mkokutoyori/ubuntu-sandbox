/*
 * Measured on Oracle 19c (q298, q299): CREATE TRIGGER (without OR REPLACE) over an existing trigger is ORA-04081 (caret on
 * the name); a WHEN clause on a table-level trigger is ORA-04077 (caret on WHEN); in a row trigger's WHEN an unqualified
 * column is ORA-04076 (caret on it) and NEW.<unknown> is ORA-00904; assigning :NEW in a BEFORE DELETE row trigger is ORA-04084.
 * 5 of 6 cases fail before; the witness (a valid WHEN with NEW) passes either way.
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

const t = ['create user u identified by x quota unlimited on users;', 'grant create session, create table, create trigger to u;', 'connect u/x', 'create table t (id number, v varchar2(5));'];

describe('CREATE TRIGGER validation', () => {
  it('witness: valid WHEN', async () => {
    expect(await sql(...t, 'create trigger g before insert on t for each row when (new.id = 1) begin null; end;', '/')).toContain('Trigger created.');
  });
  it('existing trigger', async () => {
    const out = await sql(...t, 'create trigger g before insert on t for each row begin null; end;', '/', 'create trigger g before insert on t for each row begin null; end;', '/');
    expect(out).toContain("ORA-04081: trigger 'G' already exists");
  });
  it('WHEN on a table-level trigger', async () => {
    expect(await sql(...t, 'create trigger g before insert on t when (new.id = 1) begin null; end;', '/')).toContain('ORA-04077: WHEN clause cannot be used with table level triggers');
  });
  it('unqualified column in WHEN', async () => {
    expect(await sql(...t, 'create trigger g before insert on t for each row when (id = 1) begin null; end;', '/')).toContain('ORA-04076: invalid NEW or OLD specification');
  });
  it('unknown NEW column in WHEN', async () => {
    expect(await sql(...t, 'create trigger g before insert on t for each row when (new.nosuch = 1) begin null; end;', '/')).toContain('ORA-00904: "NOSUCH": invalid identifier');
  });
  it(':NEW assigned in BEFORE DELETE', async () => {
    expect(await sql(...t, 'create trigger g before delete on t for each row begin :new.id := 1; end;', '/')).toContain('ORA-04084: cannot change NEW values for this trigger type');
  });
});
