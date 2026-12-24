/**
 * Probe - SET CONCAT, the character that ends a substitution variable name, measured on Oracle Free 23.26 (gvenzl/oracle-free, SQL*Plus
 * 23.26): each fixture of fixtures/sqlplus-23.26-concat was run with `sqlplus -s / as sysdba @script < /dev/null` and kept as captured.
 * 23.26 follows every SP2 message with a `Help: https://docs.oracle.com/error-help/...` line that 19.3 does not print; the simulator
 * announces 19c, so the probe drops those lines from the captures and from nothing else. The 19c SQL*Plus reference describes the same
 * option: SET CON[CAT] {. | c | ON | OFF}, "Sets the character used to terminate a substitution variable reference".
 *
 * What SQL*Plus does. After a substitution variable name the CONCAT character (`.` by default) is consumed, so `&v.x` reads v then x
 * and `&v..y` keeps one `.`; under another character (`set concat +`) that character is consumed and a `.` stays in the text; under
 * OFF nothing is consumed; ON goes back to `.`. SHOW CONCAT prints `concat "." (hex 2e)` or `concat OFF`. CON is the shortest
 * abbreviation. The value is one character that is neither alphanumeric nor a blank (SP2-0272), a longer one is "string ... is too
 * long", a missing one SP2-0311.
 *
 * Discriminated with `git stash`: the CONCAT case fails before the change (SET and SHOW CONCAT answered SP2-0158 and the scanner always
 * consumed a `.`). The witness passes either way: `&v.x` and `&v..y` under the default, with VERIFY on and off.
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

const FIXTURES = join(__dirname, 'fixtures', 'sqlplus-23.26-concat');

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

describe('SET CONCAT as SQL*Plus applies it', () => {
  it('WITNESS: &v.x and &v..y under the default concatenation character, with VERIFY on and off', async () => {
    expect(await runScript('witness')).toEqual(expected('witness'));
  });

  it('SET and SHOW CONCAT, another character, OFF and ON, the abbreviations and the refusals', async () => {
    expect(await runScript('concat01')).toEqual(expected('concat01'));
  });
});
