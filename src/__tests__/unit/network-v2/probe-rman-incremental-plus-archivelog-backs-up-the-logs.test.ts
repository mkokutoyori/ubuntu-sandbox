/**
 * Authority: the 19c RMAN reference, BACKUP, `backupSpec ... PLUS ARCHIVELOG` ("Includes archived redo logs in the backup": archive the current log, back up the archived logs,
 * back up the files of the command, archive the current log again, back up the logs not yet backed up), allowed after any backupSpec but BACKUP ARCHIVELOG, so after
 * `INCREMENTAL LEVEL n DATABASE` as after `DATABASE`; the three-phase shape and the split of TAG / DELETE INPUT around PLUS ARCHIVELOG are the ones measured on RMAN 23 for
 * BACKUP DATABASE (probe-rman-plus-archivelog-phases-measured-on-rman-23, probe-rman-plus-archivelog-delete-input-belongs-to-the-logs).
 * Measured while writing chapter 14 of the RMAN book (the nightly script `BACKUP INCREMENTAL LEVEL 1 DATABASE PLUS ARCHIVELOG DELETE INPUT`): the incremental forms ignored
 * PLUS ARCHIVELOG, wrote the level 1 set alone and left every archived log on disk.
 * Discriminated with git stash on src/terminal: 3 of the 4 cases fall. Passes either way: the witness, a level 1 without PLUS ARCHIVELOG.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { buildRmanLab, type RmanLab } from '../../support/rmanLab';
import { resetCounters, MACAddress } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { resetAllOracleInstances } from '@/terminal/commands/database';
import { ReactiveRmanSubShell } from '@/terminal/subshells/rman/ReactiveRmanSubShell';

let run: (line: string) => string;
let lab: RmanLab;

beforeEach(async () => {
  resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); resetAllOracleInstances();
  lab = await buildRmanLab();
  for (const statement of ['SHUTDOWN IMMEDIATE', 'STARTUP MOUNT', 'ALTER DATABASE ARCHIVELOG;', 'ALTER DATABASE OPEN;', 'ALTER SYSTEM SWITCH LOGFILE;', 'ALTER SYSTEM SWITCH LOGFILE;']) lab.sql(lab.prod, statement);
  const shell = ReactiveRmanSubShell.create(lab.prod, ['target', '/']).subShell;
  run = line => shell.processLine(line).output.join('\n');
  run('CONFIGURE CONTROLFILE AUTOBACKUP OFF;');
  run('BACKUP INCREMENTAL LEVEL 0 DATABASE;');
});

const kinds = (): string[] => run('LIST BACKUP SUMMARY;').split('\n')
  .map(line => /^\d+\s+B\s+(\w)\s+\w\s+DISK\s+\S+\s+\d+\s+\d+\s+\w+\s+(\S+)$/.exec(line.trim()))
  .filter((match): match is RegExpExecArray => match !== null)
  .map(match => `${match[1]} ${/^TAG\d{8}T\d{6}$/.test(match[2]) ? 'default' : match[2]}`);

describe('BACKUP INCREMENTAL ... PLUS ARCHIVELOG', () => {
  it('witness: a level 1 without PLUS ARCHIVELOG writes the level 1 set alone', () => {
    run('BACKUP INCREMENTAL LEVEL 1 DATABASE;');
    expect(kinds()).toEqual(['0 default', '1 default']);
  });

  it('backs up the archived logs before and after the level 1 set', () => {
    const output = run('BACKUP INCREMENTAL LEVEL 1 DATABASE PLUS ARCHIVELOG;');
    expect(output.match(/^current log archived$/gm)).toHaveLength(2);
    expect(kinds()).toEqual(['0 default', 'A default', '1 default', 'A default']);
  });

  it('DELETE INPUT after PLUS ARCHIVELOG removes the logs it backed up', () => {
    run('BACKUP INCREMENTAL LEVEL 1 DATABASE PLUS ARCHIVELOG DELETE INPUT;');
    expect(lab.prod.executeShellCommandSync('ls /u01/app/oracle/archivelog | wc -l').trim()).toBe('0');
  });

  it('a TAG before PLUS ARCHIVELOG names the level 1 set, a TAG after it the log sets', () => {
    run("BACKUP INCREMENTAL LEVEL 1 DATABASE TAG 'NIGHT' PLUS ARCHIVELOG TAG 'LOGS';");
    expect(kinds()).toEqual(['0 default', 'A LOGS', '1 NIGHT', 'A LOGS']);
  });
});
