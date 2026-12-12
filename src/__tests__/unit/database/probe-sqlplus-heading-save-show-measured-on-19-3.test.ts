/**
 * Probe - the width a COLUMN HEADING leaves a character or DATE column, the message of SAVE ... REPLACE, and SHOW with an unknown or no
 * option, measured on Oracle Database 19c Enterprise Edition 19.3.0.0.0 (doctorkirk/oracle-19c, SQL*Plus 19.3.0.0.0): each fixture of
 * fixtures/sqlplus-19.3-heading-save-show was run with `sqlplus -s / as sysdba @script` (show01 on standard input) and kept as captured,
 * but for the SYSDATE of heading01, replaced by {DATE} and filled in with the simulator's day in DD-MON-YY, so the case does not hold
 * only on the day of the capture.
 *
 * What 19.3 does. A heading never widens a VARCHAR2, CHAR or DATE column: with no FORMAT, `COLUMN v HEADING 'longheading'` over `'x'`
 * prints `l`, over `'xyz'` `lon`, over SYSDATE `longheadi` (the 9 of DD-MON-YY), each line of a HEADSEP heading cut alike, JUSTIFY
 * RIGHT included; a NUMBER column still grows to its heading. The same holds on Oracle Free 23.26 (measured alongside), so the widening
 * the simulator applied whenever a HEADING was set had no source. `SAVE file REPLACE` prints `Wrote file` whether or not the file
 * existed, APPEND `Appended file to` either way, CREATE `Created file` or SP2-0540. An unknown SHOW option prints SP2-0158 and nothing
 * else (the `Help:` line is a 23.26 addition), and SHOW with no option prints nothing.
 *
 * Discriminated with `git stash`: the 3 cases fail before the change (the heading widened the column, a REPLACE onto a new file said
 * `Created file`, SHOW added the Help line and answered SP2-0158 to a bare SHOW). The witness passes either way: a default heading cut to
 * a one-character column, a HEADING under an explicit FORMAT, a SAVE that creates its file and an unknown SET option.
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

const FIXTURES = join(__dirname, 'fixtures', 'sqlplus-19.3-heading-save-show');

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

const todayInDefaultDateFormat = (): string => {
  const [, day, month, year] = hostNowDate().toUTCString().split(' ');
  return `${day}-${month.toUpperCase()}-${year.slice(2)}`;
};

const expected = (name: string): string[] => screen(readFileSync(join(FIXTURES, `${name}.out`), 'utf8').replaceAll('{DATE}', todayInDefaultDateFormat()));

const runScript = async (name: string): Promise<string[]> => {
  server.writeTextFile(`/tmp/${name}.sql`, readFileSync(join(FIXTURES, `${name}.sql`), 'utf8'));
  return screen(String(await server.executeCommand(`sqlplus -s / as sysdba @/tmp/${name}.sql`)));
};

const runInput = async (name: string): Promise<string[]> => {
  server.writeTextFile(`/tmp/${name}.in`, readFileSync(join(FIXTURES, `${name}.in`), 'utf8'));
  return screen(String(await server.executeCommand(`sqlplus -s / as sysdba < /tmp/${name}.in`)));
};

describe('COLUMN HEADING width, SAVE REPLACE and SHOW as SQL*Plus 19.3 prints them', () => {
  it('WITNESS: a default heading cut to its column, a HEADING under FORMAT, SAVE creating a file, an unknown SET option', async () => {
    expect(await runScript('witness')).toEqual(expected('witness'));
  });

  it('a HEADING is cut to a character or DATE column and still widens a NUMBER column', async () => {
    expect(await runScript('heading01')).toEqual(expected('heading01'));
  });

  it('SAVE REPLACE writes, APPEND appends, CREATE creates or refuses; SET and SHOW of an unknown option', async () => {
    expect(await runScript('save01')).toEqual(expected('save01'));
  });

  it('SHOW of an unknown option prints SP2-0158 alone and SHOW with no option prints nothing', async () => {
    expect(await runInput('show01')).toEqual(expected('show01'));
  });
});
