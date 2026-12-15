/**
 * BACKUP RECOVERY AREA | RECOVERY FILES | DB_RECOVERY_FILE_DEST measured on RMAN 23.26.4 (throwaway container, ARCHIVELOG, recovery area on, a CDB). The empty classes are announced first,
 * in the order archived log, datafile copy, backup set (all three empty: `backup cancelled because there are no files to backup`); with files present and no TO DESTINATION the
 * command stops with RMAN-06603 after those notices; with TO DESTINATION it backs up, in this order, the archived logs not yet backed up, each datafile copy of the area in one
 * set (`including datafile copy of datafile 00004 in backup set`, `input file name=<copy>`), then adds a copy of each backup set of the area (the lines of BACKUP BACKUPSET); a second run
 * prints `skipping datafile copy <path>; already backed up 1 time(s)` and `skipping backup set key K; already backed up 1 time(s)` (the set count is the number of backups of the
 * set, one less than its copies; BACKUP BACKUPSET NOT BACKED UP counts the copies, measured the same day, the reason of the difference is not known). The simulator answered
 * `unknown command`. Not reproduced: one set per container (CDB), the archived-log class (the simulator archives outside the recovery area), the autobackup lines (19c personality).
 * Discriminated with git stash on src/terminal and src/database: all 6 cases fall (the empty-area witness uses `recovery files`, which was `unknown command`; the `recovery area` form of it is pinned by probe-rman-backup-of-copies-measured-on-rman-23).
 * The lab turns CONTROLFILE AUTOBACKUP OFF: the measured outputs carry no autobackup, and 19c turns it ON by default (measured on RMAN 19.3.0.0.0).
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { buildRmanLab, type RmanLab } from '../../support/rmanLab';
import { resetCounters, MACAddress } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { resetAllOracleInstances } from '@/terminal/commands/database';
import { ReactiveRmanSubShell } from '@/terminal/subshells/rman/ReactiveRmanSubShell';
import { BackupKey } from '@/terminal/subshells/rman/values/BackupKey';

let lab: RmanLab;
let run: (line: string) => string;

beforeEach(async () => {
  resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); resetAllOracleInstances(); BackupKey._reset();
  lab = await buildRmanLab();
  for (const sql of ['SHUTDOWN IMMEDIATE', 'STARTUP MOUNT', 'ALTER DATABASE ARCHIVELOG;', 'ALTER DATABASE OPEN;']) lab.sql(lab.prod, sql);
  lab.prod.executeShellCommandSync('mkdir -p /tmp/d1 && chmod 777 /tmp/d1');
  const shell = ReactiveRmanSubShell.create(lab.prod, ['target', '/']).subShell;
  run = line => shell.processLine(line).output.join('\n');
  run('CONFIGURE CONTROLFILE AUTOBACKUP OFF;');
});

const seed = (): void => { run('backup as copy datafile 4;'); run('backup datafile 3 tag t1;'); };

describe('backup recovery area', () => {
  it('witness: an empty area is cancelled after three notices', () => {
    expect(run('backup recovery files;')).toMatch(/does not match any archived log[^\n]*\n[^\n]*any datafile copy[^\n]*\n[^\n]*any backup set[^\n]*\nbackup cancelled because there are no files to backup/);
  });
  it('without TO DESTINATION it stops with RMAN-06603 after the notices of the empty classes', () => {
    seed();
    for (const form of ['backup recovery area;', 'backup recovery files;', 'backup db_recovery_file_dest;']) {
      const output = run(form);
      expect(output).toMatch(/specification does not match any archived log in the repository\n(?:RMAN-005[67]\d[^\n]*\n)*RMAN-03002: failure of backup command at [^\n]*\nRMAN-06603: TO DESTINATION option must be specified with RECOVERY AREA, RECOVERY FILES or DB_RECOVERY_FILE_DEST on disk device/);
      expect(output).not.toMatch(/any datafile copy|any backup set/);
    }
  });
  it('with TO DESTINATION the datafile copy goes into one set', () => {
    seed();
    expect(run("backup recovery area to destination '/tmp/d1';")).toMatch(/channel ORA_DISK_1: starting full datafile backup set\nchannel ORA_DISK_1: including datafile copy of datafile 00004 in backup set\ninput file name=\S+\/datafile\/o1_mf_users_\w+_\.dbf\n/);
  });
  it('then adds a copy of each backup set of the area', () => {
    seed();
    const output = run("backup recovery files to destination '/tmp/d1';");
    expect(output).toMatch(/channel ORA_DISK_1: input backup set: count=\d+, stamp=\d+, piece=1\nchannel ORA_DISK_1: starting piece 1 at [^\n]*\nchannel ORA_DISK_1: backup piece \S+o1_mf_nnndf_T1_\w+_\.bkp\npiece handle=\/tmp\/d1\/ORCL\/backupset\/[\d_]+\/o1_mf_nnnnf__\w{8}_\.bkp comment=NONE/);
    expect(output.indexOf('including datafile copy')).toBeLessThan(output.indexOf('input backup set'));
  });
  it('a second run skips what is already backed up', () => {
    seed();
    run("backup recovery area to destination '/tmp/d1';");
    const output = run("backup recovery area to destination '/tmp/d1';");
    expect(output).toMatch(/skipping datafile copy \S+o1_mf_users_\w+_\.dbf; already backed up 1 time\(s\)\nskipping backup set key 2; already backed up 1 time\(s\)\n(?:RMAN-005[67]\d[^\n]*\n)*\s*Finished backup/);
    expect(output).not.toMatch(/starting piece/);
  });
  it('the copies land in the listing', () => {
    seed();
    run("backup recovery area to destination '/tmp/d1';");
    expect(run('list backup summary;')).toMatch(/^2\s+B\s+F\s+A\s+DISK\s+\S+\s+1\s+2\s+NO\s+T1$/m);
  });
});
