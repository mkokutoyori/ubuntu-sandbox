/**
 * Measured on RMAN 23.26.4 (Docker container `ora`, 81 ordered pairs of CROSSCHECK BACKUP, CROSSCHECK ARCHIVELOG ALL, CROSSCHECK COPY, DELETE NOPROMPT EXPIRED ARCHIVELOG ALL,
 * DELETE NOPROMPT EXPIRED BACKUP, REPORT OBSOLETE, REPORT NEED BACKUP, LIST BACKUP SUMMARY and LIST ARCHIVELOG ALL in one session): the first command that needs a channel prints
 * `allocated channel: ORA_DISK_1` and `channel ORA_DISK_1: SID=n device type=DISK`; CROSSCHECK BACKUP and DELETE EXPIRED BACKUP then reuse the open channel and print `using channel ORA_DISK_1` instead of the allocation,
 * while CROSSCHECK ARCHIVELOG, CROSSCHECK COPY and DELETE ARCHIVELOG print `released channel: ORA_DISK_1` and allocate a new one; REPORT and LIST commands neither allocate nor release.
 * CROSSCHECK COPY prints `specification does not match any control file copy in the repository`, then for each datafile copy and each archived log `validation succeeded for datafile copy` /
 * `archived log` and `... file name=<path> RECID=n STAMP=n`, then `Crosschecked n objects`; CROSSCHECK COPY OF ARCHIVELOG ALL and CROSSCHECK DATAFILECOPY ALL select one kind. The RECID and
 * STAMP of an archived log replace the thread and sequence the simulator printed. Inferred, not measured: CROSSCHECK DATAFILECOPY ALL with no datafile copy answers the specification message.
 * DELETE BACKUPSET, DELETE BACKUP TAG, DELETE OBSOLETE and CHANGE BACKUPSET ... AVAILABLE reuse an open channel like CROSSCHECK BACKUP (ten more sequences).
 * RESTORE ... VALIDATE and VALIDATE BACKUPSET behave like BACKUP (they allocate when nothing is open, print `using channel` on an open one and leave it open); CHANGE ARCHIVELOG ALL CROSSCHECK is CROSSCHECK ARCHIVELOG ALL.
 * A BACKUP leaves its channel open: CROSSCHECK ARCHIVELOG after BACKUP CURRENT CONTROLFILE prints `released channel` then allocates, CROSSCHECK BACKUP after it prints `using channel`.
 * Discriminated with git stash on src/terminal against the commit that first added the channel session: 3 of 7 fall (the reuse that prints `using channel`, CROSSCHECK BACKUP after CROSSCHECK ARCHIVELOG, the BACKUP interaction); the other 4 are witnesses of that commit (the first allocation, the release cases, CROSSCHECK COPY, LIST and REPORT).
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { buildRmanLab, type RmanLab } from '../../support/rmanLab';
import { resetCounters, MACAddress } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { resetAllOracleInstances } from '@/terminal/commands/database';

let lab: RmanLab;

beforeEach(async () => {
  resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); resetAllOracleInstances();
  lab = await buildRmanLab();
  lab.sql(lab.prod, 'SELECT 1 FROM dual;');
  for (const statement of ['SHUTDOWN IMMEDIATE', 'STARTUP MOUNT', 'ALTER DATABASE ARCHIVELOG;', 'ALTER DATABASE OPEN;']) lab.sql(lab.prod, statement);
  for (let index = 0; index < 3; index++) lab.sql(lab.prod, 'ALTER SYSTEM SWITCH LOGFILE;');
});

const session = (...commands: string[]): string => lab.rman(lab.prod, ['CONNECT TARGET /;', ...commands].join('\n'));
const count = (output: string, line: string): number => output.split('\n').filter(text => text === line).length;
const ALLOCATED = 'allocated channel: ORA_DISK_1';
const RELEASED = 'released channel: ORA_DISK_1';

describe('automatic channel of one RMAN session', () => {
  it('WITNESS: the first command that needs a channel allocates one', () => {
    const output = session('CROSSCHECK BACKUP;');
    expect(count(output, ALLOCATED)).toBe(1);
    expect(count(output, RELEASED)).toBe(0);
  });

  it('CROSSCHECK BACKUP twice allocates once and DELETE EXPIRED BACKUP after it reuses the channel', () => {
    const output = session('CROSSCHECK BACKUP;', 'CROSSCHECK BACKUP;', 'DELETE NOPROMPT EXPIRED BACKUP;');
    expect(count(output, ALLOCATED)).toBe(1);
    expect(count(output, 'using channel ORA_DISK_1')).toBe(2);
    expect(count(output, RELEASED)).toBe(0);
  });

  it('CROSSCHECK ARCHIVELOG, CROSSCHECK COPY and DELETE ARCHIVELOG release the open channel and allocate a new one', () => {
    const output = session('CROSSCHECK BACKUP;', 'CROSSCHECK ARCHIVELOG ALL;', 'CROSSCHECK COPY;', 'DELETE NOPROMPT EXPIRED ARCHIVELOG ALL;');
    expect(count(output, ALLOCATED)).toBe(4);
    expect(count(output, RELEASED)).toBe(3);
    expect(output).toMatch(/released channel: ORA_DISK_1\nallocated channel: ORA_DISK_1\nchannel ORA_DISK_1: SID=\d+ device type=DISK\n/);
  });

  it('CROSSCHECK BACKUP after CROSSCHECK ARCHIVELOG reuses its channel', () => {
    const output = session('CROSSCHECK ARCHIVELOG ALL;', 'CROSSCHECK BACKUP;');
    expect(count(output, ALLOCATED)).toBe(1);
    expect(count(output, 'using channel ORA_DISK_1')).toBe(1);
  });

  it('CROSSCHECK COPY lists the datafile copies and the archived logs with their RECID and STAMP', () => {
    const output = session('CROSSCHECK COPY;');
    expect(output).toContain('specification does not match any control file copy in the repository');
    expect(output).toMatch(/validation succeeded for archived log\narchived log file name=\S+ RECID=\d+ STAMP=\d+\n/);
    expect(output).not.toContain('sequence=');
    expect(output).toMatch(/Crosschecked \d+ objects/);
  });

  it('a BACKUP leaves its channel open for the commands that follow', () => {
    const release = session('BACKUP CURRENT CONTROLFILE;', 'CROSSCHECK ARCHIVELOG ALL;');
    expect(release).toMatch(/released channel: ORA_DISK_1\nallocated channel: ORA_DISK_1\n/);
    const reuse = session('BACKUP CURRENT CONTROLFILE;', 'CROSSCHECK BACKUP;');
    expect(count(reuse, 'using channel ORA_DISK_1')).toBeGreaterThanOrEqual(1);
    expect(count(reuse, RELEASED)).toBe(0);
  });

  it('CHANGE ARCHIVELOG ALL CROSSCHECK is a CROSSCHECK ARCHIVELOG', () => {
    const output = session('CROSSCHECK BACKUP;', 'CHANGE ARCHIVELOG ALL CROSSCHECK;');
    expect(count(output, RELEASED)).toBe(1);
    expect(count(output, ALLOCATED)).toBe(2);
    expect(output).toMatch(/validation succeeded for archived log/);
  });

  it('the other DELETE and CHANGE forms reuse an open channel', () => {
    const output = session('CROSSCHECK BACKUP;', "DELETE NOPROMPT BACKUP TAG 'NOSUCH';", 'DELETE NOPROMPT OBSOLETE REDUNDANCY 100;', 'CHANGE BACKUPSET 99999 AVAILABLE;');
    expect(count(output, ALLOCATED)).toBe(1);
    expect(count(output, RELEASED)).toBe(0);
    expect(count(output, 'using channel ORA_DISK_1')).toBeGreaterThanOrEqual(2);
  });

  it('WITNESS: LIST and REPORT commands do not touch the channel', () => {
    const output = session('CROSSCHECK BACKUP;', 'LIST BACKUP SUMMARY;', 'REPORT OBSOLETE;', 'LIST ARCHIVELOG ALL;', 'CROSSCHECK BACKUP;');
    expect(count(output, ALLOCATED)).toBe(1);
    expect(count(output, RELEASED)).toBe(0);
  });
});
