/**
 * Syntax errors against Oracle Database Free 23.26.4 (docker), 21 malformed statements (the offsets below are the simulator's, Oracle's plus the length difference of the table name): the simulator answered ORA-00900 with its parser's wording ("Unexpected token in expression", "Expected keyword 'BY'")
 * where Oracle names the mistake: ORA-00936 missing expression, ORA-00903 invalid table name, ORA-00921 unexpected end of SQL command, ORA-00923 FROM keyword not found, ORA-00924 missing BY keyword,
 * ORA-00925 missing INTO keyword, ORA-00931 missing identifier, ORA-00907 missing right parenthesis, ORA-00950 invalid DROP option, ORA-02263 need to specify the data type, ORA-03048 reserved word not valid here.
 * The marker of an error at the end of the statement sits on its last character (it was one past). `select from t` and `select id, from t` took FROM for a column (ORA-00904) and now fail like Oracle,
 * and ALTER TABLE t with no option printed "Table altered." (ORA-02210 now).
 * Discrimination (git stash -- src/database): 20 of 21 cases fail before; the witness passes either way.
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
const failure = async (statement: string): Promise<{ marker: number; message: string }> => {
  const lines = (await sql('CREATE TABLE zsy (id NUMBER, n VARCHAR2(5));', statement)).split('\n');
  const index = lines.findIndex(line => /^ *\*$/.test(line));
  return { marker: index < 0 ? -1 : lines[index].length - 1, message: index < 0 ? '' : lines[index + 2] };
};

describe('syntax errors', () => {
  it('witness: a valid statement raises nothing', async () => { expect((await failure('SELECT * FROM zsy;')).marker).toBe(-1); });
  it.each([
    ['SELECT FROM zsy;', 7, 'ORA-00936: missing expression'],
    ['SELECT id, FROM zsy;', 11, 'ORA-00936: missing expression'],
    ['SELECT * FROM zsy WHERE id = ;', 28, 'ORA-00936: missing expression'],
    ['SELECT * FROM zsy WHERE;', 22, 'ORA-00936: missing expression'],
    ['SELECT * FROM zsy WHERE id = 1 AND;', 33, 'ORA-00936: missing expression'],
    ['SELECT * FROM zsy WHERE id IN ();', 31, 'ORA-00936: missing expression'],
    ['UPDATE zsy SET id = ;', 19, 'ORA-00936: missing expression'],
    ['SELECT 1 FROM;', 12, 'ORA-00903: invalid table name'],
    ['CREATE TABLE (a NUMBER);', 13, 'ORA-00903: invalid table name'],
    ['UPDATE zsy SET;', 13, 'ORA-00921: unexpected end of SQL command'],
    ['SELECT * FORM zsy;', 9, 'ORA-00923: FROM keyword not found where expected'],
    ['SELECT * FROM zsy ORDER;', 22, 'ORA-00924: missing BY keyword'],
    ['SELECT * FROM zsy GROUP;', 22, 'ORA-00924: missing BY keyword'],
    ["INSERT zsy VALUES (1,'a');", 7, 'ORA-00925: missing INTO keyword'],
    ['CREATE TABLE zz2 (a NUMBER,);', 27, 'ORA-00931: missing identifier'],
    ['SELECT (1 FROM dual;', 10, 'ORA-00907: missing right parenthesis'],
    ['DROP zsy;', 5, 'ORA-00950: invalid DROP option'],
    ['CREATE TABLE zz3 (a);', 18, 'ORA-02263: need to specify the data type for this column'],
    ['SELECT 1) FROM dual;', 8, "ORA-03048: SQL reserved word ')' is not syntactically valid following 'SELECT"],
    ['ALTER TABLE zsy;', 14, 'ORA-02210: no options specified for ALTER TABLE'],
  ])('%s points at %i with %s', async (statement, marker, message) => {
    const result = await failure(statement);
    expect(result.marker).toBe(marker);
    expect(result.message).toContain(message);
  });
});
