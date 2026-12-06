/**
 * SQL*Plus report formatting against Oracle Database Free 23.26.4 (docker): a COLUMN HEADING is cut at the heading separator (SET HEADSEP, '|' by default) into several lines, bottom-aligned, with the underline under the last one; the separator
 * in force when the COLUMN command is typed decides the cut; JUSTIFY LEFT|CENTER|RIGHT places the heading; a numeric COLUMN FORMAT is one character wider than its digits (the sign); SET RECSEP WRAP|EACH|OFF and RECSEPCHAR print a separator
 * line after wrapped rows or every row; SET UNDERLINE and HEADSEP read a quoted character; SET SPACE n separates columns by n blanks; SHOW and the SP2-0158/0267/0268/0311 refusals follow the client.
 * Not closed (TODO.md): BREAK, COMPUTE, TTITLE, BTITLE, TRIMOUT, TAB, NEW_VALUE page interplay.
 * Discrimination (git stash -- src/database): 7 of 8 cases fail before; the witness (a plain wrapped column) passes either way.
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
const trimmed = (text: string) => text.split('\n').map(line => line.trimEnd());
const LAB = ['CREATE TABLE rp (a NUMBER, nm VARCHAR2(30));', "INSERT INTO rp VALUES (1,'abcdefghijklmnopqrstuvwxyz');", "INSERT INTO rp VALUES (2,'short');", 'SET LINESIZE 40', 'SET FEEDBACK OFF', "COLUMN nm FORMAT a10 HEADING 'Long|Name'"];

describe('column headings', () => {
  it('witness: a plain wrapped column', async () => {
    expect(trimmed(await sql(...LAB, 'SELECT a, nm FROM rp ORDER BY a;'))).toContain('         1 abcdefghij');
  });
  it('a heading is cut at the heading separator and the last line sits on the underline', async () => {
    expect(trimmed(await sql(...LAB, 'SELECT a, nm FROM rp ORDER BY a;')).join('\n')).toContain('           Long\n         A Name\n---------- ----------');
  });
  it('the separator in force when COLUMN HEADING was typed decides, whatever SET HEADSEP says later', async () => {
    const out = trimmed(await sql(...LAB, "SET HEADSEP '!'", "COLUMN nm HEADING 'Long!Name'", 'SET HEADSEP OFF', 'SELECT a, nm FROM rp;')).join('\n');
    expect(out).toContain('           Long\n         A Name');
  });
  it('JUSTIFY CENTER and a numeric format one character wider than its digits', async () => {
    const out = trimmed(await sql(...LAB, 'SET HEADSEP OFF', "COLUMN a HEADING 'x|y' FORMAT 999 JUSTIFY CENTER", 'SELECT a FROM rp;')).join('\n');
    expect(out).toContain('x|y\n""""'.replace(/"/g, '-'));
    expect(out).toContain('   1');
  });
});

describe('record separators and quoted characters', () => {
  it('RECSEP EACH prints the separator line under every row, WRAP only under a wrapped row', async () => {
    const each = trimmed(await sql(...LAB, 'SET RECSEP EACH', "SET RECSEPCHAR '*'", 'SELECT a, nm FROM rp ORDER BY a;')).join('\n');
    expect(each).toContain(`uvwxyz\n${'*'.repeat(40)}\n         2 short\n${'*'.repeat(40)}`);
    const wrap = trimmed(await sql(...LAB, 'SET RECSEP WRAP', "SET RECSEPCHAR '*'", 'SELECT a, nm FROM rp ORDER BY a;')).join('\n');
    expect(wrap).toContain(`uvwxyz\n${'*'.repeat(40)}\n         2 short`);
    expect(wrap.endsWith(`2 short`) || !wrap.includes(`short\n${'*'.repeat(40)}`)).toBe(true);
  });
  it('SET UNDERLINE accepts a quoted character', async () => {
    expect(await sql(...LAB, "SET UNDERLINE '\"'", 'SELECT a FROM rp;')).toContain('""""""""""');
  });
  it('SET SPACE n separates the columns by n blanks', async () => {
    expect(trimmed(await sql(...LAB, 'SET SPACE 4', 'SELECT a, nm FROM rp ORDER BY a;'))).toContain('----------    ----------');
  });
  it('SHOW and the refusals of the new options', async () => {
    const out = await sql('SHOW HEADSEP', 'SHOW RECSEP', 'SHOW SPACE', 'SET RECSEP x', 'SET SPACE 11', 'SET SPACE x', 'SET HEADSEP', 'SET HEADSEP "ab"', 'SET HEADSEP OFF', 'SHOW HEADSEP');
    expect(out).toContain('headsep "|" (hex 7c)');
    expect(out).toContain('recsep WRAP');
    expect(out).toContain('space 1');
    expect(out).toContain('SP2-0158: unknown SET recsep option "x"');
    expect(out).toContain('SP2-0267: space option 11 out of range (0 through 10)');
    expect(out).toContain('SP2-0268: space option not a valid number');
    expect(out).toContain('SP2-0311: string expected but not found');
    expect(out).toContain('maximum size is 1 character.');
    expect(out).toContain('headsep OFF');
  });
});
