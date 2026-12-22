/**
 * MAXPIECESIZE measured on RMAN 23.26.4 (container ora, `run { allocate channel c1 device type disk maxpiecesize 3m; backup datafile 7 | 7,19 ... }`, backups deleted by tag): a datafile larger than the
 * piece size gives ONE backup set of N pieces (`#Pieces` 3 in LIST BACKUP SUMMARY for a 7 MB file), announced by a single `starting full datafile backup set`, one `input datafile` line, then
 * `starting piece k` / `finished piece k` / `piece handle` for each piece and one `backup set complete`; with two datafiles each is its own such set, the larger first (4 pieces, then 3).
 * The simulator made every piece a set of its own (N sets, N `backup set complete` lines). Applied here to BACKUP DATAFILE and TABLESPACE; BACKUP DATABASE keeps the old path (TODO.md).
 * Discriminated with git stash on src/terminal: 3 of the 4 cases fall; the witness (a file under the limit is one plain piece) passes either way.
 * The cases size MAXPIECESIZE against the 3080192 bytes USERS occupies, because a backup set holds only the occupied blocks (probe-rman-backup-set-holds-only-occupied-blocks);
 * they first cut the whole 100 MB file, which pinned that defect.
 * The lab turns CONTROLFILE AUTOBACKUP OFF: the measured outputs carry no autobackup, and 19c turns it ON by default (measured on RMAN 19.3.0.0.0).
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
  run('CONFIGURE CONTROLFILE AUTOBACKUP OFF;');
});

const rows = (out: string): string[] => out.split('\n').filter(line => /^\d+\s+B\s/.test(line));

describe('MAXPIECESIZE', () => {
  it('cuts a datafile into pieces of one set announced once', () => {
    run('CONFIGURE CHANNEL DEVICE TYPE DISK MAXPIECESIZE 800K;');
    const out = run('BACKUP DATAFILE 4 TAG P1;');
    expect(out.match(/starting full datafile backup set/g)?.length).toBe(1);
    expect(out.match(/backup set complete/g)?.length).toBe(1);
    expect(out.match(/channel ORA_DISK_1: starting piece \d+ at/g)?.length).toBe(4);
    expect(out.match(/piece handle=/g)?.length).toBe(4);
  });

  it('the catalogue holds one set with four pieces', () => {
    run('CONFIGURE CHANNEL DEVICE TYPE DISK MAXPIECESIZE 800K;');
    run('BACKUP DATAFILE 4 TAG P1;');
    const summary = rows(run('LIST BACKUP SUMMARY TAG P1;'));
    expect(summary.length).toBe(1);
    expect(summary[0]).toMatch(/ 4 +1 +NO +P1/);
  });

  it('a tablespace goes through the same path', () => {
    run('CONFIGURE CHANNEL DEVICE TYPE DISK MAXPIECESIZE 2M;');
    const out = run('BACKUP TABLESPACE USERS TAG P2;');
    expect(out.match(/backup set complete/g)?.length).toBe(1);
    expect(out.match(/piece handle=/g)?.length).toBe(2);
  });

  it('WITNESS: a file under the limit is one plain piece', () => {
    run('CONFIGURE CHANNEL DEVICE TYPE DISK MAXPIECESIZE 500M;');
    const out = run('BACKUP DATAFILE 4 TAG P3;');
    expect(out.match(/piece handle=/g)?.length).toBe(1);
    expect(out).toContain('Finished backup at');
  });
});
