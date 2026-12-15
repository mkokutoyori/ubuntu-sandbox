/**
 * BACKUP BACKUPSET measured on RMAN 23.26.4 (throwaway container ora_scratch, autobackup OFF, a CDB). `backup backupset all|<keys>|from tag <t>|completed ...` adds ONE COPY of each
 * selected set: per piece `channel ORA_DISK_1: input backup set: count=<n>, stamp=<s>, piece=<p>`, `starting piece`, `backup piece <source>`, `piece handle=<new> comment=NONE`
 * (named `o1_mf_nnnnf__<id>_.bkp`, no tag in the name, in the recovery area or under TO DESTINATION / FORMAT), `finished piece`, `backup piece complete, elapsed time`; the set keeps
 * its tag and LIST BACKUP shows one more `Copy #n`; `delete input` removes every previous copy and keeps the new one; `not backed up N times` prints
 * `skipping backup set key K; already backed up M time(s)` for the sets with at least N copies, before the work; no set at all is `specification does not match any backup set in the
 * repository` + `backup cancelled because there are no files to backup`; an unknown key is RMAN-20215 + RMAN-06159; `backup backupset;` is `found ";"` at column 17 and
 * `backup backupset tag x;` `found "tag"` at column 18, both expecting `all, completed, from, integer`. The simulator answered `unknown command`. The `count=` of the input line is
 * the control file RECID of the set on the real tool (157 for set 37); the simulator has no such record and prints the set key.
 * Discriminated with git stash on src/terminal and src/database: 8 of the 9 cases fall; the witness `backup datafile 3 tag t1` passes either way.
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

describe('backup backupset', () => {
  it('with no set at all is cancelled after the notice', () => {
    expect(run('backup backupset all;')).toMatch(/specification does not match any backup set in the repository\nbackup cancelled because there are no files to backup/);
  });
  it('an unknown key is RMAN-20215 + RMAN-06159', () => {
    run('backup datafile 3 tag t1;');
    expect(run('backup backupset 99;')).toMatch(/RMAN-03002: failure of backup command at [^\n]*\nRMAN-20215: backup set not found\nRMAN-06159: error while looking up backup set/);
  });
  it('syntax errors', () => {
    expect(run('backup backupset;')).toMatch(/found ";": expecting one of: "all, completed, from, integer"\nRMAN-01007: at line 1 column 17 file/);
    expect(run('backup backupset tag x;')).toMatch(/found "tag": expecting one of: "all, completed, from, integer"\nRMAN-01007: at line 1 column 18 file/);
  });
  it('adds a copy per set with the measured lines and keeps the tag', () => {
    run('backup datafile 3 tag t1;');
    const output = run('backup backupset all;');
    expect(output).toMatch(/channel ORA_DISK_1: input backup set: count=\d+, stamp=\d+, piece=1\nchannel ORA_DISK_1: starting piece 1 at [^\n]*\nchannel ORA_DISK_1: backup piece \S+o1_mf_nnndf_T1_\w+_\.bkp\npiece handle=\S+\/backupset\/[\d_]+\/o1_mf_nnnnf__[a-z0-9]{8}_\.bkp comment=NONE\nchannel ORA_DISK_1: finished piece 1 at [^\n]*\nchannel ORA_DISK_1: backup piece complete, elapsed time: \d\d:\d\d:\d\d/);
    expect(run('list backup summary;')).toMatch(/^1\s+B\s+F\s+A\s+DISK\s+\S+\s+1\s+2\s+NO\s+T1$/m);
  });
  it('from tag with delete input leaves only the new copy', () => {
    run('backup datafile 3 tag t1;'); run('backup datafile 4 tag t2;'); run('backup backupset all;');
    const output = run('backup backupset from tag t2 delete input;');
    expect(output).toMatch(/backup piece complete[^\n]*\ndeleted backup piece\nbackup piece handle=\S+o1_mf_nnndf_T2_\w+_\.bkp RECID=\d+ STAMP=\d+\ndeleted backup piece\nbackup piece handle=\S+o1_mf_nnnnf__\w+_\.bkp RECID=\d+ STAMP=\d+/);
    const summary = run('list backup summary;');
    expect(summary).toMatch(/^1\s+B\s+F\s+A\s+DISK\s+\S+\s+1\s+2\s+NO\s+T1$/m);
    expect(summary).toMatch(/^2\s+B\s+F\s+A\s+DISK\s+\S+\s+1\s+1\s+NO\s+T2$/m);
  });
  it('not backed up N times skips the covered sets first', () => {
    run('backup datafile 3 tag t1;'); run('backup datafile 4 tag t2;'); run('backup backupset 1;');
    expect(run('backup backupset all not backed up 2 times;')).toMatch(/skipping backup set key 1; already backed up 2 time\(s\)\nchannel ORA_DISK_1: input backup set: count=2,/);
    expect(run('backup backupset all not backed up 1 times;')).toMatch(/skipping backup set key 1; already backed up 2 time\(s\)\nskipping backup set key 2; already backed up 2 time\(s\)\n(?:RMAN-005[67]\d[^\n]*\n)*\s*Finished backup at/);
  });
  it('a completed window with no set is cancelled', () => {
    run('backup datafile 3 tag t1;');
    expect(run("backup backupset completed after 'sysdate+1';")).toMatch(/specification does not match any backup set in the repository\nbackup cancelled because there are no files to backup/);
  });
  it('to destination writes the copy under the directory', () => {
    run('backup datafile 3 tag t1;');
    expect(run("backup backupset 1 to destination '/tmp/d1';")).toMatch(/piece handle=\/tmp\/d1\/ORCL\/backupset\/[\d_]+\/o1_mf_nnnnf__[a-z0-9]{8}_\.bkp comment=NONE/);
  });
  it('witness: a plain datafile backup is unchanged', () => {
    expect(run('backup datafile 3 tag t1;')).toMatch(/piece handle=\S+o1_mf_nnndf_T1_[a-z0-9]{8}_\.bkp tag=T1 comment=NONE/);
  });
});
