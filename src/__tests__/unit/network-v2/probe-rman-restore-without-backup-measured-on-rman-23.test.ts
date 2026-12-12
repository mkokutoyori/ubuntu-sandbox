/**
 * RESTORE of datafiles that no backup covers, measured on RMAN 23.26.4 (container ora, ARCHIVELOG, no backup in the current incarnation; 11 forms).
 * `restore database|tablespace|datafile n [preview|validate]` and `restore database from tag <unknown>` print the channel line, then RMAN-03002 + RMAN-06026 `some targets not found - aborting restore` and one
 * RMAN-06023 `no backup or copy of datafile N found to restore` per selected file, highest file number first. The simulator answered the single line `RMAN-06023: No backup found to restore` (a text the
 * real tool never prints) or `No backup with tag X`, and for a repository that held some backup but not for every file it listed only the first file.
 * Left in TODO.md: `restore database until scn 1` is RMAN-20208 `UNTIL CHANGE is before RESETLOGS change` on the real tool (needs an incarnation whose reset SCN is above 1: the lab's is 1), and the
 * `datafile N will be created automatically during restore operation` lines the container prints for files created after the last backup.
 * Discriminated with git stash on src/terminal: 4 of the 5 cases fall; the witness (a backup of the database covers every file, the restore validates) passes either way.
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
  lab.sql(lab.prod, 'SELECT 1 FROM dual;');
  const shell = ReactiveRmanSubShell.create(lab.prod, ['target', '/']).subShell;
  run = line => shell.processLine(line).output.join('\n');
});

const missingFiles = (out: string): number[] => [...out.matchAll(/RMAN-06023: no backup or copy of datafile (\d+) found to restore/g)].map(match => Number(match[1]));

describe('RESTORE with no backup of the files', () => {
  it('RESTORE DATABASE VALIDATE names every file, highest first', () => {
    const out = run('RESTORE DATABASE VALIDATE;');
    expect(out).toMatch(/Starting restore at \S+\n[\s\S]*channel ORA_DISK_1[^\n]*\n[\s\S]*RMAN-03002: failure of restore command at [^\n]*\nRMAN-06026: some targets not found - aborting restore\nRMAN-06023: no backup or copy of datafile/);
    const files = missingFiles(out);
    expect(files.length).toBeGreaterThan(1);
    expect(files).toEqual([...files].sort((a, b) => b - a));
    expect(out).not.toContain('No backup found to restore');
  });

  it('PREVIEW gives the same stack', () => {
    expect(missingFiles(run('RESTORE DATABASE PREVIEW;')).length).toBeGreaterThan(1);
  });

  it('TABLESPACE lists only its own files', () => {
    const all = missingFiles(run('RESTORE DATABASE VALIDATE;'));
    const system = missingFiles(run('RESTORE TABLESPACE SYSTEM VALIDATE;'));
    expect(system.length).toBeGreaterThan(0);
    expect(system.length).toBeLessThan(all.length);
    expect(system).toContain(1);
  });

  it('an unknown tag is the same stack, not a tag message', () => {
    run('BACKUP DATABASE;');
    const out = run('RESTORE DATABASE FROM TAG NOSUCH VALIDATE;');
    expect(out).toContain('RMAN-06026: some targets not found - aborting restore');
    expect(missingFiles(out).length).toBeGreaterThan(1);
    expect(out).not.toContain('No backup with tag');
  });

  it('WITNESS: a backup of the database covers every file', () => {
    run('BACKUP DATABASE;');
    const out = run('RESTORE DATABASE VALIDATE;');
    expect(out).not.toContain('RMAN-06026');
    expect(out).toContain('Finished restore at');
  });
});
