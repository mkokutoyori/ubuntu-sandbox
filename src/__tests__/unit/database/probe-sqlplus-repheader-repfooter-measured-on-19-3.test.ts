/**
 * Probe - REPHEADER and REPFOOTER as SQL*Plus prints them. rep01 and rep02 were run on Oracle Database 19c Enterprise Edition
 * 19.3.0.0.0 (doctorkirk/oracle-19c, SQL*Plus 19.3.0.0.0) with `sqlplus -s / as sysdba @script` and kept as captured, the old-form
 * date of rep01 replaced by {DATE}. The 19.3 image was lost afterwards; rep03 to rep06 and the witness were run the same way on
 * Oracle Free 23.26 (gvenzl/oracle-free) with its `Help:` lines removed, after the three 19.3 scripts of this battery had been run on
 * both and found identical but for those lines (23.26 adds them, 19.3 does not). rep03 is the third 19.3 script without its
 * `repheader left 'a' page` case, recorded in TODO.md.
 *
 * What SQL*Plus does. A report title has no old form: a single word or quoted string prints at the left, and the listing shows the
 * text as typed, quotes included; undefined, it lists `repheader OFF and is NULL`. A leading PAGE sets the title's page flag (listed
 * as `ON page`) and `repheader page` alone sets it with ON over the current text; the flag is taken from the command before the text
 * is parsed, so a command refused for its text clears it unless it began with PAGE, ON and OFF keep it. The header prints once,
 * after the top title of page 1 and before the column headings, and counts against that page; with PAGE it fills page 1 alone,
 * padded to the bottom title, and the data start on page 2. The footer prints after the last row and costs its lines plus one;
 * when that does not fit, a new page with its headings carries it, its SQL.PNO still the last data page; with PAGE it fills a last
 * page alone, without column headings. NEW_VALUE gives the header the first row and the footer the last. Neither prints for
 * `no rows selected` nor under PAGESIZE 0; REPH and REPF abbreviate both commands and SHOW. BREAK ... SKIP PAGE and the COMPUTE lines
 * of BREAK ON REPORT keep these rules: each break page carries the titles, the footer follows the report total and moves to a page of
 * its own when the total leaves it no room.
 *
 * Discriminated with `git stash`: the 6 cases fail before the change (REPHEADER and REPFOOTER were unknown commands, SP2-0734).
 * The witness passes either way: TTITLE and BTITLE paging twelve rows with SQL.PNO, then a plain query, in the same lab.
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

const FIXTURES = join(__dirname, 'fixtures', 'sqlplus-19.3-repheader');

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
  const [weekday, day, month] = hostNowDate().toUTCString().split(' ');
  return `${weekday.slice(0, 3)} ${month} ${day.padStart(2, '0')}`;
};

const expected = (name: string): string[] => screen(readFileSync(join(FIXTURES, `${name}.out`), 'utf8').replaceAll('{DATE}', oldFormDate()));

const runScript = async (name: string): Promise<string[]> => {
  server.writeTextFile(`/tmp/${name}.sql`, readFileSync(join(FIXTURES, `${name}.sql`), 'utf8'));
  return screen(String(await server.executeCommand(`sqlplus -s / as sysdba @/tmp/${name}.sql`)));
};

describe('REPHEADER and REPFOOTER as SQL*Plus 19.3 prints them', () => {
  it('WITNESS: TTITLE and BTITLE page twelve rows with SQL.PNO, then a query with both off', async () => {
    expect(await runScript('witness')).toEqual(expected('witness'));
  });

  it('a single quoted text, the listings, OFF, alignment with SKIP, a PAGE header, and a PAGE header under old-form titles', async () => {
    expect(await runScript('rep01')).toEqual(expected('rep01'));
  });

  it('SQL.PNO in a header and in a footer pushed to a page of its own, PAGE header and footer with titles, no rows, abbreviations', async () => {
    expect(await runScript('rep02')).toEqual(expected('rep02'));
  });

  it('a bare word, PAGE over the current text, SKIP and BOLD, refused texts, a substitution variable, PAGESIZE 0 and NEW_VALUE', async () => {
    expect(await runScript('rep03')).toEqual(expected('rep03'));
  });

  it('ON and OFF keep the page flag, a refused text clears it, a PAGE footer prints alone after the data', async () => {
    expect(await runScript('rep04')).toEqual(expected('rep04'));
  });

  it('every refusal of a text clears the page flag unless the command began with PAGE', async () => {
    expect(await runScript('rep05')).toEqual(expected('rep05'));
  });

  it('BREAK SKIP PAGE and BREAK ON REPORT with COMPUTE under titles and report titles', async () => {
    expect(await runScript('rep06')).toEqual(expected('rep06'));
  });
});
