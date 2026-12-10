/**
 * RESTORE ... VALIDATE and VALIDATE DATABASE measured on RMAN 23.26.4 (container ora, `rman target /` fed through stdin). RESTORE DATABASE|DATAFILE VALIDATE prints one block per DATAFILE backup set
 * (`starting validation of datafile backup set`, `reading from backup piece`, `piece handle= tag=`, `restored backup piece 1`, `validation complete, elapsed time`) and skips the archived log and
 * control file sets; RESTORE CONTROLFILE|SPFILE VALIDATE validates the latest control file autobackup the same way; RESTORE ARCHIVELOG ... VALIDATE prints `channel ORA_DISK_1: scanning archived log <path>`
 * per log still on disk and, for logs gone from the disk with no backup, RMAN-06026 then one RMAN-06025 per log in descending sequence. VALIDATE DATABASE and BACKUP VALIDATE DATABASE end with a second
 * pass over the control file and the SPFILE (`including current control file for validation` / `in backup set`, then `List of Control File and SPFILE` with `File Type Status Blocks Failing Blocks Examined`);
 * VALIDATE DATAFILE does not. The block counts of the SPFILE and control file are derived from their size (unmeasured relation).
 * Discriminated with git stash on src/terminal: 6 of the 7 cases fall; the case that passes either way is the witness that VALIDATE DATAFILE keeps its single report.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { buildRmanLab, type RmanLab } from '../../support/rmanLab';
import { resetCounters, MACAddress } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { resetAllOracleInstances } from '@/terminal/commands/database';
import { ReactiveRmanSubShell } from '@/terminal/subshells/rman/ReactiveRmanSubShell';

let lab: RmanLab;

beforeEach(async () => {
  resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); resetAllOracleInstances();
  lab = await buildRmanLab();
  lab.sql(lab.prod, 'SELECT 1 FROM dual;');
  for (const statement of ['SHUTDOWN IMMEDIATE', 'STARTUP MOUNT', 'ALTER DATABASE ARCHIVELOG;', 'ALTER DATABASE OPEN;']) lab.sql(lab.prod, statement);
  for (let index = 0; index < 3; index++) lab.sql(lab.prod, 'ALTER SYSTEM SWITCH LOGFILE;');
});

function session() {
  const created = ReactiveRmanSubShell.create(lab.prod, ['target', '/']);
  return (line: string): string => created.subShell.processLine(line).output.join('\n');
}

const BLOCK = /channel ORA_DISK_1: starting validation of datafile backup set\nchannel ORA_DISK_1: reading from backup piece \S+\nchannel ORA_DISK_1: piece handle=\S+ tag=\S+\nchannel ORA_DISK_1: restored backup piece 1\nchannel ORA_DISK_1: validation complete, elapsed time: 00:00:01\n/g;

describe('RESTORE ... VALIDATE', () => {
  it('RESTORE DATABASE VALIDATE prints one validation block per datafile set and skips the log set', () => {
    const text = session();
    text("BACKUP DATABASE TAG 'D1';");
    text("BACKUP ARCHIVELOG ALL TAG 'A1';");
    const out = text('RESTORE DATABASE VALIDATE;');
    expect(out.match(BLOCK)?.length).toBe(1);
    expect(out).not.toContain('archived log backup set');
    expect(out).toMatch(/Finished restore at \S+\n?$/);
  });

  it('RESTORE CONTROLFILE and SPFILE VALIDATE validate the control file backup', () => {
    const text = session();
    text("BACKUP CURRENT CONTROLFILE TAG 'C1';");
    text("BACKUP SPFILE TAG 'S1';");
    const controlfile = text('RESTORE CONTROLFILE VALIDATE;');
    expect(controlfile.match(BLOCK)?.length).toBe(1);
    expect(text('RESTORE SPFILE VALIDATE;')).toMatch(/starting validation of datafile backup set/);
  });

  it('RESTORE ARCHIVELOG ... VALIDATE scans the logs on disk', () => {
    const out = session()('RESTORE ARCHIVELOG FROM SEQUENCE 2 VALIDATE;');
    expect(out).toMatch(/^Starting restore at \S+\nusing target database control file instead of recovery catalog\nallocated channel: ORA_DISK_1\nchannel ORA_DISK_1: SID=\d+ device type=DISK\nchannel ORA_DISK_1: scanning archived log \S+\n/);
    expect(out).toMatch(/Finished restore at /);
  });

  it('a log gone from the disk and never backed up is RMAN-06026 then RMAN-06025, newest first', () => {
    const text = session();
    const logs = lab.sql(lab.prod, 'SELECT name FROM v$archived_log ORDER BY sequence#;');
    const names = logs.split('\n').filter(line => line.startsWith('/')).map(line => line.trim());
    expect(names.length).toBeGreaterThan(1);
    lab.prod.executeCommand(`rm -f ${names[0]} ${names[1]}`);
    const out = text('RESTORE ARCHIVELOG ALL VALIDATE;');
    expect(out).toMatch(/RMAN-06026: some targets not found - aborting restore\nRMAN-06025: no backup of archived log for thread 1 with sequence 2 and starting SCN of \d+ found to restore\nRMAN-06025: no backup of archived log for thread 1 with sequence 1 /);
  });
});

describe('VALIDATE DATABASE', () => {
  it('ends with the control file and SPFILE pass', () => {
    const out = session()('VALIDATE DATABASE;');
    expect(out).toMatch(/channel ORA_DISK_1: starting validation of datafile\nchannel ORA_DISK_1: specifying datafile\(s\) for validation\nincluding current control file for validation\nincluding current SPFILE in backup set\nchannel ORA_DISK_1: validation complete, elapsed time: 00:00:01\nList of Control File and SPFILE\n={31}\nFile Type    Status Blocks Failing Blocks Examined\n-{12} -{6} -{14} -{15}\nSPFILE       OK     0              \d+ +\nControl File OK     0              \d+ +\n/);
    expect(out).toMatch(/Control File OK[^\n]*\nFinished validate at /);
  });

  it('BACKUP VALIDATE DATABASE ends with the same pass in backup set wording', () => {
    const out = session()('BACKUP VALIDATE DATABASE;');
    expect(out).toMatch(/including current control file in backup set\nincluding current SPFILE in backup set\nchannel ORA_DISK_1: backup set complete, elapsed time: 00:00:01\nList of Control File and SPFILE\n/);
  });

  it('WITNESS: VALIDATE DATAFILE keeps a single report and no control file pass', () => {
    const out = session()('VALIDATE DATAFILE 4;');
    expect(out).toContain('List of Datafiles');
    expect(out).not.toContain('List of Control File and SPFILE');
  });
});
