/**
 * Triggers against Oracle Database Free 23.26.4 (docker), one script on both sides: DISABLE in CREATE TRIGGER was ignored (the trigger fired), FOLLOWS ended in the body, DBA_TRIGGERS.DESCRIPTION was re-built in capitals
 * (Oracle: the header as typed, with FOR EACH ROW), lacked CROSSEDITION, BEFORE_STATEMENT, BEFORE_ROW, AFTER_ROW, AFTER_STATEMENT, INSTEAD_OF_ROW, FIRE_ONCE and APPLY_SERVER_ONLY, a body that does not parse was created
 * as VALID and only failed at the first DML, and ALTER TRIGGER COMPILE / RENAME TO were parse errors. Two code paths created triggers (a regex in OracleDatabase and the parser statement); both now end in
 * OracleExecutor.defineTrigger. Discrimination (git stash of the tracked sources): 6 of 7 cases fail before the fix; the witness passes either way.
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
  await sql('CREATE USER zzr IDENTIFIED BY "Pw_12345" QUOTA UNLIMITED ON users;',
    'CREATE TABLE zzr.t (id NUMBER PRIMARY KEY, n NUMBER, s VARCHAR2(10));', 'CREATE TABLE zzr.log (msg VARCHAR2(100));');
});

const sql = (...lines: string[]) => server.executeCommand(`sqlplus -s / as sysdba <<'EOF'\n${lines.join('\n')}\nEXIT\nEOF`);
const flat = (text: string) => text.replace(/\s+/g, ' ');
const one = async (columns: string, name: string) => flat(await sql(`SELECT ${columns} AS s FROM dba_triggers WHERE owner = 'ZZR' AND trigger_name = '${name}';`));

describe('CREATE TRIGGER', () => {
  it('witness: an enabled row trigger fires and is listed ENABLED', async () => {
    await sql('CREATE OR REPLACE TRIGGER zzr.t_bi BEFORE INSERT ON zzr.t FOR EACH ROW BEGIN :new.s := \'x\'; END;', '/');
    await sql('INSERT INTO zzr.t (id) VALUES (1);');
    expect(flat(await sql('SELECT s AS x FROM zzr.t WHERE id = 1;'))).toMatch(/X -+ x/);
    expect(await one('status', 'T_BI')).toMatch(/S -+ ENABLED/);
  });
  it('honours DISABLE in the header', async () => {
    await sql('CREATE OR REPLACE TRIGGER zzr.t_dis BEFORE INSERT ON zzr.t FOR EACH ROW DISABLE BEGIN :new.s := \'x\'; END;', '/');
    expect(await one('status', 'T_DIS')).toMatch(/S -+ DISABLED/);
    await sql('INSERT INTO zzr.t (id) VALUES (2);');
    expect(flat(await sql('SELECT NVL(s, \'null\') AS x FROM zzr.t WHERE id = 2;'))).toMatch(/X -+ null/);
  });
  it('keeps the header as typed in DESCRIPTION and sets the type flags', async () => {
    await sql('CREATE OR REPLACE TRIGGER zzr.t_ad AFTER DELETE ON zzr.t BEGIN NULL; END;', '/');
    await sql('CREATE OR REPLACE TRIGGER zzr.t_bi BEFORE INSERT ON zzr.t FOR EACH ROW BEGIN NULL; END;', '/');
    expect(await one('description', 'T_AD')).toContain('zzr.t_ad AFTER DELETE ON zzr.t');
    expect(await one('description', 'T_BI')).toContain('zzr.t_bi BEFORE INSERT ON zzr.t FOR EACH ROW');
    expect(await one("before_statement || after_statement || before_row || after_row || instead_of_row || fire_once || crossedition", 'T_BI')).toMatch(/S -+ NONOYESNONOYESNO/);
    expect(await one("after_statement || before_row", 'T_AD')).toMatch(/S -+ YESNO/);
  });
  it('refuses FOLLOWS a trigger of another type (ORA-25022) and orders a same-type FOLLOWS', async () => {
    await sql('CREATE OR REPLACE TRIGGER zzr.t_a AFTER INSERT ON zzr.t FOR EACH ROW BEGIN INSERT INTO zzr.log VALUES (\'a\'); END;', '/');
    expect(await sql('CREATE OR REPLACE TRIGGER zzr.t_b BEFORE INSERT ON zzr.t FOR EACH ROW FOLLOWS zzr.t_a BEGIN NULL; END;', '/')).toContain('ORA-25022');
    expect(await sql('CREATE OR REPLACE TRIGGER zzr.t_c AFTER INSERT ON zzr.t FOR EACH ROW FOLLOWS zzr.t_d BEGIN NULL; END;', '/')).toContain('Warning: Trigger created with compilation errors.');
  });
  it('follows the leader even when the follower was created first', async () => {
    await sql('CREATE OR REPLACE TRIGGER zzr.t_x AFTER INSERT ON zzr.t FOR EACH ROW BEGIN INSERT INTO zzr.log VALUES (\'x\'); END;', '/');
    await sql('CREATE OR REPLACE TRIGGER zzr.t_y AFTER INSERT ON zzr.t FOR EACH ROW BEGIN INSERT INTO zzr.log VALUES (\'y\'); END;', '/');
    await sql('CREATE OR REPLACE TRIGGER zzr.t_x AFTER INSERT ON zzr.t FOR EACH ROW FOLLOWS zzr.t_y BEGIN INSERT INTO zzr.log VALUES (\'x\'); END;', '/');
    await sql('INSERT INTO zzr.t (id) VALUES (3);');
    expect(flat(await sql('SELECT msg FROM zzr.log;'))).toMatch(/MSG -+ y x/);
  });
});

describe('invalid triggers and ALTER TRIGGER', () => {
  it('creates a trigger whose body does not parse as INVALID with a warning and ORA-04098 on DML', async () => {
    const created = await sql('CREATE OR REPLACE TRIGGER zzr.t_bad BEFORE INSERT ON zzr.t FOR EACH ROW BEGIN IF THEN END IF; END;', '/');
    expect(created).toContain('Warning: Trigger created with compilation errors.');
    expect(flat(await sql("SELECT status AS s FROM dba_objects WHERE owner = 'ZZR' AND object_name = 'T_BAD';"))).toMatch(/S -+ INVALID/);
    expect(await sql('INSERT INTO zzr.t (id) VALUES (4);')).toContain("ORA-04098: trigger 'ZZR.T_BAD' is invalid and failed re-validation");
    expect(await sql("SELECT COUNT(*) AS x FROM dba_errors WHERE owner = 'ZZR' AND name = 'T_BAD';")).not.toMatch(/X -+ 0/);
  });
  it('compiles and renames a trigger', async () => {
    await sql('CREATE OR REPLACE TRIGGER zzr.t_ok BEFORE INSERT ON zzr.t FOR EACH ROW BEGIN NULL; END;', '/');
    expect(await sql('ALTER TRIGGER zzr.t_ok COMPILE;')).toContain('Trigger altered.');
    expect(await sql('ALTER TRIGGER zzr.t_ok RENAME TO t_ok2;')).toContain('Trigger altered.');
    expect(flat(await sql("SELECT trigger_name AS s FROM dba_triggers WHERE owner = 'ZZR';"))).toContain('T_OK2');
  });
});
