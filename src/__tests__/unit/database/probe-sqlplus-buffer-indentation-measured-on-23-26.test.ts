/**
 * Probe - the SQL buffer keeps the indentation of every line as typed, measured on Oracle Free 23.26 (gvenzl/oracle-free, SQL*Plus
 * 23.26): each fixture of fixtures/sqlplus-23.26-buffer-indent was run with `sqlplus -s / as sysdba @script` and kept as captured.
 * 23.26 follows every error with a `Help: https://docs.oracle.com/error-help/...` line that 19.3 does not print; the simulator
 * announces 19c, so the probe drops those lines from the captures and from nothing else. Every message of these fixtures (ORA-00904,
 * ORA-00936, ORA-06550, PLS-00201) has the same text in 19c. The screen is compared with tabs expanded to 8 columns.
 *
 * What SQL*Plus does. A line of a SQL statement or of a PL/SQL block enters the buffer with its leading blanks and tabs, the first line
 * included, and without its trailing blanks; the blanks before a closing `;` stay (`... dual   ;` lists `... dual   `), and a `;` alone
 * on an indented line leaves that line in the buffer. LIST, SAVE, GET, the VERIFY old/new lines and the echo of a failing line show the
 * indentation, and the server receives it, so an error column counts it. The `*` under the echoed line copies every tab of the line
 * before the error column and puts a blank for every other character, so it stays under the error once tabs are expanded. A tab after
 * the first keyword of a statement (`select<TAB>zzz`) still makes it a statement. INPUT drops the blanks after the command word, APPEND
 * keeps all but the first.
 *
 * Discriminated with `git stash`: the 5 indentation cases fail before the change (every buffer line was trimmed, so LIST, SAVE and
 * VERIFY lost the indentation, an error column was off by it, the `*` ignored the tabs, and `select<TAB>zzz` was SP2-0734). The witness
 * passes either way: a statement and a block typed without indentation, LIST, SAVE and the echo of an error on a continuation line.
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

const FIXTURES = join(__dirname, 'fixtures', 'sqlplus-23.26-buffer-indent');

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

describe('the SQL buffer keeps the indentation as SQL*Plus does', () => {
  it('WITNESS: a statement and a block typed without indentation, LIST, SAVE, the echo of an error on a continuation line', async () => {
    expect(await runScript('witness')).toEqual(expected('witness'));
  });

  it('LIST shows the leading blanks and tabs of every line, and the echo of an error keeps them under the column the server counts', async () => {
    expect(await runScript('indent01')).toEqual(expected('indent01'));
  });

  it('trailing blanks go, blanks before ; stay, an indented first line, SAVE writes the indentation, a ; alone leaves its line', async () => {
    expect(await runScript('indent02')).toEqual(expected('indent02'));
  });

  it('the * copies the tabs of the echoed line, with SET TAB ON and OFF, and a tab after SELECT still starts a statement', async () => {
    expect(await runScript('indent03')).toEqual(expected('indent03'));
  });

  it('GET reads the indentation back, INPUT drops the blanks after the command word, APPEND keeps all but the first', async () => {
    expect(await runScript('indent04')).toEqual(expected('indent04'));
  });

  it('VERIFY lists the indented old and new lines, and a PL/SQL block keeps the indentation of its first line', async () => {
    expect(await runScript('indent05')).toEqual(expected('indent05'));
  });
});
