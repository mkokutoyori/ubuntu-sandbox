/**
 * BACKUP DATABASE SECTION SIZE measured on RMAN 23.26.4 (throwaway container from the image of `ora`, `backup database section size 400m`, and once on `ora` with 600m): each file larger than the section
 * is ONE set with N pieces (SYSTEM 3 pieces, SYSAUX 2 in LIST BACKUP SUMMARY, set keys in the order of the first section), but the sections are written in rounds that alternate direction: round 0 in
 * file order (SYSTEM s0, SYSAUX s0), round 1 reversed (SYSAUX s1, SYSTEM s1), round 2 forward again (SYSTEM s2); both measurements show exactly that order. Every section is announced in its own
 * `starting full datafile backup set` block with its `input datafile` line and `backing up blocks a through b for section k`. The files that fit in one section follow, grouped in one set, largest first.
 * Revised on 19.3.0.0.0 Enterprise Edition, the edition the simulator announces: one channel writes the sections of each file in order, with no `for section k`; the files that
 * fit in one section take their place by total size, before UNDOTBS1 when they weigh more (here they are the lightest).
 * The simulator ignored the clause on BACKUP DATABASE (rule 6: a criterion it parsed and did not evaluate).
 * Discriminated with git stash on src/terminal: 3 of the 4 cases fall; the witness (a section larger than every file is the plain database backup) passes either way.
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

const sections = (out: string): string[] => out.split('\n')
  .filter(line => /^backing up blocks/.test(line) || /^input datafile file number=0000[1-4] /.test(line))
  .map(line => (/^input/.test(line) ? `f${/number=0000(\d)/.exec(line)![1]}` : `b${/blocks (\d+)/.exec(line)![1]}`));

describe('BACKUP DATABASE SECTION SIZE', () => {
  it('writes the sections of a file one after the other, the biggest file first', () => {
    const out = run("BACKUP DATABASE SECTION SIZE 300M TAG SS1;");
    expect(sections(out).slice(0, 10)).toEqual(['f1', 'b1', 'f1', 'b38401', 'f1', 'b76801', 'f2', 'b1', 'f2', 'b38401']);
  });

  it('catalogues one set per sectioned file with its pieces', () => {
    run("BACKUP DATABASE SECTION SIZE 300M TAG SS1;");
    const summary = run('LIST BACKUP SUMMARY;');
    const rows = summary.split('\n').filter(line => /\sSS1$/.test(line)).map(line => line.trim().split(/\s+/)[6]);
    expect(rows.slice(0, 3)).toEqual(['3', '2', '1']);
  });

  it('groups the files that fit in one section after the sectioned ones', () => {
    const out = run("BACKUP DATABASE SECTION SIZE 300M TAG SS1;");
    const last = out.slice(out.lastIndexOf('backing up blocks'));
    expect(last.indexOf('number=00003')).toBeGreaterThan(-1);
    expect(last.indexOf('number=00003')).toBeLessThan(last.indexOf('number=00004'));
    expect(out.match(/backing up blocks/g)?.length).toBe(5);
  });

  it('witness: a section larger than every file is the plain backup', () => {
    const out = run("BACKUP DATABASE SECTION SIZE 2G TAG SS2;");
    expect(out).not.toContain('backing up blocks');
    expect(out.match(/input datafile file number/g)?.length).toBe(4);
  });
});
