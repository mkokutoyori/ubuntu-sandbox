/**
 * Authority: the 19c RMAN reference, RESTORE (rcmrf/RESTORE.html). "By default, RESTORE chooses the most recent backup set or file copy, that is, the file copy or backup set that needs the
 * least media recovery." PREVIEW "Reports—but does not restore—the backups and archived redo log files that RMAN could use to restore and recover the database". VALIDATE (rcmrf/VALIDATE.html):
 * "VALIDATE BACKUPSET selects which backups to test, whereas the VALIDATE option of the RESTORE command lets RMAN choose which backups to validate." The datafile header of a read-only file keeps
 * the checkpoint frozen when the tablespace went read only (V$DATAFILE.CHECKPOINT_CHANGE#), and a backup records the checkpoint of the file it read. The maintenance guide (bradv, "Crosschecking
 * All Backups and Copies") prints a crosscheck as `crosschecked backup piece: found to be ...` lines; no source shows a `piece(s) marked EXPIRED` line.
 * Measured before the fix, while preparing chapter 13 of the RMAN book: RESTORE DATABASE PREVIEW listed every available backup of every file, the ARCHIVES_2025 set of chapter 10 included,
 * although the restore itself takes the newest one per file; RESTORE ... VALIDATE read every one of those pieces; the preview listed archived logs older than the backups it restores; a backup of
 * the read-only ARCHIVES tablespace recorded the SCN of the backup (1000764) where V$DATAFILE said 1000720; CROSSCHECK added `1 piece(s) marked EXPIRED`.
 * Discriminated with git stash on src/terminal and src/database: 5 of the 6 cases fall. Passes either way: the witness, a single backup that the preview names, which proves the lab sound.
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
  lab.sql(lab.prod, 'SELECT 1 FROM dual;');
  for (const statement of ['SHUTDOWN IMMEDIATE', 'STARTUP MOUNT', 'ALTER DATABASE ARCHIVELOG;', 'ALTER DATABASE OPEN;']) lab.sql(lab.prod, statement);
  lab.sql(lab.prod, 'ALTER SYSTEM SWITCH LOGFILE;');
});

const rman = (...lines: string[]): string => lab.rman(lab.prod, ['CONNECT TARGET /;', ...lines].join('\n'));

const setKeys = (listing: string): number[] => [...listing.matchAll(/^(\d+)\s+(?:Full|Incr)\s/gm)].map(match => Number(match[1]));

const datafileFourSets = (): number[] => [...rman('LIST BACKUP OF DATAFILE 4 SUMMARY;').matchAll(/^(\d+)\s+B\s+F\s+A\s/gm)].map(match => Number(match[1]));

function filesListedUnder(preview: string, key: number): number[] {
  const block = preview.split(/^BS Key/m).find(part => new RegExp(`^\\s*-+.*\\n${key}\\s`, 'm').test(part)) ?? '';
  return [...block.matchAll(/^ {2}(\d+)\s+\d?\s+Full\s/gm)].map(match => Number(match[1]));
}

describe('RESTORE PREVIEW and RESTORE VALIDATE name the backups the restore uses', () => {
  it('witness: after one backup, the preview names it', () => {
    rman('BACKUP DATAFILE 4;');
    const [only] = datafileFourSets();
    expect(setKeys(rman('RESTORE DATAFILE 4 PREVIEW;'))).toEqual([only]);
  });

  it('names only the newest backup of a file, not every backup of it', () => {
    rman('BACKUP DATAFILE 4;');
    rman('BACKUP DATAFILE 4;');
    const [older, newer] = datafileFourSets();
    const preview = setKeys(rman('RESTORE DATAFILE 4 PREVIEW;'));
    expect(preview).toContain(newer);
    expect(preview).not.toContain(older);
  });

  it('validates only the piece of the newest backup', () => {
    rman('BACKUP DATAFILE 4;');
    const older = rman('LIST BACKUP OF DATAFILE 4;').match(/Piece Name: (\S+)/)?.[1] ?? '';
    rman('BACKUP DATAFILE 4;');
    const validated = rman('RESTORE DATAFILE 4 VALIDATE;');
    expect(validated).toMatch(/^channel ORA_DISK_1: reading from backup piece /m);
    expect(validated).not.toContain(older);
  });

  it('lists under an older whole-database backup only the files no newer backup supplies', () => {
    rman('BACKUP DATABASE;');
    rman('BACKUP DATAFILE 4;');
    const [whole, newer] = datafileFourSets();
    const preview = rman('RESTORE DATABASE PREVIEW;');
    expect(filesListedUnder(preview, whole)).not.toContain(4);
    expect(filesListedUnder(preview, whole).length).toBeGreaterThan(0);
    expect(filesListedUnder(preview, newer)).toEqual([4]);
  });

  it('lists the archived logs recovery needs and not those older than the backup', () => {
    lab.sql(lab.prod, 'ALTER SYSTEM SWITCH LOGFILE;');
    const before = Number(lab.sql(lab.prod, 'SELECT MAX(sequence#) FROM v$archived_log;').match(/^\s*(\d+)\s*$/m)?.[1]);
    rman('BACKUP DATABASE;');
    lab.sql(lab.prod, 'ALTER SYSTEM SWITCH LOGFILE;');
    const preview = rman('RESTORE DATABASE PREVIEW;');
    const sequences = [...preview.matchAll(/^\d+\s+1\s+(\d+)\s+A\s/gm)].map(match => Number(match[1]));
    expect(sequences.length).toBeGreaterThan(0);
    expect(sequences.every(sequence => sequence > before)).toBe(true);
  });

  it('records the frozen checkpoint of a read-only file and prints no marked-EXPIRED line on crosscheck', () => {
    lab.sql(lab.prod, 'ALTER TABLESPACE users READ ONLY;');
    lab.sql(lab.prod, 'ALTER SYSTEM SWITCH LOGFILE;');
    lab.sql(lab.prod, 'ALTER SYSTEM CHECKPOINT;');
    const frozen = lab.sql(lab.prod, 'SELECT checkpoint_change# FROM v$datafile WHERE file# = 4;').match(/^\s*(\d+)\s*$/m)?.[1];
    rman('BACKUP DATAFILE 4;');
    expect(rman('LIST BACKUP OF DATAFILE 4;')).toMatch(new RegExp(`^\\s+4\\s+Full\\s+${frozen}\\s`, 'm'));
    const piece = rman('LIST BACKUP OF DATAFILE 4;').match(/Piece Name: (\S+)/)?.[1] ?? '';
    lab.sh(lab.prod, `rm ${piece}`);
    const crosscheck = rman('CROSSCHECK BACKUP OF DATAFILE 4;');
    expect(crosscheck).toContain("crosschecked backup piece: found to be 'EXPIRED'");
    expect(crosscheck).not.toContain('marked EXPIRED');
  });
});
