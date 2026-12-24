/**
 * The control file and SPFILE set that follows a backup of datafile 1, measured on RMAN 23.26.4 (container ora, `rman target /` fed through stdin, CONFIGURE CONTROLFILE AUTOBACKUP OFF).
 * `backup datafile 1`, `backup datafile 1,3,7,11` and `backup database` write the datafile set and then a second set, `including current control file in backup set` + `including current SPFILE in backup set`, under ONE
 * `Starting backup` / `Finished backup` pair, with the same tag, no new `using channel` line and no autobackup; the second set lists with `Control File Included` and `SPFILE Included` and shows in the control file and SPFILE
 * sections of LIST BACKUP BY FILE. A backup that leaves datafile 1 out (`backup datafile 7`) does not write it, nor does one with autobackup ON (the autobackup takes its place), nor a failed or skipped backup. The FORMAT of
 * the command names the second piece too (measured shape of every set of one command). The simulator wrote the datafile set only. The same change keeps RESTORE away from that set: the restore looked for a datafile
 * supplier among every set and read the control file piece when the datafile piece was gone.
 * INCLUDE CURRENT CONTROLFILE (`backup tablespace users include current controlfile tag v4`) writes the control file set FIRST (`including current control file in backup set`, no SPFILE), then the datafile set, under one
 * banner with one tag; the simulator answered unknown command.
 * Discriminated with git stash on src/terminal and src/database: 3 of the 7 cases fall (the second set, its listing, its FORMAT); the four that pass either way are non-regressions: a backup without datafile 1 writes one set, autobackup ON
 * keeps the autobackup, a failed backup writes nothing more, and RESTORE (which only meets that set once it exists) keeps refusing a corrupt datafile piece.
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
  const created = ReactiveRmanSubShell.create(lab.prod, ['target', '/']);
  run = line => created.subShell.processLine(line).output.join('\n');
  run('CONFIGURE CONTROLFILE AUTOBACKUP OFF;');
});

describe('the control file and SPFILE set', () => {
  it('WITNESS: a backup that leaves datafile 1 out writes one set', () => {
    const text = run('BACKUP DATAFILE 4 TAG a;');
    expect(text.match(/starting full datafile backup set/g)).toHaveLength(1);
    expect(text).not.toContain('including current control file');
  });

  it('BACKUP DATAFILE 1 and BACKUP DATABASE write the second set under one banner', () => {
    for (const line of ['BACKUP DATAFILE 1 TAG s1;', 'BACKUP DATABASE TAG s2;']) {
      const text = run(line);
      expect(text, line).toMatch(/channel ORA_DISK_1: backup set complete, elapsed time: \S+\nchannel ORA_DISK_1: starting full datafile backup set\nchannel ORA_DISK_1: specifying datafile\(s\) in backup set\nincluding current control file in backup set\nincluding current SPFILE in backup set\nchannel ORA_DISK_1: starting piece 1 at \S+\nchannel ORA_DISK_1: finished piece 1 at \S+\npiece handle=\S+ tag=S\d comment=NONE\nchannel ORA_DISK_1: backup set complete, elapsed time: \S+\nFinished backup at \S+\n/);
      expect(text.match(/Starting backup at/g), line).toHaveLength(1);
      expect(text.match(/Finished backup at/g), line).toHaveLength(1);
      expect(text, line).not.toContain('Autobackup');
    }
  });

  it('the second set lists as a control file and SPFILE set', () => {
    run('BACKUP DATAFILE 1 TAG s1;');
    const listing = run('LIST BACKUP;');
    expect(listing).toMatch(/Tag: S1\n\s+Piece Name: \S+\n {2}Control File Included: Ckp SCN: \d+ {6}Ckp time: \S+\n {2}SPFILE Included: Modification time: \S+\n {2}SPFILE db_unique_name: \S+/);
    const byFile = run('LIST BACKUP BY FILE;');
    expect(byFile).toContain('List of Control File Backups');
    expect(byFile).toContain('List of SPFILE Backups');
  });

  it('with autobackup ON the autobackup takes its place', () => {
    run('CONFIGURE CONTROLFILE AUTOBACKUP ON;');
    const text = run('BACKUP DATAFILE 1 TAG s1;');
    expect(text.match(/starting full datafile backup set/g)).toHaveLength(1);
    expect(text).toContain('Starting Control File and SPFILE Autobackup');
  });

  it('a failed backup writes neither the second set nor an autobackup', () => {
    const text = run('BACKUP DATAFILE 1 DELETE INPUT TAG s1;');
    expect(text).toContain('RMAN-06030');
    expect(text).not.toContain('including current control file');
  });

  it('the FORMAT of the command names the second piece', () => {
    lab.sh(lab.prod, 'mkdir -p /u01/fmt && chown oracle:oinstall /u01/fmt');
    const handles = [...run("BACKUP DATAFILE 1 FORMAT '/u01/fmt/x_%U';").matchAll(/piece handle=(\S+)/g)].map(match => match[1]);
    expect(handles).toHaveLength(2);
    expect(handles.every(handle => handle.startsWith('/u01/fmt/x_'))).toBe(true);
  });

  it('RESTORE never takes its datafiles from that set', () => {
    run('BACKUP DATABASE TAG s1;');
    const listing = run('LIST BACKUP;');
    const datafilePiece = /Piece Name: (\S+nnndf\S+\.bkp)/.exec(listing)?.[1] ?? '';
    expect(datafilePiece).not.toBe('');
    lab.sh(lab.prod, `echo "gone" > ${datafilePiece}`);
    run('SHUTDOWN IMMEDIATE;');
    run('STARTUP MOUNT;');
    const out = run('RESTORE DATABASE;');
    expect(out).toContain('RMAN-06026: some targets not found - aborting restore');
    expect(out).not.toContain('ncsnf');
  });

  it('INCLUDE CURRENT CONTROLFILE writes the control file set before the datafile set', () => {
    const text = run('BACKUP TABLESPACE users INCLUDE CURRENT CONTROLFILE TAG v4;');
    expect(text).toMatch(/channel ORA_DISK_1: starting full datafile backup set\nchannel ORA_DISK_1: specifying datafile\(s\) in backup set\nincluding current control file in backup set\nchannel ORA_DISK_1: starting piece 1 at \S+\nchannel ORA_DISK_1: finished piece 1 at \S+\npiece handle=\S+ tag=V4 comment=NONE\nchannel ORA_DISK_1: backup set complete, elapsed time: \S+\nchannel ORA_DISK_1: starting full datafile backup set\nchannel ORA_DISK_1: specifying datafile\(s\) in backup set\ninput datafile file number=00004 name=\S+\n/);
    expect(text).not.toContain('including current SPFILE');
    expect(text.match(/Starting backup at/g)).toHaveLength(1);
    expect(text.match(/Finished backup at/g)).toHaveLength(1);
  });
});
