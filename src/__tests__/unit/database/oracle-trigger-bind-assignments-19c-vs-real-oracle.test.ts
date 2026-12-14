/*
 * Triggers measured on Oracle 19c (19.9): ORA-04085 (:old assigned), ORA-04084 (:new assigned in an AFTER
 * row trigger), ORA-04082 (:new/:old in a table-level trigger), ORA-01031 for AFTER LOGON ON DATABASE
 * without ADMINISTER DATABASE TRIGGER; a BEFORE row trigger assigning :new and AFTER ... ON SCHEMA are created.
 * 4 of 5 fail before. Witness: the BEFORE row trigger assigning :new is created either way.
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

describe('trigger bind assignments vs real Oracle 19c', () => {
  const run = async (trigger: string) => sql(
    'create user u1 identified by u1 quota unlimited on users;',
    'grant create session, create table, create trigger to u1;',
    'connect u1/u1',
    'create table t(a number);',
    trigger,
    '/',
    'select trigger_name from user_triggers;');
  it('refuses :old assignment', async () => { expect(await run('create trigger g1 before insert on t for each row begin :old.a := 1; end;')).toMatch(/ORA-04085/); });
  it('refuses :new assignment after', async () => { expect(await run('create trigger g2 after insert on t for each row begin :new.a := 1; end;')).toMatch(/ORA-04084/); });
  it('refuses :new in table-level trigger', async () => { expect(await run('create trigger g3 before insert on t begin :new.a := 1; end;')).toMatch(/ORA-04082/); });
  it('refuses database trigger without privilege', async () => { expect(await run('create trigger g4 after logon on database begin null; end;')).toMatch(/ORA-01031/); });
  it('creates a before row trigger assigning :new (witness)', async () => {
    const out = await run('create trigger g6 before insert on t for each row begin :new.a := 1; end;');
    expect(out).toMatch(/Trigger created/);
    expect(out).toMatch(/G6/);
  });
});
