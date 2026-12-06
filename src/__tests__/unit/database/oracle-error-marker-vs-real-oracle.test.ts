/**
 * Error marker position against Oracle Database Free 23.26.4 (docker): the line under the echoed statement carries a `*` under the offending token. Measured offsets (0-based) on the real container, the same statements on a shorter table name (the offsets below are the simulator's for table zpos, equal to Oracle's once the name length is accounted for):
 * ORA-00942 under the missing table name, ORA-00904 under the first occurrence of the unknown column (select list, WHERE, ORDER BY, SET), ORA-00937 / ORA-00979 under the first select item,
 * ORA-01476 under the slash, ORA-00913 under the INSERT target, ORA-01400 / ORA-12899 under the offending value of the VALUES list. The simulator put the marker in column 0 except for parser errors.
 * An unknown column in WHERE or ORDER BY over an EMPTY table was not an error at all ("no rows selected"): it is ORA-00904 now.
 * Not closed (TODO.md): parser errors (select from zq, where id = ;), ORA-00918, ORA-01438, ORA-01722, ORA-00001 / 02290 / 02291 (marker under the statement verb in Oracle).
 * Discrimination (git stash -- src/database): 14 of 15 cases fail before; the witness (valid SELECT, no marker) passes either way.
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
const markerColumn = async (statement: string): Promise<number> => {
  const text = await sql('CREATE TABLE zpos (id NUMBER PRIMARY KEY, n VARCHAR2(5) NOT NULL);', statement);
  const lines = text.split('\n');
  const marker = lines.findIndex(line => /^ *\*$/.test(line));
  return marker < 0 ? -1 : lines[marker].length - 1;
};

describe('error marker', () => {
  it('witness: a valid statement has no marker', async () => { expect(await markerColumn('SELECT * FROM zpos;')).toBe(-1); });
  it.each([
    ['SELECT * FROM nosuch;', 14],
    ['SELECT nosuch FROM zpos;', 7],
    ['SELECT id, COUNT(*) FROM zpos;', 7],
    ['SELECT n FROM zpos GROUP BY id;', 7],
    ['SELECT 1/0 FROM dual;', 8],
    ["INSERT INTO zpos VALUES (1,'a',3);", 12],
    ["INSERT INTO zpos (id, x) VALUES (1,'a');", 22],
    ['UPDATE zpos SET nosuch = 1;', 16],
    ['DELETE FROM nosuch;', 12],
    ['CREATE INDEX zi ON nosuch(a);', 19],
    ['INSERT INTO zpos VALUES (2,NULL);', 27],
    ["INSERT INTO zpos VALUES (3,'toolongvalue');", 27],
  ])('%s points at column %i', async (statement, column) => { expect(await markerColumn(statement)).toBe(column); });
  it.each([
    ['SELECT * FROM zpos WHERE nosuch = 1;', 25],
    ['SELECT * FROM zpos ORDER BY nosuch;', 28],
  ])('%s is refused on an empty table, under the column (%i)', async (statement, column) => { expect(await markerColumn(statement)).toBe(column); });
});
