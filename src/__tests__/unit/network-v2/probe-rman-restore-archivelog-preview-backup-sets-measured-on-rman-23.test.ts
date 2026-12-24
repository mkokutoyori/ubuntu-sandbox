/**
 * RESTORE ARCHIVELOG ... PREVIEW with logs that are backed up but missing from disk, measured on RMAN 23.26.4 (a throwaway container started from the image of `ora`; sequences 1 to 4, a backup set holding 1 and 2, the files of 1 and 2 removed from disk):
 * the preview lists `List of Backup Sets` (an archived-log set: BS Key, Size, Device Type, Elapsed Time, Completion Time, BP Key line, Piece Name, then `List of Archived Logs in backup set n` narrowed to the logs the
 * statement needs) and then `List of Archived Log Copies` for the logs that are still on disk; `preview summary` swaps the set listing for `List of Backups` (Key TY LV S ... with LV A); `preview recall` prints the same as `preview`;
 * a log that is backed up nowhere and missing from disk is still the `no backup of archived log ...` line printed before the listings. The simulator answered `unknown command`.
 * The container's two incarnations of sequence 1 and 2 (old copies that stay on disk) are not reproduced: the lab has one.
 * Discriminated with git stash on src/terminal: 6 of the 8 cases fall; the two that pass either way are the lab witness (with every log on disk the preview lists only the copies) and the range of logs still on disk (copies only) and `preview recall` (the two answers are equal even when both are `unknown command`). The blank lines around the listings follow the raw transcript of the container (two blanks before `List of Backup Sets`, none between the set table and the copies, one before `Finished restore`).
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { buildRmanLab, type RmanLab } from '../../support/rmanLab';
import { resetCounters, MACAddress } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { resetAllOracleInstances } from '@/terminal/commands/database';

let lab: RmanLab;
const rman = (...lines: string[]): string => lab.rman(lab.prod, ['CONNECT TARGET /;', ...lines].join('\n'));
const sequences = (output: string, heading: string): number[] => {
  const from = output.indexOf(heading);
  return from < 0 ? [] : [...output.slice(from).matchAll(/^ {2}1 +(\d+) +\d+ /gm)].map(match => Number(match[1]));
};

beforeEach(async () => {
  resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); resetAllOracleInstances();
  lab = await buildRmanLab();
  for (const statement of ['SHUTDOWN IMMEDIATE', 'STARTUP MOUNT', 'ALTER DATABASE ARCHIVELOG;', 'ALTER DATABASE OPEN;']) lab.sql(lab.prod, statement);
  for (let index = 0; index < 4; index++) lab.sql(lab.prod, 'ALTER SYSTEM SWITCH LOGFILE;');
});

const backUpFirstTwoAndRemoveThem = (): void => {
  rman('BACKUP ARCHIVELOG FROM SEQUENCE 1 UNTIL SEQUENCE 2;');
  const listing = rman('LIST ARCHIVELOG ALL;');
  for (const name of [...listing.matchAll(/Name: (\S+)/g)].map(match => match[1]).slice(0, 2)) lab.prod.executeShellCommandSync(`rm ${name}`);
};

describe('logs backed up and missing from disk', () => {
  it('witness: with every log on disk the preview lists the copies only', () => {
    const out = rman('RESTORE ARCHIVELOG ALL PREVIEW;');
    expect(out).toContain('List of Archived Log Copies for database with db_unique_name');
    expect(out).not.toContain('List of Backup Sets');
  });
  it('lists the backup set narrowed to the missing logs, then the copies on disk', () => {
    backUpFirstTwoAndRemoveThem();
    const out = rman('RESTORE ARCHIVELOG ALL PREVIEW;');
    expect(out).toContain('List of Backup Sets\n===================');
    expect(sequences(out, 'List of Archived Logs in backup set').slice(0, 2)).toEqual([1, 2]);
    expect(out.indexOf('List of Backup Sets')).toBeLessThan(out.indexOf('List of Archived Log Copies'));
    expect([...out.slice(out.indexOf('List of Archived Log Copies')).matchAll(/^\d+ +1 +(\d+) +A /gm)].map(match => Number(match[1]))).toEqual([3, 4]);
    expect(out).toContain('Finished restore at');
  });
  it('a range inside the backed-up logs narrows the set listing', () => {
    backUpFirstTwoAndRemoveThem();
    const out = rman('RESTORE ARCHIVELOG SEQUENCE 1 PREVIEW;');
    expect(out).toMatch(/List of Archived Logs in backup set \d+\n[^\n]+\n[^\n]+\n {2}1 +1 +\d+ [^\n]+\n(?!\s+1 +2 )/);
    expect(out).not.toContain('List of Archived Log Copies');
  });
  it('a range of logs still on disk lists copies only', () => {
    backUpFirstTwoAndRemoveThem();
    const out = rman('RESTORE ARCHIVELOG FROM SEQUENCE 3 PREVIEW;');
    expect(out).not.toContain('List of Backup Sets');
    expect(out).toContain('List of Archived Log Copies');
  });
  it('preview summary lists the backups instead of the sets', () => {
    backUpFirstTwoAndRemoveThem();
    const out = rman('RESTORE ARCHIVELOG ALL PREVIEW SUMMARY;');
    expect(out).toContain('List of Backups\n===============');
    expect(out).toMatch(/Key     TY LV S Device Type Completion Time #Pieces #Copies Compressed Tag\n/);
    expect(out).not.toContain('List of Backup Sets');
  });
  it('preview validate lists the sets and the copies, then scans the logs on disk and validates the set', () => {
    backUpFirstTwoAndRemoveThem();
    const out = rman('RESTORE ARCHIVELOG ALL PREVIEW VALIDATE;');
    expect(out).toContain('List of Backup Sets');
    expect(out).toMatch(/Name: \S+\n\n\nchannel ORA_DISK_1: scanning archived log \S+\n/);
    expect(out).toContain('channel ORA_DISK_1: starting validation of archived log backup set');
    expect(out).toContain('channel ORA_DISK_1: validation complete, elapsed time:');
  });
  it('validate with a backup set to validate prints a blank line after the channel and before the scan lines (with every log on disk there is none)', () => {
    backUpFirstTwoAndRemoveThem();
    const out = rman('RESTORE ARCHIVELOG ALL VALIDATE;');
    expect(out).toMatch(/device type=DISK\n\nchannel ORA_DISK_1: scanning archived log /);
    expect(out).toContain('channel ORA_DISK_1: starting validation of archived log backup set');
  });
  it('preview recall answers like preview', () => {
    backUpFirstTwoAndRemoveThem();
    const strip = (text: string): string => text.replace(/Production on .*$/m, '').replace(/^RMAN> .*$/gm, '').replace(/SID=\d+/, 'SID=N');
    expect(strip(rman('RESTORE ARCHIVELOG ALL PREVIEW RECALL;'))).toBe(strip(rman('RESTORE ARCHIVELOG ALL PREVIEW;')));
  });
});
