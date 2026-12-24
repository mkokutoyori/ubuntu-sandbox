/**
 * CHANGE ARCHIVELOG and CHANGE COPY|DATAFILECOPY ... UNAVAILABLE|AVAILABLE measured on RMAN 19.3.0.0.0 (container ora19; first captured on 23.26.4, container ora, ARCHIVELOG, pty transcripts). UNAVAILABLE opens no channel and prints per log
 * `changed archived log unavailable` + `archived log file name=<path> RECID=n STAMP=n`, then `Changed n objects to UNAVAILABLE status`; AVAILABLE opens a channel like CROSSCHECK ARCHIVELOG
 * (`allocated channel`, and from the second time `released channel` first) and prints `changed archived log available`; LIST ARCHIVELOG ALL then shows U in the S column for the changed logs and V$ARCHIVED_LOG
 * reads STATUS U. `CHANGE ARCHIVELOG SEQUENCE 9999 ...` prints `specification does not match any archived log in the repository`. A datafile copy answers `changed datafile copy unavailable` +
 * `datafile copy file name=<path> RECID=n STAMP=n`; LIST COPY OF DATAFILE n shows U; `CHANGE DATAFILECOPY ALL` is the same command for every copy, RMAN-20230 when there is none.
 * Discriminated with git stash on src/terminal and src/database: 5 of the 6 cases fall (the commands were unknown); the witness that passes either way is the status column of LIST ARCHIVELOG ALL before any change.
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

describe('CHANGE ARCHIVELOG', () => {
  it('WITNESS: every log is available before any change', () => {
    const text = session();
    expect(text('LIST ARCHIVELOG ALL;')).toMatch(/\n\d+ +1 +\d+ +A \d\d-[A-Z]{3}-\d\d/);
  });

  it('UNAVAILABLE opens no channel and lists each log it changed', () => {
    const text = session();
    const out = text('CHANGE ARCHIVELOG ALL UNAVAILABLE;');
    expect(out).toMatch(/^using target database control file instead of recovery catalog\nchanged archived log unavailable\narchived log file name=\S+ RECID=\d+ STAMP=\d+\n/);
    expect(out).not.toContain('allocated channel');
    expect(out).toMatch(/Changed \d+ objects to UNAVAILABLE status\n\n$/);
  });

  it('LIST ARCHIVELOG ALL and V$ARCHIVED_LOG show U afterwards, AVAILABLE restores A', () => {
    const text = session();
    text('CHANGE ARCHIVELOG FROM SEQUENCE 2 UNAVAILABLE;');
    expect(text('LIST ARCHIVELOG ALL;')).toMatch(/\n\d+ +1 +2 +U /);
    expect(lab.sql(lab.prod, "SELECT status FROM v$archived_log WHERE sequence# = 2;")).toMatch(/\bU\s*$/);
    const available = text('CHANGE ARCHIVELOG FROM SEQUENCE 2 AVAILABLE;');
    expect(available).toMatch(/allocated channel: ORA_DISK_1\nchannel ORA_DISK_1: SID=\d+ device type=DISK\nchanged archived log available\n/);
    expect(text('LIST ARCHIVELOG ALL;')).not.toMatch(/ U /);
  });

  it('a second AVAILABLE opens a fresh channel, and an unknown sequence matches nothing', () => {
    const text = session();
    text('CHANGE ARCHIVELOG ALL AVAILABLE;');
    expect(text('CHANGE ARCHIVELOG ALL AVAILABLE;')).toMatch(/^released channel: ORA_DISK_1\nallocated channel: ORA_DISK_1\n/);
    expect(text('CHANGE ARCHIVELOG SEQUENCE 9999 UNAVAILABLE;')).toContain('specification does not match any archived log in the repository');
  });
});

describe('CHANGE COPY', () => {
  it('a datafile copy goes UNAVAILABLE then AVAILABLE and LIST COPY follows', () => {
    const text = session();
    text("BACKUP AS COPY DATAFILE 4 TAG 'CP1';");
    const changed = text('CHANGE COPY OF DATAFILE 4 UNAVAILABLE;');
    expect(changed).toMatch(/changed datafile copy unavailable\ndatafile copy file name=\S+ RECID=\d+ STAMP=\d+\nChanged 1 objects to UNAVAILABLE status\n\n$/);
    expect(changed).not.toContain('allocated channel');
    expect(text('LIST COPY OF DATAFILE 4;')).toMatch(/\n\d+ +4 +U /);
    expect(text('CHANGE COPY OF DATAFILE 4 AVAILABLE;')).toContain('changed datafile copy available');
    expect(text('LIST COPY OF DATAFILE 4;')).toMatch(/\n\d+ +4 +A /);
  });

  it('CHANGE DATAFILECOPY ALL reaches every copy and a missing copy is announced', () => {
    const text = session();
    expect(text('CHANGE DATAFILECOPY ALL UNAVAILABLE;')).toMatch(/RMAN-03002: failure of unavailable command at \S+ \S+\nRMAN-20230: datafile copy not found in the repository$/);
    text("BACKUP AS COPY DATAFILE 4 TAG 'CP1';");
    expect(text('CHANGE DATAFILECOPY ALL UNAVAILABLE;')).toContain('Changed 1 objects to UNAVAILABLE status');
  });
});
