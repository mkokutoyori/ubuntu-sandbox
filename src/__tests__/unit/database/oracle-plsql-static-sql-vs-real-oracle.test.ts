/**
 * Static SQL of a stored procedure against Oracle Database Free 23.26.4 (docker): CREATE PROCEDURE compiles the SQL statements of its body - a missing table ends in USER_ERRORS as `PL/SQL: SQL Statement ignored` at the start of the
 * statement then `PL/SQL: ORA-00942: table or view does not exist` at the table name, an unknown column of a plain UPDATE or SELECT INTO as `PL/SQL: ORA-00904: "ZZ": invalid identifier` at the column - the unit is INVALID and
 * `Warning: Procedure created with compilation errors.` is printed (it was VALID and silent); ALTER PROCEDURE ... COMPILE validates again once the table exists.
 * Not closed (TODO.md): the columns of joins, views and DML other than UPDATE are not checked, USER_DEPENDENCIES stays empty, USER_PROCEDURES lists INVALID units, USER_TRIGGER_COLS lacks the NEW/OUT rows of the columns the trigger writes.
 * Discrimination (git stash -- src/database): 4 of 6 cases fail before; the witnesses (a valid unit, a dictionary view and DUAL, the recompilation once the table exists) pass either way.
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
const T1 = 'CREATE TABLE t1 (a NUMBER, b VARCHAR2(10));';
const proc = (name: string, body: string) => [`CREATE OR REPLACE PROCEDURE ${name} IS ${body}`, '/', `SHOW ERRORS PROCEDURE ${name}`];

describe('static SQL in a procedure', () => {
  it('witness: valid SQL compiles silently', async () => {
    const out = await sql(T1, ...proc('b7', 'v NUMBER; BEGIN SELECT a INTO v FROM t1; END;'));
    expect(out).toContain('Procedure created.');
    expect(out).toContain('No errors.');
  });
  it('a missing table in SELECT, INSERT, DELETE and a cursor FOR loop', async () => {
    const out = await sql(
      ...proc('b2', 'BEGIN SELECT x FROM nowhere; END;'),
      ...proc('b3', 'BEGIN INSERT INTO nowhere VALUES (1); END;'),
      ...proc('b6', 'BEGIN DELETE FROM nowhere; END;'),
      ...proc('b9', 'BEGIN FOR r IN (SELECT * FROM nowhere) LOOP NULL; END LOOP; END;'),
    );
    expect(out.match(/Warning: Procedure created with compilation errors\./g)).toHaveLength(4);
    expect(flat(out)).toContain('Errors for PROCEDURE B2: LINE/COL ERROR -------- ----------------------------------------------------------------- 1/23 PL/SQL: SQL Statement ignored 1/37 PL/SQL: ORA-00942: table or view does not exist');
    expect(flat(out)).toContain('1/35 PL/SQL: ORA-00942');
    expect(flat(out)).toContain('Errors for PROCEDURE B9: LINE/COL ERROR -------- ----------------------------------------------------------------- 1/33 PL/SQL: SQL Statement ignored 1/47');
  });
  it('an unknown column of an UPDATE and of a SELECT INTO', async () => {
    const out = flat(await sql(T1, ...proc('b4', 'v NUMBER; BEGIN SELECT zz INTO v FROM t1; END;'), ...proc('b5', 'BEGIN UPDATE t1 SET zz = 1; END;')));
    expect(out).toContain('1/33 PL/SQL: SQL Statement ignored 1/40 PL/SQL: ORA-00904: "ZZ": invalid identifier');
    expect(out).toContain('1/23 PL/SQL: SQL Statement ignored 1/37 PL/SQL: ORA-00904: "ZZ": invalid identifier');
  });
  it('the unit is INVALID and USER_ERRORS carries the rows', async () => {
    const out = flat(await sql(...proc('b2', 'BEGIN SELECT x FROM nowhere; END;'), "SELECT status FROM user_objects WHERE object_name = 'B2';", "SELECT COUNT(*) FROM user_errors WHERE name = 'B2';"));
    expect(out).toContain('STATUS ------- INVALID');
    expect(out).toContain('COUNT(*) ---------- 2');
  });
  it('witness: a dictionary view and DUAL are resolved', async () => {
    const out = await sql('CREATE OR REPLACE PROCEDURE s1 IS v NUMBER; BEGIN SELECT COUNT(*) INTO v FROM user_tables; SELECT COUNT(*) INTO v FROM dual; END;', '/');
    expect(out).toContain('Procedure created.');
  });
  it('ALTER PROCEDURE COMPILE passes once the table exists', async () => {
    const out = await sql(...proc('b2', 'n NUMBER; BEGIN SELECT x INTO n FROM nowhere; END;'), 'CREATE TABLE nowhere (x NUMBER);', 'ALTER PROCEDURE b2 COMPILE;', "SELECT status FROM user_objects WHERE object_name = 'B2';");
    expect(out).toContain('Procedure altered.');
    expect(flat(out)).toContain('STATUS ------- VALID');
  });
});
