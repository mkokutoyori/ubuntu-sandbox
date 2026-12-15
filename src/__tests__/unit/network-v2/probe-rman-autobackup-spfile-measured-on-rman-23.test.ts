/**
 * Measured on RMAN 23.26.4 (Docker container `ora`, 4 backup sets of which two control file autobackups and one manual BACKUP CURRENT CONTROLFILE): a control file
 * AUTOBACKUP carries the SPFILE, so LIST BACKUP prints `  SPFILE Included: Modification time: DD-MON-YY` and `  SPFILE db_unique_name: NAME` after `  Control File Included:`,
 * whereas a manual BACKUP CURRENT CONTROLFILE set prints only the control file line; LIST BACKUP BY FILE lists the autobackups in "List of SPFILE Backups" (and not the manual one)
 * and lists both the control file backups and the SPFILE backups newest set first, "List of SPFILE Backups" following the control file table without a blank line.
 * Discriminated with git stash on src: 2 of the 3 cases fall; the manual-set case is the witness (it holds the control file line only before and after).
 * RMAN 19.3 (container o19c, probe-rman-controlfile-autobackup-default-19c) prints the autobackup set's two SPFILE lines BEFORE its control file line; the simulator announces 19c, so the
 * first case now pins the 19.3 order.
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
});

const rman = (...lines: string[]): string => lab.rman(lab.prod, ['CONNECT TARGET /;', ...lines].join('\n'));

describe('the SPFILE carried by a control file autobackup', () => {
  it('is listed before the control file line of the autobackup set, as 19.3 prints it', () => {
    rman('CONFIGURE CONTROLFILE AUTOBACKUP ON;', "BACKUP DATAFILE 4 TAG 'DF4';");
    expect(rman('LIST BACKUP;')).toMatch(/SPFILE Included: Modification time: \d\d-[A-Z]{3}-\d\d\n {2}SPFILE db_unique_name: \w+\n {2}Control File Included: Ckp SCN: \d+ +Ckp time: \d\d-[A-Z]{3}-\d\d/);
  });

  it('is absent from a manual BACKUP CURRENT CONTROLFILE set', () => {
    rman('CONFIGURE CONTROLFILE AUTOBACKUP OFF;', "BACKUP CURRENT CONTROLFILE TAG 'CF1';");
    const out = rman('LIST BACKUP;');
    expect(out).toContain('Control File Included');
    expect(out).not.toContain('SPFILE Included');
  });

  it('puts the autobackups, not the manual set, in the SPFILE section of LIST BACKUP BY FILE, newest set first', () => {
    rman('CONFIGURE CONTROLFILE AUTOBACKUP ON;', "BACKUP DATAFILE 4 TAG 'DF4';", "BACKUP CURRENT CONTROLFILE TAG 'CF1';");
    const out = rman('LIST BACKUP BY FILE;');
    const controlSection = out.slice(out.indexOf('List of Control File Backups'), out.indexOf('List of SPFILE Backups'));
    expect(controlSection.indexOf(' CF1')).toBeLessThan(controlSection.lastIndexOf('TAG2'));
    expect(controlSection.endsWith('\n')).toBe(true);
    expect(controlSection.endsWith('\n\n')).toBe(false);
    const spfileSection = out.slice(out.indexOf('List of SPFILE Backups'));
    expect(spfileSection).toMatch(/TAG\d+T\d+/);
    expect(spfileSection).not.toContain('CF1');
  });
});
