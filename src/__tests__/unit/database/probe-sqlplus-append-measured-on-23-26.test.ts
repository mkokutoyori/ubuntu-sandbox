/**
 * Probe - APPEND as Oracle Free 23.26 runs it (fixtures/sqlplus-23.26-append, run with `sqlplus -s /nolog @script < /dev/null`
 * and read with `cat -A`).
 *
 * APPEND takes what follows the command word and ONE separator, trailing blanks cut. Nothing left: `SP2-0004: Nothing to
 * append.` (`a`, `append`, `append   `, `a  `, `append ;`). A text ending with the SQL terminator loses that one character, so
 * `a x;` appends `x`, `append ;;` appends `;`, and under `SET SQLTERMINATOR !` `a w;` appends `w;`; a text reduced to the
 * terminator alone is nothing (`SP2-0004`), while `a  ;  ` appends one blank. On an empty buffer, APPEND creates line 1 with the
 * text and echoes nothing; the error SP2-0004 comes before the empty buffer is looked at.
 *
 * The probe replays each script and compares the screens line for line, the `Help: https://docs.oracle.com/error-help/...`
 * lines dropped (19c prints none).
 *
 * Discriminated with `git stash`: the `nothing` and `empty` cases fail before the change (`a` alone and `a  ` were refused as
 * `SP2-0042: unknown command "a"`, `append` and `append   ` echoed the line, `append ;` echoed it too, an empty buffer answered
 * `SP2-0223: No lines in SQL buffer.`). The witness passes either way (one separator, the rest kept), and so does the
 * `terminator` case: the dispatcher already removed one terminator from a command line (non-regression of the move of that
 * removal into APPEND, which must not cut the blanks before it).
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

const FIXTURES = join(__dirname, 'fixtures', 'sqlplus-23.26-append');

let server: LinuxServer;

beforeEach(() => {
  EquipmentRegistry.getInstance().clear(); resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); resetAllOracleInstances(); Logger.reset();
  server = new LinuxServer('linux-server', 'DB');
});

const screen = (text: string): string[] => text.replace(/\n+$/, '').split('\n')
  .filter(line => !line.startsWith('Help: https://docs.oracle.com/error-help/'));

const captured = (name: string): string[] => screen(readFileSync(join(FIXTURES, `${name}.out`), 'utf8'));

const run = async (name: string): Promise<string[]> => {
  server.writeTextFile(`/tmp/${name}.sql`, readFileSync(join(FIXTURES, `${name}.sql`), 'utf8'));
  return screen(String(await server.executeCommand(`sqlplus -s / as sysdba @/tmp/${name}.sql`)));
};

describe('APPEND, as Oracle 23.26 runs it', () => {
  it('WITNESS: one separator is taken, the rest of the text is appended and the line echoed', async () => {
    expect(await run('witness')).toEqual(captured('witness'));
  }, 60_000);

  it('nothing to append is SP2-0004, whether nothing was typed or only blanks or the terminator', async () => {
    expect(await run('nothing')).toEqual(captured('nothing'));
  }, 60_000);

  it('on an empty buffer APPEND creates the line without echoing it', async () => {
    expect(await run('empty')).toEqual(captured('empty'));
  }, 60_000);

  it('one SQL terminator is taken off the end of the text, the current one', async () => {
    expect(await run('terminator')).toEqual(captured('terminator'));
  }, 60_000);
});
