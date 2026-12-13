/**
 * SQL BOOLEAN in a select list and in a column, against Oracle Database Free 23.26.4 (23ai, docker); the select-list predicates were re-measured on 19c 19.9 (ORA-00923, no boolean there), one script on both sides: a predicate in the select list (1=1, 1>2, NULL IS NULL, LIKE,
 * BETWEEN, IN, NOT, AND, OR, EXISTS) answers TRUE or FALSE in a column 11 characters wide whose heading is cut to that width (and an unknown NULL = NULL prints empty); the simulator printed 1, 0,
 * an empty value or a lower-case true/false depending on the operator, and a BOOLEAN column kept the text typed (true, 0).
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

beforeEach(() => {
  __setSuperuserIsOsdba(true);
  EquipmentRegistry.getInstance().clear(); resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); resetAllOracleInstances(); Logger.reset();
  server = new LinuxServer('linux-server', 'ORA');
});

const sql = (...lines: string[]) => server.executeCommand(`sqlplus -s / as sysdba <<'EOF'\n${lines.join('\n')}\nEXIT\nEOF`);
const flat = (text: string) => text.replace(/\s+/g, ' ');

describe('predicates in a select list', () => {
  it('are refused as in 19c, the caret under the operator (23ai prints TRUE or FALSE)', async () => {
    const out = await sql("SELECT 1 = 1, 1 > 2 FROM dual;");
    expect(out).toContain('ORA-00923: FROM keyword not found where expected');
  });

  it('an unknown comparison and EXISTS are refused too', async () => {
    expect(await sql('SELECT NULL = NULL AS u FROM dual;')).toContain('ORA-00923');
    expect(await sql('SELECT EXISTS (SELECT 1 FROM dual) AS e FROM dual;')).toContain('ORA-00936: missing expression');
  });

  it('a condition inside CASE WHEN is valid (witness)', async () => {
    expect(flat(await sql("SELECT CASE WHEN 2 BETWEEN 1 AND 3 THEN 'y' END AS c FROM dual;"))).toMatch(/C -+ y/);
  });

  it('a number or a string is untouched (witness)', async () => {
    expect(flat(await sql("SELECT 1 + 1 AS n, 'x' AS s FROM dual;"))).toMatch(/N S -+ -+ 2 x/);
  });
});

describe('a BOOLEAN column', () => {
  it('stores TRUE and FALSE whatever the way they are written', async () => {
    await sql('CREATE TABLE zzb (a NUMBER, b BOOLEAN);', 'INSERT INTO zzb VALUES (1, TRUE);', 'INSERT INTO zzb VALUES (2, 1 > 2);', "INSERT INTO zzb VALUES (3, 'yes');", 'INSERT INTO zzb VALUES (4, 0);', 'COMMIT;');
    expect(flat(await sql('SELECT a, b FROM zzb ORDER BY a;'))).toMatch(/A B -+ -+ 1 TRUE 2 FALSE 3 TRUE 4 FALSE/);
    expect(flat(await sql('SELECT a FROM zzb WHERE b ORDER BY a;'))).toMatch(/A -+ 1 3/);
  });

  it('a text that is not a boolean is refused (ORA-61800)', async () => {
    await sql('CREATE TABLE zzb (a NUMBER, b BOOLEAN);');
    expect(await sql("INSERT INTO zzb VALUES (5, 'maybe');")).toContain('ORA-61800: invalid boolean literal: maybe');
  });

  it('an UPDATE is coerced too', async () => {
    await sql('CREATE TABLE zzb (a NUMBER, b BOOLEAN);', 'INSERT INTO zzb VALUES (1, TRUE);', "UPDATE zzb SET b = 'false';", 'COMMIT;');
    expect(flat(await sql('SELECT b FROM zzb;'))).toContain('FALSE');
  });
});
