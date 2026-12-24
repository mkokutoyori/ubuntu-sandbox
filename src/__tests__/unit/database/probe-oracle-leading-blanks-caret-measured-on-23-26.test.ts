/**
 * Probe - the caret of a syntax error on a statement typed after leading blanks or a tab lands under the token the server
 * names, as for an execution error. Measured on Oracle Free 23.26 (fixtures/oracle-23.26-leading-blanks-caret, run with
 * `sqlplus -s / as sysdba @script < /dev/null`, `syntax-net` connecting to SYSTEM through the listener).
 *
 * SQL*Plus echoes the statement as typed, leading blanks and tab included, and copies the tab into the caret line
 * (`\tselect dummy frm dual` is marked by a tab and 17 spaces). The server parses the statement without its leading blanks, so
 * the position it reports is counted from the first non-blank character; the column on screen adds the blanks back
 * (`   select dummy frm dual` is marked in column 21, under `dual`). A multi-line statement keeps its line numbers, and an
 * error at the end of the text is marked on its last character.
 *
 * Four reductions: the `Help: https://docs.oracle.com/error-help/...` lines are dropped (19c prints none), trailing blanks are
 * cut, the 23ai ORA-00942 naming its object is read as the 19c catalogue text, and the 23ai ORA-02000 of a join without ON or
 * USING is read as ORA-00905, the code 19c gives with the caret on the same last character (measured on 19c in
 * oracle-join-validation-19c-vs-real-oracle.test.ts).
 *
 * Discriminated with `git stash`: the two syntax cases fail before the change, locally and over the wire (the parser's position
 * was counted from the first character of the echoed text, so `   select dummy frm dual` was marked under `frm` three columns too
 * was counted from the first character of the echoed text, so every caret stood as many columns too far left as the statement
 * had leading blanks: `   select dummy frm dual` was marked under the `r` of `frm`, `\tselect dummy frm dual` one column early,
 * `   select (1 from dual` under the `1`). The witness passes either way: execution errors (ORA-00904, ORA-00942) were already
 * counted after the leading blanks.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { readFileSync } from 'fs';
import { join } from 'path';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { Cable } from '@/network/hardware/Cable';
import { resetCounters, MACAddress } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';
import { EquipmentRegistry } from '@/network/equipment/EquipmentRegistry';
import { resetAllOracleInstances } from '@/terminal/commands/database';
import { ORACLE_ERRORS } from '@/database/oracle/OracleConfig';

const FIXTURES = join(__dirname, 'fixtures', 'oracle-23.26-leading-blanks-caret');

let db1: LinuxServer;
let db2: LinuxServer;

beforeEach(async () => {
  EquipmentRegistry.getInstance().clear(); resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); resetAllOracleInstances(); Logger.reset();
  db1 = new LinuxServer('linux-server', 'db1', 0, 0);
  db2 = new LinuxServer('linux-server', 'db2', 0, 0);
  db1.powerOn();
  db2.powerOn();
  new Cable('c').connect(db1.getPort('eth0') as never, db2.getPort('eth0') as never);
  for (const line of ['ip link set eth0 up', 'ip addr add 10.0.0.2/24 dev eth0']) await db1.executeCommand(line);
  for (const line of ['ip link set eth0 up', 'ip addr add 10.0.0.1/24 dev eth0']) await db2.executeCommand(line);
});

const as19c = (line: string): string => {
  if (line.startsWith('ORA-00942: ')) return ORACLE_ERRORS.ORA_00942;
  if (line.startsWith('ORA-02000: ')) return ORACLE_ERRORS.ORA_00905;
  return line;
};

const screen = (text: string): string[] => text.replace(/\s+$/, '').split('\n')
  .filter(line => !line.startsWith('Help: https://docs.oracle.com/error-help/'))
  .map(line => as19c(line.replace(/ +$/, '')));

const captured = (name: string): string[] => screen(readFileSync(join(FIXTURES, `${name}.out`), 'utf8'));

const replay = async (server: LinuxServer, name: string, host: string): Promise<string[]> => {
  const script = readFileSync(join(FIXTURES, `${name}.sql`), 'utf8').replace(/FREEPDB1/g, 'ORCLPDB1').replace(/@localhost:/g, `@${host}:`);
  server.writeTextFile(`/tmp/${name}.sql`, script);
  return screen(String(await server.executeCommand(`sqlplus -s / as sysdba @/tmp/${name}.sql`)));
};

describe('a syntax error after leading blanks is marked where Oracle 23.26 marks it', () => {
  it('WITNESS: execution errors after leading blanks and a tab', async () => {
    expect(await replay(db1, 'witness', 'localhost')).toEqual(captured('witness'));
  }, 60_000);

  it('syntax errors after leading blanks and a tab, on one line and on several', async () => {
    expect(await replay(db1, 'syntax', 'localhost')).toEqual(captured('syntax'));
  }, 60_000);

  it('the same syntax errors sent over Oracle Net from another machine', async () => {
    expect(await replay(db2, 'syntax-net', '10.0.0.2')).toEqual(captured('syntax-net'));
  }, 60_000);
});
