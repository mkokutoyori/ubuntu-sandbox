/**
 * Probe - the rights a stored subprogram runs with, as Oracle Free 23.26 applies them (fixtures/oracle-23.26-definer-rights,
 * run with `sqlplus -s / as sysdba @script < /dev/null`, each script creating and dropping its own common users).
 *
 * A procedure of user A that reads A's table, granted EXECUTE to user B, runs for B with A's rights: called by B through EXEC
 * or from an anonymous block it prints `def 0`, though B cannot read the table. The same procedure declared AUTHID
 * CURRENT_USER runs with B's rights and fails on the table (ORA-00942, ORA-06512 at the procedure then at line 1). A package
 * member runs with its owner's rights the same way, and an unknown member answers PLS-00302 at the member's column. Once
 * EXECUTE is revoked, B no longer sees the unit: PLS-00201 at the name, from EXEC (column 7 of the block it sends) and from a
 * block (line 2, column 3). PLS-00201 names at most the first two parts of the reference: `c##w86a.pk.pr` answers
 * 'C##W86A.PK', `nosuch_x86.pk.pr` answers 'NOSUCH_X86.PK', and one or two parts are named whole.
 *
 * The probe replays each script and compares the screens line for line, the `Help: https://docs.oracle.com/error-help/...`
 * lines dropped (19c prints none) and the 23ai wording of ORA-00942 (the object named) reduced to the catalogue's 19c text.
 *
 * Discriminated with `git stash`: 3 of the 4 cases fail before the change (procedures: B's calls through EXEC and from a
 * block ran with B's rights and failed on ORA-00942, and once EXECUTE was revoked both still reached the procedure instead of
 * answering PLS-00201; packages: the member ran with the caller's rights, and the refusal named 'C##W86A.PK.PR'; names:
 * 'NOSUCH_X86.PK.PR'). The witness passes either way: the owner calling its own procedure already ran with its own rights.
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
import { ORACLE_ERRORS } from '@/database/oracle/OracleConfig';

const FIXTURES = join(__dirname, 'fixtures', 'oracle-23.26-definer-rights');

let server: LinuxServer;

beforeEach(() => {
  EquipmentRegistry.getInstance().clear(); resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); resetAllOracleInstances(); Logger.reset();
  server = new LinuxServer('linux-server', 'DB');
});

const nineteenC = (line: string): string => (line.startsWith('ORA-00942: ') ? ORACLE_ERRORS.ORA_00942 : line);

const screen = (text: string): string[] => text.replace(/\n+$/, '').split('\n')
  .filter(line => !line.startsWith('Help: https://docs.oracle.com/error-help/'))
  .map(nineteenC);

const captured = (name: string): string[] => screen(readFileSync(join(FIXTURES, `${name}.out`), 'utf8'));

const run = async (name: string): Promise<string[]> => {
  server.writeTextFile(`/tmp/${name}.sql`, readFileSync(join(FIXTURES, `${name}.sql`), 'utf8'));
  return screen(String(await server.executeCommand(`sqlplus -s / as sysdba @/tmp/${name}.sql`)));
};

describe('the rights a stored subprogram runs with, as Oracle 23.26 applies them', () => {
  it('WITNESS: the owner calling its own procedure reads its own table', async () => {
    expect(await run('witness')).toEqual(captured('witness'));
  }, 60_000);

  it('a granted procedure runs with its owner rights from EXEC and from a block, AUTHID CURRENT_USER with the caller', async () => {
    expect(await run('procedures')).toEqual(captured('procedures'));
  }, 60_000);

  it('a package member runs with its owner rights, and the package is invisible once EXECUTE is revoked', async () => {
    expect(await run('packages')).toEqual(captured('packages'));
  }, 60_000);

  it('PLS-00201 names at most the first two parts of the reference', async () => {
    expect(await run('names')).toEqual(captured('names'));
  }, 60_000);
});
