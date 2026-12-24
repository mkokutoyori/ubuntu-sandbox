/**
 * BACKUP ... NOT BACKED UP SINCE TIME 't' measured on RMAN 23.26.4 (container ora, `rman target /` fed through stdin). A datafile already backed up at or after the time is not backed up again: the command prints
 * `skipping datafile 7; already backed up on 11-DEC-26` (the date of that backup) before any set announcement, backs up the files that remain, and when nothing remains prints the skip line and `Finished backup`
 * with no set and no autobackup. A time in the future (`sysdate+1`) backs everything up. Built for DATABASE, TABLESPACE and DATAFILE (full backups). The simulator glued the clause to the tablespace name or answered
 * unknown command.
 * Discriminated with git stash on src/terminal and src/database: 4 of the 5 cases fall (the clause was unknown); the one that passes either way is the autobackup case, quiet because the command did nothing.
 * 19c turns CONTROLFILE AUTOBACKUP ON by default (measured on RMAN 19.3.0.0.0): the summary also lists the autobackup of the first backup, so the skip case counts the sets by tag.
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
  const created = ReactiveRmanSubShell.create(lab.prod, ['target', '/']);
  run = line => created.subShell.processLine(line).output.join('\n');
});

describe('NOT BACKED UP SINCE TIME', () => {
  it('the first backup has nothing to skip', () => {
    const text = run("BACKUP TABLESPACE users NOT BACKED UP SINCE TIME 'sysdate-1' TAG a;");
    expect(text).toMatch(/input datafile file number=0000\d name=\S+users01\.dbf/);
  });

  it('a file backed up since the time is skipped, with the date of that backup', () => {
    run('BACKUP TABLESPACE users TAG a;');
    const text = run("BACKUP TABLESPACE users NOT BACKED UP SINCE TIME 'sysdate-1' TAG b;");
    expect(text).toMatch(/Starting backup at \S+\n[\s\S]*skipping datafile \d+; already backed up on \d\d-[A-Z]{3}-\d\d\nFinished backup at \S+/);
    expect(text).not.toContain('starting full datafile backup set');
    const summary = run('LIST BACKUP SUMMARY;');
    expect(summary.match(/^\d+\s+B\s+F\s.*\sA$/gm)).toHaveLength(1);
    expect(summary).not.toMatch(/\sB$/m);
  });

  it('a time in the future backs the file up again', () => {
    run('BACKUP TABLESPACE users TAG a;');
    expect(run("BACKUP TABLESPACE users NOT BACKED UP SINCE TIME 'sysdate+1' TAG b;")).toContain('starting full datafile backup set');
  });

  it('the files that remain are backed up after the skip line', () => {
    run('BACKUP DATAFILE 4 TAG a;');
    const text = run("BACKUP DATAFILE 3,4 NOT BACKED UP SINCE TIME 'sysdate-1' TAG b;");
    expect(text).toMatch(/skipping datafile 4; already backed up on \S+\nchannel ORA_DISK_1: starting full datafile backup set\nchannel ORA_DISK_1: specifying datafile\(s\) in backup set\ninput datafile file number=00003 name=\S+\n/);
    expect(text).not.toMatch(/input datafile file number=00004/);
  });

  it('with autobackup ON a command that backed nothing up writes no autobackup', () => {
    run('CONFIGURE CONTROLFILE AUTOBACKUP ON;');
    run('BACKUP TABLESPACE users TAG a;');
    expect(run("BACKUP TABLESPACE users NOT BACKED UP SINCE TIME 'sysdate-1' TAG b;")).not.toContain('Autobackup');
  });
});
