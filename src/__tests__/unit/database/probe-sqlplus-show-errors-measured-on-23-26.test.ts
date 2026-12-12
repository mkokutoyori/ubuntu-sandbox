/**
 * Probe - SHOW ERRORS and the object names SQL*Plus reads, measured on Oracle Free 23.26 (gvenzl/oracle-free, SQL*Plus 23.26): each
 * fixture of fixtures/sqlplus-23.26-show-errors was run with `sqlplus -s / as sysdba @script < /dev/null` (offline01 with `/nolog`) and
 * kept as captured. 23.26 follows every error with a `Help: https://docs.oracle.com/error-help/...` line that 19.3 does not print, and
 * the simulator announces 19c, so the probe drops those lines. `set tab off` opens the batteries because the simulator starts with TAB
 * OFF where the Linux client starts with ON, a recorded difference (TODO.md, layout entry). The batteries compile procedures, functions,
 * views and triggers only: a package body or specification is not checked for undeclared names here (TODO.md, PL/SQL compile entry).
 *
 * What SQL*Plus does. SHOW ERRORS takes nothing, or one of fourteen object types written in full and in any case (PACKAGE BODY,
 * ANALYTIC VIEW, JAVA SOURCE... in two words) followed by exactly one `[schema.]name`; anything else prints the four-line Usage text.
 * The errors shown are those of the object of THAT type: a procedure and a trigger can share a name, a function name asked as a
 * procedure answers `No errors.`. An unquoted part is read in upper case, a quoted one as written, and the header repeats the name as
 * typed with what precedes the first double quote upper-cased (`"SYS".p66`, `SYS."P66"`); a name with more than two parts or an empty
 * part answers SP2-0564. JAVA SOURCE and JAVA CLASS ask DBMS_JAVA.SHORTNAME first, which a database without Java refuses with ORA-00904
 * as an `ERROR:` report. Not connected, every form answers SP2-0640 and SP2-0641. Bare, it reports the last procedure, function,
 * package, trigger or view CREATEd, a valid view included, and not a table, a query or a CREATE OR REPLACE VIEW that failed; such a
 * failure keeps the view it meant to replace. Dropping an object, or its owner, drops its errors. The `Warning: ... with compilation
 * errors.` line is printed under SET FEEDBACK OFF too. DESCRIBE reads names the same way and answers `Usage: DESCRIBE
 * [schema.]object[@db_link]` for nothing, two words, three parts or an empty leading part, ORA-00931 for an empty last part.
 *
 * Discriminated with `git stash`: the eight cases below the witness fail before the change (every malformed form answered `No errors.`
 * or the errors of any object of that name, a quoted name found nothing, JAVA answered `No errors.`, the trigger's errors were
 * overwritten by the procedure's and dropped objects kept theirs, the warnings vanished under FEEDBACK OFF, `desc "DUAL"` was refused
 * and `desc .dual` described DUAL, SHOW ERRORS offline answered `No errors.`, the failed CREATE OR REPLACE VIEW dropped the view). The
 * witness passes either way: a procedure with errors, SHOW ERRORS PROCEDURE and bare SHOW ERRORS right after it.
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

const FIXTURES = join(__dirname, 'fixtures', 'sqlplus-23.26-show-errors');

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

const runScript = async (name: string, login = '/ as sysdba'): Promise<string[]> => {
  server.writeTextFile(`/tmp/${name}.sql`, readFileSync(join(FIXTURES, `${name}.sql`), 'utf8'));
  return screen(String(await server.executeCommand(`sqlplus -s ${login} @/tmp/${name}.sql`)));
};

describe('SHOW ERRORS as SQL*Plus reads and answers it', () => {
  it('WITNESS: SHOW ERRORS PROCEDURE and bare SHOW ERRORS right after a procedure with errors', async () => {
    expect(await runScript('witness')).toEqual(expected('witness'));
  });

  it('takes nothing or a full type and one name, and prints its Usage text otherwise', async () => {
    expect(await runScript('grammar01')).toEqual(expected('grammar01'));
  });

  it('reads quoted and qualified names, repeats them as typed and refuses three parts or an empty one', async () => {
    expect(await runScript('names01')).toEqual(expected('names01'));
  });

  it('shows the errors of the object of the type asked, and asks DBMS_JAVA for a Java name', async () => {
    expect(await runScript('types01')).toEqual(expected('types01'));
  });

  it('keeps a trigger and a procedure of one name apart and drops the errors with the object or its owner', async () => {
    expect(await runScript('namespace01')).toEqual(expected('namespace01'));
  });

  it('prints the compilation warning under SET FEEDBACK OFF', async () => {
    expect(await runScript('feedback01')).toEqual(expected('feedback01'));
  });

  it('DESCRIBE reads names the same way and refuses the malformed ones in its own words', async () => {
    expect(await runScript('describe01')).toEqual(expected('describe01'));
  });

  it('answers SP2-0640 and SP2-0641 when not connected, whatever follows', async () => {
    expect(await runScript('offline01', '/nolog')).toEqual(expected('offline01'));
  });

  it('bare, reports the last object created, a valid view included, and a failed CREATE OR REPLACE VIEW keeps the view', async () => {
    expect(await runScript('replace01')).toEqual(expected('replace01'));
  });
});
