/**
 * Probe - SET ESCAPE, SET SCAN and the scan of `&` they share, measured on Oracle Database 19c Enterprise Edition 19.3.0.0.0
 * (doctorkirk/oracle-19c, SQL*Plus 19.3.0.0.0): each fixture of fixtures/sqlplus-19.3-escape was run with `sqlplus -s / as sysdba
 * @script` (the .sql ones) or with its commands on standard input (the .in ones), and its output kept as captured.
 *
 * What 19.3 does. SET ESC[APE] takes one character, ON (which is always `\`, whatever was set before) or OFF; a longer string answers
 * `string "abc" is too long. maximum size is 1 character.`, an empty one SP2-0311, and SHOW ESCAPE prints `escape "\" (hex 5c)` or
 * `escape OFF`. The escape character takes the character after it literally and disappears, before ANY character and not only before
 * the define character (`a\b` is `ab`, `a\\b` is `a\b`, a trailing `\` is dropped), in SQL text, PL/SQL text and SQL*Plus commands
 * alike, and it still works under SET DEFINE OFF; SET SCAN OFF turns off both the escape and the substitution, SHOW SCAN answers
 * `scan ON|OFF`. The scan runs on a command line as it is read (so `set escape \` typed while the escape is `\` reads `set escape ` and
 * answers SP2-0311, and DEFINE, COLUMN, DESCRIBE, ACCEPT, PROMPT and TTITLE all see the scanned text) but leaves INPUT, APPEND and CHANGE
 * as typed, and runs on a SQL statement when it is executed: LIST shows the buffer as typed, VERIFY shows `old`/`new` only for the
 * lines where a variable was replaced. A define character may be followed by blanks before the name (`a & b` reads b); one with no name
 * before the end of the line answers SP2-0317 and stays as typed; one followed by any other character stays as typed with no message.
 *
 * Left out: SHOW ALL (the simulator lists a subset of the 19.3 settings), a COLUMN HEADING wider than a character column (19.3 cuts it
 * to the column), HOST (19.3 runs /bin/sh), the ORA-00933 of a buffer holding a SQL*Plus command, and the 23ai `Help:` line the
 * simulator adds after SP2-0158 — each a gap of its own, recorded or closed apart.
 *
 * Discriminated with `git stash`: the 7 escape cases fail before the change (SET ESCAPE and SET SCAN answered SP2-0158, `\&b` asked for
 * b, `& b` was left as typed, DEFINE and DESCRIBE were not scanned, LIST showed the substituted text). The witness passes either way: a
 * PROMPT with a substitution and a backslash kept in a query while the escape is OFF, which proves the lab runs a script and that the
 * scan left alone what it must not touch.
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

const FIXTURES = join(__dirname, 'fixtures', 'sqlplus-19.3-escape');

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

const expected = (name: string): string[] => screen(readFileSync(join(FIXTURES, `${name}.out`), 'utf8'));

const runScript = async (name: string): Promise<string[]> => {
  server.writeTextFile(`/tmp/${name}.sql`, readFileSync(join(FIXTURES, `${name}.sql`), 'utf8'));
  return screen(String(await server.executeCommand(`sqlplus -s / as sysdba @/tmp/${name}.sql`)));
};

const runInput = async (name: string): Promise<string[]> => {
  server.writeTextFile(`/tmp/${name}.in`, readFileSync(join(FIXTURES, `${name}.in`), 'utf8'));
  return screen(String(await server.executeCommand(`sqlplus -s / as sysdba < /tmp/${name}.in`)));
};

describe('SET ESCAPE and SET SCAN as SQL*Plus 19.3 reads a line', () => {
  it('WITNESS: a PROMPT with a substitution and a backslash kept in a query while the escape is OFF', async () => {
    expect(await runScript('witness')).toEqual(expected('witness'));
  });

  it('SET ESCAPE and SHOW ESCAPE: a character, ON, OFF, a quoted character, too long, empty; the escape before any character', async () => {
    expect(await runScript('escape01')).toEqual(expected('escape01'));
  });

  it('the escape under another define character and under DEFINE OFF, in TTITLE and DEFINE, and set escape \\ read through itself', async () => {
    expect(await runScript('escape02')).toEqual(expected('escape02'));
  });

  it('the escape in SQL and PL/SQL text, LIST keeps the buffer as typed, SCAN OFF turns the escape off, ON is always the backslash', async () => {
    expect(await runScript('escape03')).toEqual(expected('escape03'));
  });

  it('VERIFY shows only the lines with a variable, a DEFINE value is scanned, a trailing escape in a statement', async () => {
    expect(await runScript('escape04')).toEqual(expected('escape04'));
  });

  it('a define character followed by blanks reads the next name; SHOW SCAN and SET SCAN; a positional variable is asked for', async () => {
    expect(await runInput('escape05')).toEqual(expected('escape05'));
  });

  it('a define character with no name answers SP2-0317 at the end of a line and nothing before another character', async () => {
    expect(await runInput('escape06')).toEqual(expected('escape06'));
  });

  it('COLUMN, DESCRIBE, EXEC and ACCEPT see the scanned text; INPUT, APPEND and CHANGE keep the line as typed', async () => {
    expect(await runInput('escape07')).toEqual(expected('escape07'));
  });
});
