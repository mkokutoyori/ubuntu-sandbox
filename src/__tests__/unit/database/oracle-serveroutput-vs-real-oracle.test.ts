/**
 * SET SERVEROUTPUT and DBMS_OUTPUT against Oracle Database Free 23.26.4 (docker): `SET SERVEROUTPUT ON SIZE n FORMAT f` was read as OFF (only the exact word ON turned it on); SIZE accepts 2000 to 1000000 or UNLIMITED
 * (SP2-0547 outside), FORMAT WRAPPED, WORD_WRAPPED (the default) or TRUNCATED, anything else prints the usage, `SET SERVEROUTPUT bogus` answers SP2-0158 then SP2-0265, SHOW SERVEROUTPUT prints `serveroutput ON SIZE UNLIMITED FORMAT
 * WORD_WRAPPED` and keeps the size when only the format changes; WORD_WRAPPED strips the blanks around a line and drops the empty ones, WRAPPED and TRUNCATED keep them, a line longer than LINESIZE is cut at a blank, in pieces or cut;
 * the lines of a block are printed even when SET FEEDBACK OFF, before its status line without a blank above them; a block that writes more characters than SIZE fails with ORA-20000: ORU-10027 after the lines that fitted; a DATE put
 * through DBMS_OUTPUT.PUT_LINE or concatenated reads in NLS_DATE_FORMAT; ORA-00904 quotes each part of a dotted name; DBMS_OUTPUT.GET_LINE and GET_LINES (type DBMS_OUTPUT.CHARARR) take the lines of the block out of what SQL*Plus prints and
 * drop the ones they leave.
 * Not closed (TODO.md): the PLS-00306 of PUT_LINE(boolean) and PUT_LINE(timestamp), ORA-06502 for a VARCHAR2(n) variable assigned a longer string.
 * Discrimination (git stash -- src/database): 7 of the first 8 cases and the 3 GET_LINE cases fail before; the witness (a plain PUT_LINE) passes either way.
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
const lines = (text: string) => text.split('\n').map(line => line.trimEnd());
const BLOCK = (...statements: string[]) => ['BEGIN', ...statements.map(statement => `  DBMS_OUTPUT.PUT_LINE(${statement});`), 'END;', '/'];

describe('SET SERVEROUTPUT', () => {
  it('witness: a plain PUT_LINE', async () => {
    expect(lines(await sql('SET SERVEROUTPUT ON', ...BLOCK("'hello'")))).toEqual(expect.arrayContaining(['hello', 'PL/SQL procedure successfully completed.']));
  });
  it('SIZE and FORMAT are read, SHOW prints them, a format alone keeps the size', async () => {
    const out = lines(await sql('SHOW SERVEROUTPUT', 'SET SERVEROUTPUT ON', 'SHOW SERVEROUTPUT', 'SET SERVEROUTPUT ON SIZE 100000 FORMAT TRUNCATED', 'SHOW SERVEROUTPUT', 'SET SERVEROUTPUT ON FORMAT WRAPPED', 'SHOW SERVEROUTPUT', 'SET SERVEROUTPUT OFF', 'SHOW SERVEROUTPUT'));
    expect(out.filter(line => line.startsWith('serveroutput'))).toEqual([
      'serveroutput OFF', 'serveroutput ON SIZE UNLIMITED FORMAT WORD_WRAPPED', 'serveroutput ON SIZE 100000 FORMAT TRUNCATED', 'serveroutput ON SIZE 100000 FORMAT WRAPPED', 'serveroutput OFF',
    ]);
  });
  it('refusals: size out of range, usage, SP2-0158 then SP2-0265', async () => {
    const out = await sql('SET SERVEROUTPUT ON SIZE 1', 'SET SERVEROUTPUT ON SIZE abc', 'SET SERVEROUTPUT ON FORMAT bogus', 'SET SERVEROUTPUT bogus');
    expect(out).toContain('SP2-0547: size option 1 out of range (2000 through 1000000)');
    expect(out.match(/Usage: SET SERVEROUTPUT \{ ON \| OFF \}/g)).toHaveLength(2);
    expect(out).toContain('SP2-0158: unknown SET option "bogus"\nSP2-0265: serveroutput must be set ON or OFF');
  });
  it('WORD_WRAPPED strips and drops empty lines, WRAPPED and TRUNCATED keep them', async () => {
    const body = BLOCK("'  lead'", "''", "'end'");
    expect(lines(await sql('SET SERVEROUTPUT ON FORMAT WORD_WRAPPED', ...body)).slice(0, 2)).toEqual(['lead', 'end']);
    expect(lines(await sql('SET SERVEROUTPUT ON FORMAT WRAPPED', ...body)).slice(0, 3)).toEqual(['  lead', '', 'end']);
    expect(lines(await sql('SET SERVEROUTPUT ON FORMAT TRUNCATED', ...body)).slice(0, 3)).toEqual(['  lead', '', 'end']);
  });
  it('a long line: cut at a blank, in pieces, or truncated', async () => {
    const long = BLOCK("'aaaa bbbb cccc dddd eeee ffff gggg hhhh'");
    const run = (format: string) => sql('SET LINESIZE 30', `SET SERVEROUTPUT ON FORMAT ${format}`, ...long);
    expect(lines(await run('WORD_WRAPPED')).slice(0, 2)).toEqual(['aaaa bbbb cccc dddd eeee ffff', 'gggg hhhh']);
    expect(lines(await run('WRAPPED')).slice(0, 2)).toEqual(['aaaa bbbb cccc dddd eeee ffff', 'gggg hhhh']);
    expect(lines(await run('TRUNCATED')).slice(0, 2)).toEqual(['aaaa bbbb cccc dddd eeee ffff', '']);
  });
  it('the lines come first, without a blank above them, and survive SET FEEDBACK OFF', async () => {
    const out = lines(await sql('SET SERVEROUTPUT ON', ...BLOCK("'one'")));
    expect(out.slice(0, 3)).toEqual(['one', '', 'PL/SQL procedure successfully completed.']);
    const quiet = lines(await sql('SET SERVEROUTPUT ON', 'SET FEEDBACK OFF', ...BLOCK("'one'")));
    expect(quiet).toContain('one');
    expect(quiet).not.toContain('PL/SQL procedure successfully completed.');
  });
  it('a block that writes more than SIZE fails with ORU-10027 after the lines that fitted', async () => {
    const out = await sql('SET SERVEROUTPUT ON SIZE 2000', "BEGIN FOR i IN 1..200 LOOP DBMS_OUTPUT.PUT_LINE('line number ' || i); END LOOP; END;", '/');
    expect(out).toContain('line number 140\n');
    expect(out).not.toContain('line number 141\n');
    expect(out).toContain('ORA-20000: ORU-10027: buffer overflow, limit of 2000 bytes\nORA-06512: at "SYS.DBMS_OUTPUT", line 32');
  });
  it('a DATE reads in NLS_DATE_FORMAT, ORA-00904 quotes each part of a dotted name', async () => {
    const out = await sql('SET SERVEROUTPUT ON', ...BLOCK('SYSDATE'), 'SELECT dbms_output.put_line(1) FROM dual;');
    expect(lines(out).some(line => /^\d\d-[A-Z]{3}-\d\d$/.test(line))).toBe(true);
    expect(out).toContain('ORA-00904: "DBMS_OUTPUT"."PUT_LINE": invalid identifier');
  });
});

describe('DBMS_OUTPUT.GET_LINE and GET_LINES', () => {
  const block = (declare: string, ...statements: string[]) => ['SET SERVEROUTPUT ON', `DECLARE ${declare} BEGIN`, ...statements, 'END;', '/'];
  it('GET_LINE takes one line and the lines it leaves are dropped', async () => {
    const out = lines(await sql(...block('ln VARCHAR2(100); st INTEGER;', "DBMS_OUTPUT.PUT_LINE('one'); DBMS_OUTPUT.PUT_LINE('two'); DBMS_OUTPUT.PUT_LINE('three');", 'DBMS_OUTPUT.GET_LINE(ln, st);', "DBMS_OUTPUT.PUT_LINE('got ' || ln || ' ' || st);")));
    expect(out.slice(0, 2)).toEqual(['got one 0', '']);
    expect(out).not.toContain('two');
  });
  it('GET_LINES fills a DBMS_OUTPUT.CHARARR and counts what it took', async () => {
    const out = lines(await sql(...block('l DBMS_OUTPUT.CHARARR; n INTEGER := 10;', "DBMS_OUTPUT.PUT_LINE('one'); DBMS_OUTPUT.PUT_LINE('two');", 'DBMS_OUTPUT.GET_LINES(l, n);', "DBMS_OUTPUT.PUT_LINE('n=' || n);", "FOR i IN 1..n LOOP DBMS_OUTPUT.PUT_LINE('[' || l(i) || ']'); END LOOP;")));
    expect(out.slice(0, 3)).toEqual(['n=2', '[one]', '[two]']);
  });
  it('GET_LINES asked for fewer lines than there are drops the rest', async () => {
    const out = lines(await sql(...block('l DBMS_OUTPUT.CHARARR; n INTEGER := 2;', "DBMS_OUTPUT.PUT_LINE('a'); DBMS_OUTPUT.PUT_LINE('b'); DBMS_OUTPUT.PUT_LINE('c');", 'DBMS_OUTPUT.GET_LINES(l, n);', "DBMS_OUTPUT.PUT_LINE('n=' || n || ' first=' || l(1) || ' second=' || l(2) || ' count=' || l.COUNT);")));
    expect(out.slice(0, 2)).toEqual(['n=2 first=a second=b count=2', '']);
    expect(out).not.toContain('c');
  });
});
