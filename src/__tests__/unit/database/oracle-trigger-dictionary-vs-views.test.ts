/**
 * Triggers against their dictionary views, measured on Oracle Database Free 23.26.4 (docker) with one script run on both sides: DBA_TRIGGERS.WHEN_CLAUSE was empty for a trigger with a
 * WHEN clause and a statement-level trigger was typed AFTER where Oracle says AFTER STATEMENT, DBA_TRIGGER_COLS did not exist (UPDATE OF columns), DBA_SOURCE did not list triggers and
 * DROP TABLE left the triggers of the table behind (Oracle drops them with it).
 * Discrimination (git stash of the tracked sources): see the commit message.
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

beforeEach(async () => {
  __setSuperuserIsOsdba(true);
  EquipmentRegistry.getInstance().clear(); resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); resetAllOracleInstances(); Logger.reset();
  server = new LinuxServer('linux-server', 'ORA');
  await sql('CREATE USER zzt IDENTIFIED BY "Pw_12345" QUOTA UNLIMITED ON users;', 'CREATE TABLE zzt.t (a NUMBER, b NUMBER, c VARCHAR2(10));', 'CREATE TABLE zzt.audit_t (n NUMBER, what VARCHAR2(20));',
    'create or replace trigger zzt.tr1 before insert or update of b on zzt.t for each row when (new.a > 0)', 'begin', "  :new.c := 'set';", "  insert into zzt.audit_t values (:new.a, 'tr1');", 'end;', '/',
    'create or replace trigger zzt.tr2 after delete on zzt.t', 'begin', "  insert into zzt.audit_t values (0, 'tr2');", 'end;', '/');
});

const sql = (...lines: string[]) => server.executeCommand(`sqlplus -s / as sysdba <<'EOF'\nSET LINESIZE 1000\n${lines.join('\n')}\nEXIT\nEOF`);
const flat = (text: string) => text.replace(/\s+/g, ' ');

describe('DBA_TRIGGERS', () => {
  it('lists the type, the event, the WHEN clause and the status of each trigger', async () => {
    const rows = flat(await sql("SELECT trigger_name, trigger_type, triggering_event, status, when_clause FROM dba_triggers WHERE owner = 'ZZT' ORDER BY 1;"));
    expect(rows).toMatch(/TR1 BEFORE EACH ROW INSERT OR UPDATE ENABLED new\.a > 0/);
    expect(rows).toMatch(/TR2 AFTER STATEMENT DELETE ENABLED/);
  });

  it('ALTER TRIGGER DISABLE shows in the status (witness)', async () => {
    await sql('ALTER TRIGGER zzt.tr1 DISABLE;');
    expect(flat(await sql("SELECT status FROM dba_triggers WHERE owner = 'ZZT' AND trigger_name = 'TR1';"))).toContain('DISABLED');
  });
});

describe('UPDATE OF columns', () => {
  it('DBA_TRIGGER_COLS lists them', async () => {
    expect(flat(await sql("SELECT trigger_name, table_name, column_name, column_list, column_usage FROM dba_trigger_cols WHERE trigger_owner = 'ZZT';"))).toMatch(/TR1 T B YES NONE/);
  });
});

describe('DBA_SOURCE of triggers', () => {
  it('starts at the trigger keyword and keeps the lines as typed', async () => {
    const text = await sql('SET PAGESIZE 0', 'SET LINESIZE 200', "SELECT text FROM dba_source WHERE owner = 'ZZT' AND name = 'TR1' AND type = 'TRIGGER' ORDER BY line;");
    expect(text).toContain('trigger zzt.tr1 before insert or update of b on zzt.t for each row when (new.a > 0)');
    expect(text).toContain("  insert into zzt.audit_t values (:new.a, 'tr1');");
    expect(text).toMatch(/^end;/m);
  });
});

describe('DROP TABLE', () => {
  it('drops the triggers of the table with it', async () => {
    await sql('DROP TABLE zzt.t;');
    expect(flat(await sql("SELECT COUNT(*) FROM dba_triggers WHERE owner = 'ZZT';"))).toMatch(/COUNT\(\*\) -+ 0\b/);
    expect(flat(await sql("SELECT COUNT(*) FROM dba_objects WHERE owner = 'ZZT' AND object_type = 'TRIGGER';"))).toMatch(/COUNT\(\*\) -+ 0\b/);
  });
});
