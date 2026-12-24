/**
 * Syntax and name errors against Oracle Database Free 23.26.4 (docker), b111 battery of 40 statements: a column or star qualified by a name that is not in the FROM clause is ORA-00904 (`"X"."DUMMY"`, caret on the qualifier;
 * for `a.*` `"A"`, caret on the star) where the simulator ignored the qualifier; JOIN without ON or USING is ORA-00905 on 19c (caret at the end; Free 23ai says ORA-02000); INSERT without VALUES is ORA-00926, an unclosed column list ORA-00917,
 * UPDATE without SET ORA-00971, a bare CREATE ORA-00921, a bare GRANT ORA-00990.
 * Discrimination (git stash -- src/database): 7 of 8 cases fail before; the witness (a correctly qualified query) passes either way.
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

describe('syntax and name errors', () => {
  it('WITNESS: a qualified column and a star qualified by an alias', async () => {
    const out = await sql('SELECT a.dummy, b.* FROM dual a, dual b;');
    expect(out).not.toContain('ORA-');
  });
  it('an unknown qualifier of a column is ORA-00904 with both names', async () => {
    const out = await sql('SELECT x.dummy FROM dual;');
    expect(out).toContain('ORA-00904: "X"."DUMMY": invalid identifier');
    expect(caretLine(out, 'SELECT x.dummy FROM dual')).toBe(`${' '.repeat(7)}*`);
  });
  it('an unknown qualifier of a star: caret on the star', async () => {
    const out = await sql('SELECT a.* FROM dual;');
    expect(out).toContain('ORA-00904: "A": invalid identifier');
    expect(caretLine(out, 'SELECT a.* FROM dual')).toBe(`${' '.repeat(9)}*`);
  });
  it('JOIN without ON or USING is ORA-00905 on 19c (ORA-02000 on Free 23ai), caret at the end', async () => {
    const out = await sql('SELECT * FROM dual a JOIN dual b;');
    expect(out).toContain('ORA-00905: missing keyword');
    expect(caretLine(out, 'SELECT * FROM dual a JOIN dual b')).toBe(`${' '.repeat(31)}*`);
  });
  it('INSERT without VALUES is ORA-00926', async () => {
    expect(await sql('INSERT INTO dual;')).toContain('ORA-00926: Missing VALUES or SET keyword');
  });
  it('an unclosed column list is ORA-00917', async () => {
    expect(await sql("INSERT INTO dual (dummy VALUES ('x');")).toContain('ORA-00917: missing comma');
  });
  it('UPDATE without SET is ORA-00971', async () => {
    expect(await sql('UPDATE dual;')).toContain('ORA-00971: missing SET keyword');
  });
  it('a bare CREATE is ORA-00921 and a bare GRANT ORA-00990', async () => {
    expect(await sql('CREATE;')).toContain('ORA-00921: unexpected end of SQL command');
    expect(await sql('GRANT;')).toContain('ORA-00990: missing or invalid privilege');
  });
});
