/**
 * Authority: the 19c RMAN reference, RESTORE (rcmrf/RESTORE.html), PREVIEW: "Reports—but does not restore—the backups and archived redo log files that RMAN could use to restore and
 * recover the database to the specified time", "in the same format as the LIST BACKUP output"; its Example 3-31 shows an archived log backup set listed with its "List of Archived Logs in
 * backup set" block.
 * Measured before the fix, while preparing chapter 13 of the RMAN book: once an archived log needed by recovery was gone from disk and its record deleted (DELETE EXPIRED), RESTORE DATABASE
 * PREVIEW listed the datafile backups only and said nothing of the archived log backup set that still held the log, so the preview no longer described what the recovery would read.
 * Discriminated with git stash on src/terminal: 3 of the 5 cases fall. Pass either way: the witness, logs still on disk are listed as archived log copies and no log backup set is
 * named; and a log backup set whose piece is EXPIRED is not offered, since RMAN never restores from an expired piece.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { buildRmanLab, type RmanLab } from '../../support/rmanLab';
import { resetCounters, MACAddress } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { resetAllOracleInstances } from '@/terminal/commands/database';

let lab: RmanLab;

beforeEach(async () => {
  resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); resetAllOracleInstances();
  lab = await buildRmanLab();
  for (const statement of ['SHUTDOWN IMMEDIATE', 'STARTUP MOUNT', 'ALTER DATABASE ARCHIVELOG;', 'ALTER DATABASE OPEN;']) lab.sql(lab.prod, statement);
  rman('BACKUP DATABASE;');
  lab.sql(lab.prod, 'ALTER SYSTEM SWITCH LOGFILE;');
  lab.sql(lab.prod, 'ALTER SYSTEM SWITCH LOGFILE;');
});

const rman = (...lines: string[]): string => lab.rman(lab.prod, ['CONNECT TARGET /;', ...lines].join('\n'));

function backUpTheLogsAndDeleteThem(): number {
  const out = rman('BACKUP ARCHIVELOG ALL DELETE INPUT;');
  expect(out).toMatch(/^channel ORA_DISK_1: deleting archived log\(s\)$/m);
  return Number(rman('LIST BACKUP OF ARCHIVELOG ALL;').match(/^(\d+)\s+\S+\s+DISK\s/m)?.[1]);
}

describe('RESTORE ... PREVIEW names the backup of a missing log', () => {
  it('witness: logs still on disk are listed as archived log copies', () => {
    const out = rman('RESTORE DATABASE PREVIEW SUMMARY;');
    expect(out).toMatch(/^List of Archived Log Copies for database with db_unique_name /m);
    expect(out).not.toMatch(/^\d+\s+B\s+A\s+A\s+DISK\s/m);
  });

  it('PREVIEW SUMMARY lists the archived log backup set once the logs are gone from disk', () => {
    const key = backUpTheLogsAndDeleteThem();
    expect(rman('RESTORE DATABASE PREVIEW SUMMARY;')).toMatch(new RegExp(`^${key}\\s+B\\s+A\\s+A\\s+DISK\\s`, 'm'));
  });

  it('PREVIEW shows the logs that set holds, as LIST BACKUP does', () => {
    const key = backUpTheLogsAndDeleteThem();
    expect(rman('RESTORE DATABASE PREVIEW;')).toContain(`List of Archived Logs in backup set ${key}`);
  });

  it('recovery reaches the end of the logs held in the backup', () => {
    backUpTheLogsAndDeleteThem();
    const nextScns = [...rman('LIST BACKUP OF ARCHIVELOG ALL;').matchAll(/^\s+1\s+\d+\s+\d+\s+\S+\s+(\d+)\s/gm)].map(match => Number(match[1]));
    expect(nextScns.length).toBeGreaterThan(0);
    const reached = Number(rman('RESTORE DATABASE PREVIEW SUMMARY;').match(/^recovery will be done up to SCN (\d+)$/m)?.[1]);
    expect(reached).toBeGreaterThanOrEqual(Math.max(...nextScns));
  });

  it('a log backup set whose piece is EXPIRED is not offered', () => {
    const key = backUpTheLogsAndDeleteThem();
    const piece = rman(`LIST BACKUPSET ${key};`).match(/Piece Name: (\S+)/)?.[1] ?? '';
    lab.sh(lab.prod, `mv ${piece} /tmp/journaux.bkp`);
    rman('CROSSCHECK BACKUP;');
    expect(rman('RESTORE DATABASE PREVIEW SUMMARY;')).not.toMatch(new RegExp(`^${key}\\s+B\\s+A\\s`, 'm'));
  });
});
