/**
 * Probe - TTITLE and BTITLE, the page they lay out, and the DEFINE variables they read, measured on Oracle Database 19c Enterprise
 * Edition 19.3.0.0.0 (doctorkirk/oracle-19c, SQL*Plus 19.3.0.0.0): each fixture script of fixtures/sqlplus-19.3-titles was run with
 * `sqlplus -s / as sysdba @script` (titles10 with its commands on standard input) and its output kept as captured, the old-form date
 * (`Fri Dec 11`) replaced by {DATE}. The 19c reference pages TTITLE, BTITLE and "TTI[TLE] text (obsolete old form)" were read alongside.
 *
 * What 19.3 does. A title whose argument is a single word or a single quoted string is the old form: the top title is the date
 * (TO_CHAR 'Dy Mon DD' in the session language) on the left, `_page` (default `page &P4`) on the right, the text centred with the
 * remainder rounded down and cut at HEADSEP, then a blank line; the bottom title is a blank line and the centred text. Any other argument
 * is the new form: LE[FT], CE[NTER], R[IGHT], S[KIP] [n] are abbreviable, COL, TAB, BOLD and FORMAT are not; CENTER rounds the remainder
 * up, items are aligned as a group up to the next LEFT, CENTER, RIGHT, COL or SKIP, the line is a LINESIZE buffer that COL, a negative TAB
 * and LEFT overwrite, SKIP returns to the left, BOLD repeats the bold items on two more lines and adds a blank one, FORMAT applies to
 * numbers and to character variables, never to a quoted constant. A bare word is SQL.PNO, SQL.LNO, SQL.SQLCODE, SQL.USER, SQL.RELEASE,
 * a DEFINE variable, or else itself. The titles and the NEWPAGE lines count in PAGESIZE, the last page is filled before the bottom
 * title, the page number starts again at 1 for each query, a top title reads NEW_VALUE from the first row of its page and a bottom title
 * OLD_VALUE from the last one; PRINT shows the titles, DESCRIBE and `no rows selected` do not. With no title defined, `TTITLE ON` centres
 * the text of the statement. The listing is `ttitle ON and is the following n characters:` and the text as typed, after `&` substitution.
 * A NEW_VALUE, OLD_VALUE or ACCEPT ... NUMBER variable is a NUMBER: DEFINE lists it unquoted, NUMWIDTH wide, with `(NUMBER)`.
 *
 * Left out of the scripts, because they do not differ in the titles: SET ESCAPE (unknown to the simulator, `SET DEFINE OFF` is used to
 * define `_page`), the date in French (19.3 converts `Déc.` to `Dec.` for an NLS_LANG left unset, the simulator keeps the accent) and the
 * 19c text of ORA-00942 (the simulator prints the 23ai one).
 *
 * Discriminated with `git stash`: the 10 title cases fail before the change (TTITLE and BTITLE answered SP2-0734, OLD_VALUE was never set
 * and every DEFINE listed as CHAR). The witness passes either way: a PROMPT with a substitution, a query and a CHAR DEFINE, which proves
 * the lab runs a script and that the substitution shared with TTITLE still serves PROMPT.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { readFileSync } from 'fs';
import { join } from 'path';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { resetCounters, MACAddress } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';
import { EquipmentRegistry } from '@/network/equipment/EquipmentRegistry';
import { resetAllOracleInstances } from '@/terminal/commands/database';
import { hostNowDate } from '@/database/oracle/time/OracleHostClock';

const FIXTURES = join(__dirname, 'fixtures', 'sqlplus-19.3-titles');
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

let server: LinuxServer;

beforeEach(() => {
  EquipmentRegistry.getInstance().clear(); resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); resetAllOracleInstances(); Logger.reset();
  server = new LinuxServer('linux-server', 'DB');
});

const expandTabs = (line: string): string => {
  let expanded = '';
  for (const character of line) expanded += character === '\t' ? ' '.repeat(8 - (expanded.length % 8)) : character;
  return expanded.replace(/\s+$/, '');
};

const screen = (text: string): string[] => text.replace(/\s+$/, '').split('\n').map(expandTabs);

const oldFormDate = (): string => {
  const now = hostNowDate();
  return `${DAYS[now.getUTCDay()]} ${MONTHS[now.getUTCMonth()]} ${String(now.getUTCDate()).padStart(2, '0')}`;
};

const expected = (name: string): string[] => screen(readFileSync(join(FIXTURES, `${name}.out`), 'utf8').replaceAll('{DATE}', oldFormDate()));

const runScript = async (name: string): Promise<string[]> => {
  server.writeTextFile(`/tmp/${name}.sql`, readFileSync(join(FIXTURES, `${name}.sql`), 'utf8'));
  return screen(String(await server.executeCommand(`sqlplus -s / as sysdba @/tmp/${name}.sql`)));
};

const runInput = async (name: string): Promise<string[]> => {
  server.writeTextFile(`/tmp/${name}.in`, readFileSync(join(FIXTURES, `${name}.in`), 'utf8'));
  return screen(String(await server.executeCommand(`sqlplus -s / as sysdba < /tmp/${name}.in`)));
};

describe('TTITLE and BTITLE as SQL*Plus 19.3 lays them out', () => {
  it('WITNESS: a PROMPT with a substitution, a query and a CHAR DEFINE', async () => {
    expect(await runScript('witness')).toEqual(expected('witness'));
  });

  it('the old form above and below the rows, and the listings', async () => {
    expect(await runScript('titles01')).toEqual(expected('titles01'));
  });

  it('the new form: centring, groups, COL, TAB, FORMAT, SQL variables, DEFINE variables, BOLD, a multi-word title', async () => {
    expect(await runScript('titles02')).toEqual(expected('titles02'));
  });

  it('_page, HEADSEP, overwriting, truncation, PAGESIZE 0, HEADING OFF, page numbers, NEW_VALUE and OLD_VALUE per page, errors', async () => {
    expect(await runScript('titles03')).toEqual(expected('titles03'));
  });

  it('TTITLE ON with no title, BOLD over lines, FORMAT A on a variable, NEWPAGE, SQL.LNO and SQL.SQLCODE, NUMFORMAT and NUMWIDTH', async () => {
    expect(await runScript('titles04')).toEqual(expected('titles04'));
  });

  it('TAB, SKIP and COL followed by a word, a trailing CENTER, ON and OFF inside a title', async () => {
    expect(await runScript('titles05')).toEqual(expected('titles05'));
  });

  it('FORMAT with no model keeps the title only after a printed item; TAB before a quoted string is refused', async () => {
    expect(await runScript('titles06')).toEqual(expected('titles06'));
  });

  it('NEW_VALUE and OLD_VALUE of a number are NUMBER variables, NUMWIDTH wide in DEFINE and in a title', async () => {
    expect(await runScript('titles07')).toEqual(expected('titles07'));
  });

  it('abbreviations, doubled quotes, an old-form word that is also a variable, FORMAT A on SQL.USER, SHOW TTI', async () => {
    expect(await runScript('titles08')).toEqual(expected('titles08'));
  });

  it('PRINT shows the titles, DESCRIBE does not; a single keyword is an old-form title; FORMAT with a bad model prints #', async () => {
    expect(await runScript('titles09')).toEqual(expected('titles09'));
  });

  it('ACCEPT ... NUMBER defines a NUMBER, and &variable of a NUMBER is NUMWIDTH wide', async () => {
    expect(await runInput('titles10')).toEqual(expected('titles10'));
  });
});
