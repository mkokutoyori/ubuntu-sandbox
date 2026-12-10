/**
 * SQL*Plus COLUMN against Oracle Database Free 23.26.4 (docker): a bare COLUMN lists every definition, the last defined first, as `COLUMN<TAB> name ON|OFF` then HEADING / FORMAT / NULL / OLD_VALUE / NEW_VALUE lines and one flags line
 * (JUSTIFY, PRINT|NOPRINT, wrap|word_wrap|truncate) ending with a blank; `COLUMN name` lists one (SP2-0046 when it is not defined); COLUMN name OFF keeps the definition but stops applying it; COLUMN name NULL 'x' prints x for a null
 * of that column only; TRUNCATED cuts, WRAPPED cuts in pieces of the width, WORD_WRAPPED breaks at blanks; LIKE copies another definition; a command line that ends with `-` continues on the next one (`prompt ---` + `column x`).
 * Not closed (TODO.md): FOLD_BEFORE / FOLD_AFTER, OLD_VALUE (listed but no BREAK-driven value is stored), the default of the column of a numeric expression.
 * Discrimination (git stash -- src/database): 7 of 8 cases fail before; the witness (a column with FORMAT) passes either way.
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

describe('COLUMN', () => {
  it('witness: FORMAT sets the width', async () => {
    expect(lines(await sql("COLUMN nm FORMAT a5", "SELECT 'abcdefgh' nm FROM dual;"))).toContain('abcde');
  });
  it('lists the definitions, the last one first, one block each', async () => {
    const out = lines(await sql('CLEAR COLUMNS', 'COLUMN x FORMAT a5', "COLUMN z FORMAT 999,999.99 HEADING Zed NULL 'n/a' NEW_VALUE zv OLD_VALUE zo", "COLUMN y HEADING 'A|B' JUSTIFY center NOPRINT", 'COLUMN w FORMAT a10 TRUNCATED', 'COLUMN')).join('\n');
    expect(out).toContain("COLUMN\t w ON\nFORMAT\t a10\ntruncate\n\nCOLUMN\t y ON\nHEADING  'A|B' headsep '|'\nJUSTIFY center NOPRINT\n\nCOLUMN\t z ON\nHEADING  'Zed'\nFORMAT\t 999,999.99\nNULL\t 'n/a'\nOLD_VALUE zo\nNEW_VALUE zv\n\nCOLUMN\t x ON\nFORMAT\t a5");
  });
  it('lists one definition, or refuses an unknown one', async () => {
    const out = await sql('COLUMN x FORMAT a5', 'COLUMN x', 'COLUMN nonexist', 'COLUMN x CLEAR', 'COLUMN x');
    expect(lines(out)).toContain('FORMAT\t a5');
    expect(out).toContain("SP2-0046: COLUMN 'nonexist' not defined");
    expect(out.match(/SP2-0046/g)).toHaveLength(2);
  });
  it('OFF keeps the definition and stops applying it', async () => {
    const out = lines(await sql('COLUMN nm FORMAT a3', 'COLUMN nm OFF', "SELECT 'abcdefgh' nm FROM dual;", 'COLUMN nm'));
    expect(out).toContain('abcdefgh');
    expect(out).toContain('COLUMN\t nm OFF');
    expect(out).toContain('FORMAT\t a3');
  });
  it('NULL belongs to the column', async () => {
    const out = lines(await sql("COLUMN a NULL 'n/a'", 'SELECT NULL a, NULL b FROM dual;')).join('\n');
    expect(out).toContain('A B\n- -\nn\n/\na');
  });
  it('TRUNCATED, WRAPPED and WORD_WRAPPED', async () => {
    const cut = lines(await sql('COLUMN nm FORMAT a3 TRUNCATED', "SELECT 'Adams' nm FROM dual;"));
    expect(cut).toContain('Ada');
    expect(cut).not.toContain('ms');
    expect(lines(await sql('COLUMN nm FORMAT a3 WRAPPED', "SELECT 'Adams' nm FROM dual;"))).toEqual(expect.arrayContaining(['Ada', 'ms']));
    expect(lines(await sql('COLUMN x FORMAT a4 WORD_WRAPPED', "SELECT 'ab cd ef gh' x FROM dual;"))).toEqual(expect.arrayContaining(['ab', 'cd', 'ef', 'gh']));
  });
  it('LIKE copies a definition', async () => {
    const out = lines(await sql('COLUMN x FORMAT a5', 'COLUMN t LIKE x', 'COLUMN t'));
    expect(out).toContain('FORMAT\t a5');
  });
  it('a command line ending with - continues on the next line', async () => {
    const out = lines(await sql('PROMPT ----', 'PROMPT after'));
    expect(out).toContain('--- PROMPT after');
  });
});
