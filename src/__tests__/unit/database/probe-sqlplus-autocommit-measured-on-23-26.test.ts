/**
 * Probe - SET AUTOCOMMIT as the SQL*Plus client runs it, measured on Oracle Free 23.26 (gvenzl/oracle-free, SQL*Plus 23.26): each
 * fixture of fixtures/sqlplus-23.26-autocommit was run with `sqlplus -s / as sysdba @script < /dev/null` and kept as captured. 23.26
 * follows every error with a `Help: https://docs.oracle.com/error-help/...` line and details ORA-01722 with an ORA-03302 line; the
 * simulator announces 19c, so the probe drops the Help lines and reads the 19c `ORA-01722: invalid number` measured on 19.9
 * (oracle-19c-wording-vs-real-oracle.test.ts). Elapsed times are replaced by a placeholder.
 *
 * What SQL*Plus does. AUTOCOMMIT is a CLIENT setting: OFF and 0 commit nothing, ON, IMM[EDIATE] and 1 commit after each statement,
 * n commits after the n-th successful INSERT, UPDATE (zero rows included), DELETE, MERGE, PL/SQL block or EXECUTE since the last
 * COMMIT, ROLLBACK (to a savepoint included) or valid SET AUTOCOMMIT. A failed statement, a query, SELECT FOR UPDATE, DDL, CALL,
 * LOCK TABLE, SAVEPOINT and a failed ROLLBACK TO count nothing and reset nothing; the counter and the setting survive CONNECT, and
 * SET AUTOCOMMIT ON does not commit what is pending. The client then sends its own COMMIT and prints `Commit complete.` right after
 * the statement's feedback, before `Elapsed:`, and nothing under FEEDBACK OFF. Under IMMEDIATE a COMMIT that fails (a deferred
 * constraint) is reported as the statement's own error, echo and asterisk included; under n it follows the feedback as an `ERROR:`
 * report. SHOW prints `autocommit OFF`, `autocommit IMMEDIATE` or `AUTOCOMMIT ON for every n DML statements`. A value outside
 * 0..2000000000 answers SP2-0267, a word SP2-0158 and nothing SP2-0281, both with the Usage line, and leaves setting and counter as
 * they were; a word after a valid value is read as the next SET option. ORA-01786 (FOR UPDATE with an aggregate) puts its asterisk
 * under FOR. Over Oracle Net the COMMIT is a call of the session like any statement: counting01 is replayed through a remote login.
 *
 * Discriminated with `git stash`: the six cases below the witness fail before the change (the setting was a boolean committed by
 * the server after every DML, so n, IMMEDIATE, SHOW, the refusals and `Commit complete.` were all missing, a block or EXEC never
 * committed, and the ORA-01786 asterisk sat under the first column; the remote replay fails for the same reason, n, since ON was
 * already committed by the server over Oracle Net). The witness passes either way: SHOW AUTOCOMMIT at start, a rollback under OFF,
 * and an insert under ON with FEEDBACK OFF that a rollback no longer undoes.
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

const FIXTURES = join(__dirname, 'fixtures', 'sqlplus-23.26-autocommit');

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

const screen = (text: string): string[] =>
  text.replace(/\s+$/, '').split('\n').map(expandTabs).map(line => line.replace(/^Elapsed: \d\d:\d\d:\d\d\.\d\d$/, 'Elapsed: <time>'));

const IN_19C_WORDS: ReadonlyArray<[RegExp, string]> = [
  [/^ORA-01722: unable to convert string value containing '[^']*' to a number:\nORA-03302: \(ORA-01722 details\) invalid string value: .*$/gm, 'ORA-01722: invalid number'],
];

const expected = (name: string): string[] => {
  let text = readFileSync(join(FIXTURES, `${name}.out`), 'utf8').split('\n').filter(line => !line.startsWith('Help: https://docs.oracle.com/error-help/')).join('\n');
  for (const [pattern, words] of IN_19C_WORDS) text = text.replace(pattern, words);
  return screen(text);
};

const runScript = async (name: string, login = '/ as sysdba'): Promise<string[]> => {
  server.writeTextFile(`/tmp/${name}.sql`, readFileSync(join(FIXTURES, `${name}.sql`), 'utf8'));
  return screen(String(await server.executeCommand(`sqlplus -s ${login} @/tmp/${name}.sql`)));
};

describe('SET AUTOCOMMIT as the SQL*Plus client runs it', () => {
  it('WITNESS: OFF leaves the rollback its work, ON commits each insert, and nothing is printed under FEEDBACK OFF', async () => {
    expect(await runScript('witness')).toEqual(expected('witness'));
  });

  it('commits after the n-th counted statement and resets the count at COMMIT and ROLLBACK', async () => {
    expect(await runScript('counting01')).toEqual(expected('counting01'));
  });

  it('reads OFF, ON, IMMEDIATE and n, shows them and refuses a value out of range, a word or nothing', async () => {
    expect(await runScript('values01')).toEqual(expected('values01'));
  });

  it('counts EXEC and MERGE, not DDL nor SELECT FOR UPDATE, and resets at a new SET AUTOCOMMIT', async () => {
    expect(await runScript('statements01')).toEqual(expected('statements01'));
  });

  it('commits a block and EXEC but not CALL, LOCK TABLE nor SAVEPOINT, and keeps its count across CONNECT', async () => {
    expect(await runScript('kinds01')).toEqual(expected('kinds01'));
  });

  it('reports a COMMIT refused by a deferred constraint as the statement error under IMMEDIATE and as ERROR: under n', async () => {
    expect(await runScript('failures01')).toEqual(expected('failures01'));
  });

  it('sends its COMMIT over the Oracle Net session of a remote login', async () => {
    expect(await runScript('counting01', 'system/oracle@//localhost:1521/ORCL')).toEqual(expected('counting01'));
  });
});
