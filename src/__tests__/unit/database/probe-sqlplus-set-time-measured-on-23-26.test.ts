/**
 * Probe - SET TIME and SHOW TIME, measured on Oracle Free 23.26 (gvenzl/oracle-free, SQL*Plus 23.26): time01.sql was run with
 * `sqlplus -s / as sysdba @time01.sql < /dev/null` (time01.out) and fed to `sqlplus -L / as sysdba` on its standard input
 * (prompt01.out); witness.sql was fed the same way. The probe drops 23.26's `Help: https://docs.oracle.com/error-help/...` lines, keeps
 * the prompted run from its first prompt on, replaces every clock reading by `<time>` and names the closing banner without its text,
 * the simulator announcing 19c.
 *
 * What SQL*Plus does. SET TIME (abbreviated TIM) takes ON or OFF; anything else, nothing included, answers `SP2-0265: time must be set
 * ON or OFF` and leaves it as it was. SHOW TIME prints `time ON` or `time OFF`. While it is ON every prompt starts with the clock and a
 * blank (`11:55:38 SQL> `), a custom SQLPROMPT included, and under -s no prompt is printed at all.
 *
 * Discriminated with `git stash`: the two cases below the witness fail before the change (SHOW TIME answered `time OFF` whatever the
 * setting: a second `case 'TIME'` written before the real one in the SHOW switch shadowed it). The witness passes either way: the clock
 * in the prompt, the refusal and SHOW TIME while the setting is OFF.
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

const FIXTURES = join(__dirname, 'fixtures', 'sqlplus-23.26-time');

let server: LinuxServer;

beforeEach(() => {
  EquipmentRegistry.getInstance().clear(); resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); resetAllOracleInstances(); Logger.reset();
  server = new LinuxServer('linux-server', 'DB');
});

const CLOCK = /\b\d\d:\d\d:\d\d\b/g;
const CLOSING_BANNER = /Disconnected from .*$/;

const screen = (text: string): string[] =>
  text.replace(/\s+$/, '').split('\n').filter(line => !line.startsWith('Help: https://docs.oracle.com/error-help/')).map(line => line.replace(/\s+$/, ''));

const prompted = (lines: string[]): string[] => {
  const session = lines.slice(lines.findIndex(line => line.startsWith('SQL> ')));
  const closing = session.findIndex(line => CLOSING_BANNER.test(line));
  return session.slice(0, closing + 1).map(line => line.replace(CLOCK, '<time>').replace(CLOSING_BANNER, 'Disconnected from'));
};

const captured = (name: string): string[] => screen(readFileSync(join(FIXTURES, `${name}.out`), 'utf8'));

const run = async (script: string, command: (path: string) => string): Promise<string[]> => {
  server.writeTextFile(`/tmp/${script}.sql`, readFileSync(join(FIXTURES, `${script}.sql`), 'utf8'));
  return screen(String(await server.executeCommand(command(`/tmp/${script}.sql`))));
};

describe('SET TIME and SHOW TIME as SQL*Plus answers them', () => {
  it('WITNESS: the clock in the prompt, the refusal and SHOW TIME while it is OFF', async () => {
    expect(prompted(await run('witness', path => `sqlplus -L / as sysdba < ${path}`))).toEqual(prompted(captured('witness')));
  });

  it('SHOW TIME reads the setting back under -s', async () => {
    expect(await run('time01', path => `sqlplus -s / as sysdba @${path}`)).toEqual(captured('time01'));
  });

  it('the prompted run shows the clock before every prompt and SHOW TIME reads it back', async () => {
    expect(prompted(await run('time01', path => `sqlplus -L / as sysdba < ${path}`))).toEqual(prompted(captured('prompt01')));
  });
});
