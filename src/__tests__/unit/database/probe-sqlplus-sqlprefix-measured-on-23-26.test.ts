/**
 * Probe - SET SQLPREFIX and a line that starts with the SQL*Plus prefix character, measured on Oracle Free 23.26 (gvenzl/oracle-free,
 * SQL*Plus 23.26): each fixture of fixtures/sqlplus-23.26-sqlprefix was run with `sqlplus -s / as sysdba @script` and kept as
 * captured. 23.26 follows every SP2 message with a `Help: https://docs.oracle.com/error-help/...` line that 19.3 does not print; the
 * simulator announces 19c, so the probe drops those lines from the captures and from nothing else. The 19c SQL*Plus reference (SET
 * SQLPREFIX) describes the same: "While you are entering a SQL command or PL/SQL block, you can enter a SQL*Plus command on a separate
 * line, prefixed by the SQL*Plus prefix character. SQL*Plus will execute the command immediately without affecting the SQL command or
 * PL/SQL block that you are entering."
 *
 * What SQL*Plus does. A line whose first column is the prefix (`#` by default) loses it and is run as a command line: in the middle of a
 * statement or of a PL/SQL block the command runs at once (PROMPT, SHOW, SET PAGESIZE that then applies to the statement, LIST that
 * shows the lines entered so far) and the statement goes on, the prefixed line never entering the buffer; `#` alone does nothing; `#/`
 * runs the lines entered so far and ends the statement, so the next line is a command of its own; at command level the rest of the line
 * is an ordinary line (`#select ... ;` runs, `#zork` is SP2-0042 on `zork`). An indented `#` is not a prefix. SET SQLPRE[FIX] takes
 * one character that is not alphanumeric or a blank, OFF (the line is then plain SQL text) and ON (back to `#`). SQLP is the shortest
 * abbreviation of SQLPROMPT, so `set sqlpr #` changes the prompt and not the prefix.
 *
 * Discriminated with `git stash`: the 2 cases fail before the change (SQLPREFIX answered SP2-0158 and a `#` line went into the
 * statement). The witness passes either way: statements ended by `/` and by `.`, LIST of the buffer, a PROMPT whose text holds `#`, and
 * SHOW SQLPROMPT.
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

const FIXTURES = join(__dirname, 'fixtures', 'sqlplus-23.26-sqlprefix');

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

const expected = (name: string): string[] =>
  screen(readFileSync(join(FIXTURES, `${name}.out`), 'utf8').split('\n').filter(line => !line.startsWith('Help: https://docs.oracle.com/error-help/')).join('\n'));

const runScript = async (name: string): Promise<string[]> => {
  server.writeTextFile(`/tmp/${name}.sql`, readFileSync(join(FIXTURES, `${name}.sql`), 'utf8'));
  return screen(String(await server.executeCommand(`sqlplus -s / as sysdba @/tmp/${name}.sql`)));
};

describe('SQLPREFIX as SQL*Plus applies it', () => {
  it('WITNESS: statements ended by / and by ., LIST, a PROMPT holding #, SHOW SQLPROMPT', async () => {
    expect(await runScript('witness')).toEqual(expected('witness'));
  });

  it('SET and SHOW SQLPREFIX, and a prefixed line runs at once inside a statement or a block, the statement going on', async () => {
    expect(await runScript('prefix01')).toEqual(expected('prefix01'));
  });

  it('OFF keeps the line in the statement, ON puts back #, #/ runs the lines entered so far, at command level the rest is a line', async () => {
    expect(await runScript('prefix02')).toEqual(expected('prefix02'));
  });
});
