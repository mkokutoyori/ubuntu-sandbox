/**
 * Probe - an error raised by a statement sent over Oracle Net reaches SQL*Plus with its code and its position, and the caret
 * lands where the server says. Measured on Oracle Free 23.26 (fixtures/oracle-23.26-net-error-position, run with
 * `sqlplus -s /nolog @script < /dev/null`, the script connecting to SYSTEM through the listener).
 *
 * A syntax error answers its own code (ORA-00936 at the end of `select from dual` or `update ... set dummy =`, ORA-00923 at
 * `frm`, ORA-00907 at `from` after an unclosed parenthesis) with the caret under the token, and an error at the end of the text
 * puts the caret on the last character of the line, the blanks before the terminator included (`where   ;` is echoed `where`
 * under TRIMOUT ON and marked in column 8). An ORA-00942 in a FROM list points at the missing relation wherever it stands in the
 * list (`from t80, nosuch_t80`, `from t80 a , nosuch_t80 b, t80 c`), and every position is the server's: SQL*Plus has no
 * dictionary of the remote database to compute one.
 *
 * The probe replays each script on db1 (10.0.0.2, the database) through `localhost`, and from db2 (10.0.0.1, an instance of its
 * own, where T80 never exists) through 10.0.0.2, with FREEPDB1 renamed ORCLPDB1, and compares the screens after four
 * reductions: the `Help: https://docs.oracle.com/error-help/...` lines are dropped and trailing blanks are cut (19c prints no
 * help line; TRIMOUT is outside this probe), and the 23ai wordings of ORA-00942 (the object named), ORA-01722 (with its ORA-03302
 * detail line) and ORA-00918 (the column named) are read as their 19c texts from the catalogue.
 *
 * Discriminated with `git stash`: the three cases below the witness fail before the change (over the wire every parse error
 * answered `ORA-00900: invalid SQL statement` followed by the parser's own text with the caret in column 1, because the server
 * sent the message alone, and the client placed the caret of an execution error by reading the remote database object it
 * holds in memory instead of an answer from the wire; locally and remotely
 * `from t80, nosuch_t80` put the caret in column 1, only the first relation of a FROM list being examined, and an error at the
 * end of `where   ` was marked right after WHERE). The witness passes either way: the first script, replayed on the machine that
 * holds the database, never crosses the wire.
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

const FIXTURES = join(__dirname, 'fixtures', 'oracle-23.26-net-error-position');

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
  if (line.startsWith('ORA-01722: ')) return ORACLE_ERRORS.ORA_01722;
  if (line.startsWith('ORA-00918: ')) return ORACLE_ERRORS.ORA_00918;
  return line;
};

const screen = (text: string): string[] => text.replace(/\s+$/, '').split('\n')
  .filter(line => !line.startsWith('Help: https://docs.oracle.com/error-help/') && !line.startsWith('ORA-03302: (ORA-01722 details)'))
  .map(line => as19c(line.replace(/ +$/, '')));

const captured = (name: string): string[] => screen(readFileSync(join(FIXTURES, `${name}.out`), 'utf8'));

const replay = async (server: LinuxServer, name: string, host: string): Promise<string[]> => {
  const script = readFileSync(join(FIXTURES, `${name}.sql`), 'utf8').replace(/FREEPDB1/g, 'ORCLPDB1').replace(/@localhost:/g, `@${host}:`);
  server.writeTextFile(`/tmp/${name}.sql`, script);
  return screen(String(await server.executeCommand(`sqlplus -s / as sysdba @/tmp/${name}.sql`)));
};

describe('an error sent over Oracle Net carries its code and its position, as Oracle 23.26 answers them', () => {
  it('WITNESS: parse and execution errors, replayed on the machine that holds the database', async () => {
    expect(await replay(db1, 'witness', 'localhost')).toEqual(captured('witness'));
  }, 60_000);

  it('the same errors, sent over the wire from another machine, keep their codes and carets', async () => {
    expect(await replay(db2, 'witness', '10.0.0.2')).toEqual(captured('witness'));
  }, 60_000);

  it('a missing relation anywhere in a FROM list, and an error at the end of the text, are marked where Oracle marks them', async () => {
    expect(await replay(db1, 'positions', 'localhost')).toEqual(captured('positions'));
  }, 60_000);

  it('over the wire, the position is computed against the dictionary of the database, not the client machine', async () => {
    expect(await replay(db2, 'positions', '10.0.0.2')).toEqual(captured('positions'));
  }, 60_000);
});
