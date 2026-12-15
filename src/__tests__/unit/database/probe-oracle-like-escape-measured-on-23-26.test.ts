/**
 * Probe - LIKE treats a line break as any other character, and ESCAPE is checked the way Oracle checks it, in SQL and in
 * PL/SQL. Measured on Oracle Free 23.26 (fixtures/oracle-23.26-like-escape, run with `sqlplus -s / as sysdba @script < /dev/null`).
 *
 * `%` and `_` cover a line feed and a carriage return (`'a'||chr(10)||'b' like 'a_b'`, `chr(10) like '%'`), so NOT LIKE on such a
 * value is false, in SQL and in PL/SQL. In SQL, an escape character that is NULL or not one character long is ORA-01425 with the
 * caret under the ESCAPE operand, raised before the value or the pattern is looked at (`null like 'a' escape '\\'`); an escape
 * character followed by anything but `%`, `_` or itself, or ending the pattern, is ORA-01424 with the caret under the pattern,
 * raised only when the value is not NULL (`null like 'a\b' escape '\'` is simply not true). The escape character may be `%` or
 * `_` itself. A concatenation is marked on the second character of its `||`, a parenthesised operand on what the parentheses
 * hold, and a pattern or escape read from a column is checked row by row. In PL/SQL the same comparison accepts ESCAPE, an
 * illegal escape sequence makes LIKE false (NOT LIKE true) instead of raising, a NULL escape character makes it NULL, and an escape
 * of two characters raises ORA-06502.
 *
 * Three reductions: the `Help: https://docs.oracle.com/error-help/...` lines are dropped and trailing blanks are cut (19c prints
 * no help line), and the 23ai ORA-06502 text `PL/SQL: value or conversion error` is read as the 19c catalogue text `PL/SQL:
 * numeric or value error`, with no detail since 23.26 prints none.
 *
 * Discriminated with `git stash`: the three cases below the witness fail before the change (`%` and `_` stopped at a line break
 * because the SQL translator built `.` and `.*` without the dotAll flag; ORA-01424 and ORA-01425 were never raised, an illegal
 * escape being read as a literal and a NULL escape making the comparison NULL; `ESCAPE` after a PL/SQL LIKE was PLS-00103, and
 * an expression after ESCAPE in SQL was a syntax error). The witness passes either way: wildcards and escapes on one-line values.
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
import { ORACLE_ERRORS, oracleError } from '@/database/oracle/OracleConfig';

const FIXTURES = join(__dirname, 'fixtures', 'oracle-23.26-like-escape');

let server: LinuxServer;

beforeEach(() => {
  EquipmentRegistry.getInstance().clear(); resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); resetAllOracleInstances(); Logger.reset();
  server = new LinuxServer('linux-server', 'db1', 0, 0);
  server.powerOn();
});

const as19c = (line: string): string => line === 'ORA-06502: PL/SQL: value or conversion error' ? oracleError(ORACLE_ERRORS.ORA_06502, '') : line;

const screen = (text: string): string[] => text.replace(/\s+$/, '').split('\n')
  .filter(line => !line.startsWith('Help: https://docs.oracle.com/error-help/'))
  .map(line => as19c(line.replace(/ +$/, '')));

const captured = (name: string): string[] => screen(readFileSync(join(FIXTURES, `${name}.out`), 'utf8'));

const replay = async (name: string): Promise<string[]> => {
  server.writeTextFile(`/tmp/${name}.sql`, readFileSync(join(FIXTURES, `${name}.sql`), 'utf8'));
  return screen(String(await server.executeCommand(`sqlplus -s / as sysdba @/tmp/${name}.sql`)));
};

describe('LIKE and ESCAPE answer as Oracle 23.26 answers them', () => {
  it('WITNESS: wildcards and escapes on one-line values, in SQL and in PL/SQL', async () => {
    expect(await replay('witness')).toEqual(captured('witness'));
  }, 60_000);

  it('% and _ cover a line break, in SQL and in PL/SQL', async () => {
    expect(await replay('newline')).toEqual(captured('newline'));
  }, 60_000);

  it('an illegal escape sequence is ORA-01424 under the pattern, a bad escape character ORA-01425 under ESCAPE', async () => {
    expect(await replay('escape')).toEqual(captured('escape'));
  }, 60_000);

  it('PL/SQL accepts ESCAPE: an illegal sequence is false, a NULL escape NULL, a long one ORA-06502', async () => {
    expect(await replay('plsql')).toEqual(captured('plsql'));
  }, 60_000);
});
