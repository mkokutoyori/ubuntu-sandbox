/**
 * JSON_TABLE against Oracle Database Free 23.26.4 (docker): the FROM item was refused (ORA-00900). Measured behaviour reproduced here: columns by PATH with NUMBER / VARCHAR2(n) types, FOR ORDINALITY,
 * EXISTS PATH (0 / 1 for a NUMBER column), DEFAULT ... ON EMPTY, NESTED PATH (an outer row with no nested match is kept with NULLs), a non-JSON document gives no rows, a value that does not fit the column type
 * (text in a NUMBER column, 6 digits in a VARCHAR2(3)) gives NULL, and the correlated forms `FROM t, JSON_TABLE(t.doc, ...)`, CROSS JOIN, LEFT JOIN ... ON 1=1 (an outer row without match is kept).
 * A NUMBER column holding only NULLs prints right-aligned at the NUMWIDTH width, like Oracle. The JSON path evaluator is shared with JSON_VALUE / JSON_QUERY / JSON_EXISTS (functions/jsonPath.ts: [*], .*, lax array unwrapping).
 * Not closed (TODO.md): ON ERROR / ON EMPTY clauses other than DEFAULT, FORMAT JSON columns, path filters, JSON_TABLE inside a view column list.
 * Discrimination (git stash -- src/database): 11 of 12 cases fail before (ORA-00900); the witness (JSON_VALUE through the shared path code) passes either way.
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

const sql = (...lines: string[]) => server.executeCommand(`sqlplus -s / as sysdba <<'EOF'\nSET FEEDBACK ON\n${lines.join('\n')}\nEXIT\nEOF`);
const flat = (text: string) => text.replace(/\s+/g, ' ');
const SETUP = ['CREATE TABLE zjt (id NUMBER, doc VARCHAR2(200));', `INSERT INTO zjt VALUES (1, '{"items":[{"n":"p","q":2},{"n":"r","q":5}]}');`, `INSERT INTO zjt VALUES (2, '{"items":[{"n":"s","q":7}]}');`];

describe('JSON_TABLE', () => {
  it('witness: JSON_VALUE reads a path through the shared evaluator', async () => {
    expect(flat(await sql(`SELECT JSON_VALUE('{"a":{"b":4}}', '$.a.b') AS v FROM dual;`))).toContain('V ---');
  });
  it('PATH columns over a root array', async () => {
    expect(flat(await sql(`SELECT * FROM JSON_TABLE('[{"a":1,"b":"x"},{"a":2,"b":"y"},{"a":3}]', '$[*]' COLUMNS (a NUMBER PATH '$.a', b VARCHAR2(5) PATH '$.b'));`))).toContain('A B ---------- ----- 1 x 2 y 3 3 rows selected.');
  });
  it('FOR ORDINALITY numbers the rows', async () => {
    expect(flat(await sql(`SELECT jt.* FROM JSON_TABLE('{"k":[1,2,3]}', '$.k[*]' COLUMNS (n NUMBER PATH '$', rn FOR ORDINALITY)) jt;`))).toContain('N RN ---------- ---------- 1 1 2 2 3 3 3 rows selected.');
  });
  it('EXISTS PATH is 0 or 1 on a NUMBER column', async () => {
    expect(flat(await sql(`SELECT * FROM JSON_TABLE('[{"a":1}]', '$[*]' COLUMNS (e NUMBER EXISTS PATH '$.zz', c VARCHAR2(10) PATH '$.a'));`))).toContain('E C ---------- ---------- 0 1 1 row selected.');
  });
  it('DEFAULT ... ON EMPTY fills a missing member', async () => {
    expect(flat(await sql(`SELECT * FROM JSON_TABLE('{"a":1}', '$' COLUMNS (a NUMBER PATH '$.a', b VARCHAR2(5) PATH '$.b' DEFAULT 'dflt' ON EMPTY));`))).toContain('A B ---------- ----- 1 dflt');
  });
  it('NESTED PATH keeps the outer row when nothing matches', async () => {
    expect(flat(await sql(`SELECT * FROM JSON_TABLE('[1,2]', '$[*]' COLUMNS (v NUMBER PATH '$', NESTED PATH '$.x[*]' COLUMNS (w NUMBER PATH '$')));`))).toContain('V W ---------- ---------- 1 2 2 rows selected.');
  });
  it('a document that is not JSON gives no rows', async () => {
    expect(await sql(`SELECT * FROM JSON_TABLE('not json', '$' COLUMNS (a NUMBER PATH '$.a'));`)).toContain('no rows selected');
  });
  it.each([
    [`'{"a":"abc"}'`, 'a NUMBER PATH', '$.a'],
    [`'{"a":123456}'`, 'a VARCHAR2(3) PATH', '$.a'],
  ])('a value that does not fit gives NULL (%s)', async (document, column, path) => {
    const text = await sql(`SELECT * FROM JSON_TABLE(${document}, '$' COLUMNS (${column} '${path}'));`);
    expect(text).toContain('1 row selected.');
    expect(text).not.toContain('abc');
    expect(text).not.toContain('123456');
  });
  it('a correlated comma join expands each row', async () => {
    expect(flat(await sql(...SETUP, `SELECT z.id, j.n, j.q FROM zjt z, JSON_TABLE(z.doc, '$.items[*]' COLUMNS (n VARCHAR2(5) PATH '$.n', q NUMBER PATH '$.q')) j ORDER BY 1, 2;`))).toContain('ID N Q ---------- ----- ---------- 1 p 2 1 r 5 2 s 7 3 rows selected.');
  });
  it('CROSS JOIN is the same expansion', async () => {
    expect(flat(await sql(...SETUP, `SELECT z.id, j.n FROM zjt z CROSS JOIN JSON_TABLE(z.doc, '$.items[*]' COLUMNS (n VARCHAR2(5) PATH '$.n')) j;`))).toContain('1 p 1 r 2 s 3 rows selected.');
  });
  it('LEFT JOIN keeps a row without match', async () => {
    expect(flat(await sql(...SETUP, `SELECT z.id, j.n FROM zjt z LEFT JOIN JSON_TABLE(z.doc, '$.nothing[*]' COLUMNS (n VARCHAR2(5) PATH '$.n')) j ON 1 = 1;`))).toContain('ID N ---------- ----- 1 2 2 rows selected.');
  });
});
