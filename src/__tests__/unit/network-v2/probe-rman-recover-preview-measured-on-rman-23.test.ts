/**
 * RECOVER ... PREVIEW, measured on RMAN 23.26.4 (container ora, FREE; read-only): `recover database|tablespace|datafile preview` prints `Starting recover at`, the channel line, the archived logs generated after the checkpoint
 * (those missing from disk one per line as `no backup of archived log for thread 1 with sequence N and starting SCN of S found to restore`, the others as the LIST ARCHIVELOG table), or `archived logs generated after SCN <checkpoint> not found in repository`
 * when none qualifies, then `recovery will be done up to SCN 18446744073709551615`, `Media recovery start SCN is <checkpoint>` and `Recovery must be done beyond SCN 18446744073709551615 to clear datafile fuzziness`. It changes nothing.
 * The simulator refused it (`unsupported RECOVER clause: preview`). `preview summary` (two more lines on the container) stays refused. The start SCN of a database preview on the container is the lowest checkpoint including the read-only seed; the simulator has one checkpoint.
 * The archived-log table and the `no backup of archived log` lines are built on the same selection but not exercised here: the simulator's checkpoint follows the last log switch, so no log is ever newer than it.
 * Discriminated with git stash on src/terminal: the 3 cases fall; the witness (the database is untouched by the preview) passes either way.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { buildRmanLab, type RmanLab } from '../../support/rmanLab';
import { resetCounters, MACAddress } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { resetAllOracleInstances } from '@/terminal/commands/database';

let lab: RmanLab;
const batch = (...lines: string[]): string => lab.prod.executeShellCommandSync(`printf '${lines.join('\n').replace(/'/g, "'\\''").replace(/%/g, '%%')}\n' | rman target /`);

beforeEach(async () => {
  resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); resetAllOracleInstances();
  lab = await buildRmanLab();
  lab.sql(lab.prod, 'SELECT 1 FROM dual;');
  for (const statement of ['SHUTDOWN IMMEDIATE', 'STARTUP MOUNT', 'ALTER DATABASE ARCHIVELOG;', 'ALTER DATABASE OPEN;']) lab.sql(lab.prod, statement);
});

describe('RECOVER PREVIEW', () => {
  it('database: closing lines, no media recovery line, nothing recovered', () => {
    const out = batch('recover database preview;');
    expect(out).toMatch(/Starting recover at \S+/);
    expect(out).not.toContain('starting media recovery');
    expect(out).toMatch(/archived logs generated after SCN \d+ not found in repository/);
    expect(out).toContain('recovery will be done up to SCN 18446744073709551615');
    expect(out).toMatch(/Media recovery start SCN is \d+/);
    expect(out).toContain('Recovery must be done beyond SCN 18446744073709551615 to clear datafile fuzziness');
    expect(out).toMatch(/Finished recover at/);
  });
  it('tablespace, with no archived log after the checkpoint', () => {
    const out = batch('recover tablespace users preview;');
    expect(out).toMatch(/archived logs generated after SCN \d+ not found in repository\nrecovery will be done up to SCN 18446744073709551615/);
  });
  it('datafile: same lines', () => {
    expect(batch('recover datafile 1 preview;')).toMatch(/Media recovery start SCN is \d+\nRecovery must be done beyond SCN 18446744073709551615/);
  });
  it('WITNESS — the database stays open and usable', () => {
    batch('recover database preview;');
    expect(lab.sql(lab.prod, 'SELECT status FROM v$instance;')).toContain('OPEN');
  });
});
