/**
 * LOB and RAW restrictions (Oracle 19c, q286-q288: ORA-00932 expected - got CLOB/BLOB where Free 23ai says ORA-22848/22849): a CLOB/BLOB column used as a comparison key (=, <, IN, BETWEEN, NVL(...) = , DISTINCT, GROUP BY, ORDER BY,
 * UNION, PARTITION BY) and in MAX/MIN/COUNT is ORA-00932, with the caret on the operand or on the select item; a LOB column in an index is ORA-02327, as a primary or unique key ORA-02329,
 * MODIFY of a LOB column ORA-22859 and of another column to a LOB ORA-22858; a non-hex string inserted into a RAW column is ORA-01465 and a RAW too long ORA-12899 (bytes); EMPTY_BLOB/EMPTY_CLOB,
 * UTL_RAW.LENGTH, DBMS_LOB.SUBSTR/INSTR exist, DBMS_LOB.GETLENGTH of a BLOB counts bytes, a BLOB column prints 160 wide, USER_LOBS.SECUREFILE is NO in SYSTEM.
 * Discrimination (git stash -- src/database): 28 of 30 cases fail before; the two that pass either way are the witness (LIKE and IS NULL on a CLOB, ORDER BY a plain column) and the UPPER(C) width (already CLOB-wide).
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

const SETUP = ['CREATE TABLE z_l (id NUMBER, c CLOB, b BLOB, r RAW(10));', "INSERT INTO z_l VALUES (1, 'hello world', utl_raw.cast_to_raw('abc'), hextoraw('FF01'));"];
const CAPTION = 'ERROR at line 1:';
const refusal = (statement: string, caret: number, message: string) => `${statement}\n${' '.repeat(caret)}*\n${CAPTION}\n${message}`;
const CLOB_KEY = 'ORA-00932: inconsistent datatypes: expected - got CLOB';

describe('LOB comparison keys', () => {
  it('WITNESS: LIKE and IS NULL on a CLOB, ORDER BY a plain column', async () => {
    const out = await sql(...SETUP, "SELECT id FROM z_l WHERE c LIKE 'hello%';", 'SELECT id FROM z_l WHERE c IS NULL;', 'SELECT id, c FROM z_l ORDER BY id;');
    expect(out).not.toContain('ORA-');
  });
  it.each([
    ["select id from z_l where c = 'hello world'", 25],
    ["select id from z_l where c > 'a'", 25],
    ["select id from z_l where c in ('a')", 25],
    ["select id from z_l where c between 'a' and 'b'", 25],
    ["select id from z_l where nvl(c,'x') = 'hello world'", 25],
    ['select distinct c from z_l', 16],
    ['select * from z_l order by c', 7],
    ['select id, c from z_l order by c', 11],
    ['select id, c from z_l order by 2', 11],
    ['select count(*) from z_l group by c', 34],
    ['select id, c from z_l union select id, c from z_l', 11],
    ['select id, count(*) over (partition by c) from z_l', 39],
  ])('%s is ORA-00932', async (statement, caret) => {
    expect(await sql(...SETUP, `${statement};`)).toContain(refusal(statement, caret, CLOB_KEY));
  });
  it('a BLOB key names BLOB', async () => {
    const statement = "select id, b from z_l where b = utl_raw.cast_to_raw('abc')";
    expect(await sql(...SETUP, `${statement};`)).toContain(refusal(statement, 28, 'ORA-00932: inconsistent datatypes: expected - got BLOB'));
  });
  it.each([['select max(c) from z_l', 11, 'CLOB'], ['select min(b) from z_l', 11, 'BLOB'], ['select count(c) from z_l', 13, 'CLOB']])('%s is ORA-00932', async (statement, caret, type) => {
    expect(await sql(...SETUP, `${statement};`)).toContain(refusal(statement, caret, `ORA-00932: inconsistent datatypes: expected - got ${type}`));
  });
});

describe('LOB definitions', () => {
  it.each([
    ['create index z_li on z_l(c)', 25, 'ORA-02327: cannot create index on expression with data type LOB'],
    ['create index z_li on z_l(id, c)', 29, 'ORA-02327: cannot create index on expression with data type LOB'],
    ['create unique index z_lu on z_l(b)', 32, 'ORA-02327: cannot create index on expression with data type LOB'],
    ['alter table z_l add constraint z_pk primary key (c)', 49, 'ORA-02329: Column of data type LOB cannot be unique or a primary key.'],
    ['alter table z_l modify (b varchar2(10))', 24, 'ORA-22859: invalid modification of columns'],
    ['alter table z_l modify (c clob)', 24, 'ORA-22859: invalid modification of columns'],
    ['alter table z_l modify (id clob)', 24, 'ORA-22858: invalid alteration of datatype'],
  ])('%s', async (statement, caret, message) => {
    expect(await sql(...SETUP, `${statement};`)).toContain(refusal(statement, caret, message));
  });
  it('a LOB cannot be a key in CREATE TABLE', async () => {
    const inline = 'create table z_k (c clob primary key)';
    const table = 'create table z_k2 (id number, c clob, constraint z_u unique (c))';
    const out = await sql(inline + ';', table + ';');
    expect(out).toContain(refusal(inline, 18, 'ORA-02329: Column of data type LOB cannot be unique or a primary key.'));
    expect(out).toContain(refusal(table, 61, 'ORA-02329: Column of data type LOB cannot be unique or a primary key.'));
  });
});

describe('RAW values and LOB functions', () => {
  it('a non-hex string for a RAW column is ORA-01465 and a long RAW is ORA-12899', async () => {
    const bad = "insert into z_l(id,r) values (3,'ZZ')";
    const long = "insert into z_l(id,r) values (4,hextoraw('0102030405060708090A0B'))";
    const out = await sql(...SETUP, `${bad};`, `${long};`);
    expect(out).toContain(refusal(bad, 32, 'ORA-01465: invalid hex number'));
    expect(out).toContain(refusal(long, 32, 'ORA-12899: value too large for column "SYS"."Z_L"."R" (actual: 11, maximum: 10)'));
  });
  it('LOB functions answer', async () => {
    const out = await sql(...SETUP, 'SELECT dbms_lob.getlength(b), utl_raw.length(r), dbms_lob.instr(c, \'world\'), dbms_lob.substr(c, 3, 2) FROM z_l;', "INSERT INTO z_l VALUES (2, empty_clob(), empty_blob(), NULL);", 'SELECT id, dbms_lob.getlength(b) FROM z_l ORDER BY id;');
    expect(flat(out)).toContain('3 2 7 ell');
    expect(flat(out)).toContain('1 3 2 0');
    expect(out).not.toContain('ORA-');
  });
  it('a BLOB column prints 160 wide and its length counts bytes', async () => {
    const out = await sql('SET LINESIZE 200', ...SETUP, 'SELECT b FROM z_l;');
    expect(out).toContain(`B\n${'-'.repeat(160)}\n616263`);
  });
  it('USER_LOBS.SECUREFILE is NO in the SYSTEM tablespace', async () => {
    const out = await sql(...SETUP, "SELECT column_name, securefile FROM user_lobs WHERE table_name = 'Z_L' ORDER BY 1;");
    expect(flat(out)).toContain('B NO C NO');
  });
  it('functions of a CLOB are CLOB-wide', async () => {
    const out = await sql('SET LINESIZE 150', ...SETUP, 'SELECT upper(c), substr(c,1,5) FROM z_l;');
    expect(out).toContain(`UPPER(C)\n${'-'.repeat(80)}`);
  });
});
