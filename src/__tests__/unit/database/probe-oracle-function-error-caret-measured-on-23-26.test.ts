/**
 * Probe - an error raised inside a stored function called by a SQL statement is marked under the call. Measured on Oracle Free
 * 23.26 (fixtures/oracle-23.26-function-error-caret, run with `sqlplus -s / as sysdba @script < /dev/null`).
 *
 * ORA-01476, ORA-06502 and a RAISE_APPLICATION_ERROR raised in the body of the function put the caret on the first character of
 * the call, wherever it stands (select list, inside an expression or another function, WHERE on a later line, INSERT VALUES,
 * UPDATE SET), its qualifier included (`sys.h89`, `p89.f`, `sys.p89.f`, `"H89"`). When the failing call is not the first one
 * of the statement, the caret is under the one that failed (`h89(1) + h89(0)`), and when the function fails through another
 * function it calls in its own SQL, the caret is under the outer call in the statement typed.
 *
 * Three reductions: the `Help: https://docs.oracle.com/error-help/...` lines are dropped and trailing blanks are cut (19c prints
 * no help line), the 23ai ORA-01722 (its text and the ORA-03302 detail line) is read as the 19c catalogue text, and the 23ai
 * ORA-06502 wording `PL/SQL: value or conversion error` as the 19c `PL/SQL: numeric or value error`, the detail kept.
 *
 * Discriminated with `git stash`: the two cases below the witness fail before the change (the PL/SQL exception came back from
 * the function without a position, so every caret stood in column 1, and a statement whose call sat on line 3 was reported at
 * line 1). The witness passes either way: an invalid function (ORA-06575), a wrong argument count (ORA-06553) and an argument
 * that does not convert (ORA-01722 under the argument) were already placed by the statement, not by the function body.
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

const FIXTURES = join(__dirname, 'fixtures', 'oracle-23.26-function-error-caret');
const VALUE_ERROR_23AI = 'ORA-06502: PL/SQL: value or conversion error';

let server: LinuxServer;

beforeEach(() => {
  EquipmentRegistry.getInstance().clear(); resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); resetAllOracleInstances(); Logger.reset();
  server = new LinuxServer('linux-server', 'db1', 0, 0);
  server.powerOn();
});

const as19c = (line: string): string => {
  if (line.startsWith('ORA-01722: ')) return ORACLE_ERRORS.ORA_01722;
  if (line.startsWith(VALUE_ERROR_23AI)) return oracleError(ORACLE_ERRORS.ORA_06502, line.slice(VALUE_ERROR_23AI.length));
  return line;
};

const screen = (text: string): string[] => text.replace(/\s+$/, '').split('\n')
  .filter(line => !line.startsWith('Help: https://docs.oracle.com/error-help/') && !line.startsWith('ORA-03302: (ORA-01722 details)'))
  .map(line => as19c(line.replace(/ +$/, '')));

const captured = (name: string): string[] => screen(readFileSync(join(FIXTURES, `${name}.out`), 'utf8'));

const replay = async (name: string): Promise<string[]> => {
  server.writeTextFile(`/tmp/${name}.sql`, readFileSync(join(FIXTURES, `${name}.sql`), 'utf8'));
  return screen(String(await server.executeCommand(`sqlplus -s / as sysdba @/tmp/${name}.sql`)));
};

describe('an error raised in a stored function called by SQL is marked under the call, as Oracle 23.26 marks it', () => {
  it('WITNESS: invalid function, wrong argument count, argument that does not convert', async () => {
    expect(await replay('witness')).toEqual(captured('witness'));
  }, 60_000);

  it('errors raised in the body, wherever the call stands and however it is qualified', async () => {
    expect(await replay('calls')).toEqual(captured('calls'));
  }, 60_000);

  it('the failing call among several, and a function failing through another one', async () => {
    expect(await replay('nested')).toEqual(captured('nested'));
  }, 60_000);
});
