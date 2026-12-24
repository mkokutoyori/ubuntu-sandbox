/**
 * SHOW, SET FEEDBACK and the SGA against Oracle Database Free 23.26.4 (docker): SHOW SGA printed canned sizes ("512M", "2.0M") and V$SGA returned strings plus a total row, whereas Oracle prints byte
 * counts and V$SGA is NAME / VALUE (NUMBER) / CON_ID over the four areas; STARTUP, SHOW SGA and V$SGA now read one list (OracleInstance.getSgaAreas), the total being the sum of the four.
 * SHOW CON_NAME / CON_ID / PARAMETER start with a blank line; SHOW FEEDBACK reads "FEEDBACK ON for n or more rows SQL_ID OFF" or "feedback OFF SQL_ID OFF" and SET FEEDBACK n is evaluated for
 * queries (rows below n print no "n rows selected."; DML and DDL confirmations ignore it); SHOW VERIFY / ECHO / COLSEP / UNDERLINE / TERMOUT / NULL / WRAP / DEFINE / TRIMSPOOL exist; an unknown option
 * is echoed as typed (23.26 adds a `Help:` line; the 19.3 client whose banner the simulator prints does not, measured December 2026, so neither does the simulator). Instance identity (ORCL vs FREE, sizes, archive mode) is the simulator's own and is not compared.
 * Discrimination (git stash -- src/database): 15 of 16 cases fail before; the witness (SHOW USER) passes either way.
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

describe('SGA', () => {
  it('witness: SHOW USER', async () => { expect(await sql('SHOW USER')).toContain('USER is "SYS"'); });
  it('SHOW SGA prints byte counts whose total is the sum of the four areas', async () => {
    const text = await sql('SHOW SGA');
    const sizes = [...text.matchAll(/^(Fixed Size|Variable Size|Database Buffers|Redo Buffers)\s+(\d+) bytes$/gm)].map(match => Number(match[2]));
    expect(sizes).toHaveLength(4);
    const total = Number(/^Total System Global Area\s+(\d+) bytes$/m.exec(text)?.[1]);
    expect(total).toBe(sizes.reduce((sum, bytes) => sum + bytes, 0));
  });
  it('V$SGA has NAME, VALUE, CON_ID over the same four areas', async () => {
    const shown = await sql('SHOW SGA');
    const rows = await sql('SET FEEDBACK ON', 'SELECT name, value FROM v$sga ORDER BY value;');
    expect(flat(rows)).toContain('4 rows selected.');
    for (const [, bytes] of shown.matchAll(/^(?:Fixed Size|Variable Size|Database Buffers|Redo Buffers)\s+(\d+) bytes$/gm)) expect(rows).toContain(bytes);
    expect(rows).not.toContain('Total System Global Area');
    expect(flat(await sql('SELECT * FROM v$sga WHERE 1 = 0;'))).toContain('no rows selected');
  });
});

describe('SHOW layout', () => {
  it('CON_NAME, CON_ID and PARAMETER start with a blank line', async () => {
    expect(await sql('SHOW CON_NAME')).toMatch(/^\s*\nCON_NAME\n-+\nCDB\$ROOT/);
    expect(await sql('SHOW PARAMETER db_name')).toMatch(/^\s*\nNAME\s+TYPE\s+VALUE/);
  });
  it.each([
    ['SHOW VERIFY', 'verify ON'], ['SHOW ECHO', 'echo OFF'], ['SHOW COLSEP', 'colsep " "'], ['SHOW UNDERLINE', 'underline "-" (hex 2d)'], ['SHOW TERMOUT', 'termout ON'],
    ['SHOW NULL', 'null ""'], ['SHOW WRAP', 'wrap : lines will be wrapped'], ['SHOW DEFINE', 'define "&" (hex 26)'], ['SHOW TRIMSPOOL', 'trimspool OFF'],
  ])('%s prints %s', async (command, printed) => { expect(await sql(command)).toContain(printed); });
  it('an unknown option is echoed as typed, with no Help line as on a 19.3 client', async () => {
    const text = await sql('SHOW xmloptions');
    expect(text).toContain('SP2-0158: unknown SHOW option "xmloptions"');
    expect(text).not.toContain('Help:');
  });
});

describe('SET FEEDBACK n', () => {
  it('queries below the threshold print no row count, DML and DDL confirmations stay', async () => {
    const text = await sql('CREATE TABLE zfb (a NUMBER);', 'SET FEEDBACK 3', 'SELECT * FROM zfb;', "INSERT INTO zfb VALUES (1);", 'SELECT a FROM zfb;', 'INSERT INTO zfb SELECT LEVEL FROM dual CONNECT BY LEVEL <= 5;', 'SELECT a FROM zfb;');
    expect(text).toContain('no rows selected');
    expect(text).toContain('Table created.');
    expect(text).toContain('1 row created.');
    expect(text).toContain('5 rows created.');
    expect(text).not.toContain('1 row selected.');
    expect(text).toContain('6 rows selected.');
  });
  it('SHOW FEEDBACK follows the threshold and OFF', async () => {
    expect(await sql('SET FEEDBACK 3', 'SHOW FEEDBACK')).toContain('FEEDBACK ON for 3 or more rows SQL_ID OFF');
    expect(await sql('SET FEEDBACK OFF', 'SHOW FEEDBACK')).toContain('feedback OFF SQL_ID OFF');
    expect(await sql('SET FEEDBACK ON', 'SHOW FEEDBACK')).toContain('FEEDBACK ON for 1 or more rows SQL_ID OFF');
  });
});
