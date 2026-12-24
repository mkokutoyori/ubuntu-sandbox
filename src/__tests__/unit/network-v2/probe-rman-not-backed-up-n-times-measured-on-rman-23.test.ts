/**
 * BACKUP ... NOT BACKED UP n TIMES measured on RMAN 23.26.4 (container ora, `rman target /` fed through stdin, autobackup OFF). On a MOUNTED database a file is skipped when it already has n backups:
 * `skipping datafile 7; already backed up 1 time(s)` printed before the set announcement (`backup datafile 7 not backed up 1 times` after one backup, then `... 2 times` backs it up again, and with 7 and another file
 * the other file is backed up while 7 is skipped with `2 time(s)`); when nothing remains the command prints the skip line and `Finished backup`, no set. On an OPEN database no online file is ever skipped (its checkpoint moves
 * with every backup): `backup datafile 7 not backed up 1 times` backs 7 up again, and so does `... 2 times`. The simulator skipped on a count of sets anywhere in the catalogue, open or not, and printed the set announcement before
 * deciding.
 * The count only includes backups whose checkpoint equals the file's: on a mounted database, the backups taken since the database was closed normally (probe-rman-backup-optimization-identical-datafiles).
 * Discriminated with git stash on src/terminal and src/database: all 4 cases fall (the clause was only accepted in front of DATABASE, where it skipped on a set count).
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { buildRmanLab, type RmanLab } from '../../support/rmanLab';
import { resetCounters, MACAddress } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { resetAllOracleInstances } from '@/terminal/commands/database';
import { ReactiveRmanSubShell } from '@/terminal/subshells/rman/ReactiveRmanSubShell';

let run: (line: string) => string;

async function session(mounted: boolean): Promise<void> {
  resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); resetAllOracleInstances();
  const lab: RmanLab = await buildRmanLab();
  const created = ReactiveRmanSubShell.create(lab.prod, ['target', '/']);
  run = line => created.subShell.processLine(line).output.join('\n');
  if (mounted) {
    run('SHUTDOWN IMMEDIATE;');
    run('STARTUP MOUNT;');
  }
}

describe('NOT BACKED UP n TIMES', () => {
  describe('on a mounted database', () => {
    beforeEach(async () => { await session(true); });

    it('the first backup is taken', () => {
      expect(run('BACKUP DATAFILE 4 NOT BACKED UP 1 TIMES TAG a;')).toContain('input datafile file number=00004');
    });

    it('a file with n backups is skipped, the skip line comes first and no set is written', () => {
      run('BACKUP DATAFILE 4 TAG a;');
      const text = run('BACKUP DATAFILE 4 NOT BACKED UP 1 TIMES TAG b;');
      expect(text).toMatch(/Starting backup at \S+\n[\s\S]*skipping datafile 4; already backed up 1 time\(s\)\nFinished backup at \S+/);
      expect(text).not.toContain('starting full datafile backup set');
    });

    it('a higher count backs the file up again, and the other files of the command are backed up', () => {
      run('BACKUP DATAFILE 4 TAG a;');
      expect(run('BACKUP DATAFILE 4 NOT BACKED UP 2 TIMES TAG c;')).toContain('input datafile file number=00004');
      const text = run('BACKUP DATAFILE 4,3 NOT BACKED UP 1 TIMES TAG d;');
      expect(text).toMatch(/skipping datafile 4; already backed up 2 time\(s\)\nchannel ORA_DISK_1: starting full datafile backup set\nchannel ORA_DISK_1: specifying datafile\(s\) in backup set\ninput datafile file number=00003 name=\S+\n/);
    });
  });

  describe('on an open database', () => {
    beforeEach(async () => { await session(false); });

    it('an online file is never skipped', () => {
      run('BACKUP DATAFILE 4 TAG a;');
      for (const count of [1, 2]) {
        const text = run(`BACKUP DATAFILE 4 NOT BACKED UP ${count} TIMES TAG b${count};`);
        expect(text, `${count}`).toContain('input datafile file number=00004');
        expect(text, `${count}`).not.toContain('skipping datafile');
      }
    });
  });
});
