/**
 * Trigger dictionary and failures against Oracle Database Free 23.26.4 (docker), b157/b158 batteries: BEFORE_STATEMENT, BEFORE_ROW, AFTER_ROW, AFTER_STATEMENT and INSTEAD_OF_ROW of USER_TRIGGERS are NO for
 * every trigger (the simulator derived them from the timing); a DML statement blocked by an invalid trigger (ORA-04098) puts the caret under the table name.
 * Discrimination (git stash -- src/database): 2 of 3 cases fail before; the witness (the trigger fires) passes either way.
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
const flat = (text: string) => text.replace(/\s+/g, ' ');

const CAPTION = 'ERROR at line 1:';

describe('triggers', () => {
  it('WITNESS: a BEFORE EACH ROW trigger fires', async () => {
    const out = await sql('CREATE TABLE hr.z_t (id NUMBER, v VARCHAR2(10));', 'CREATE OR REPLACE TRIGGER z_trg BEFORE INSERT ON hr.z_t FOR EACH ROW BEGIN :new.v := UPPER(:new.v); END;', '/', "INSERT INTO hr.z_t VALUES (1, 'abc');", 'SELECT v FROM hr.z_t;');
    expect(flat(out)).toContain('V ---------- ABC');
  });
  it('the four timing flags and INSTEAD_OF_ROW are NO', async () => {
    const out = await sql('SET LINESIZE 200', 'CREATE TABLE hr.z_t (id NUMBER);', 'CREATE VIEW hr.z_v AS SELECT id FROM hr.z_t;', 'CREATE OR REPLACE TRIGGER z_io INSTEAD OF INSERT ON hr.z_v FOR EACH ROW BEGIN NULL; END;', '/', 'CREATE OR REPLACE TRIGGER z_bs BEFORE INSERT ON hr.z_t BEGIN NULL; END;', '/', "SELECT trigger_name, before_statement, before_row, after_row, after_statement, instead_of_row, trigger_type FROM user_triggers WHERE trigger_name LIKE 'Z\\_%' ESCAPE '\\' ORDER BY 1;");
    expect(flat(out)).toMatch(/Z_BS\s+NO\s+NO\s+NO\s+NO\s+NO\s+BEFORE STATEMENT/);
    expect(flat(out)).toMatch(/Z_IO\s+NO\s+NO\s+NO\s+NO\s+NO\s+INSTEAD OF/);
  });
  it('an invalid trigger blocks the DML with the caret under the table', async () => {
    const statement = "insert into hr.z_t values (1,'abc')";
    const out = await sql('CREATE TABLE hr.z_t (id NUMBER, v VARCHAR2(10));', 'CREATE OR REPLACE TRIGGER z_bad BEFORE INSERT ON hr.z_t FOR EACH ROW DECLARE x NUMBER; BEGIN x := ; END;', '/', `${statement};`);
    expect(out).toContain(`${statement}\n${' '.repeat(15)}*\n${CAPTION}\nORA-04098: trigger 'SYS.Z_BAD' is invalid and failed re-validation`);
  });
});
