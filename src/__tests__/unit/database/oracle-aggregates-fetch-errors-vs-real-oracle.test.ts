/**
 * Aggregates, FETCH and ORDER BY errors against Oracle Database Free 23.26.4 (docker), b114/b115 batteries: an aggregate of an aggregate over a GROUP BY is one row (SUM(SUM(V)) = 100; the simulator returned one row per
 * group), without GROUP BY it is ORA-00978, mixed with a plain column ORA-00937; an aggregate in WHERE is ORA-00934 (SELECT, UPDATE, caret on the function) where the simulator ran the statement; ORA-00979 names the column
 * ("V": must appear in the GROUP BY clause or be used in an aggregate function); FETCH FIRST n PERCENT ROWS ONLY keeps ceil(n% of the rows) (it kept them all) - SELECT and the other FETCH site now share one helper;
 * carets of ORA-01785 (on the number), ORA-01791 (on the item) and ORA-01427 (on the subquery).
 * Discrimination (git stash -- src/database): 7 of 8 cases fail before; the witness (a plain GROUP BY) passes either way.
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
const SETUP = ['CREATE TABLE z_g (id NUMBER, g VARCHAR2(5), v NUMBER);', "INSERT INTO z_g VALUES (1, 'a', 10);", "INSERT INTO z_g VALUES (2, 'a', 20);", "INSERT INTO z_g VALUES (3, 'b', 30);", "INSERT INTO z_g VALUES (4, NULL, 40);", 'COMMIT;'];
const run = (...lines: string[]) => sql('DROP TABLE z_g PURGE;', ...lines);
const flatten = (text: string) => text.replace(/\s+/g, ' ');

describe('aggregates, FETCH and ORDER BY errors', () => {
  it('WITNESS: a plain GROUP BY', async () => {
    expect(flatten(await run(...SETUP, 'SELECT g, SUM(v) FROM z_g GROUP BY g ORDER BY g;'))).toContain('a 30 b 30 40');
  });
  it('an aggregate of an aggregate is one row', async () => {
    expect(flatten(await run(...SETUP, 'SELECT SUM(SUM(v)) FROM z_g GROUP BY g;'))).toContain('SUM(SUM(V)) ----------- 100');
    expect(flatten(await run(...SETUP, 'SELECT MAX(COUNT(*)) FROM z_g GROUP BY g;'))).toContain('MAX(COUNT(*)) ------------- 2');
  });
  it('nested aggregate without GROUP BY is ORA-00978, mixed with a column ORA-00937', async () => {
    const without = await run(...SETUP, 'SELECT SUM(SUM(v)) FROM z_g;');
    expect(without).toContain('ORA-00978: nested group function without GROUP BY');
    expect(caretLine(without, 'SELECT SUM(SUM(v)) FROM z_g')).toBe(`${' '.repeat(11)}*`);
    expect(await run(...SETUP, 'SELECT g, SUM(SUM(v)) FROM z_g GROUP BY g;')).toContain('ORA-00937: not a single-group group function');
  });
  it('an aggregate in WHERE is ORA-00934, caret on the function', async () => {
    const out = await run(...SETUP, 'SELECT g FROM z_g WHERE SUM(v) > 1 GROUP BY g;', 'UPDATE z_g SET v = 1 WHERE SUM(v) > 1;');
    expect(out.match(/ORA-00934: group function is not allowed here/g)).toHaveLength(2);
    expect(caretLine(out, 'SELECT g FROM z_g WHERE SUM(v) > 1 GROUP BY g')).toBe(`${' '.repeat(24)}*`);
    expect(caretLine(out, 'UPDATE z_g SET v = 1 WHERE SUM(v) > 1')).toBe(`${' '.repeat(27)}*`);
  });
  it('ORA-00979 names the column', async () => {
    expect(flatten(await run(...SETUP, 'SELECT g, v FROM z_g GROUP BY g;'))).toContain('ORA-00979: "V": must appear in the GROUP BY clause or be used in an aggregate function');
  });
  it('FETCH FIRST n PERCENT', async () => {
    expect(flatten(await run(...SETUP, 'SELECT id FROM z_g ORDER BY id FETCH FIRST 50 PERCENT ROWS ONLY;'))).toMatch(/ID -+ 1 2 ?$/);
    expect(flatten(await run(...SETUP, 'SELECT id FROM z_g ORDER BY id FETCH FIRST 1 PERCENT ROWS ONLY;'))).toMatch(/ID -+ 1 ?$/);
  });
  it('carets of ORA-01785 and ORA-01791', async () => {
    expect(caretLine(await run(...SETUP, 'SELECT * FROM z_g ORDER BY 4;'), 'SELECT * FROM z_g ORDER BY 4')).toBe(`${' '.repeat(27)}*`);
    expect(caretLine(await run(...SETUP, 'SELECT DISTINCT g FROM z_g ORDER BY v;'), 'SELECT DISTINCT g FROM z_g ORDER BY v')).toBe(`${' '.repeat(36)}*`);
  });
  it('caret of ORA-01427 on the subquery', async () => {
    const out = await run(...SETUP, 'SELECT id FROM z_g WHERE v > (SELECT v FROM z_g);');
    expect(out).toContain('ORA-01427');
    expect(caretLine(out, 'SELECT id FROM z_g WHERE v > (SELECT v FROM z_g)')).toBe(`${' '.repeat(30)}*`);
  });
});
