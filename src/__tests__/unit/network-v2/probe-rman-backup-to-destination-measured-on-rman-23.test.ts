/**
 * BACKUP ... TO DESTINATION '<dir>' measured on RMAN 23.26.4 (throwaway container ora_scratch, ARCHIVELOG, recovery area on). The OMF layout moves under the directory:
 * backup sets `<dir>/<DB_UNIQUE_NAME>/backupset/<yyyy_mm_dd>/o1_mf_<type>_<TAG>_<8 chars>_.bkp`, image copies `<dir>/<DB_UNIQUE_NAME>/datafile/o1_mf_<tablespace>_<8 chars>_.dbf`
 * (never under backupset, never `.bkp`), type codes `nnndf` datafiles, `annnn` archived logs, `ncnnf` a lone control file, `nnsnf` a lone SPFILE (the simulator wrote `ncsnf` for both);
 * a directory that does not exist is RMAN-03009 on the channel with ORA-01264 `Unable to create backup piece|datafile copy file name`, ORA-01262 and
 * `Linux-x86_64 Error: 2: No such file or directory` after the `starting piece` / `starting datafile copy` lines, and is not created; FORMAT with TO DESTINATION is RMAN-06018
 * `duplicate operand specified in backup specification: DFORMAT2`. The simulator answered `unknown command` for DATAFILE and TABLESPACE and silently ignored the clause for ARCHIVELOG ALL.
 * Not built: BACKUP RECOVERY AREA|FILES|DB_RECOVERY_FILE_DEST (its per-container GUID directories and the backup-of-backupset pieces of a recovery area are CDB-only), the autobackup lines
 * (the simulator is a 19c personality, autobackup OFF).
 * Discriminated with git stash on src/terminal and src/database: 8 of the 9 cases fall; the witness `backup datafile 4` (recovery area, unchanged) passes either way.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { buildRmanLab, type RmanLab } from '../../support/rmanLab';
import { resetCounters, MACAddress } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { resetAllOracleInstances } from '@/terminal/commands/database';

let lab: RmanLab;
const run = (statement: string): string => lab.prod.executeShellCommandSync(`printf '${statement.replace(/'/g, "'\\''").replace(/%/g, '%%')}\n' | rman target /`);

beforeEach(async () => {
  resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); resetAllOracleInstances();
  lab = await buildRmanLab();
  for (const sql of ['SHUTDOWN IMMEDIATE', 'STARTUP MOUNT', 'ALTER DATABASE ARCHIVELOG;', 'ALTER DATABASE OPEN;', 'ALTER SYSTEM SWITCH LOGFILE;']) lab.sql(lab.prod, sql);
  lab.prod.executeShellCommandSync('mkdir -p /tmp/d1 && chmod 777 /tmp/d1');
});

describe('backup sets under a destination', () => {
  it('BACKUP DATAFILE', () => {
    expect(run("backup datafile 4 to destination '/tmp/d1';")).toMatch(/piece handle=\/tmp\/d1\/ORCL\/backupset\/\d{4}_\d\d_\d\d\/o1_mf_nnndf_TAG\d{8}T\d{6}_[a-z0-9]{8}_\.bkp tag=TAG/);
  });
  it('BACKUP TABLESPACE with a double-quoted destination and a tag', () => {
    expect(run('backup tablespace users tag mytag to destination "/tmp/d1";')).toMatch(/piece handle=\/tmp\/d1\/ORCL\/backupset\/[\d_]+\/o1_mf_nnndf_MYTAG_[a-z0-9]{8}_\.bkp tag=MYTAG/);
  });
  it('BACKUP ARCHIVELOG ALL', () => {
    expect(run("backup archivelog all to destination '/tmp/d1';")).toMatch(/piece handle=\/tmp\/d1\/ORCL\/backupset\/[\d_]+\/o1_mf_annnn_TAG[\dT]+_[a-z0-9]{8}_\.bkp/);
  });
  it('a lone control file is ncnnf and a lone SPFILE nnsnf', () => {
    expect(run("backup current controlfile to destination '/tmp/d1';")).toMatch(/\/tmp\/d1\/ORCL\/backupset\/[\d_]+\/o1_mf_ncnnf_TAG/);
    expect(run("backup spfile to destination '/tmp/d1';")).toMatch(/\/tmp\/d1\/ORCL\/backupset\/[\d_]+\/o1_mf_nnsnf_TAG/);
  });
  it('witness: without the clause the recovery area is used', () => {
    expect(run('backup datafile 4;')).toMatch(/piece handle=\/u01\/app\/oracle\/fast_recovery_area\/ORCL\/backupset\//);
  });
});

describe('image copies under a destination', () => {
  it('BACKUP AS COPY writes <dir>/<DB>/datafile/o1_mf_<tablespace>_<id>_.dbf and LIST COPY shows it', () => {
    const output = run("backup as copy datafile 4 to destination '/tmp/d1';");
    expect(output).toMatch(/output file name=\/tmp\/d1\/ORCL\/datafile\/o1_mf_users_[a-z0-9]{8}_\.dbf tag=TAG\d{8}T\d{6} RECID=\d+ STAMP=\d+/);
    expect(run('list copy of datafile 4;')).toMatch(/Name: \/tmp\/d1\/ORCL\/datafile\/o1_mf_users_[a-z0-9]{8}_\.dbf/);
  });
  it('witness: without the clause an image copy is also named under datafile, not backupset', () => {
    expect(run('backup as copy datafile 4;')).toMatch(/output file name=\/u01\/app\/oracle\/fast_recovery_area\/ORCL\/datafile\/o1_mf_users_[a-z0-9]{8}_\.dbf/);
  });
});

describe('refusals', () => {
  it('FORMAT with TO DESTINATION is RMAN-06018 DFORMAT2', () => {
    expect(run("backup datafile 4 format '/tmp/x_%U' to destination '/tmp/d1';")).toMatch(/(?:RMAN-005[67]\d[^\n]*\n)*RMAN-03002: failure of backup command at [^\n]*\nRMAN-06018: duplicate operand specified in backup specification: DFORMAT2/);
  });
  it('a missing directory fails on the channel after the piece line and is not created', () => {
    const output = run("backup archivelog all to destination '/tmp/nonexistent_dir_y';");
    expect(output).toMatch(/channel ORA_DISK_1: starting archived log backup set\nchannel ORA_DISK_1: specifying archived log\(s\) in backup set\n(?:input archived log[^\n]*\n)*channel ORA_DISK_1: starting piece 1 at [^\n]*\n(?:RMAN-005[67]\d[^\n]*\n)*RMAN-03009: failure of backup command on ORA_DISK_1 channel at [^\n]*\nORA-01264: Unable to create backup piece file name\nORA-01262: Stat failed on a file destination directory\nLinux-x86_64 Error: 2: No such file or directory/);
    expect(lab.prod.executeShellCommandSync('test -d /tmp/nonexistent_dir_y && echo present || echo absent').trim()).toBe('absent');
    expect(run("backup as copy datafile 4 to destination '/tmp/nonexistent_dir_y';")).toMatch(/starting datafile copy\ninput datafile file number=00004[^\n]*\n(?:RMAN-005[67]\d[^\n]*\n)*RMAN-03009: failure of backup command on ORA_DISK_1 channel at [^\n]*\nORA-01264: Unable to create datafile copy file name\nORA-01262/);
  });
});
