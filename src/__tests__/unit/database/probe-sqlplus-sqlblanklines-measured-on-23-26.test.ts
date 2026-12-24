/**
 * Probe - SET SQLBLANKLINES and the line that ends a statement, measured on Oracle Free 23.26 (gvenzl/oracle-free, SQL*Plus 23.26):
 * each fixture of fixtures/sqlplus-23.26-sqlblanklines was run with `sqlplus -s / as sysdba @script` and kept as captured. 23.26
 * follows every error with a `Help: https://docs.oracle.com/error-help/...` line that 19.3 does not print; the simulator announces 19c,
 * so the probe drops those lines from the captures and from nothing else. The other messages (SP2-0042, SP2-0158, SP2-0265, ORA-00923,
 * ORA-06550 with `PLS-00103: Encountered the symbol "."`) have the same text in 19c.
 *
 * What SQL*Plus does. SET SQLBL[ANKLINES] ON keeps a blank line inside a SQL statement as an empty buffer line (a line of blanks or a
 * tab becomes empty), so the statement goes on until its terminator, `/` or `.`; OFF (the default) ends the statement at a blank line
 * and keeps it in the buffer. A PL/SQL block keeps its blank lines either way. Blank lines at the end of the buffer stay, whether the
 * buffer is run or kept. SHOW SQLBLANKLINES prints `sqlblanklines ON|OFF`; a missing or wrong value is SP2-0265; SQLB is not an
 * abbreviation (SP2-0158). The `.` that ends a statement or a block must stand in the first column (trailing blanks allowed): an
 * indented `.` is a line of the statement, where an indented `/` still runs it. At command level a `.` in the first column does
 * nothing, an indented one is SP2-0042.
 *
 * Discriminated with `git stash`: the 5 cases fail before the change (SQLBLANKLINES answered SP2-0158 for SET and SHOW, an indented `.`
 * ended the statement, a `.` alone at command level was SP2-0042, trailing blank lines were dropped from the buffer). The witness passes
 * either way: a blank line ending a statement under the default, `/` and `.` in the first column, a PL/SQL block run by `/`.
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

const FIXTURES = join(__dirname, 'fixtures', 'sqlplus-23.26-sqlblanklines');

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

describe('SQLBLANKLINES and the line that ends a statement, as SQL*Plus reads them', () => {
  it('WITNESS: a blank line ends a statement under the default, / and . in the first column, a PL/SQL block run by /', async () => {
    expect(await runScript('witness')).toEqual(expected('witness'));
  });

  it('SET and SHOW SQLBLANKLINES, a blank line kept in a statement, OFF ending it again, the refusals, blank lines of a block', async () => {
    expect(await runScript('blanklines01')).toEqual(expected('blanklines01'));
  });

  it('under ON a ; alone after blank lines, / after a blank line, an indented . as a line, a tab-only line made empty', async () => {
    expect(await runScript('blanklines02')).toEqual(expected('blanklines02'));
  });

  it('blank lines at the end of a block or of a statement stay in the buffer, run or kept', async () => {
    expect(await runScript('blanklines03')).toEqual(expected('blanklines03'));
  });

  it('an indented . is a line of the statement or the block, an indented / runs, trailing blanks after . or / do not matter', async () => {
    expect(await runScript('terminator01')).toEqual(expected('terminator01'));
  });

  it('at command level a . in the first column does nothing, an indented one or one followed by text is SP2-0042', async () => {
    expect(await runScript('terminator02')).toEqual(expected('terminator02'));
  });
});
