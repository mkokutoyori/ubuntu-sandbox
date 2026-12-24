/**
 * Authority: the 19c RMAN reference, REPORT (rcmrf/REPORT.html): "For each data file that has been backed up, RMAN identifies the oldest full backup, level 0 backup, or image copy that is not
 * obsolete under the retention policy. Any backup of the data file older than the one identified in this step is considered obsolete. Any archived redo log files and level 1 incremental backups that
 * are older than the oldest nonobsolete full backup are considered obsolete ... Incremental level 1 backups or archived redo log files are not considered obsolete if they can be applied to
 * nonobsolete level 0 or full backups." Its Example 3-22 prints a `Datafile Copy` row with the copy key and its file name, and a `Backup Piece` row keyed by the piece (set 1032, piece 1050).
 * The archival backup (bradv, "Basic Concepts of Archival Backups"): BACKUP ... KEEP is "all-inclusive because every file needed to restore and recover the database is backed up to a single
 * disk or tape location", and "If the FORMAT, POOL, or TAG parameters are specified, then they are used for all backups".
 * Measured before the fix: a level 1 counted as a copy of its files, so REDUNDANCY 1 declared the level 0 under it obsolete and kept a level 1 that nothing can be restored under (the RMAN book's
 * DIMANCHE level 0 was reported obsolete under its MERCREDI level 1); RECOVERY WINDOW did the same before the window; REPORT NEED BACKUP REDUNDANCY counted the level 1 too; a datafile copy was
 * printed as a `Backup Set` with a `Backup Piece` and deleted as a `backup piece`; every `Backup Piece` row carried the set key; an archival backup skipped a read-only file under optimization and
 * wrote its archived log, SPFILE and control file sets to the recovery area whatever the FORMAT.
 * Discriminated with git stash on src/terminal: 7 of the 10 cases fall. Pass either way: the two witnesses that prove the lab sound (of two full backups the older one is obsolete; a plain BACKUP
 * DATABASE skips the read-only file under optimization) and the level 1 older than the retained level 0 (obsolete before and after the fix, a non-regression).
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

function datafileFourSets(): Array<{ key: number; level: string }> {
  const listing = rman('LIST BACKUP OF DATAFILE 4 SUMMARY;');
  return [...listing.matchAll(/^(\d+)\s+B\s+(F|0|1)\s+A\s/gm)].map(match => ({ key: Number(match[1]), level: match[2] }));
}

const obsoleteSetKeys = (report: string): number[] => [...report.matchAll(/^Backup Set\s+(\d+)\s/gm)].map(match => Number(match[1]));

function moveClockForward(days: number): void {
  const now = Number(lab.sh(lab.prod, 'date +%s').trim());
  const later = new Date((now + days * 86_400) * 1000).toISOString().replace('T', ' ').slice(0, 19);
  lab.sh(lab.prod, `date -s "${later}"`);
}

describe('retention policy: a level 1 is not a base', () => {
  it('witness: of two full backups under REDUNDANCY 1, the older one is obsolete', () => {
    rman('BACKUP DATAFILE 4;');
    rman('BACKUP DATAFILE 4;');
    const [older, newer] = datafileFourSets();
    const obsolete = obsoleteSetKeys(rman('REPORT OBSOLETE REDUNDANCY 1;'));
    expect(obsolete).toContain(older.key);
    expect(obsolete).not.toContain(newer.key);
  });

  it('REDUNDANCY 1 keeps a level 0 and the level 1 taken over it', () => {
    rman('BACKUP INCREMENTAL LEVEL 0 DATAFILE 4;');
    rman('BACKUP INCREMENTAL LEVEL 1 DATAFILE 4;');
    const sets = datafileFourSets();
    expect(sets.map(set => set.level)).toEqual(['0', '1']);
    const obsolete = obsoleteSetKeys(rman('REPORT OBSOLETE REDUNDANCY 1;'));
    for (const set of sets) expect(obsolete).not.toContain(set.key);
  });

  it('a level 1 older than the oldest retained level 0 is obsolete, with the level 0 it was taken over', () => {
    rman('BACKUP INCREMENTAL LEVEL 0 DATAFILE 4;');
    rman('BACKUP INCREMENTAL LEVEL 1 DATAFILE 4;');
    rman('BACKUP INCREMENTAL LEVEL 0 DATAFILE 4;');
    const [firstBase, levelOne, newestBase] = datafileFourSets();
    const obsolete = obsoleteSetKeys(rman('REPORT OBSOLETE REDUNDANCY 1;'));
    expect(obsolete).toEqual(expect.arrayContaining([firstBase.key, levelOne.key]));
    expect(obsolete).not.toContain(newestBase.key);
  });

  it('RECOVERY WINDOW keeps the level 0 a level 1 before the window needs', () => {
    rman('BACKUP INCREMENTAL LEVEL 0 DATAFILE 4;');
    rman('BACKUP INCREMENTAL LEVEL 1 DATAFILE 4;');
    moveClockForward(10);
    const sets = datafileFourSets();
    const obsolete = obsoleteSetKeys(rman('REPORT OBSOLETE RECOVERY WINDOW OF 7 DAYS;'));
    for (const set of sets) expect(obsolete).not.toContain(set.key);
  });

  it('REPORT NEED BACKUP REDUNDANCY counts the level 0, not the level 1', () => {
    rman('BACKUP INCREMENTAL LEVEL 0 DATAFILE 4;');
    rman('BACKUP INCREMENTAL LEVEL 1 DATAFILE 4;');
    expect(rman('REPORT NEED BACKUP REDUNDANCY 2;')).toMatch(/^4 {4}1 {5}\S+users01\.dbf$/m);
  });
});

describe('REPORT OBSOLETE and DELETE OBSOLETE name what they list', () => {
  it('a datafile copy is a Datafile Copy row with its file name', () => {
    rman('BACKUP AS COPY DATAFILE 4;');
    rman('BACKUP AS COPY DATAFILE 4;');
    const report = rman('REPORT OBSOLETE REDUNDANCY 1;');
    expect(report).toMatch(/^Datafile Copy {8}\d+ +\S+ +\/\S+$/m);
    expect(report).not.toMatch(/^ {2}Backup Piece .*data_D-/m);
  });

  it('DELETE OBSOLETE deletes the datafile copy as a datafile copy', () => {
    rman('BACKUP AS COPY DATAFILE 4;');
    rman('BACKUP AS COPY DATAFILE 4;');
    const out = rman('DELETE NOPROMPT OBSOLETE REDUNDANCY 1;');
    expect(out).toMatch(/^deleted datafile copy\ndatafile copy file name=\/\S+ RECID=\d+ STAMP=\d+$/m);
  });

  it('each Backup Piece row carries the key of the piece', () => {
    rman("BACKUP COPIES 2 DATAFILE 4 FORMAT '/tmp/%U';");
    rman('BACKUP DATAFILE 4;');
    const [duplexed] = datafileFourSets();
    const listed = [...rman(`LIST BACKUPSET ${duplexed.key};`).matchAll(/^\s*(\d+)\s+1\s+AVAILABLE\s/gm)].map(match => Number(match[1]));
    const report = rman('REPORT OBSOLETE REDUNDANCY 1;');
    const block = report.slice(report.search(new RegExp(`^Backup Set\\s+${duplexed.key}\\s`, 'm')));
    const reported = [...block.matchAll(/^ {2}Backup Piece\s+(\d+)\s/gm)].slice(0, 2).map(match => Number(match[1]));
    expect(new Set(reported).size).toBe(2);
    expect(reported.sort()).toEqual(listed.sort());
  });
});

describe('BACKUP ... KEEP is an all-inclusive archival backup', () => {
  function readOnlyUsersBackedUpTwice(): void {
    rman('CONFIGURE BACKUP OPTIMIZATION ON;');
    lab.sql(lab.prod, 'ALTER TABLESPACE users READ ONLY;');
    rman('BACKUP DATABASE;');
    rman('BACKUP DATABASE;');
  }

  it('witness: a plain BACKUP DATABASE skips the read-only file under optimization', () => {
    readOnlyUsersBackedUpTwice();
    expect(rman('BACKUP DATABASE;')).toMatch(/^skipping datafile 4; already backed up 2 time\(s\)$/m);
  });

  it('the archival backup takes every data file and writes every set to its FORMAT', () => {
    readOnlyUsersBackedUpTwice();
    const out = rman("BACKUP DATABASE FORMAT '/tmp/archival_%U' TAG 'yearly' KEEP UNTIL TIME 'SYSDATE+30';");
    expect(out).not.toMatch(/skipping datafile/);
    expect(out).toMatch(/^input datafile file number=00004 /m);
    expect(out).toMatch(/^input archived log thread=1 /m);
    const handles = [...out.matchAll(/^piece handle=(\S+) tag=YEARLY/gm)].map(match => match[1]);
    expect(handles.length).toBe(4);
    for (const handle of handles) expect(handle).toMatch(/^\/tmp\/archival_/);
  });
});
