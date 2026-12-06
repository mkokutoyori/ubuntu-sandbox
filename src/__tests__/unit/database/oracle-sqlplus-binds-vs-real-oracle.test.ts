/**
 * SQL*Plus client state against Oracle Database Free 23.26.4 (docker), one script on both sides: bind variables (VARIABLE b NUMBER; EXEC :b := 7; BEGIN :s := 'hi'; END; then PRINT b s and SELECT :b) were declared
 * and never given a value (the block failed with PLS-00103 and a query printed :B), UNDEFINE was an unknown command, SET NUMWIDTH / SHOW NUMWIDTH were refused, and DEFINE listed a value without its (CHAR) type.
 * The SQL buffer editing commands LIST / L n, CHANGE (c/old/new/), APPEND (a text), DEL were unknown commands (SP2-0734).
 * Discrimination (git stash -- src/database): 22 of 23 cases fail before the fixes (the three width cases measured at the last step); the witness (VARIABLE declares silently) passes either way.
 * DEFINE with no argument now lists the eight built-ins (_DATE ... _O_RELEASE) before the user variables and &_USER substitutes (two cases, both fail before; the user-variable witness above passes either way).
 * Headings: SELECT :b prints :B, :b + 1 prints :B+1, and a string bind column is 32 wide (three assertions, all fail before).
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

describe('bind variables', () => {
  it('witness: VARIABLE declares silently and PRINT of an unset number is empty', async () => {
    expect(flat(await sql('VARIABLE b NUMBER', 'PRINT b'))).toMatch(/B -+/);
  });
  it('EXEC assigns a NUMBER bind and PRINT shows it', async () => {
    const out = flat(await sql('VARIABLE b NUMBER', 'EXEC :b := 7', 'PRINT b'));
    expect(out).toContain('PL/SQL procedure successfully completed.');
    expect(out).toMatch(/B -+ 7/);
  });
  it('a block assigns a VARCHAR2 bind', async () => {
    expect(flat(await sql('VARIABLE s VARCHAR2(10)', "BEGIN :s := 'hi'; END;", '/', 'PRINT s'))).toMatch(/S -+ hi/);
  });
  it('a query reads a bind', async () => {
    expect(flat(await sql('VARIABLE b NUMBER', 'EXEC :b := 7', 'SELECT :b + 1 AS next FROM dual;'))).toMatch(/NEXT -+ 8/);
  });
  it('an EXEC reads and updates the same bind', async () => {
    expect(flat(await sql('VARIABLE b NUMBER', 'EXEC :b := 2', 'EXEC :b := :b * 5', 'PRINT b'))).toMatch(/B -+ 10/);
  });
});

describe('substitution variables and SET', () => {
  it('lists a DEFINE with its type and UNDEFINE removes it', async () => {
    const out = flat(await sql('DEFINE x = 5', 'DEFINE x', 'UNDEFINE x', 'DEFINE x'));
    expect(out).toContain('DEFINE X = "5" (CHAR)');
    expect(out).toContain('SP2-0135: symbol x is UNDEFINED');
  });
  it('SET NUMWIDTH widens the number column and SHOW NUMWIDTH reports it', async () => {
    const out = flat(await sql('SET NUMWIDTH 15', 'SELECT 1/3 FROM dual;', 'SHOW NUMWIDTH'));
    expect(out).toContain('.33333333333333');
    expect(out).toContain('numwidth 15');
  });
});

describe('SQL buffer editing', () => {
  const statement = ['SELECT 1', 'FROM dual', 'WHERE 1 = 1;'];
  it('LIST prints every line with the current one starred, L n one line', async () => {
    const out = flat(await sql(...statement, 'LIST', 'L 2'));
    expect(out).toContain('1 SELECT 1 2 FROM dual 3* WHERE 1 = 1');
    expect(out).toContain('2* FROM dual');
  });
  it('refuses a line number past the buffer', async () => {
    expect(await sql(...statement, 'L 9')).toContain('SP2-0226: Invalid line number');
  });
  it('APPEND adds text to the current line and CHANGE edits it', async () => {
    const out = flat(await sql(...statement, 'L 3', 'A  AND 2 = 2', 'C/1 =/3 =/', '/'));
    expect(out).toContain('3* WHERE 1 = 1 AND 2 = 2');
    expect(out).toContain('3* WHERE 3 = 1 AND 2 = 2');
    expect(out).toContain('no rows selected');
  });
  it('CHANGE answers SP2-0023 when the text is not on the current line', async () => {
    expect(await sql(...statement, 'C/zzz/y/')).toContain('SP2-0023: String not found.');
  });
  it('DEL removes a line', async () => {
    expect(flat(await sql(...statement, 'DEL 2', 'LIST'))).toContain('1 SELECT 1 2* WHERE 1 = 1');
  });
});

describe('SET PAGESIZE', () => {
  const rows = 'SELECT LEVEL id FROM dual CONNECT BY LEVEL <= 7;';
  it('repeats the heading every pagesize - 3 rows (the blank line and the heading take three)', async () => {
    expect((await sql('SET PAGESIZE 8', rows)).split('\n').filter(line => line.trim() === 'ID').length).toBe(2);
    expect((await sql('SET PAGESIZE 4', rows)).split('\n').filter(line => line.trim() === 'ID').length).toBe(7);
  });
  it('PAGESIZE 0 prints no heading', async () => {
    expect((await sql('SET PAGESIZE 0', rows)).split('\n').filter(line => line.trim() === 'ID').length).toBe(0);
  });
});

describe('column widths and LINESIZE', () => {
  beforeEach(async () => {
    await sql('CREATE TABLE zw (id NUMBER, nm VARCHAR2(20), d DATE);', "INSERT INTO zw VALUES (1, 'alpha', DATE '2024-03-05');");
  });
  it('sizes a column by its declared width, not by the data', async () => {
    const lines = (await sql('SELECT id, nm, d FROM zw;')).split('\n');
    const underline = lines.find(line => /^-+ -+ -+$/.test(line.trim()));
    expect(underline?.trim()).toBe(`${'-'.repeat(10)} ${'-'.repeat(20)} ${'-'.repeat(9)}`);
  });
  it('prints a number heading on 10 characters and COUNT(*) too', async () => {
    expect((await sql('SELECT COUNT(*) FROM zw;')).split('\n').some(line => line.trim() === '-'.repeat(10))).toBe(true);
  });
  it('puts each column on its own line when the row is wider than LINESIZE', async () => {
    const lines = (await sql('SET LINESIZE 20', 'SELECT nm, d FROM zw;')).split('\n').map(line => line.trim());
    const at = lines.indexOf('NM');
    expect(lines.slice(at, at + 5)).toEqual(['NM', '-'.repeat(20), 'D', '-'.repeat(9), 'alpha']);
  });
  it('cuts the heading of a string literal and of a CHAR column to their width', async () => {
    const out = (await sql("SELECT 'ab' AS long_heading, 'hello world' AS x FROM dual;")).split('\n').map(line => line.trim());
    const at = out.findIndex(line => line.startsWith('LO'));
    expect(out[at]).toBe('LO X');
    expect(out[at + 1]).toBe('-- -----------');
  });
});

describe('substitution variables read from the script', () => {
  it('prompts for an undefined & and takes the next line as its value', async () => {
    const out = flat(await sql('SELECT &y + 1 AS r FROM dual;', '5'));
    expect(out).toContain('Enter value for y:');
    expect(out).toMatch(/R -+ 6/);
  });
  it('keeps a && value for later statements and forgets a single &', async () => {
    const out = flat(await sql('SELECT &&z AS a FROM dual;', '7', 'SELECT &&z AS b FROM dual;', 'SELECT &w AS c FROM dual;', '3', 'SELECT &w AS d FROM dual;', '4'));
    expect(out.match(/Enter value for z:/g)?.length).toBe(1);
    expect(out.match(/Enter value for w:/g)?.length).toBe(2);
    expect(out).toMatch(/B -+ 7/);
  });
});

describe('SAVE, GET and INPUT', () => {
  const statement = ['SELECT 1', 'FROM dual;'];
  it('SAVE writes the buffer followed by a slash, refuses an existing file without REPLACE', async () => {
    const first = await sql(...statement, 'SAVE /tmp/zsave1.sql', 'SAVE /tmp/zsave1.sql', 'SAVE /tmp/zsave1.sql REPLACE');
    expect(first).toContain('Created file /tmp/zsave1.sql');
    expect(first).toContain('SP2-0540: File "/tmp/zsave1.sql" already exists.');
    expect(first).toContain('Wrote file /tmp/zsave1.sql');
    expect(await server.executeCommand('cat /tmp/zsave1.sql')).toBe('SELECT 1\nFROM dual\n/');
  });
  it('INPUT adds a line after the current one', async () => {
    expect(flat(await sql(...statement, 'INPUT  WHERE 1 = 1', 'LIST'))).toContain('1 SELECT 1 2 FROM dual 3* WHERE 1 = 1');
  });
  it('GET loads a saved file into the buffer and lists it, NOLIST stays quiet, a missing file answers SP2-0160', async () => {
    await sql(...statement, 'SAVE /tmp/zsave2.sql');
    expect(flat(await sql('GET /tmp/zsave2.sql'))).toContain('1 SELECT 1 2* FROM dual');
    expect(flat(await sql('GET /tmp/zsave2.sql NOLIST'))).not.toContain('SELECT 1');
    expect(await sql('GET /tmp/zsave-missing.sql')).toContain('SP2-0160: unable to open "/tmp/zsave-missing.sql"');
  });
});

describe('DEFINE built-in variables', () => {
  it('lists the eight built-ins first, in Oracle order, then the user variables', async () => {
    const text = flat(await sql('DEFINE x = 5', 'DEFINE'));
    const order = ['_DATE', '_CONNECT_IDENTIFIER', '_USER', '_PRIVILEGE', '_SQLPLUS_RELEASE', '_EDITOR', '_O_VERSION', '_O_RELEASE', 'DEFINE X'].map(name => text.indexOf(`DEFINE ${name}`.replace('DEFINE DEFINE', 'DEFINE')));
    expect(order.every(index => index >= 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
    expect(text).toContain('DEFINE _USER = "SYS" (CHAR)');
    expect(text).toContain('DEFINE _PRIVILEGE = "AS SYSDBA" (CHAR)');
    expect(text).toContain('DEFINE _EDITOR = "vi" (CHAR)');
  });
  it('a built-in is queried by name and substituted like any variable', async () => {
    expect(flat(await sql('DEFINE _USER'))).toContain('DEFINE _USER = "SYS" (CHAR)');
    expect(flat(await sql("SELECT '&_USER' AS who FROM dual;"))).toContain('SYS');
  });
});

describe('headings of bind variables in a query', () => {
  it('a bind is its own heading (:B), an expression keeps the bind text, a string bind is 32 wide', async () => {
    const numbers = await sql('VARIABLE b NUMBER', 'EXEC :b := 7', 'SELECT :b FROM dual;', 'SELECT :b AS x, :b + 1 FROM dual;');
    expect(numbers).toMatch(/:B\s+-+\s+7/);
    expect(flat(numbers)).toContain('X :B+1 ---------- ---------- 7 8');
    const text = await sql('VARIABLE s VARCHAR2(10)', "EXEC :s := 'hi'", 'SELECT :s FROM dual;');
    expect(flat(text)).toContain(`:S ${'-'.repeat(32)} hi`);
  });
});
