/**
 * BACKUP clause handling measured on RMAN 23.26.4 (container ora, `rman target /` fed through stdin; 20 BACKUP forms on one tablespace, outputs compared line by line after masking numbers, paths and dates).
 * COMPRESSED says `starting compressed full datafile backup set` and the set lists as Compressed YES (the simulator dropped the flag for TABLESPACE and DATAFILE); CUMULATIVE keeps `starting incremental level 1 datafile backup set`
 * (no `cumulative` word); the autobackup piece line ends `comment=NONE` (not NO COMMENT) and BACKUP CURRENT CONTROLFILE is followed by the autobackup; DELETE INPUT on a datafile backup is RMAN-06030 right after `using channel`,
 * with no channel announcement and no autobackup after the failure. A valid clause the simulator does not evaluate (FILESPERSET, MAXSETSIZE, INCLUDE CURRENT CONTROLFILE, SKIP READONLY, NOT BACKED UP SINCE TIME, SECTION SIZE,
 * DISKRATIO, NOEXCLUDE) used to be glued to the tablespace name (`Tablespace not found ... "USERS FILESPERSET 1"`) or reported as a bad identifier although the real tool lists it among the expected words; it is now `unknown command`,
 * the honest answer for a clause that is not built yet (TODO.md keeps the list).
 * COMMENT and CHECK after the scope are syntax errors on the real tool (`found "comment"`, `found "check"`, the clause list of the position, byte for byte the same as the simulator's now).
 * Discriminated with git stash on src/terminal: 7 of the 8 cases fall; the one that passes either way is the witness that a plain BACKUP TABLESPACE still backs up.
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
  run('CONFIGURE CONTROLFILE AUTOBACKUP ON;');
});

describe('BACKUP clauses', () => {
  it('WITNESS: a plain BACKUP TABLESPACE backs up and takes the autobackup', () => {
    const text = run('BACKUP TABLESPACE users TAG a;');
    expect(text).toContain('Finished backup at');
    expect(text).toContain('Starting Control File and SPFILE Autobackup');
  });

  it('the autobackup piece says comment=NONE', () => {
    expect(run('BACKUP TABLESPACE users TAG a;')).toMatch(/Starting Control File and SPFILE Autobackup at \S+\npiece handle=\S+ comment=NONE\nFinished Control File and SPFILE Autobackup/);
  });

  it('COMPRESSED is announced and listed', () => {
    expect(run('BACKUP AS COMPRESSED BACKUPSET TABLESPACE users TAG c;')).toContain('channel ORA_DISK_1: starting compressed full datafile backup set');
    expect(run('LIST BACKUP SUMMARY;')).toMatch(/ YES +C\b/);
    expect(run('BACKUP AS COMPRESSED BACKUPSET DATAFILE 4 TAG d;')).toContain('starting compressed full datafile backup set');
  });

  it('CUMULATIVE is not part of the set announcement', () => {
    run('BACKUP INCREMENTAL LEVEL 0 TABLESPACE users TAG z;');
    const text = run('BACKUP INCREMENTAL LEVEL 1 CUMULATIVE TABLESPACE users TAG y;');
    expect(text).toContain('channel ORA_DISK_1: starting incremental level 1 datafile backup set');
    expect(text).not.toContain('cumulative incremental');
  });

  it('BACKUP CURRENT CONTROLFILE is followed by the autobackup', () => {
    expect(run('BACKUP CURRENT CONTROLFILE TAG f;')).toContain('Starting Control File and SPFILE Autobackup');
  });

  it('DELETE INPUT on a datafile backup is RMAN-06030 and no autobackup follows', () => {
    const text = run('BACKUP TABLESPACE users DELETE INPUT TAG v;');
    expect(text).toMatch(/Starting backup at \S+\n[\s\S]*channel ORA_DISK_1[^\n]*\nRMAN-00571[^\n]*\nRMAN-00569[^\n]*\nRMAN-00571[^\n]*\nRMAN-03002: failure of backup command at \S+ \S+\nRMAN-06030: the DELETE \[ALL\] INPUT option may not be used with a datafile backup set$/);
    expect(text).not.toContain('Autobackup');
    expect(text).not.toContain('starting full datafile backup set');
  });

  it('a clause that is not built is not glued to the tablespace name', () => {
    for (const clause of ['FILESPERSET 1', 'MAXSETSIZE 100M', 'INCLUDE CURRENT CONTROLFILE', 'SKIP READONLY', 'SECTION SIZE 2M', 'DISKRATIO 1', 'NOEXCLUDE']) {
      const text = run(`BACKUP TABLESPACE users ${clause} TAG a;`);
      expect(text, clause).not.toContain('Tablespace not found');
      expect(text, clause).not.toContain('the bad identifier was');
      expect(text, clause).toContain('unknown command');
    }
  });

  it('COMMENT and CHECK after the scope are syntax errors with the clause list', () => {
    const comment = run("BACKUP TABLESPACE users TAG a COMMENT 'hello';");
    expect(comment).toMatch(/RMAN-01009: syntax error: found "comment": expecting one of: "application, archivelog, [^\n]*skip readonly, skipinaccessible, spfile, tablespace, tag, to, xml backup, \(, ;"\nRMAN-01007: at line 1 column 31 file: standard input$/);
    const check = run('BACKUP TABLESPACE users CHECK LOGICAL TAG a;');
    expect(check).toMatch(/found "check": expecting one of: "application, [^\n]*xml backup, colon, comma, \(, ;"\nRMAN-01007: at line 1 column 25/);
    expect(run('BACKUP DATAFILE 4 CHECK LOGICAL;')).toContain('RMAN-01007: at line 1 column 19');
  });
});
