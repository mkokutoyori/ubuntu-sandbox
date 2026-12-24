/**
 * BACKUP ... SKIP OFFLINE measured on RMAN 23.26.4 (container ora, `rman target /` fed through stdin, a tablespace taken OFFLINE NORMAL, autobackup OFF). An offline file named by the command is backed up when the clause is absent;
 * with SKIP OFFLINE the command prints `skipping offline file N` first; when other files remain it adds `RMAN-06060: warning: skipping datafile compromises tablespace <NAME> recoverability` before the set announcement; when
 * nothing remains it prints the skip line and `Finished backup` and writes no set. `SKIP OFFLINE SKIP READONLY` together is accepted. SKIP INACCESSIBLE backs up an accessible offline file, as measured;
 * its effect on a missing file is in probe-rman-backup-of-a-missing-file-measured-on-19c.
 * Discriminated with git stash on src/terminal and src/database: 4 of the 5 cases fall; the one that passes either way is the witness that an offline file is backed up without the clause.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { buildRmanLab, type RmanLab } from '../../support/rmanLab';
import { resetCounters, MACAddress } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { resetAllOracleInstances } from '@/terminal/commands/database';
import { ReactiveRmanSubShell } from '@/terminal/subshells/rman/ReactiveRmanSubShell';

let run: (line: string) => string;

beforeEach(async () => {
  resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); resetAllOracleInstances();
  const lab: RmanLab = await buildRmanLab();
  lab.sql(lab.prod, "CREATE TABLESPACE off1 DATAFILE '/u01/app/oracle/oradata/ORCL/off1.dbf' SIZE 10M;");
  lab.sql(lab.prod, 'ALTER TABLESPACE off1 OFFLINE NORMAL;');
  const created = ReactiveRmanSubShell.create(lab.prod, ['target', '/']);
  run = line => created.subShell.processLine(line).output.join('\n');
});

describe('SKIP OFFLINE', () => {
  it('WITNESS: an offline file is backed up when the clause is absent', () => {
    expect(run('BACKUP TABLESPACE off1 TAG a;')).toMatch(/input datafile file number=0000\d name=\S+off1\.dbf/);
  });

  it('nothing left to back up: the skip line and no set', () => {
    const text = run('BACKUP TABLESPACE off1 SKIP OFFLINE TAG a;');
    expect(text).toMatch(/skipping offline file \d+\nFinished backup at \S+/);
    expect(text).not.toContain('starting full datafile backup set');
    expect(text).not.toContain('RMAN-06060');
  });

  it('the other files are backed up, after the skip line and the recoverability warning', () => {
    const text = run('BACKUP TABLESPACE off1,users SKIP OFFLINE TAG a;');
    expect(text).toMatch(/skipping offline file \d+\nRMAN-06060: warning: skipping datafile compromises tablespace OFF1 recoverability\nchannel ORA_DISK_1: starting full datafile backup set\nchannel ORA_DISK_1: specifying datafile\(s\) in backup set\ninput datafile file number=0000\d name=\S+users01\.dbf\n/);
  });

  it('SKIP OFFLINE SKIP READONLY is accepted', () => {
    expect(run('BACKUP TABLESPACE off1 SKIP OFFLINE SKIP READONLY TAG a;')).toMatch(/skipping offline file \d+\nFinished backup/);
  });

  it('SKIP INACCESSIBLE backs up an offline file that is still on the disk', () => {
    const text = run('BACKUP TABLESPACE off1 SKIP INACCESSIBLE TAG a;');
    expect(text).toContain('backup set complete');
    expect(text).not.toContain('skipping');
  });
});
