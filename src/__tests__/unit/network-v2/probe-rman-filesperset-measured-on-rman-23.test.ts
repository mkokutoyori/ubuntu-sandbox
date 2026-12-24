/**
 * BACKUP ... FILESPERSET n measured on RMAN 23.26.4 (container ora_scratch, ARCHIVELOG, 11 datafiles in three containers, 14 forms, container removed afterwards):
 * the files of a datafile backup are cut in ceil(files / n) sets, one container at a time (a set never mixes the root, a PDB and the seed); inside a container the files go largest first
 * to the set with the smallest load that still has room, the sets are listed by decreasing load and the files of a set by decreasing size; `filesperset 0` is one set; the clause may stand
 * before or after the object list and also cuts incremental level 0/1 backups; a second clause stops at RMAN-06018 `FPERSET` after `using channel`, AS COPY at RMAN-06580; BACKUP SPFILE and
 * CURRENT CONTROLFILE ignore it. The simulator answered `unknown command` for the clause in either place.
 * Cases against the lab (4 datafiles of 800, 550, 200 and 100 MB): 8; the pure grouping is pinned on the measured sizes of the container (1080/680/35/7 root, 290/400/100 seed, 410/300/100/1 PDB).
 * Not built: the grouping per container (the lab has one), FILESPERSET with SECTION SIZE (each section stays its own set), BACKUP ARCHIVELOG ... FILESPERSET.
 * Discriminated with git stash on src/terminal: 8 of the 10 cases fall (the 6 lab cases that cut sets, the two refusals and the `filesperset 0` form, all `unknown command` when the clause comes first); the 2 grouping
 * cases pass in the stash run only because the new module is untracked and survives it, on the base they fail on the missing import.
 * The lab turns CONTROLFILE AUTOBACKUP OFF: the measured outputs carry no autobackup, and 19c turns it ON by default (measured on RMAN 19.3.0.0.0).
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { buildRmanLab } from '../../support/rmanLab';
import { resetCounters, MACAddress } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { resetAllOracleInstances } from '@/terminal/commands/database';
import { ReactiveRmanSubShell } from '@/terminal/subshells/rman/ReactiveRmanSubShell';
import { groupDatafilesPerSet } from '@/terminal/subshells/rman/core/datafileSetGrouping';

const MB = 1024 * 1024;
const file = (fileNo: number, megabytes: number) => ({ fileNo, path: `/f${fileNo}.dbf`, sizeBytes: megabytes * MB, tablespace: 'T' });
const numbers = (groups: ReadonlyArray<ReadonlyArray<{ fileNo: number }>>) => groups.map(group => group.map(entry => entry.fileNo));

let run: (line: string) => string;

const setsOf = (out: string): number[][] => out.split(/channel ORA_DISK_1: starting [^\n]*datafile backup set\n/).slice(1)
  .map(block => [...block.matchAll(/input datafile file number=0*(\d+)/g)].map(match => Number(match[1]))).filter(set => set.length > 0);

beforeEach(async () => {
  resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); resetAllOracleInstances();
  const lab = await buildRmanLab();
  lab.sql(lab.prod, 'SELECT 1 FROM dual;');
  for (const statement of ['SHUTDOWN IMMEDIATE', 'STARTUP MOUNT']) lab.sql(lab.prod, statement);
  const shell = ReactiveRmanSubShell.create(lab.prod, ['target', '/']).subShell;
  run = line => shell.processLine(line).output.join('\n');
  run('CONFIGURE CONTROLFILE AUTOBACKUP OFF;');
});

describe('grouping on the measured container', () => {
  it('cuts each container the way the real tool does', () => {
    const root = [file(1, 1080), file(3, 680), file(7, 7), file(11, 35)];
    const seed = [file(2, 290), file(4, 400), file(9, 100)];
    const pdb = [file(16, 300), file(17, 410), file(18, 100), file(19, 1)];
    expect(numbers(groupDatafilesPerSet(root, 2))).toEqual([[1, 7], [3, 11]]);
    expect(numbers(groupDatafilesPerSet(seed, 2))).toEqual([[4], [2, 9]]);
    expect(numbers(groupDatafilesPerSet(pdb, 2))).toEqual([[17, 19], [16, 18]]);
  });

  it('keeps the largest file alone when the set size leaves room elsewhere', () => {
    expect(numbers(groupDatafilesPerSet([file(1, 1080), file(3, 680), file(7, 7)], 2))).toEqual([[1], [3, 7]]);
    expect(numbers(groupDatafilesPerSet([file(1, 1080), file(3, 680), file(7, 7), file(11, 35)], 3))).toEqual([[1], [3, 11, 7]]);
    expect(numbers(groupDatafilesPerSet([file(1, 1080), file(3, 680), file(7, 7), file(11, 35)], 1))).toEqual([[1], [3], [11], [7]]);
  });
});

describe('FILESPERSET on the lab', () => {
  it('cuts four datafiles in two sets of two', () => {
    expect(setsOf(run('BACKUP FILESPERSET 2 DATAFILE 1,2,3,4 TAG F2;'))).toEqual([[1, 4], [2, 3]]);
  });

  it('is the same wherever the clause stands', () => {
    const before = setsOf(run('BACKUP FILESPERSET 2 DATAFILE 1,2,3,4 TAG F3;'));
    const after = setsOf(run('BACKUP DATAFILE 1,2,3,4 FILESPERSET 2 TAG F4;'));
    expect(before).toEqual([[1, 4], [2, 3]]);
    expect(after).toEqual(before);
  });

  it('records one set per group in the catalogue', () => {
    run('BACKUP DATAFILE 2,3,4 FILESPERSET 1 TAG F5;');
    expect(run('LIST BACKUP SUMMARY TAG F5;').split('\n').filter(row => /^\d+\s+B\s/.test(row)).length).toBe(3);
  });

  it('keeps the same tag on every set', () => {
    run('BACKUP DATAFILE 1,2,3,4 FILESPERSET 2;');
    const tags = new Set(run('LIST BACKUP SUMMARY;').split('\n').filter(row => /^\d+\s+B\s/.test(row)).map(row => row.trim().split(/\s+/).pop()));
    expect(tags.size).toBe(1);
  });

  it('cuts an incremental level 0 backup too', () => {
    expect(setsOf(run('BACKUP INCREMENTAL LEVEL 0 FILESPERSET 2 DATAFILE 1,2,3,4 TAG F6;'))).toEqual([[1, 4], [2, 3]]);
  });

  it('refuses a second clause after the channel is in use', () => {
    const out = run('BACKUP DATAFILE 1 FILESPERSET 2 FILESPERSET 3;');
    expect(out).toContain('RMAN-03002: failure of backup command');
    expect(out).toContain('RMAN-06018: duplicate operand specified in backup specification: FPERSET');
  });

  it('refuses AS COPY', () => {
    expect(run('BACKUP AS COPY FILESPERSET 2 DATAFILE 4;')).toContain('RMAN-06580: the FPERSET option cannot be used with AS COPY');
  });

  it('witness: filesperset 0 is one set', () => {
    expect(setsOf(run('BACKUP FILESPERSET 0 DATAFILE 1,2,3,4 TAG F7;'))).toEqual([[1, 2, 3, 4]]);
  });
});
