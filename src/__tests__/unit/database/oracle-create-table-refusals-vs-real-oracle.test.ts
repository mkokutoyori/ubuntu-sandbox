/**
 * CREATE TABLE and identity columns against Oracle Database Free 23.26.4 (docker), b107 battery: UPDATE of a GENERATED ALWAYS identity column is ORA-32796 (the simulator updated it); CREATE TABLE refuses VARCHAR2 without a length
 * (ORA-00906), a default that is not a number for a NUMBER column (ORA-01722 followed by ORA-03302), a doubled NOT NULL (ORA-02258) and two primary keys (ORA-02260), each with its caret; the carets of ORA-00957, ORA-01727,
 * ORA-01723 (after the digits), ORA-32795 / ORA-54013 (first insert column) and ORA-32796 / ORA-54017 (first SET column) are placed.
 * Discrimination (git stash -- src/database): 7 of 8 cases fail before; the witness (a table with one primary key, one NOT NULL and a numeric default) passes either way.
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
const IDENT = ['CREATE TABLE z_i1 (id NUMBER GENERATED ALWAYS AS IDENTITY, n VARCHAR2(5), v NUMBER GENERATED ALWAYS AS (id * 2) VIRTUAL);'];

describe('CREATE TABLE refusals and identity columns', () => {
  it('WITNESS: a plain table with one primary key, one NOT NULL and a numeric default', async () => {
    expect(await sql('CREATE TABLE z_ok (a NUMBER PRIMARY KEY, b NUMBER DEFAULT 5 NOT NULL, c VARCHAR2(3));')).toContain('Table created.');
  });
  it('UPDATE of a GENERATED ALWAYS identity column is ORA-32796, caret on the column', async () => {
    const out = await sql(...IDENT, 'UPDATE z_i1 SET id = 5;');
    expect(out).toContain('ORA-32796: cannot update a generated always identity column');
    expect(caretLine(out, 'UPDATE z_i1 SET id = 5')).toBe(`${' '.repeat(16)}*`);
  });
  it('carets of ORA-32795, ORA-54013 and ORA-54017', async () => {
    const out = await sql(...IDENT, 'INSERT INTO z_i1 (id, n) VALUES (9, \'c\');', 'INSERT INTO z_i1 (v) VALUES (1);', 'UPDATE z_i1 SET v = 5;');
    expect(caretLine(out, "INSERT INTO z_i1 (id, n) VALUES (9, 'c')")).toBe(`${' '.repeat(18)}*`);
    expect(caretLine(out, 'INSERT INTO z_i1 (v) VALUES (1)')).toBe(`${' '.repeat(18)}*`);
    expect(caretLine(out, 'UPDATE z_i1 SET v = 5')).toBe(`${' '.repeat(16)}*`);
  });
  it('VARCHAR2 without a length is ORA-00906, caret after the type', async () => {
    const out = await sql('CREATE TABLE z_t (a VARCHAR2);');
    expect(out).toContain('ORA-00906: missing left parenthesis');
    expect(caretLine(out, 'CREATE TABLE z_t (a VARCHAR2)')).toBe(`${' '.repeat(28)}*`);
  });
  it('a text default for a NUMBER column is ORA-01722 then ORA-03302', async () => {
    const out = await sql("CREATE TABLE z_t (a NUMBER DEFAULT 'x');");
    expect(out).toContain("ORA-01722: unable to convert string value containing 'x' to a number:\nORA-03302: (ORA-01722 details) invalid string value: x");
    expect(caretLine(out, "CREATE TABLE z_t (a NUMBER DEFAULT 'x')")).toBe(`${' '.repeat(35)}*`);
  });
  it('a doubled NOT NULL is ORA-02258, caret on the second one', async () => {
    const out = await sql('CREATE TABLE z_t (a NUMBER NOT NULL NOT NULL);');
    expect(out).toContain('ORA-02258: duplicate or conflicting NULL and/or NOT NULL specifications');
    expect(caretLine(out, 'CREATE TABLE z_t (a NUMBER NOT NULL NOT NULL)')).toBe(`${' '.repeat(36)}*`);
  });
  it('two primary keys are ORA-02260, caret on the second', async () => {
    const out = await sql('CREATE TABLE z_t (a NUMBER PRIMARY KEY, b NUMBER PRIMARY KEY);');
    expect(out).toContain('ORA-02260: table can have only one primary key');
    expect(caretLine(out, 'CREATE TABLE z_t (a NUMBER PRIMARY KEY, b NUMBER PRIMARY KEY)')).toBe(`${' '.repeat(49)}*`);
  });
  it('carets of ORA-00957, ORA-01727 and ORA-01723', async () => {
    const out = await sql('CREATE TABLE z_a (a NUMBER, a NUMBER);', 'CREATE TABLE z_b (a NUMBER(0));', 'CREATE TABLE z_c (a VARCHAR2(0));');
    expect(caretLine(out, 'CREATE TABLE z_a (a NUMBER, a NUMBER)')).toBe(`${' '.repeat(28)}*`);
    expect(caretLine(out, 'CREATE TABLE z_b (a NUMBER(0))')).toBe(`${' '.repeat(28)}*`);
    expect(caretLine(out, 'CREATE TABLE z_c (a VARCHAR2(0))')).toBe(`${' '.repeat(30)}*`);
  });
});
