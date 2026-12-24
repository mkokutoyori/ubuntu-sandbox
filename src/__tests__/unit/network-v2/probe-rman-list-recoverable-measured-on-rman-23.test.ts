/**
 * LIST ... RECOVERABLE, an unquoted tag and SET BACKUP COPIES / SET ARCHIVELOG DESTINATION, measured on RMAN 23.26.4 (container ora, `rman target /` fed through stdin; two tablespace backups tagged PA and PB, PA made UNAVAILABLE).
 * `list recoverable backup`, `list backup recoverable`, `list backup of tablespace users recoverable` and `list backup of database recoverable` print only the AVAILABLE sets; `list backup tag pa recoverable` answers
 * `specification does not match any backup in the repository`, `list backup recoverable tag pb` prints PB; `CHANGE BACKUP TAG pa UNAVAILABLE` takes the tag without quotes (the real tool takes it unquoted in every verb);
 * SET BACKUP COPIES 2 and SET ARCHIVELOG DESTINATION TO '/tmp' outside a RUN block are RMAN-03031.
 * The simulator answered `unknown command` to all of them. Not reproduced: the columns of `list copy recoverable` (the real tool prints the control file and archived log notices only).
 * Discriminated with git stash on src/terminal: 5 of the 6 cases fall; the one that passes either way is the witness that a plain LIST BACKUP still prints both sets.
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
  run('BACKUP TABLESPACE users TAG pa;');
  run('BACKUP TABLESPACE users TAG pb;');
  run('CHANGE BACKUP TAG pa UNAVAILABLE;');
});

describe('LIST RECOVERABLE', () => {
  it('WITNESS: a plain LIST BACKUP prints both sets', () => {
    const text = run('LIST BACKUP;');
    expect(text).toContain('Tag: PA');
    expect(text).toContain('Tag: PB');
  });

  it('the unquoted tag is taken by CHANGE', () => {
    expect(run('CHANGE BACKUP TAG pb UNAVAILABLE;')).toContain('Changed 1 objects to UNAVAILABLE status');
  });

  it('both word orders print only the available sets', () => {
    for (const line of ['LIST RECOVERABLE BACKUP;', 'LIST BACKUP RECOVERABLE;', 'LIST BACKUP OF TABLESPACE users RECOVERABLE;', 'LIST BACKUP OF DATABASE RECOVERABLE;', 'LIST RECOVERABLE BACKUP OF DATABASE;']) {
      const text = run(line);
      expect(text, line).toContain('Tag: PB');
      expect(text, line).not.toContain('Tag: PA');
    }
  });

  it('a tag filter combines with RECOVERABLE', () => {
    expect(run('LIST BACKUP TAG pa RECOVERABLE;')).toContain('specification does not match any backup in the repository');
    expect(run('LIST BACKUP RECOVERABLE TAG pb;')).toContain('Tag: PB');
  });

  it('SET BACKUP COPIES and SET ARCHIVELOG DESTINATION need a RUN block', () => {
    expect(run('SET BACKUP COPIES 2;')).toContain('RMAN-03031: this option of set command needs to be used inside a run block');
    expect(run("SET ARCHIVELOG DESTINATION TO '/tmp';")).toContain('RMAN-03031: this option of set command needs to be used inside a run block');
  });

  it('an available backup that is the only one left stays listed', () => {
    run('CHANGE BACKUP TAG pa AVAILABLE;');
    expect(run('LIST RECOVERABLE BACKUP;')).toContain('Tag: PA');
  });
});
