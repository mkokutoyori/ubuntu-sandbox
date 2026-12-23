/**
 * RESTORE SPFILE / CONTROLFILE with TO and no FROM clause on an open database, and TO PFILE, measured on RMAN 23.26.4 (container ora, `rman target /` fed through stdin, autobackup ON, then a NOMOUNT instance).
 * With the repository readable, `restore spfile to 'f'` restores from the newest backup holding the SPFILE: `starting datafile backup set restore`, `restoring SPFILE` (`restoring SPFILE to PFILE` for TO PFILE, `restoring control file`
 * for CONTROLFILE), `output file name=f`, `reading from backup piece p`, `piece handle=p tag=T`, `restored backup piece 1`, `restore complete, elapsed time: 00:00:01`; with no backup it is RMAN-03002 + RMAN-06026 `some targets
 * not found` + RMAN-06729; VALIDATE with no backup is the same stack. A target directory that does not exist fails after the output line with ORA-19870 + ORA-32015 + ORA-27040 + `Linux-x86_64 Error: 2` (SPFILE),
 * ORA-07391 (PFILE) or ORA-19504 + ORA-27040 (control file): the simulator used to create the directory. FROM AUTOBACKUP with none found looks day by day for 7 days, answers `no AUTOBACKUP in 7 days found`, RMAN-03002 and
 * RMAN-06172 `no AUTOBACKUP found or specified handle is not a valid copy or piece`. In NOMOUNT the repository is unreadable: TO without FROM, and VALIDATE, stay RMAN-06563.
 * Discriminated with git stash on src/terminal and src/database: 7 of the 8 cases fall; the one that passes either way is the witness that RESTORE FROM AUTOBACKUP to an existing directory still works.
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

function backedUp(): void {
  run('CONFIGURE CONTROLFILE AUTOBACKUP ON;');
  run('BACKUP TABLESPACE users TAG pa;');
}

describe('restore from the repository', () => {
  it('WITNESS: RESTORE FROM AUTOBACKUP to an existing directory still works', () => {
    backedUp();
    expect(run("RESTORE SPFILE TO '/tmp/w.ora' FROM AUTOBACKUP;")).toContain('SPFILE restore from AUTOBACKUP complete');
  });

  it('SPFILE TO restores from the repository', () => {
    backedUp();
    const text = run("RESTORE SPFILE TO '/tmp/a.ora';");
    expect(text).toMatch(/starting datafile backup set restore\nchannel ORA_DISK_1: restoring SPFILE\noutput file name=\/tmp\/a\.ora\nchannel ORA_DISK_1: reading from backup piece \S+\nchannel ORA_DISK_1: piece handle=\S+ tag=TAG\d+T\d+\nchannel ORA_DISK_1: restored backup piece 1\nchannel ORA_DISK_1: restore complete, elapsed time: 00:00:01\nFinished restore/);
  });

  it('TO PFILE says so and CONTROLFILE says control file', () => {
    backedUp();
    expect(run("RESTORE SPFILE TO PFILE '/tmp/p.ora';")).toContain('restoring SPFILE to PFILE\noutput file name=/tmp/p.ora');
    expect(run("RESTORE SPFILE TO PFILE '/tmp/p.ora' VALIDATE;")).toContain('starting validation of datafile backup set');
    expect(run("RESTORE CONTROLFILE TO '/tmp/c.ctl';")).toContain('restoring control file\noutput file name=/tmp/c.ctl');
  });

  it('no backup at all', () => {
    for (const line of ["RESTORE SPFILE TO '/tmp/n.ora';", "RESTORE SPFILE TO PFILE '/tmp/n.ora';", 'RESTORE SPFILE VALIDATE;']) {
      expect(run(line), line).toMatch(/RMAN-00571[^\n]*\nRMAN-00569[^\n]*\nRMAN-00571[^\n]*\nRMAN-03002: failure of restore command at \S+ \S+\nRMAN-06026: some targets not found - aborting restore\nRMAN-06729: no backup of the SPFILE found to restore$/);
    }
  });

  it('a missing target directory is refused, not created', () => {
    backedUp();
    expect(run("RESTORE SPFILE TO '/tmp/nodir/x/sp.ora';")).toMatch(/output file name=\/tmp\/nodir\/x\/sp\.ora\nchannel ORA_DISK_1: reading from backup piece \S+\nRMAN-00571[^\n]*\nRMAN-00569[^\n]*\nRMAN-00571[^\n]*\nRMAN-03002: failure of restore command at \S+ \S+\nORA-19870: error while restoring backup piece \S+\nORA-32015: unable to restore SPFILE\nORA-27040: file create error, unable to create file\nLinux-x86_64 Error: 2: No such file or directory\nAdditional information: 1$/);
    expect(run("RESTORE SPFILE TO PFILE '/tmp/nodir/x/sp.ora';")).toMatch(/ORA-19870: error while restoring backup piece \S+\nORA-07391: sftopn: fopen error, unable to open text file\.$/);
    expect(run("RESTORE CONTROLFILE TO '/tmp/nodir/x/cf.ctl';")).toMatch(/ORA-19870: error while restoring backup piece \S+\nORA-19504: failed to create file "\/tmp\/nodir\/x\/cf\.ctl"\nORA-27040: file create error, unable to create file\nLinux-x86_64 Error: 2: No such file or directory\nAdditional information: 1$/);
  });

  it('the autobackup branch fails on a missing directory after its own lines', () => {
    backedUp();
    expect(run("RESTORE SPFILE TO '/tmp/nodir/x/sp.ora' FROM AUTOBACKUP;")).toMatch(/restoring spfile from AUTOBACKUP \S+\nRMAN-00571[^\n]*\nRMAN-00569[^\n]*\nRMAN-00571[^\n]*\nRMAN-03002: failure of restore command at \S+ \S+\nORA-19870: error while restoring backup piece \S+\nORA-32015: unable to restore SPFILE/);
  });

  it('no autobackup found looks back seven days', () => {
    const text = run("RESTORE SPFILE TO '/tmp/s.ora' FROM AUTOBACKUP;");
    expect(text.match(/looking for AUTOBACKUP on day: \d{8}/g)).toHaveLength(7);
    expect(text).toMatch(/channel ORA_DISK_1: no AUTOBACKUP in 7 days found\n\nRMAN-00571[^\n]*\nRMAN-00569[^\n]*\nRMAN-00571[^\n]*\nRMAN-03002: failure of restore command at \S+ \S+\nRMAN-06172: no AUTOBACKUP found or specified handle is not a valid copy or piece$/);
  });

  it('a NOMOUNT instance cannot read the repository', () => {
    for (const statement of ['SHUTDOWN IMMEDIATE', 'STARTUP NOMOUNT']) lab.sql(lab.prod, statement);
    const created = ReactiveRmanSubShell.create(lab.prod, ['target', '/']);
    const nomount = (line: string): string => created.subShell.processLine(line).output.join('\n');
    expect(nomount("RESTORE SPFILE TO '/tmp/q.ora';")).toContain('RMAN-06563: control file or SPFILE must be restored using FROM AUTOBACKUP');
    expect(nomount('RESTORE SPFILE VALIDATE;')).toContain('RMAN-06563');
  });
});
