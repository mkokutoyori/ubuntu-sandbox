/**
 * BACKUP ... SECTION SIZE measured on RMAN 23.26.4 (container ora, 6 forms on a 896-block and a 2688-block datafile, backups deleted by tag): a datafile larger than the section is cut in sections
 * of size/8 KB blocks (minimum 4 blocks: `1k` gives 4), each announced inside its own `starting full datafile backup set` ... `backing up blocks a through b for section k` ... `starting piece k`
 * ... `backup set complete` block, and the catalogue holds ONE set with N pieces (`#Pieces` N in LIST BACKUP SUMMARY); a datafile that fits in one section is an ordinary set without a section line;
 * with several datafiles each is its own set, the largest first. The simulator answered `unknown command` (the DATAFILE and TABLESPACE patterns did not accept the clause).
 * Not built: the size of a section that is not a whole number of blocks.
 * Revised on 19.3.0.0.0 Enterprise Edition, the edition the simulator announces: no `for section k` after the block range, and the files that fit in one section share a set.
 * Discriminated with git stash on src/terminal: all 5 cases fall (the clause was not accepted at all).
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
});

describe('SECTION SIZE', () => {
  it('cuts a datafile into sections announced one set block each', () => {
    const out = run('BACKUP DATAFILE 4 SECTION SIZE 30M TAG S1;');
    expect(out.match(/channel ORA_DISK_1: starting full datafile backup set/g)?.length).toBe(4);
    expect(out).toContain('backing up blocks 1 through 3840\n');
    expect(out).toContain('backing up blocks 3841 through 7680\n');
    expect(out).toContain('backing up blocks 11521 through 12800\n');
    expect(out).toMatch(/starting piece 4 at \S+\nchannel ORA_DISK_1: finished piece 4/);
  });

  it('keeps one set with N pieces in the catalogue', () => {
    run('BACKUP DATAFILE 4 SECTION SIZE 30M TAG S1;');
    expect(run('LIST BACKUP SUMMARY TAG S1;')).toMatch(/\d+ +B +F +A +DISK +\S+ +4 +1 +NO +S1/);
    expect(run('LIST BACKUP SUMMARY TAG S1;').split('\n').filter(row => /^\d+\s+B\s/.test(row)).length).toBe(1);
  });

  it('a datafile that fits in one section is an ordinary set', () => {
    const out = run('BACKUP DATAFILE 4 SECTION SIZE 500M TAG S2;');
    expect(out).not.toContain('backing up blocks');
    expect(out.match(/starting full datafile backup set/g)?.length).toBe(1);
  });

  it('a tablespace goes through the same path', () => {
    const out = run('BACKUP TABLESPACE USERS SECTION SIZE 40M TAG S3;');
    expect(out).toContain('backing up blocks 1 through 5120\n');
    expect(out).toContain('backing up blocks 10241 through 12800\n');
  });

  it('a section below 4 blocks is rounded up to 4', () => {
    const out = run('BACKUP DATAFILE 4 SECTION SIZE 1K TAG S4;');
    expect(out).toContain('backing up blocks 1 through 4\n');
    expect(out).toContain('backing up blocks 5 through 8\n');
  });
});
