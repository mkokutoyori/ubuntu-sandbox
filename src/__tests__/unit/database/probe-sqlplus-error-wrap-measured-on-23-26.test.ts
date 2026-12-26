/**
 * Probe - SQL*Plus folds each line of an error message at LINESIZE. Measured with SQL*Plus 23.26 against Oracle Free 23.26
 * (fixtures/sqlplus-23.26-error-wrap, run with `sqlplus -s / as sysdba @script < /dev/null`).
 *
 * A message line shorter than LINESIZE is printed as it is; a longer line is cut at the last blank
 * among its first LINESIZE characters, the blank dropped (`... w18 w19` of exactly 80 characters ends `w18` and puts `w19` on
 * the next line). A word with no blank in the first LINESIZE characters is cut into pieces of LINESIZE characters, and the
 * words that follow are appended to its last piece (`"NOSUCH_COLUMN_LONG_ENOUGH_TO_` / `WRAP": invalid identifier` at
 * LINESIZE 30). SET WRAP OFF changes nothing, and an SP2- message is never folded.
 *
 * SQL*Plus 19.3, the version simulated, prints whole the line of exactly LINESIZE characters that 23.26 cuts (measured with the same RAISE_APPLICATION_ERROR,
 * see probe-sqlplus-error-message-as-wide-as-the-line): `wholeOn19` joins the two pieces of that one line of the capture.
 *
 * One reduction: the `Help:` line 23ai adds after a message is dropped (19c prints none), with its pieces when it was folded
 * after an ORA- message at a small LINESIZE (a bare `Help:` followed by the URL cut into pieces, up to the blank line).
 *
 * Discriminated with `git stash`: the case below the witness fails before the change (a word longer than LINESIZE stayed whole,
 * so an 86-character RAISE_APPLICATION_ERROR text ran past the line). The witness passes either way: blank-separated messages
 * at LINESIZE 80, 40 and 200, a 40-character word at LINESIZE 40, WRAP OFF and an unfolded SP2-0734.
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

const FIXTURES = join(__dirname, 'fixtures', 'sqlplus-23.26-error-wrap');

let server: LinuxServer;

beforeEach(() => {
  EquipmentRegistry.getInstance().clear(); resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); resetAllOracleInstances(); Logger.reset();
  server = new LinuxServer('linux-server', 'db1', 0, 0);
  server.powerOn();
});

const withoutHelp = (lines: string[]): string[] => {
  const kept: string[] = [];
  let foldedHelp = false;
  for (const line of lines) {
    if (line === 'Help:') foldedHelp = true;
    else if (line === '') foldedHelp = false;
    if (!foldedHelp && !line.startsWith('Help: https://docs.oracle.com/error-help/')) kept.push(line);
  }
  return kept;
};

const screen = (text: string): string[] => withoutHelp(text.replace(/\s+$/, '').split('\n').map(line => line.replace(/ +$/, '')));

const captured = (name: string): string[] => screen(readFileSync(join(FIXTURES, `${name}.out`), 'utf8'));

const EXACTLY_AS_WIDE = 'ORA-20001: w0 w1 w2 w3 w4 w5 w6 w7 w8 w9 w10 w11 w12 w13 w14 w15 w16 w17 w18';

const wholeOn19 = (lines: string[]): string[] => {
  const at = lines.indexOf(EXACTLY_AS_WIDE);
  return [...lines.slice(0, at), `${lines[at]} ${lines[at + 1]}`, ...lines.slice(at + 2)];
};

const replay = async (name: string): Promise<string[]> => {
  server.writeTextFile(`/tmp/${name}.sql`, readFileSync(join(FIXTURES, `${name}.sql`), 'utf8'));
  return screen(String(await server.executeCommand(`sqlplus -s / as sysdba @/tmp/${name}.sql`)));
};

describe('SQL*Plus folds an error message at LINESIZE as SQL*Plus 23.26 does', () => {
  it('WITNESS: blank-separated messages, a word of exactly LINESIZE, WRAP OFF, an unfolded SP2- message', async () => {
    expect(await replay('witness')).toEqual(wholeOn19(captured('witness')));
  }, 60_000);

  it('a word longer than LINESIZE is cut into pieces of LINESIZE, the following words joining the last piece', async () => {
    expect(await replay('chunk')).toEqual(captured('chunk'));
  }, 60_000);
});
