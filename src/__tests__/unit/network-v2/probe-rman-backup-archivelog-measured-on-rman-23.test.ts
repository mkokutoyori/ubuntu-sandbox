/**
 * Measured on RMAN 23.26.4 (Docker container `ora`, ARCHIVELOG, sequences 8 to 12): BACKUP ARCHIVELOG ALL archives the current log first (`current log archived` right after
 * `Starting backup`) and backs up every log; FROM/UNTIL SEQUENCE does not archive and backs up the range; the set is listed without the Type and LV columns, followed by
 * `  List of Archived Logs in backup set N` (`Thrd Seq     Low SCN    Low Time  Next SCN   Next Time`) which LIST BACKUP OF ARCHIVELOG FROM SEQUENCE n narrows; LIST BACKUP BY FILE adds
 * `List of Archived Log Backups`; DELETE INPUT prints `channel ORA_DISK_1: deleting archived log(s)` and one `archived log file name=... RECID=n STAMP=n` per log; BACKED UP n TIMES TO DISK
 * counts the sets that hold a log (a list that selects nothing prints nothing, not even `specification does not match`); NOT BACKED UP 1 TIMES keeps the logs no set holds yet; DELETE NOPROMPT ARCHIVELOG prints the list, `deleted archived log`
 * and `archived log file name=` per log and `Deleted N objects`. BACKUP ARCHIVELOG SEQUENCE 9999 fails with RMAN-03002 + RMAN-20242, FROM SEQUENCE 9999 prints the specification message
 * and `backup cancelled because there are no files to backup`, CROSSCHECK ARCHIVELOG ALL without logs prints the specification message and no `Crosschecked`.
 * Not reproduced: the DELETE confirmation prompt without NOPROMPT (the simulator has no interactive confirmation), `released channel` before the channel of a DELETE.
 * Discriminated with git stash on src/terminal: before the whole ARCHIVELOG work all 7 cases fall; before the NOT BACKED UP change only that case falls, the other 6 are non-regression witnesses.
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
  for (let index = 0; index < 3; index++) lab.sql(lab.prod, 'ALTER SYSTEM SWITCH LOGFILE;');
});

const rman = (...lines: string[]): string => lab.rman(lab.prod, ['CONNECT TARGET /;', ...lines].join('\n'));
const sequences = (output: string): number[] => [...output.matchAll(/^ {2}1 +(\d+) +\d+ /gm)].map(match => Number(match[1]));

describe('BACKUP ARCHIVELOG', () => {
  it('NOT BACKED UP n TIMES keeps only the logs that fewer than n sets hold', () => {
    rman("BACKUP ARCHIVELOG FROM SEQUENCE 1 UNTIL SEQUENCE 2 TAG 'AR1';");
    const output = rman('BACKUP ARCHIVELOG ALL NOT BACKED UP 1 TIMES;');
    expect([...output.matchAll(/input archived log thread=1 sequence=(\d+)/g)].map(match => Number(match[1]))).toEqual([3, 4]);
  });

  it('ALL archives the current log first and backs up every log', () => {
    const output = rman("BACKUP ARCHIVELOG ALL TAG 'AR1';");
    expect(output).toMatch(/Starting backup at \S+\n(?:using target database control file instead of recovery catalog\n)?current log archived\n/);
    expect([...output.matchAll(/input archived log thread=1 sequence=(\d+) RECID=\d+ STAMP=\d+/g)].map(match => Number(match[1]))).toEqual([1, 2, 3, 4]);
  });

  it('lists the set without Type and LV and with the archived logs it holds', () => {
    rman("BACKUP ARCHIVELOG ALL TAG 'AR1';");
    const output = rman('LIST BACKUP OF ARCHIVELOG ALL;');
    expect(output).toContain('BS Key  Size       Device Type Elapsed Time Completion Time\n');
    expect(output).not.toContain('ArchLog');
    expect(output).toMatch(/\n\n {2}List of Archived Logs in backup set \d+\n {2}Thrd Seq     Low SCN    Low Time  Next SCN   Next Time\n {2}---- ------- ---------- --------- ---------- ---------\n/);
    expect(sequences(output)).toEqual([1, 2, 3, 4]);
    expect(output).not.toContain('List of Datafiles');
  });

  it('FROM/UNTIL SEQUENCE backs up the range without archiving, and LIST BACKUP OF ARCHIVELOG narrows the rows', () => {
    const backup = rman("BACKUP ARCHIVELOG FROM SEQUENCE 2 UNTIL SEQUENCE 3 TAG 'AR2';");
    expect(backup).not.toContain('current log archived');
    expect([...backup.matchAll(/sequence=(\d+)/g)].map(match => Number(match[1]))).toEqual([2, 3]);
    expect(sequences(rman('LIST BACKUP OF ARCHIVELOG FROM SEQUENCE 3;'))).toEqual([3]);
  });

  it('is listed by file, counted by BACKED UP n TIMES and deleted with its input', () => {
    rman("BACKUP ARCHIVELOG FROM SEQUENCE 2 UNTIL SEQUENCE 3 TAG 'AR2';");
    const byFile = rman('LIST BACKUP BY FILE;');
    expect(byFile).toContain('List of Archived Log Backups\n============================\n\nThrd Seq     Low SCN    Low Time  BS Key  S #Pieces #Copies Compressed Tag\n');
    expect([...rman('LIST ARCHIVELOG ALL BACKED UP 1 TIMES TO DISK;').matchAll(/^\d+ +1 +(\d+) +A /gm)].map(match => Number(match[1]))).toEqual([2, 3]);
    expect(rman('LIST ARCHIVELOG ALL BACKED UP 2 TIMES TO DISK;')).not.toContain('specification does not match');
    const removal = rman('BACKUP ARCHIVELOG ALL DELETE INPUT;');
    expect(removal).toContain('channel ORA_DISK_1: deleting archived log(s)\narchived log file name=');
    expect(rman('LIST ARCHIVELOG ALL;')).toContain('specification does not match any archived log in the repository');
  });

  it('DELETE NOPROMPT ARCHIVELOG lists the logs then names each deleted one', () => {
    const output = rman('DELETE NOPROMPT ARCHIVELOG SEQUENCE 2;');
    expect(output).toContain('Key     Thrd Seq     S Low Time ');
    expect(output).toMatch(/deleted archived log\narchived log file name=\S+ RECID=\d+ STAMP=\d+\nDeleted 1 objects/);
  });

  it('refuses a specification that matches no log, in the three real ways', () => {
    const sequence = rman('BACKUP ARCHIVELOG SEQUENCE 9999;');
    expect(sequence).toContain('RMAN-03002: failure of backup command at');
    expect(sequence).toContain('RMAN-20242: specification does not match any archived log in the repository');
    const range = rman("BACKUP ARCHIVELOG FROM SEQUENCE 9999 TAG 'X';");
    expect(range).toContain('specification does not match any archived log in the repository\nbackup cancelled because there are no files to backup');
    rman('DELETE NOPROMPT ARCHIVELOG ALL;');
    const crosscheck = rman('CROSSCHECK ARCHIVELOG ALL;');
    expect(crosscheck).toContain('specification does not match any archived log in the repository');
    expect(crosscheck).not.toContain('Crosschecked');
  });
});
