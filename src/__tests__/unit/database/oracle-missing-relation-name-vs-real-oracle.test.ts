/**
 * ORA-00942 against Oracle Database Free 23.26.4 (docker), b105/b106 batteries: the text names the object, table or view "SYS"."Z_NONEXIST" does not exist (the owner is the schema the name resolved in), for SELECT,
 * DML, ALTER/DROP TABLE, CREATE INDEX, TRUNCATE, LOCK TABLE (it answered a bare message without the statement echoed), COMMENT and ANALYZE; the owner of a foreign key parent that does not exist is PUBLIC;
 * the caret of ALTER TABLE is at column 1 and the one of a foreign key on the referenced name.
 * Discrimination (git stash -- src/database): 6 of 7 cases fail before; the witness (a plain successful SELECT) passes either way.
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
const caretLine = (out: string, echoed: string) => { const lines = out.split('\n'); return lines[lines.indexOf(echoed) + 1]; };
const NAMED = 'ORA-00942: table or view "SYS"."Z_NONEXIST" does not exist';

describe('ORA-00942 names the object', () => {
  it('WITNESS: a plain SELECT works', async () => {
    expect(await sql('SELECT 1 FROM dual;')).not.toContain('ORA-');
  });
  it('SELECT and DML', async () => {
    for (const statement of ['SELECT x FROM z_nonexist;', 'INSERT INTO z_nonexist VALUES (1);', 'UPDATE z_nonexist SET a = 1;', 'DELETE FROM z_nonexist;']) expect(await sql(statement)).toContain(NAMED);
  });
  it('DDL', async () => {
    for (const statement of ['ALTER TABLE z_nonexist ADD (a NUMBER);', 'DROP TABLE z_nonexist;', 'CREATE INDEX z_i ON z_nonexist (a);', 'TRUNCATE TABLE z_nonexist;', 'COMMENT ON TABLE z_nonexist IS \'x\';']) expect(await sql(statement)).toContain(NAMED);
  });
  it('LOCK TABLE echoes the statement with the caret on the name', async () => {
    const out = await sql('LOCK TABLE z_nonexist IN SHARE MODE;');
    expect(out).toContain(NAMED);
    expect(caretLine(out, 'LOCK TABLE z_nonexist IN SHARE MODE')).toBe(`${' '.repeat(11)}*`);
  });
  it('ALTER TABLE caret at column 1', async () => {
    expect(caretLine(await sql('ALTER TABLE z_nonexist ADD (a NUMBER);'), 'ALTER TABLE z_nonexist ADD (a NUMBER)')).toBe('*');
  });
  it('a foreign key to a missing parent is owned by PUBLIC, caret on the referenced name', async () => {
    const out = await sql('CREATE TABLE z_t (a NUMBER REFERENCES z_nonexist (a));');
    expect(out).toContain('ORA-00942: table or view "PUBLIC"."Z_NONEXIST" does not exist');
    expect(caretLine(out, 'CREATE TABLE z_t (a NUMBER REFERENCES z_nonexist (a))')).toBe(`${' '.repeat(38)}*`);
  });
  it('a missing schema-qualified table keeps its owner', async () => {
    expect(await sql('SELECT * FROM scott.z_nonexist;')).toContain('ORA-00942: table or view "SCOTT"."Z_NONEXIST" does not exist');
  });
});
