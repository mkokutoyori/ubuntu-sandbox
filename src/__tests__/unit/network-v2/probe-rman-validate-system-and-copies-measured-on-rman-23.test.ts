/**
 * VALIDATE CURRENT CONTROLFILE, VALIDATE SPFILE, VALIDATE DATAFILECOPY and VALIDATE COPY OF DATAFILE|TABLESPACE, measured on RMAN 23.26.4 (container ora, `rman target /` fed through stdin; 12 commands, one datafile copy of USERS present for some).
 * CURRENT CONTROLFILE and SPFILE print the two channel lines, `including current control file for validation` or `including current SPFILE in backup set`, `validation complete, elapsed time: 00:00:01` (00:00:00 for the SPFILE),
 * and a `List of Control File and SPFILE` table with its own single row. DATAFILECOPY ALL and COPY OF DATAFILE n print `including datafile copy of datafile 0000n in backup set`, `input file name=<copy>`, then `List of Datafile Copies`
 * (23 equal signs) with the usual row and block-type detail; with no copy ALL says `specification does not match any datafile copy in the repository` + `validate cancelled because there are no files to validate`, COPY OF DATAFILE|TABLESPACE
 * says `no copy of datafile n found` then RMAN-03002 + RMAN-06587, an unknown file name is RMAN-20230 + RMAN-06015 (a relative name is looked up in the dbs directory of the home). The simulator answered `unknown command`.
 * Not reproduced: `validate copy of database` (the real tool listed the copyless files and then did not validate the copy it had, which does not reduce to one rule) and `validate datafile n section size` (the totals shift by six blocks).
 * A failed lookup (unknown file, copy or backup set, no archived log) prints no blank line before the stack header, as a piped and a pty session both show; a failure of the restore planning does (`restore database from tag nope`).
 * Discriminated with git stash on src/terminal: 7 of the 9 cases fall; the two that pass either way are the witness that VALIDATE TABLESPACE still validates a datafile and the planning failure that keeps its blank line.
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
});

describe('VALIDATE of system files and datafile copies', () => {
  it('WITNESS: VALIDATE TABLESPACE still validates a datafile', () => {
    expect(run('VALIDATE TABLESPACE users;')).toContain('List of Datafiles');
  });

  it('CURRENT CONTROLFILE', () => {
    expect(run('VALIDATE CURRENT CONTROLFILE;')).toMatch(/channel ORA_DISK_1: starting validation of datafile\nchannel ORA_DISK_1: specifying datafile\(s\) for validation\nincluding current control file for validation\nchannel ORA_DISK_1: validation complete, elapsed time: 00:00:01\nList of Control File and SPFILE\n={31}\nFile Type    Status Blocks Failing Blocks Examined\n-{12} -{6} -{14} -{15}\nControl File OK     0              \d+ +\nFinished validate/);
  });

  it('SPFILE', () => {
    const text = run('VALIDATE SPFILE;');
    expect(text).toContain('including current SPFILE in backup set\nchannel ORA_DISK_1: validation complete, elapsed time: 00:00:00');
    expect(text).toMatch(/\nSPFILE       OK     0              \d+ +\nFinished validate/);
    expect(text).not.toContain('Control File OK');
  });

  it('DATAFILECOPY ALL with no copy', () => {
    expect(run('VALIDATE DATAFILECOPY ALL;')).toMatch(/channel ORA_DISK_1[^\n]*\nspecification does not match any datafile copy in the repository\nvalidate cancelled because there are no files to validate\nFinished validate at/);
  });

  it('COPY OF DATAFILE|TABLESPACE with no copy', () => {
    for (const line of ['VALIDATE COPY OF DATAFILE 4;', 'VALIDATE COPY OF TABLESPACE users;']) {
      expect(run(line), line).toMatch(/no copy of datafile 4 found\nRMAN-00571[^\n]*\nRMAN-00569[^\n]*\nRMAN-00571[^\n]*\nRMAN-03002: failure of validate command at \S+ \S+\nRMAN-06587: one or more datafile copies were not found$/);
    }
  });

  it('an unknown copy name', () => {
    expect(run("VALIDATE DATAFILECOPY 'nonexist.dbf';")).toMatch(/RMAN-03002: failure of validate command at \S+ \S+\nRMAN-20230: datafile copy not found in the repository\nRMAN-06015: error while looking up datafile copy name: \S+\/dbs\/nonexist\.dbf$/);
  });

  it('an existing datafile copy is validated', () => {
    run('BACKUP AS COPY TABLESPACE users TAG pc;');
    for (const line of ['VALIDATE DATAFILECOPY ALL;', 'VALIDATE COPY OF DATAFILE 4;', 'VALIDATE COPY OF TABLESPACE users;']) {
      const text = run(line);
      expect(text, line).toMatch(/channel ORA_DISK_1: starting validation of datafile\nchannel ORA_DISK_1: including datafile copy of datafile 00004 in backup set\ninput file name=\S+\nchannel ORA_DISK_1: validation complete, elapsed time: 00:00:01\nList of Datafile Copies\n={23}\nFile Status Marked Corrupt Empty Blocks Blocks Examined High SCN\n/);
      expect(text, line).toMatch(/\n {2}File Name: \S+\n {2}Block Type Blocks Failing Blocks Processed\n/);
    }
  });

  it('a failed lookup prints no blank line before the stack, a failed restore plan does', () => {
    run('SHOW ALL;');
    expect(run('VALIDATE DATAFILE 999;')).toMatch(/\nRMAN-00571[^\n]*\nRMAN-00569/);
    expect(run('VALIDATE DATAFILE 999;')).not.toMatch(/\n\nRMAN-00571/);
    expect(run('RESTORE DATAFILE 999;')).not.toMatch(/\n\nRMAN-00571/);
    expect(run('RESTORE DATABASE FROM TAG nope;')).toMatch(/\n\nRMAN-00571/);
  });

  it('an unknown datafile is still refused first', () => {
    expect(run('VALIDATE COPY OF DATAFILE 999;')).toMatch(/RMAN-20201: datafile not found in the recovery catalog\nRMAN-06010: error while looking up datafile: 999$/);
  });
});
