/**
 * Probe - SET TRIMOUT ON cuts the trailing blanks of the lines SQL*Plus lays out on the screen (query rows, the echo of an error,
 * a buffer line shown by LIST or CHANGE, DESCRIBE), not those of its messages, and the spool file keeps them unless SET
 * TRIMSPOOL ON. Measured on Oracle Free 23.26 (fixtures/sqlplus-23.26-trimout, run with `sqlplus -s /nolog @script < /dev/null`
 * and read with `cat -A`).
 *
 * The buffer keeps the blanks typed before the terminator (`update dual set dummy = ;` is stored `update dual set dummy = `):
 * under TRIMOUT ON the echo of an error and LIST display it without them, under TRIMOUT OFF with them. The argument table of
 * DESCRIBE is padded to the In/Out column, six wide, then ` DEFAULT` when the argument has one: `IN    ` and `OUT   ` under
 * TRIMOUT OFF, `IN` and `OUT` under ON, `IN     DEFAULT` either way. The spool file written under TRIMSPOOL OFF, while the
 * screen is under TRIMOUT ON, holds `update dual set dummy = `, `  1* update dual set dummy = `, `IN    ` and a query row
 * padded to LINESIZE; under TRIMSPOOL ON none of them. The output of HOST is not SQL*Plus's own, and TRIMOUT does not touch it;
 * neither does it touch a message: the usage of WHENEVER SQLERROR ends `:<bindvariable> ] ` under TRIMOUT ON as under OFF (the
 * 19c capture of probe-sqlplus-whenever-and-exit says the same), while CHANGE shows `  1* update dual set dummy =` under ON.
 *
 * The probe replays each script with FREEPDB1 renamed ORCLPDB1 and compares the screens WITHOUT cutting trailing blanks, after
 * two reductions: the `Help: https://docs.oracle.com/error-help/...` lines are dropped (19c prints none) and a tab is expanded
 * to the next multiple of eight columns (23.26 starts under SET TAB ON, the simulator under OFF, TODO [oracle-sqlplus-layout]
 * item 1). The spool files are read back with `host cat`, in the same screen.
 *
 * Discriminated with `git stash`: the three cases below the witness fail before the change (TRIMOUT was applied to query rows
 * only, so the echo of an error, LIST, CHANGE and DESCRIBE kept their trailing blanks under TRIMOUT ON; the In/Out column was
 * seven wide, `IN     ` under TRIMOUT OFF, `IN     ` + `DEFAULT` written without its separating blank; in the spool case the
 * screen kept `update dual set dummy = ` and the spool file carried the seven-wide `IN     `). The witness passes either way:
 * query rows were already cut under TRIMOUT ON and padded to LINESIZE under OFF. The usage lines of the fourth case pass either
 * way too (non-regression: a version of this change that cut every line of the screen broke them).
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

const FIXTURES = join(__dirname, 'fixtures', 'sqlplus-23.26-trimout');

let server: LinuxServer;

beforeEach(() => {
  EquipmentRegistry.getInstance().clear(); resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); resetAllOracleInstances(); Logger.reset();
  server = new LinuxServer('linux-server', 'DB');
});

const expandTabs = (line: string): string => line.replace(/[^\t]*\t/g, chunk => chunk.slice(0, -1) + ' '.repeat(8 - ((chunk.length - 1) % 8)));

const screen = (text: string): string[] => text.replace(/\n+$/, '').split('\n')
  .filter(line => !line.startsWith('Help: https://docs.oracle.com/error-help/'))
  .map(expandTabs);

const captured = (name: string): string[] => screen(readFileSync(join(FIXTURES, `${name}.out`), 'utf8'));

const run = async (name: string): Promise<string[]> => {
  server.writeTextFile(`/tmp/${name}.sql`, readFileSync(join(FIXTURES, `${name}.sql`), 'utf8').replace(/FREEPDB1/g, 'ORCLPDB1'));
  return screen(String(await server.executeCommand(`sqlplus -s / as sysdba @/tmp/${name}.sql`)));
};

describe('SET TRIMOUT and SET TRIMSPOOL, as Oracle 23.26 applies them', () => {
  it('WITNESS: query rows are cut under TRIMOUT ON and padded to LINESIZE under OFF', async () => {
    expect(await run('witness')).toEqual(captured('witness'));
  }, 60_000);

  it('the echo of an error, LIST and DESCRIBE lose their trailing blanks under TRIMOUT ON only', async () => {
    expect(await run('screen')).toEqual(captured('screen'));
  }, 60_000);

  it('the spool keeps the trailing blanks the screen cut, unless TRIMSPOOL ON', async () => {
    expect(await run('spool')).toEqual(captured('spool'));
  }, 60_000);

  it('CHANGE echoes its line as LIST does, while a usage text keeps its trailing blank under TRIMOUT ON', async () => {
    expect(await run('messages')).toEqual(captured('messages'));
  }, 60_000);
});
