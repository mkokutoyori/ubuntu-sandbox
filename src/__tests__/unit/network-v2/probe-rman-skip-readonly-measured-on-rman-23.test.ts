/**
 * BACKUP ... SKIP READONLY measured on RMAN 23.26.4 (container ora, `rman target /` fed through stdin, a read-only tablespace of one file, autobackup OFF). A read-only file named by the command is not backed up
 * when SKIP READONLY is given: `skipping read-only file 21` is printed first, then the usual set announcement for the files that remain; when nothing remains the command prints the skip line and `Finished backup` and writes
 * no set at all; without SKIP READONLY the read-only file is backed up like any other. The clause is built for DATABASE, TABLESPACE and DATAFILE (full backups); SKIP OFFLINE and SKIP INACCESSIBLE are not built and stay
 * `unknown command`. The simulator glued the clause to the tablespace name.
 * Discriminated with git stash on src/terminal and src/database: 3 of the 6 cases fall; the three that pass either way are witnesses: a read-only tablespace is backed up without the clause, SKIP OFFLINE stays refused, and
 * the autobackup stays quiet when nothing was backed up (before the change because the command was unknown).
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { buildRmanLab, type RmanLab } from '../../support/rmanLab';
import { resetCounters, MACAddress } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { resetAllOracleInstances } from '@/terminal/commands/database';
import { ReactiveRmanSubShell } from '@/terminal/subshells/rman/ReactiveRmanSubShell';

let lab: RmanLab;
let run: (line: string) => string;

beforeEach(async () => {
  resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); resetAllOracleInstances();
  lab = await buildRmanLab();
  lab.sql(lab.prod, "CREATE TABLESPACE ro1 DATAFILE '/u01/app/oracle/oradata/ORCL/ro1.dbf' SIZE 10M;");
  lab.sql(lab.prod, 'ALTER TABLESPACE ro1 READ ONLY;');
  const created = ReactiveRmanSubShell.create(lab.prod, ['target', '/']);
  run = line => created.subShell.processLine(line).output.join('\n');
});

describe('SKIP READONLY', () => {
  it('WITNESS: a read-only tablespace is backed up when the clause is absent', () => {
    expect(run('BACKUP TABLESPACE ro1 TAG a;')).toMatch(/input datafile file number=0000\d name=\S+ro1\.dbf/);
  });

  it('nothing left to back up: the skip line and no set', () => {
    const text = run('BACKUP TABLESPACE ro1 SKIP READONLY TAG a;');
    expect(text).toMatch(/Starting backup at \S+\n[\s\S]*skipping read-only file \d+\nFinished backup at \S+/);
    expect(text).not.toContain('starting full datafile backup set');
    expect(run('LIST BACKUP SUMMARY;')).toContain('specification does not match any backup in the repository');
  });

  it('the other files of the command are still backed up, after the skip line', () => {
    const text = run('BACKUP TABLESPACE ro1,users SKIP READONLY TAG a;');
    expect(text).toMatch(/skipping read-only file \d+\nchannel ORA_DISK_1: starting full datafile backup set\nchannel ORA_DISK_1: specifying datafile\(s\) in backup set\ninput datafile file number=0000\d name=\S+users01\.dbf\n/);
    expect(text).not.toMatch(/input datafile file number=\d+ name=\S+ro1\.dbf/);
  });

  it('BACKUP DATABASE SKIP READONLY leaves the read-only file out', () => {
    const text = run('BACKUP DATABASE SKIP READONLY TAG a;');
    expect(text).toMatch(/skipping read-only file \d+\n/);
    expect(text).not.toMatch(/input datafile file number=\d+ name=\S+ro1\.dbf/);
    expect(text).toMatch(/input datafile file number=00001 name=\S+system01\.dbf/);
  });

  it('with autobackup ON nothing backed up means no autobackup either', () => {
    run('CONFIGURE CONTROLFILE AUTOBACKUP ON;');
    expect(run('BACKUP TABLESPACE ro1 SKIP READONLY TAG a;')).not.toContain('Autobackup');
  });

  it('WITNESS: SKIP INACCESSIBLE is not built and stays unknown', () => {
    expect(run('BACKUP TABLESPACE ro1 SKIP INACCESSIBLE TAG a;')).toContain('unknown command');
  });
});
