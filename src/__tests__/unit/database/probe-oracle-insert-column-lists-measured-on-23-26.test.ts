/**
 * Probe - the column list of an INSERT, of a multi-table INSERT and of the INSERT branch of a MERGE, measured on Oracle Free
 * 23.26 (fixtures/oracle-23.26-insert-column-lists, run with `sqlplus -s / as sysdba @script < /dev/null`). The text of
 * ORA-00928 is the one of 19c, the release the simulator announces.
 *
 * A listed column may be qualified: by the table alias when the target has one (`insert into t88 t (t.n, s)`), otherwise by the
 * table name or by schema.table (`(t88.n, s)`, `(sys.t88.n, s)`), with blanks around the dot. Any other qualifier is ORA-00904
 * naming the qualified column (`"Z"."N"`, `"SYS"."Z"."N"`, `"T88"."N"` once an alias is given) with the caret under the
 * qualifier. A multi-table INSERT takes no alias at all: `insert all into t88 x (...)` is ORA-00928 under the alias. ORA-00957 is
 * decided on the names as written, not on the columns they designate: `(n, t88.n)` is not a duplicate (the second value lands
 * in N), `(t88.n, t88.n)` is, and the caret goes under the column part of the first of the two names, in an INSERT, a multi-table
 * INSERT and a MERGE alike. A value that does not fit (ORA-12899, ORA-01400, ORA-01722) is marked under the value even when its
 * column is listed qualified. Inside a PL/SQL block, a variable named like a column (`n`, `s`) is never taken for a name of
 * the column list, in an INSERT, an INSERT ALL or the INSERT branch of a MERGE, while the VALUES and the subquery still read the
 * variable.
 *
 * Three reductions: the `Help: https://docs.oracle.com/error-help/...` lines are dropped and trailing blanks are cut (19c prints
 * no help line), and the 23ai ORA-01722 (its text and the ORA-03302 detail line) is read as the 19c catalogue text,
 * like the wording of ORA-00928 (`missing SELECT keyword` on 19.3, capture p75).
 *
 * Discriminated with `git stash`: the four cases below the witness fail before the change (a qualified name in a column list
 * was ORA-00907 or ORA-00917, a multi-table INSERT took an alias, the duplicate check compared bare names and marked the first
 * name of the list, MERGE did not check duplicates, and a PL/SQL block replaced the names of the column list by the values of
 * its variables, which made the statement ORA-00900). The witness passes either way: bare column lists, PL/SQL variables that
 * do not share a column name, duplicates whose first occurrence opens the list.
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

const FIXTURES = join(__dirname, 'fixtures', 'oracle-23.26-insert-column-lists');

let server: LinuxServer;

beforeEach(() => {
  EquipmentRegistry.getInstance().clear(); resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); resetAllOracleInstances(); Logger.reset();
  server = new LinuxServer('linux-server', 'db1', 0, 0);
  server.powerOn();
});

const screen = (text: string): string[] => text.replace(/\s+$/, '').split('\n')
  .filter(line => !line.startsWith('Help: https://docs.oracle.com/error-help/') && !line.startsWith('ORA-03302: (ORA-01722 details)'))
  .map(line => line.startsWith('ORA-01722: ') ? ORACLE_ERRORS.ORA_01722 : line.startsWith('ORA-00928: ') ? ORACLE_ERRORS.ORA_00928 : line.replace(/ +$/, ''));

const captured = (name: string): string[] => screen(readFileSync(join(FIXTURES, `${name}.out`), 'utf8').replaceAll('ORA-00928: SELECT keyword missing', ORACLE_ERRORS.ORA_00928));

const replay = async (name: string): Promise<string[]> => {
  server.writeTextFile(`/tmp/${name}.sql`, readFileSync(join(FIXTURES, `${name}.sql`), 'utf8'));
  return screen(String(await server.executeCommand(`sqlplus -s / as sysdba @/tmp/${name}.sql`)));
};

describe('INSERT and MERGE column lists answer as Oracle 23.26 answers them', () => {
  it('WITNESS: bare column lists, PL/SQL variables apart from the columns, a duplicate opening the list', async () => {
    expect(await replay('witness')).toEqual(captured('witness'));
  }, 60_000);

  it('a PL/SQL variable named like a column is not substituted in the column list of INSERT, INSERT ALL and MERGE', async () => {
    expect(await replay('plsql')).toEqual(captured('plsql'));
  }, 60_000);

  it('a listed column may be qualified by the alias, the table or schema.table; any other qualifier is ORA-00904', async () => {
    expect(await replay('qualified')).toEqual(captured('qualified'));
  }, 60_000);

  it('ORA-00957 compares the names as written and marks the column part of the first of the two', async () => {
    expect(await replay('duplicates')).toEqual(captured('duplicates'));
  }, 60_000);

  it('a value that does not fit a qualified column is marked under the value', async () => {
    expect(await replay('values')).toEqual(captured('values'));
  }, 60_000);
});
