/**
 * Measured on a real 19.3.0.0.0 Enterprise Edition (container without network, ARCHIVELOG, autobackup ON), RMAN and V$ views read back:
 * - PARALLELISM n announces and uses n channels; CONFIGURE DEVICE TYPE and CONFIGURE CHANNEL release every open channel right after `successfully stored`;
 * - files per set = min(FILESPERSET or 64, files / channels rounded up); files by descending size go to the least loaded set (a tie goes to the later one), every channel prints its opening
 *   up to `starting piece` before the first `finished piece`, a channel that ends takes the next set;
 * - keys follow the order of completion, SET_COUNT the order of start;
 * - SECTION SIZE: one set per file, one piece per section, `backing up blocks a through b` without `for section`, the incremental level kept, MULTI_SECTION YES, SECTION_SIZE in blocks,
 *   LIST BACKUP lists the pieces under `Backup Set Copy #1`; with a channel MAXPIECESIZE it is refused with RMAN-06808;
 * - ORA-19504 on one channel prints RMAN-03009 for it, disables it and gives its set to another; on the last channel it ends the job, with every user channel released first;
 * - V$SESSION_LONGOPS keeps one finished `RMAN: aggregate input` row per backup job, its TOTALWORK the blocks of every datafile backed up;
 * - CONFIGURE CHANNEL k ... FORMAT concerns channel k alone; an Enterprise Edition never prints RMAN-06908.
 * Discriminated with git stash on src/terminal and src/database: 11 of the 12 cases fall. Pass either way: the WITNESS, one channel makes one set of every datafile.
 * Not reproduced: a full recovery area with other work pending (`continuing other job steps`) is implemented from the same capture but not exercised here.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { buildRmanLab, type RmanLab } from '../../support/rmanLab';
import { resetCounters, MACAddress } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { resetAllOracleInstances } from '@/terminal/commands/database';
import { ReactiveRmanSubShell } from '@/terminal/subshells/rman/ReactiveRmanSubShell';
import { SqlPlusSubShell } from '@/terminal/subshells/SqlPlusSubShell';

let lab: RmanLab;
let shell: ReactiveRmanSubShell;
const run = (line: string): string => shell.processLine(line).output.join('\n');
const matches = (text: string, pattern: RegExp): string[] => [...text.matchAll(pattern)].map(match => match[1]);

beforeEach(async () => {
  resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); resetAllOracleInstances();
  lab = await buildRmanLab();
  shell = ReactiveRmanSubShell.create(lab.prod, ['target', '/']).subShell as ReactiveRmanSubShell;
});

function rows(select: string): string[][] {
  const sqlplus = SqlPlusSubShell.create(lab.prod, ['/', 'as', 'sysdba']).subShell;
  sqlplus.processLine("SET PAGESIZE 0 FEEDBACK OFF LINESIZE 32767 COLSEP '|'");
  const out = sqlplus.processLine(select).output;
  sqlplus.dispose();
  return out.filter(line => line.includes('|')).map(line => line.split('|').map(cell => cell.trim()));
}

describe('RMAN works on several channels like 19.3 Enterprise Edition', () => {
  it('WITNESS: with one channel, one set holds every datafile', () => {
    const out = run('BACKUP DATABASE;');
    expect(out.match(/starting full datafile backup set/g)).toHaveLength(1);
    expect(out).toMatch(/Finished backup at/);
  });

  it('PARALLELISM 2 announces two channels, then reuses both', () => {
    run('CONFIGURE DEVICE TYPE DISK PARALLELISM 2;');
    expect(run('BACKUP DATABASE;')).toMatch(/allocated channel: ORA_DISK_1\nchannel ORA_DISK_1: SID=\d+ device type=DISK\nallocated channel: ORA_DISK_2\nchannel ORA_DISK_2: SID=\d+ device type=DISK\n/);
    expect(run('BACKUP DATABASE;')).toContain('using channel ORA_DISK_1\nusing channel ORA_DISK_2\n');
  });

  it('CONFIGURE DEVICE TYPE releases the open channels after its confirmation', () => {
    run('BACKUP DATAFILE 1;');
    expect(run('CONFIGURE DEVICE TYPE DISK PARALLELISM 2;')).toContain('new RMAN configuration parameters are successfully stored\nreleased channel: ORA_DISK_1');
  });

  it('every channel opens its set before any of them finishes, and the biggest file goes to the first', () => {
    run('CONFIGURE DEVICE TYPE DISK PARALLELISM 2;');
    const out = run('BACKUP DATABASE;');
    expect(matches(out, /channel (ORA_DISK_\d): starting piece/g)).toEqual(['ORA_DISK_1', 'ORA_DISK_2']);
    expect(out.indexOf('channel ORA_DISK_2: starting piece 1')).toBeLessThan(out.indexOf('finished piece'));
    expect(out).toMatch(/channel ORA_DISK_1: specifying datafile\(s\) in backup set\ninput datafile file number=00001 /);
  });

  it('keys follow the completions, SET_COUNT the starts', () => {
    run('CONFIGURE DEVICE TYPE DISK PARALLELISM 2;');
    const finished = matches(run('BACKUP DATABASE;'), /channel (ORA_DISK_\d): finished piece/g);
    const [first, second] = rows('SELECT recid, set_count FROM v$backup_set ORDER BY recid;').map(row => Number(row[1]));
    expect(finished[0] === 'ORA_DISK_1').toBe(first < second);
    expect(finished[0]).toBe('ORA_DISK_2');
  });

  it('SECTION SIZE makes one set of several pieces, seen by the views and by LIST', () => {
    run('CONFIGURE DEVICE TYPE DISK PARALLELISM 2;');
    const out = run("BACKUP DATAFILE 1 SECTION SIZE 300M TAG 'tranches';");
    expect(out).toContain('backing up blocks 1 through 38400\nchannel ORA_DISK_1: starting piece 1');
    expect(out).not.toContain('for section');
    const pieces = new Set(matches(out, /finished piece (\d+)/g)).size;
    expect(pieces).toBeGreaterThan(1);
    expect(rows('SELECT pieces, multi_section FROM v$backup_set ORDER BY recid;')[0]).toEqual([String(pieces), 'YES']);
    expect(rows('SELECT file#, section_size FROM v$backup_datafile WHERE file# = 1;')).toEqual([['1', '38400']]);
    expect(run("LIST BACKUP TAG 'tranches';")).toMatch(/List of Datafiles in backup set (\d+)\n[\s\S]*Backup Set Copy #1 of backup set \1\n/);
  });

  it('SECTION SIZE keeps the incremental level', () => {
    const out = run('BACKUP INCREMENTAL LEVEL 0 DATAFILE 1 SECTION SIZE 300M;');
    expect(out).toContain('starting incremental level 0 datafile backup set');
    expect(out).toContain('backing up blocks 38401 through 76800');
    expect(rows('SELECT file#, incremental_level FROM v$backup_datafile WHERE file# = 1;')).toEqual([['1', '0']]);
  });

  it('SECTION SIZE and a channel piece limit are refused together', () => {
    run('CONFIGURE CHANNEL DEVICE TYPE DISK MAXPIECESIZE 100M;');
    expect(run('BACKUP DATAFILE 1 SECTION SIZE 300M;')).toContain('RMAN-06808: SECTION SIZE cannot be used when piece limit is in effect');
  });

  it('a channel that cannot create its piece hands its set to the other one', () => {
    const out = run("RUN { ALLOCATE CHANNEL a1 DEVICE TYPE DISK FORMAT '/nowhere/%U'; ALLOCATE CHANNEL a2 DEVICE TYPE DISK FORMAT '/tmp/%U'; BACKUP DATABASE; }");
    expect(out).toMatch(/RMAN-03009: failure of backup command on a1 channel at .+\nORA-19504: failed to create file "\/nowhere\//);
    expect(out).toContain('channel a1 disabled, job failed on it will be run on another channel');
    expect(matches(out, /channel (a\d): finished piece/g)).toEqual(['a2', 'a2']);
    expect(out).toContain('Finished backup at');
    expect(out).not.toContain('RMAN-06908');
  });

  it('when the last channel fails, all are released and the stack names it', () => {
    const out = run("RUN { ALLOCATE CHANNEL a1 DEVICE TYPE DISK FORMAT '/nowhere/%U'; ALLOCATE CHANNEL a2 DEVICE TYPE DISK FORMAT '/neither/%U'; BACKUP DATABASE; }");
    expect(out).toMatch(/released channel: a1\nreleased channel: a2\nRMAN-00571/);
    expect(out.slice(out.indexOf('RMAN-00571'))).toMatch(/RMAN-03009: failure of backup command on a2 channel/);
    expect(out).not.toContain('Finished backup at');
  });

  it('V$SESSION_LONGOPS keeps the aggregate row of a finished backup', () => {
    run('CONFIGURE DEVICE TYPE DISK PARALLELISM 2;');
    run('BACKUP DATABASE;');
    const [blocks] = rows('SELECT SUM(blocks), 1 FROM v$datafile;')[0];
    expect(rows("SELECT opname, context, message FROM v$session_longops WHERE opname LIKE 'RMAN%';")).toEqual([
      ['RMAN: aggregate input', '3', `RMAN: aggregate input: backup 37: ${blocks} out of ${blocks} Blocks done`]]);
    expect(Number(rows('SELECT elapsed_seconds, time_remaining FROM v$session_longops;')[0][0])).toBeGreaterThan(5);
  });

  it('a numbered channel format concerns that channel alone', () => {
    run('CONFIGURE DEVICE TYPE DISK PARALLELISM 2;');
    run("CONFIGURE CHANNEL 2 DEVICE TYPE DISK FORMAT '/tmp/%U';");
    const handles = matches(run('BACKUP DATABASE;').split('Finished backup')[0], /piece handle=(\S+)/g);
    expect(handles.filter(handle => handle.startsWith('/tmp/'))).toHaveLength(1);
    expect(handles).toHaveLength(2);
  });
});
