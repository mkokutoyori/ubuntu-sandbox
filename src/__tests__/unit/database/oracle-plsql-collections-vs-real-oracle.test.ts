/**
 * PL/SQL against Oracle Database Free 23.26.4 (docker), one script on both sides: BULK COLLECT of several columns or into a collection of %ROWTYPE made records (every `v(i).col` was null), associative arrays
 * indexed BY VARCHAR2 (the key became NaN), VARRAY EXTEND past its limit (ORA-06532), a character-to-number conversion in PL/SQL (VALUE_ERROR ORA-06502, not INVALID_NUMBER), TO_NUMBER with a format inside a
 * block, EXECUTE IMMEDIATE of bad SQL (ORA-00900 without the parser detail), the DBMS_OUTPUT lines printed before a failing block, and the line number of the ORA-06512 frame.
 * Discrimination (git stash -- src/database): 7 of 8 cases fail before the fix; the witness passes either way.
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
const block = (...lines: string[]) => sql('SET SERVEROUTPUT ON', ...lines, '/');

describe('collections', () => {
  beforeEach(async () => { await sql('CREATE TABLE zc (id NUMBER, nm VARCHAR2(10));', "INSERT INTO zc SELECT LEVEL, 'n' || LEVEL FROM dual CONNECT BY LEVEL <= 5;", 'COMMIT;'); });
  it('witness: a plain loop over a table sums', async () => {
    expect(flat(await block('DECLARE n NUMBER := 0; BEGIN FOR r IN (SELECT id FROM zc) LOOP n := n + r.id; END LOOP; DBMS_OUTPUT.PUT_LINE(\'s=\' || n); END;'))).toContain('s=15');
  });
  it('BULK COLLECT INTO a table of %ROWTYPE keeps every column', async () => {
    const out = flat(await block('DECLARE TYPE t IS TABLE OF zc%ROWTYPE; v t; n NUMBER := 0; BEGIN SELECT * BULK COLLECT INTO v FROM zc ORDER BY id; FOR i IN 1 .. v.COUNT LOOP n := n + v(i).id; END LOOP; DBMS_OUTPUT.PUT_LINE(\'sum=\' || n || \' \' || v(2).nm); END;'));
    expect(out).toContain('sum=15 n2');
  });
  it('indexes an associative array BY VARCHAR2', async () => {
    const out = flat(await block("DECLARE TYPE aa IS TABLE OF NUMBER INDEX BY VARCHAR2(10); m aa; k VARCHAR2(10); BEGIN m('one') := 1; m('two') := 2; k := m.FIRST; WHILE k IS NOT NULL LOOP DBMS_OUTPUT.PUT_LINE(k || '=' || m(k)); k := m.NEXT(k); END LOOP; END;"));
    expect(out).toContain('one=1 two=2');
  });
  it('refuses EXTEND past the VARRAY limit and prints the earlier output first', async () => {
    const out = flat(await block("DECLARE TYPE va IS VARRAY(3) OF NUMBER; v va := va(1,2,3); BEGIN DBMS_OUTPUT.PUT_LINE('before'); v.EXTEND; END;"));
    expect(out.indexOf('before')).toBeGreaterThanOrEqual(0);
    expect(out.indexOf('before')).toBeLessThan(out.indexOf('ORA-06532'));
    expect(out).toContain('ORA-06532: subscript outside of limit');
    expect(out).toContain('ORA-06512: at line 1');
  });
  it('reports the line of the failing statement in the ORA-06512 frame', async () => {
    expect(await block('DECLARE', '  n NUMBER;', 'BEGIN', '  n := 1;', "  n := TO_NUMBER('x');", 'END;')).toContain('ORA-06512: at line 5');
  });
});

describe('conversions and dynamic SQL', () => {
  it('raises VALUE_ERROR for a character-to-number conversion in PL/SQL', async () => {
    const out = flat(await block("DECLARE n NUMBER; BEGIN n := TO_NUMBER('abc'); EXCEPTION WHEN VALUE_ERROR THEN DBMS_OUTPUT.PUT_LINE('ve ' || SQLERRM); END;"));
    expect(out).toContain('ve ORA-06502: PL/SQL: value or conversion error: character to number conversion error');
  });
  it('accepts a number format in TO_NUMBER inside a block', async () => {
    expect(flat(await block("DECLARE n NUMBER; BEGIN n := TO_NUMBER('1,234.5', '9,999.9'); DBMS_OUTPUT.PUT_LINE(n); END;"))).toContain('1234.5');
  });
  it('answers ORA-00900 for EXECUTE IMMEDIATE of bad SQL', async () => {
    const out = flat(await block("BEGIN EXECUTE IMMEDIATE 'bad sql'; EXCEPTION WHEN OTHERS THEN DBMS_OUTPUT.PUT_LINE(SQLERRM); END;"));
    expect(out).toContain('ORA-00900: invalid SQL statement');
    expect(out).not.toContain('Unexpected token');
  });
});
