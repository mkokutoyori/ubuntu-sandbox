/**
 * Constraint messages against Oracle Database Free 23.26.4 (docker), b149/b150/b151 batteries: ORA-00001 names the table and the key columns ("violated on table SYS.Z_U columns (A, B)") and is followed by
 * ORA-03301 with the offending values (numbers bare, text/RAW/CHAR quoted and CHAR padded, DATE and TIMESTAMP in the default NLS format, NULL as NULL); USER_CONSTRAINTS.SEARCH_CONDITION keeps the CHECK text as
 * written (case and spacing); ENABLE CONSTRAINT failing with ORA-02298 puts the caret under the constraint name.
 * Discrimination (git stash -- src/database): 7 of 8 cases fail before; the witness (ORA-02290 text) passes either way.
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

const UNIQUE_TABLE = 'CREATE TABLE z_u (a NUMBER, b VARCHAR2(10), c DATE, d TIMESTAMP, e RAW(2), f NUMBER(5,2), g CHAR(3), CONSTRAINT z_uk UNIQUE (a, b), CONSTRAINT z_uk2 UNIQUE (c, d), CONSTRAINT z_uk3 UNIQUE (e, f, g));';
const FIRST_ROW = "INSERT INTO z_u VALUES (1, 'x y', DATE '2024-01-02', TIMESTAMP '2024-01-02 03:04:05.123', HEXTORAW('AB'), 1.5, 'ab');";
const wrapped = (text: string) => text.replace(/\s+/g, ' ');

describe('constraint messages', () => {
  it('WITNESS: a CHECK violation keeps its short message', async () => {
    const out = await sql('CREATE TABLE z_k (a NUMBER CHECK (a > 0));', 'INSERT INTO z_k VALUES (-1);');
    expect(out).toMatch(/ORA-02290: check constraint \(SYS\.SYS_C\d+\) violated/);
  });
  it('a duplicate primary key names the table, the column and the value', async () => {
    const out = await sql('CREATE TABLE z_v (id NUMBER PRIMARY KEY, s VARCHAR2(10));', "INSERT INTO z_v VALUES (1, 'a');", "INSERT INTO z_v VALUES (1, 'b');");
    expect(wrapped(out)).toMatch(/ORA-00001: unique constraint \(SYS\.SYS_C\d+\) violated on table SYS\.Z_V columns \(ID\) ORA-03301: \(ORA-00001 details\) row with column values \(ID:1\) already exists/);
  });
  it('a composite key lists every column with its value', async () => {
    const out = await sql(UNIQUE_TABLE, FIRST_ROW, "INSERT INTO z_u VALUES (1, 'x y', DATE '2024-01-03', TIMESTAMP '2024-01-03 03:04:05', HEXTORAW('AC'), 2, 'ab');");
    expect(wrapped(out)).toContain("ORA-00001: unique constraint (SYS.Z_UK) violated on table SYS.Z_U columns (A, B) ORA-03301: (ORA-00001 details) row with column values (A:1, B:'x y') already exists");
  });
  it('DATE and TIMESTAMP values use the default NLS formats', async () => {
    const out = await sql(UNIQUE_TABLE, FIRST_ROW, "INSERT INTO z_u VALUES (2, 'q', DATE '2024-01-02', TIMESTAMP '2024-01-02 03:04:05.123', HEXTORAW('AD'), 3, 'ab');");
    expect(wrapped(out)).toContain('(C:02-JAN-24, D:02-JAN-24 03.04.05.123000 AM) already exists');
  });
  it('RAW, NUMBER and padded CHAR values', async () => {
    const out = await sql(UNIQUE_TABLE, FIRST_ROW, "INSERT INTO z_u VALUES (3, 'z', DATE '2024-02-02', TIMESTAMP '2024-02-02 03:04:05', HEXTORAW('AB'), 1.5, 'ab');");
    expect(wrapped(out)).toContain("(E:'AB', F:1.5, G:'ab ') already exists");
  });
  it('NULL parts of a key are shown as NULL', async () => {
    const out = await sql(UNIQUE_TABLE, "INSERT INTO z_u VALUES (NULL, 'x y', DATE '2024-03-02', TIMESTAMP '2024-03-02 03:04:05', HEXTORAW('AE'), 3, 'ab');", "INSERT INTO z_u VALUES (NULL, 'x y', DATE '2024-03-03', TIMESTAMP '2024-03-02 03:04:05', HEXTORAW('AF'), 4, 'ab');");
    expect(wrapped(out)).toContain("(A:NULL, B:'x y') already exists");
  });
  it('SEARCH_CONDITION keeps the CHECK text as written', async () => {
    const out = await sql('CREATE TABLE z_m (a NUMBER CHECK (a>1), b NUMBER CONSTRAINT z_b CHECK ( b  <  5 ), c NUMBER, CHECK (c   IS NOT NULL));', "ALTER TABLE z_m ADD CONSTRAINT z_d CHECK (a<>b);", "SELECT '[' || search_condition || ']' FROM user_constraints WHERE table_name = 'Z_M' ORDER BY constraint_name;");
    expect(out).toContain('[a>1]');
    expect(out).toContain('[ b  <  5 ]');
    expect(out).toContain('[c   IS NOT NULL]');
    expect(out).toContain('[a<>b]');
  });
  it('ENABLE CONSTRAINT failing points at the constraint name', async () => {
    const statement = 'alter table z_c enable constraint z_fk';
    const out = await sql('CREATE TABLE z_p (id NUMBER PRIMARY KEY);', 'CREATE TABLE z_c (pid NUMBER, CONSTRAINT z_fk FOREIGN KEY (pid) REFERENCES z_p(id));', 'ALTER TABLE z_c DISABLE CONSTRAINT z_fk;', 'INSERT INTO z_c VALUES (99);', `${statement};`);
    expect(out).toContain(`${statement}\n${' '.repeat(34)}*\nERROR at line 1:\nORA-02298: cannot validate (SYS.Z_FK) - parent keys not found`);
  });
});
