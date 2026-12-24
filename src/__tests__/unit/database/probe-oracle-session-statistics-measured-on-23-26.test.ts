/**
 * Probe - session and system statistics, measured on Oracle Free 23.26 (gvenzl/oracle-free, SQL*Plus 23.26): every script below was
 * run with `sqlplus -s / as sysdba @script.sql < /dev/null` and its output kept as `script.out`. The probe drops 23.26's
 * `Help: https://docs.oracle.com/error-help/...` lines and trailing blanks.
 *
 * What Oracle does. V$STATNAME numbers its statistics, classes them and gives each a stable STAT_ID and a DISPLAY_NAME (`physical
 * reads` is displayed `physical blocks read`); V$SYSSTAT carries the same numbers with CON_ID 0, V$STATNAME with CON_ID 1. A COUNT(*)
 * over a 20-row table adds one `table scans (short tables)` and 20 `table scan rows gotten`; an ORDER BY of three rows one
 * `sorts (memory)` and three `sorts (rows)`, a hash GROUP BY none; COMMIT and ROLLBACK add one `user commits` / `user rollbacks`; an
 * uncommitted INSERT leaves `redo size` where it was (23.26 writes the private redo strand at COMMIT), and so does a query; after
 * ALTER SYSTEM FLUSH BUFFER_CACHE a scan adds `physical reads`, and once the blocks are cached it adds none; `logons current` is the
 * number of rows of V$SESSION, and V$MYSTAT is V$SESSTAT for the current SID. The deltas are read through NEW_VALUE substitution
 * variables whose columns are NOPRINT: a query whose only columns are NOPRINT prints a blank line, an empty heading line and one empty
 * line per row (pagesize 0 keeps the row lines only). The `case when 1 = 1 ...` the script evaluates is typed by 23.26 from its folded
 * branch (width 4); only a constant equality folds, `2 > 1` keeps the widest branch.
 *
 * Discriminated with `git stash`: the four cases below the witness fail before the change (V$STATNAME listed 25 statistics numbered
 * 0..24, STAT_ID equal to that number and no DISPLAY_NAME, their values derived by formula from a few counters - redo size was
 * commits x 1024, sorts (memory) the execute count - so the statistic numbers the delta script reads named no row; a NOPRINT-only
 * query printed nothing; every constant comparison folded, so `2 > 1` gave width 4). The witness passes either way: a table created,
 * filled and counted in the same lab, and DESCRIBE of V$MYSTAT and V$SESSTAT.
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

const FIXTURES = join(__dirname, 'fixtures', 'oracle-23.26-statistics');

let server: LinuxServer;

beforeEach(() => {
  EquipmentRegistry.getInstance().clear(); resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); resetAllOracleInstances(); Logger.reset();
  server = new LinuxServer('linux-server', 'DB');
});

const screen = (text: string): string[] =>
  text.replace(/\s+$/, '').split('\n').filter(line => !line.startsWith('Help: https://docs.oracle.com/error-help/')).map(line => line.replace(/\s+$/, ''));

const captured = (name: string): string[] => screen(readFileSync(join(FIXTURES, `${name}.out`), 'utf8'));

const run = async (script: string): Promise<string[]> => {
  server.writeTextFile(`/tmp/${script}.sql`, readFileSync(join(FIXTURES, `${script}.sql`), 'utf8'));
  return screen(String(await server.executeCommand(`sqlplus -s / as sysdba @/tmp/${script}.sql`)));
};

describe('session and system statistics as Oracle 23.26 reports them', () => {
  it('WITNESS: a table counted in the same lab, and DESCRIBE of V$MYSTAT and V$SESSTAT', async () => {
    expect(await run('witness')).toEqual(captured('witness'));
  });

  it('V$STATNAME and V$SYSSTAT number, class and name the statistics the engine evaluates', async () => {
    expect(await run('catalogue01')).toEqual(captured('catalogue01'));
  });

  it('scans, sorts, commits, rollbacks, redo and physical reads move as on 23.26', async () => {
    expect(await run('deltas01')).toEqual(captured('deltas01'));
  }, 60_000);

  it('a query whose only columns are NOPRINT prints its blank lines', async () => {
    expect(await run('noprint01')).toEqual(captured('noprint01'));
  });

  it('a searched CASE is typed from its folded branch only for a constant equality', async () => {
    expect(await run('case01')).toEqual(captured('case01'));
  });
});
