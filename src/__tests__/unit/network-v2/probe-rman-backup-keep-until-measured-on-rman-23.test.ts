/**
 * BACKUP ... KEEP UNTIL TIME measured on RMAN 23.26.4 (container ora, pty transcripts, mounted NOARCHIVELOG and open ARCHIVELOG). One command makes SEVERAL sets under one tag and one Starting/Finished banner:
 * the datafile set, then (ARCHIVELOG only) `current log archived` and an archived log set, then the SPFILE set and the control file set, each introduced by `using channel`, `backup will be obsolete on date` and one of
 * `archived logs required to recover from this backup will be backed up` (ARCHIVELOG) or `archived logs will not be kept or backed up` (NOARCHIVELOG), BEFORE `starting full datafile backup set`;
 * LIST BACKUP prints `Keep: BACKUP_LOGS` on every set in ARCHIVELOG and `Keep: NOLOGS` on every set in NOARCHIVELOG. A plain BACKUP SPFILE / CURRENT CONTROLFILE prints `specifying datafile(s) in backup set`
 * before `including current ...` (measured as well).
 * Discriminated with git stash on src/terminal: 5 of the 6 cases fall; BACKUP without KEEP still makes one set (the witness).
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

function archivelog(): void {
  for (const statement of ['SHUTDOWN IMMEDIATE', 'STARTUP MOUNT', 'ALTER DATABASE ARCHIVELOG;', 'ALTER DATABASE OPEN;']) lab.sql(lab.prod, statement);
  lab.sql(lab.prod, 'ALTER SYSTEM SWITCH LOGFILE;');
}

const rman = (...lines: string[]): string => lab.rman(lab.prod, ['CONNECT TARGET /;', ...lines].join('\n'));

describe('BACKUP KEEP UNTIL', () => {
  it('NOARCHIVELOG: three sets under one banner, the logs notice before each set', () => {
    const out = rman("BACKUP DATAFILE 4 KEEP UNTIL TIME 'sysdate+1' TAG 'K1';");
    expect(out.match(/Starting backup at/g)?.length).toBe(1);
    expect(out.match(/Finished backup at/g)?.length).toBe(1);
    expect(out).toMatch(/SID=\d+ device type=DISK\nbackup will be obsolete on date \S+\narchived logs will not be kept or backed up\nchannel ORA_DISK_1: starting full datafile backup set\nchannel ORA_DISK_1: specifying datafile\(s\) in backup set\ninput datafile file number=00004/);
    expect(out).toMatch(/backup set complete[^\n]*\nusing channel ORA_DISK_1\nbackup will be obsolete on date \S+\narchived logs will not be kept or backed up\nchannel ORA_DISK_1: starting full datafile backup set\nchannel ORA_DISK_1: specifying datafile\(s\) in backup set\nincluding current SPFILE in backup set\n/);
    expect(out).toMatch(/including current control file in backup set\n/);
    expect(out).not.toContain('current log archived');
  });

  it('NOARCHIVELOG: LIST BACKUP shows Keep: NOLOGS on the three sets', () => {
    rman("BACKUP DATAFILE 4 KEEP UNTIL TIME 'sysdate+1' TAG 'K1';");
    const out = rman("LIST BACKUP TAG 'K1';");
    expect(out.match(/Keep: NOLOGS +Until: \d\d-[A-Z]{3}-\d\d/g)?.length).toBe(3);
    expect(out).toContain('SPFILE Included');
    expect(out).toContain('Control File Included');
  });

  it('ARCHIVELOG: the datafile set, the archived log set, the SPFILE set and the control file set', () => {
    archivelog();
    const out = rman("BACKUP DATAFILE 4 KEEP UNTIL TIME 'sysdate+1' TAG 'K2';");
    expect(out.match(/Starting backup at/g)?.length).toBe(1);
    expect(out).toMatch(/archived logs required to recover from this backup will be backed up\nchannel ORA_DISK_1: starting full datafile backup set/);
    expect(out).toMatch(/backup set complete[^\n]*\ncurrent log archived\nusing channel ORA_DISK_1\nbackup will be obsolete on date \S+\narchived logs required to recover from this backup will be backed up\nchannel ORA_DISK_1: starting archived log backup set\n/);
    expect(out).toContain('including current SPFILE in backup set');
    expect(out).toContain('including current control file in backup set');
  });

  it('ARCHIVELOG: every set of the tag reads Keep: BACKUP_LOGS', () => {
    archivelog();
    rman("BACKUP DATAFILE 4 KEEP UNTIL TIME 'sysdate+1' TAG 'K2';");
    const out = rman("LIST BACKUP TAG 'K2';");
    expect(out.match(/Keep: BACKUP_LOGS +Until:/g)?.length).toBe(4);
    expect(out).toContain('List of Archived Logs in backup set');
  });

  it('a plain BACKUP SPFILE and CURRENT CONTROLFILE announce the datafile specification', () => {
    expect(rman("BACKUP SPFILE TAG 'SP1';")).toMatch(/starting full datafile backup set\nchannel ORA_DISK_1: specifying datafile\(s\) in backup set\nincluding current SPFILE in backup set\n/);
    expect(rman("BACKUP CURRENT CONTROLFILE TAG 'CF1';")).toMatch(/starting full datafile backup set\nchannel ORA_DISK_1: specifying datafile\(s\) in backup set\nincluding current control file in backup set\n/);
  });

  it('WITNESS: without KEEP a datafile backup still makes a single set and no Keep line', () => {
    const out = rman("BACKUP DATAFILE 4 TAG 'N1';");
    expect(out.match(/backup set complete/g)?.length).toBe(1);
    expect(rman("LIST BACKUP TAG 'N1';")).not.toContain('Keep:');
  });
});
