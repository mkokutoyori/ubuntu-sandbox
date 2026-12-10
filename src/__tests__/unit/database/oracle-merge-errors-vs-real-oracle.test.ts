/**
 * MERGE against Oracle Database Free 23.26.4 (docker), b103/b104 batteries: updating a column of the ON clause is ORA-38104 (`"T"."ID"`, caret on the column of the ON clause) and changes nothing; an unknown SET column is ORA-00904
 * with its qualifier, caret on it; ORA-30926 reads "The operation attempted to update the same row (rowid: '...') twice." (23ai text; the old probe pinned the 19c one), points at the target and leaves the table as it was (the
 * simulator kept the rows updated before the error); a missing USING table puts the caret on its name.
 * Discrimination (git stash -- src/database): 5 of 6 cases fail before; the witness (a legal MERGE) passes either way. The rowid value itself is not reproduced (object id counter), only its shape.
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
const SETUP = ['CREATE TABLE z_m1 (id NUMBER PRIMARY KEY, v VARCHAR2(10));', 'CREATE TABLE z_m2 (id NUMBER, v VARCHAR2(10));', "INSERT INTO z_m1 VALUES (1, 'a');", "INSERT INTO z_m1 VALUES (3, 'zz');", "INSERT INTO z_m2 VALUES (1, 'B');", 'COMMIT;'];

describe('MERGE errors and atomicity', () => {
  it('WITNESS: a legal MERGE', async () => {
    expect(await sql(...SETUP, 'MERGE INTO z_m1 t USING z_m2 s ON (t.id = s.id) WHEN MATCHED THEN UPDATE SET t.v = s.v;')).toContain('1 row merged.');
  });
  it('updating an ON-clause column is ORA-38104 and changes nothing', async () => {
    const out = await sql(...SETUP, 'MERGE INTO z_m1 t USING z_m2 s ON (t.id = s.id) WHEN MATCHED THEN UPDATE SET t.id = 9;', 'SELECT id FROM z_m1 ORDER BY 1;');
    expect(out).toContain('ORA-38104: Columns referenced in the ON Clause cannot be updated: "T"."ID"');
    expect(caretLine(out, 'MERGE INTO z_m1 t USING z_m2 s ON (t.id = s.id) WHEN MATCHED THEN UPDATE SET t.id = 9')).toBe(`${' '.repeat(35)}*`);
    expect(out).not.toMatch(/^\s+9$/m);
  });
  it('an unknown SET column is ORA-00904 with its qualifier', async () => {
    const out = await sql(...SETUP, 'MERGE INTO z_m1 t USING z_m2 s ON (t.id = s.id) WHEN MATCHED THEN UPDATE SET t.nocol = 1;');
    expect(out).toContain('ORA-00904: "T"."NOCOL": invalid identifier');
    expect(caretLine(out, 'MERGE INTO z_m1 t USING z_m2 s ON (t.id = s.id) WHEN MATCHED THEN UPDATE SET t.nocol = 1')).toBe(`${' '.repeat(77)}*`);
  });
  it('ORA-30926 names the row, points at the target', async () => {
    const out = await sql(...SETUP, "MERGE INTO z_m1 t USING (SELECT 3 id, 'x' v FROM dual UNION ALL SELECT 3, 'y' FROM dual) s ON (t.id = s.id) WHEN MATCHED THEN UPDATE SET t.v = s.v;");
    expect(out).toMatch(/ORA-30926: The operation attempted to update the same row \(rowid:\s+'[A-Za-z0-9+\/]{18}'\) twice\./);
    expect(caretLine(out, "MERGE INTO z_m1 t USING (SELECT 3 id, 'x' v FROM dual UNION ALL SELECT 3, 'y' FROM dual) s ON (t.id = s.id) WHEN MATCHED THEN UPDATE SET t.v = s.v")).toBe(`${' '.repeat(11)}*`);
  });
  it('a failed MERGE leaves the rows as they were', async () => {
    const out = await sql(...SETUP, "MERGE INTO z_m1 t USING (SELECT 1 id, 'q' v FROM dual UNION ALL SELECT 3, 'x' FROM dual UNION ALL SELECT 3, 'y' FROM dual) s ON (t.id = s.id) WHEN MATCHED THEN UPDATE SET t.v = s.v;", 'SELECT id, v FROM z_m1 ORDER BY 1;');
    expect(out).toMatch(/1 a\s+3 zz/s);
  });
  it('a missing USING table puts the caret on its name', async () => {
    const out = await sql(...SETUP, 'MERGE INTO z_m1 t USING z_nope s ON (t.id = s.id) WHEN MATCHED THEN UPDATE SET t.v = s.v;');
    expect(caretLine(out, 'MERGE INTO z_m1 t USING z_nope s ON (t.id = s.id) WHEN MATCHED THEN UPDATE SET t.v = s.v')).toBe(`${' '.repeat(24)}*`);
  });
});
