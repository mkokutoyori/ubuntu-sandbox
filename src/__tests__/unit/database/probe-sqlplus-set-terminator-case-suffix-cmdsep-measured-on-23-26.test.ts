/**
 * Probe - SET and SHOW of SQLTERMINATOR, SQLCASE, SUFFIX, CMDSEP and ARRAYSIZE, and what each one changes, measured on Oracle Free
 * 23.26 (gvenzl/oracle-free, SQL*Plus 23.26): each fixture of fixtures/sqlplus-23.26-set-options was run with
 * `sqlplus -s / as sysdba @script` and kept as captured. 23.26 follows every SP2 message with a
 * `Help: https://docs.oracle.com/error-help/...` line that 19.3 does not print; the simulator announces 19c, so the probe drops
 * those lines from the captures and from nothing else. The upper bound of ARRAYSIZE is the one place where 23.26 and 19c differ:
 * 23.26 answers `(1 through 100000)`, the 19c SQL*Plus reference (SET ARRAYSIZE, "Valid values are 1 to 5000") sets 5000, so no
 * fixture crosses it and the last case pins the 19c bound with the message shape 23.26 prints.
 *
 * What SQL*Plus does. SQLTERMINATOR (SQLT) ends a SQL statement and runs it, alone on a line or at the end of one; OFF leaves only
 * `/` and the blank line that keeps the statement in the buffer; ON puts back `;`; the terminator is also what a SQL*Plus command
 * drops from its end (`prompt hi;` prints `hi;` once the terminator is `!`, `set sqlterminator #` is SP2-0311 while it is `#`).
 * SQLCASE (SQLC, MIX/LO/UP) converts the whole statement, literals and quoted identifiers included, after substitution and before the
 * VERIFY `new` line, and leaves the buffer as typed. SUFFIX (SUF) is the extension SAVE, GET, @ and START add to a name with none,
 * and an empty suffix adds nothing. CMDSEP (CMDS) splits a command line at its character, quotes notwithstanding, drops the empty
 * pieces, and an unknown command ignores the rest of the line (its echo keeps the piece's trailing blanks). A separator or terminator
 * character cannot be alphanumeric or a blank (SP2-0272, also for ESCAPE, DEFINE and HEADSEP), and takes one character only.
 * ARRAYSIZE (ARRAY) takes an integer, and no value at all reads as 0.
 *
 * Discriminated with `git stash`: the 7 cases besides the witness fail before the change (every one of these SET options answered SP2-0158,
 * `;` was the only terminator, `.sql` the only suffix). The witness passes either way: statements ended by `;`, by `/` and by a blank
 * line then `/`, SAVE then @ and START of the saved file with the default suffix, and SET ESCAPE.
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
import { ORACLE_ERRORS, oracleError } from '@/database/oracle/OracleConfig';

const FIXTURES = join(__dirname, 'fixtures', 'sqlplus-23.26-set-options');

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

const run = async (name: string, script: string): Promise<string[]> => {
  server.writeTextFile(`/tmp/${name}.sql`, script);
  return screen(String(await server.executeCommand(`sqlplus -s / as sysdba @/tmp/${name}.sql`)));
};

const runScript = (name: string): Promise<string[]> => run(name, readFileSync(join(FIXTURES, `${name}.sql`), 'utf8'));

describe('SET SQLTERMINATOR, SQLCASE, SUFFIX, CMDSEP and ARRAYSIZE as SQL*Plus applies them', () => {
  it('WITNESS: statements ended by ;, by / and by a blank line then /, SAVE then @ and START, SET ESCAPE', async () => {
    expect(await runScript('witness')).toEqual(expected('witness'));
  });

  it('SHOW of each option, their abbreviations, their values and their refusals', async () => {
    expect(await runScript('show01')).toEqual(expected('show01'));
  });

  it('another terminator ends and runs a statement, OFF leaves / and the blank line, ON puts back ;', async () => {
    expect(await runScript('terminator01')).toEqual(expected('terminator01'));
  });

  it('a SQL*Plus command drops the current terminator from its end, not a semicolon', async () => {
    expect(await runScript('terminator02')).toEqual(expected('terminator02'));
  });

  it('SQLCASE converts the statement after substitution, literals included, and leaves the buffer as typed', async () => {
    expect(await runScript('case01')).toEqual(expected('case01'));
  });

  it('SUFFIX is the extension SAVE, GET, @ and START add to a name with none', async () => {
    expect(await runScript('suffix01')).toEqual(expected('suffix01'));
  });

  it('CMDSEP splits a command line at its character, and an unknown command ignores the rest of the line', async () => {
    expect(await runScript('cmdsep01')).toEqual(expected('cmdsep01'));
  });

  it('ARRAYSIZE takes 1 to 5000 as the 19c reference sets, and no value reads as 0', async () => {
    expect(await run('arraysize', 'set arraysize 0\nset arraysize 5001\nset arraysize\nset arraysize 5000\nshow arraysize\nexit\n')).toEqual([
      oracleError(ORACLE_ERRORS.SP2_0267, 'arraysize', '0', 1, 5000),
      oracleError(ORACLE_ERRORS.SP2_0267, 'arraysize', '5001', 1, 5000),
      oracleError(ORACLE_ERRORS.SP2_0267, 'arraysize', '0', 1, 5000),
      'arraysize 5000',
    ]);
  });
});
