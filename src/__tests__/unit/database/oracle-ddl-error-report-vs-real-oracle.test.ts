/**
 * Error report of DDL statements against Oracle Database Free 23.26.4 (docker): a blank line separates a success message (or a previous error) from the echoed failing statement,
 * and the caret sits on ALTER SEQUENCE ... START, the added column of ALTER TABLE ADD, the object name of a duplicate CREATE (qualified or not), DROP INDEX / DROP TABLE / DROP SYNONYM names,
 * and column 1 of DROP VIEW (ORA-02283, ORA-01430, ORA-00955, ORA-01418, ORA-00942, ORA-01432/01434).
 * Discrimination (git stash -- src/database): 6 of 8 cases fail before; the witnesses pass either way: the ORA-04004 caret at column 1, and the DROP VIEW caret already at column 1 (structural).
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
const run = (...lines: string[]) => sql(...lines).then(out => out.split('\n'));
const caretLine = (out: string[], echoed: string) => out[out.indexOf(echoed) + 1];

describe('DDL error report', () => {
  it('blank line between a success message and the echoed statement', async () => {
    const out = await run('CREATE SEQUENCE z_q1;', 'ALTER SEQUENCE z_q1 START WITH 7;');
    expect(out[out.indexOf('ALTER SEQUENCE z_q1 START WITH 7') - 1]).toBe('');
  });
  it('blank line between two errors', async () => {
    const out = await run('DROP TABLE z_nop1;', 'DROP INDEX z_noi1;');
    expect(out[out.indexOf('DROP INDEX z_noi1') - 1]).toBe('');
  });
  it('caret on START', async () => {
    const out = await run('CREATE SEQUENCE z_q1;', 'ALTER SEQUENCE z_q1 START WITH 7;');
    expect(caretLine(out, 'ALTER SEQUENCE z_q1 START WITH 7')).toBe(`${' '.repeat(20)}*`);
  });
  it('caret on the added column', async () => {
    const out = await run('CREATE TABLE z_t1 (a NUMBER);', 'ALTER TABLE z_t1 ADD (a NUMBER);');
    expect(caretLine(out, 'ALTER TABLE z_t1 ADD (a NUMBER)')).toBe(`${' '.repeat(22)}*`);
  });
  it('caret on the name of a duplicate CREATE, qualified or not', async () => {
    const out = await run('CREATE TABLE z_t1 (a NUMBER);', 'CREATE TABLE z_t1 (a NUMBER);', 'CREATE TABLE sys.z_t1 (a NUMBER);');
    expect(caretLine(out, 'CREATE TABLE z_t1 (a NUMBER)')).toBe(`${' '.repeat(13)}*`);
    expect(caretLine(out, 'CREATE TABLE sys.z_t1 (a NUMBER)')).toBe(`${' '.repeat(17)}*`);
  });
  it('caret on the dropped name', async () => {
    const out = await run('DROP INDEX z_noi1;', 'DROP TABLE z_nop1;', 'DROP SYNONYM z_nos1;');
    expect(caretLine(out, 'DROP INDEX z_noi1')).toBe(`${' '.repeat(11)}*`);
    expect(caretLine(out, 'DROP TABLE z_nop1')).toBe(`${' '.repeat(11)}*`);
    expect(caretLine(out, 'DROP SYNONYM z_nos1')).toBe(`${' '.repeat(13)}*`);
  });
  it('caret at column 1 for DROP VIEW', async () => {
    const out = await run('DROP VIEW z_nov1;');
    expect(caretLine(out, 'DROP VIEW z_nov1')).toBe('*');
  });
  it('WITNESS: ORA-04004 keeps the caret at column 1', async () => {
    const out = await run('CREATE SEQUENCE z_q2;', 'ALTER SEQUENCE z_q2 MAXVALUE 0;');
    expect(caretLine(out, 'ALTER SEQUENCE z_q2 MAXVALUE 0')).toBe('*');
  });
});
