/*
 * Measured on Oracle 19c EE 19.9 (q171-q173): an INSTEAD OF trigger on a table is ORA-25002 and a BEFORE/AFTER
 * trigger on a view is ORA-25001 (the simulator created both); an INSTEAD OF trigger is row-level without FOR EACH ROW
 * (so :new compiles); USER_TRIGGERS.BASE_OBJECT_TYPE is VIEW for a trigger on a view; a trigger that FOLLOWS an
 * invalid one is created with compilation errors. Before the fix 5 of 6 fail; the witness is the INSTEAD OF trigger
 * on a view that already worked.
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

const LAB = ['create user u1 identified by x;', 'grant create session, create table, create view, create trigger to u1;', 'alter user u1 quota unlimited on users;', 'connect u1/x', 'create table t (a number, b number);', 'create view v as select * from t;'];

describe('trigger kinds', () => {
  it('WITNESS: an INSTEAD OF trigger on a view is created', async () => {
    expect(await sql(...LAB, 'create trigger tr instead of insert on v begin null; end;', '/')).toMatch(/^Trigger created\.$/m);
  });
  it('INSTEAD OF on a table is ORA-25002', async () => {
    expect(await sql(...LAB, 'create trigger tr instead of insert on t begin null; end;', '/')).toMatch(/^ORA-25002: cannot create INSTEAD OF triggers on tables$/m);
  });
  it('BEFORE on a view is ORA-25001', async () => {
    expect(await sql(...LAB, 'create trigger tr before insert on v begin null; end;', '/')).toMatch(/^ORA-25001: cannot create this trigger type on this type of view$/m);
  });
  it('an INSTEAD OF trigger may use :new without FOR EACH ROW', async () => {
    expect(await sql(...LAB, 'create trigger tr instead of insert on v begin insert into t values (:new.a, :new.b); end;', '/')).toMatch(/^Trigger created\.$/m);
  });
  it('BASE_OBJECT_TYPE of a trigger on a view is VIEW', async () => {
    expect(await sql(...LAB, 'create trigger tr instead of insert on v begin null; end;', '/', "select 'B=' || base_object_type from user_triggers;")).toMatch(/^B=VIEW$/m);
  });
  it('FOLLOWS an invalid trigger is created with compilation errors', async () => {
    const out = await sql(...LAB, 'create trigger tr1 before insert on t for each row begin :new.b := ; end;', '/', 'create trigger tr2 before insert on t for each row follows tr1 begin null; end;', '/');
    expect(out).toMatch(/^Warning: Trigger created with compilation errors\.$/m);
    expect(out.match(/Warning: Trigger created with compilation errors/g)).toHaveLength(2);
  });
});
