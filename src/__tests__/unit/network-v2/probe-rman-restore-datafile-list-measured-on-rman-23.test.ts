/**
 * RESTORE DATAFILE n,m,... and RESTORE TABLESPACE a, b measured on RMAN 23.26.4 (container ora_scratch, MOUNT, datafile 7 backed up as a copy, 11 and 3 as backup sets, 6 forms):
 * the list restores each file once, the copy first and then the sets in the order they were taken (`restoring datafile 00007`, then BS 126 for file 11, then BS 128 for file 3), a second
 * RESTORE of the same files prints one `skipping datafile N; already restored to file ...` per file IN THE ORDER OF THE REQUEST (3,7,11 and 11,3,7 give different orders), the copy-sourced
 * file included, then `restore not done; all files read only, offline, excluded, or already restored`; a number that is not a datafile is RMAN-20201 + RMAN-06010. The simulator answered
 * `unknown command` for a list of datafiles, restored only the first tablespace of a list, and restored a copy-sourced file again instead of skipping it.
 * Not measured: the order of the skip lines for RESTORE DATABASE, a list that mixes files already restored with files not restored.
 * Discriminated with git stash on src/terminal: all 6 cases fall (`unknown command` for every list, the preview of one too); no case passes either way.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { buildRmanLab } from '../../support/rmanLab';
import { resetCounters, MACAddress } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { resetAllOracleInstances } from '@/terminal/commands/database';
import { ReactiveRmanSubShell } from '@/terminal/subshells/rman/ReactiveRmanSubShell';

let run: (line: string) => string;

beforeEach(async () => {
  resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); resetAllOracleInstances();
  const lab = await buildRmanLab();
  lab.sql(lab.prod, 'SELECT 1 FROM dual;');
  for (const statement of ['SHUTDOWN IMMEDIATE', 'STARTUP MOUNT']) lab.sql(lab.prod, statement);
  const shell = ReactiveRmanSubShell.create(lab.prod, ['target', '/']).subShell;
  run = line => shell.processLine(line).output.join('\n');
  run('BACKUP AS COPY DATAFILE 4 TAG MC1;');
  run('BACKUP DATAFILE 3 TAG MS1;');
  run('BACKUP DATAFILE 2 TAG MS1;');
});

const restored = (out: string): number[] => [...out.matchAll(/restoring datafile 0*(\d+)/g)].map(match => Number(match[1]));
const skipped = (out: string): number[] => [...out.matchAll(/skipping datafile (\d+); already restored/g)].map(match => Number(match[1]));

describe('RESTORE with a list', () => {
  it('restores the copy first, then the sets in the order they were taken', () => {
    const out = run('RESTORE DATAFILE 4,2,3;');
    expect(restored(out)).toEqual([4, 3, 2]);
    expect(out).not.toContain('RMAN-');
  });

  it('accepts a space after the comma', () => {
    expect(restored(run('RESTORE DATAFILE 4, 3;'))).toEqual([4, 3]);
  });

  it('restores every tablespace of a list', () => {
    expect(restored(run('RESTORE TABLESPACE users, undotbs1;')).sort()).toEqual([3, 4]);
  });

  it('skips the files already restored in the order of the request, the copy included', () => {
    run('RESTORE DATAFILE 4,3,2;');
    const forward = run('RESTORE DATAFILE 3,4,2;');
    const backward = run('RESTORE DATAFILE 2,3,4;');
    expect(skipped(forward)).toEqual([3, 4, 2]);
    expect(skipped(backward)).toEqual([2, 3, 4]);
    expect(forward).toContain('restore not done; all files read only, offline, excluded, or already restored');
  });

  it('a number that is not a datafile stops at RMAN-20201 and RMAN-06010', () => {
    const out = run('RESTORE DATAFILE 3, 99;');
    expect(out).toContain('RMAN-20201: datafile not found in the recovery catalog');
    expect(out).toContain('RMAN-06010: error while looking up datafile: 99');
  });

  it('previews a list of datafiles', () => {
    expect(run('RESTORE DATAFILE 2,3,4 PREVIEW;')).toContain('List of Backup Sets');
  });
});
