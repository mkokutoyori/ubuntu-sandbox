/**
 * A RUN block as RMAN 19.3 runs it, measured on the 19.3.0.0.0 container o19c (`rman target /` driven through a pty, non-CDB, ARCHIVELOG, CONTROLFILE AUTOBACKUP ON, its default).
 * Measured: `run { allocate channel c1 device type disk; backup datafile 4; }` prints the two allocation lines, ONE blank line, the backup, `Finished backup`, a blank line, the
 * control file and SPFILE autobackup, then `released channel: c1` with no blank line before it; with the autobackup OFF `released channel: c1` follows `Finished backup` directly.
 * `run { backup datafile 4; backup datafile 4; }` writes two sets and ONE autobackup, at the end of the block. A command that fails stops the block: in
 * `run { allocate channel c1 device type disk; backup datafile 4; backup datafile 99; }` the second BACKUP prints `Starting backup at`, then `released channel: c1`, then the error
 * stack, and no autobackup is taken although a set was written; with `backup datafile 99` first, the BACKUP DATAFILE 4 after it never runs; without an allocated channel the stack
 * follows `using channel ORA_DISK_1` and no autobackup is taken either.
 * RECOVERY WINDOW (Oracle Database Backup and Recovery User's Guide 19c, "Configuring a Recovery Window-Based Retention Policy"): RMAN keeps, for each file, the newest backup taken
 * before the window starts. The simulator kept the newest pre-window set of any kind, so the autobackup that follows a BACKUP DATABASE made that datafile backup obsolete.
 * One blank line separates the outputs of two commands of a block (`executing command: SET NEWNAME`, `sql statement: …`, the allocation lines, `sent command to channel: c1`, `Finished backup`),
 * and none precedes the implicit `released channel` that ends it; `run { allocate channel c1 device type disk; }` alone prints no blank line. A manual allocation releases the
 * automatic channel a previous command left open (`released channel: ORA_DISK_1` before `allocated channel: c1`), the next automatic command allocates ORA_DISK_1 again, and a manual
 * allocation that is the session's first repository command prints `using target database control file instead of recovery catalog` before it. RMAN 23.26.4 printed no blank line
 * after the allocation lines (probe-rman-run-block-channels-and-send-measured-on-rman-23); the simulator announces 19.3 and follows 19.3.
 * The simulator took one autobackup per BACKUP inside the block, before the next command, ran the commands after a failed one, printed the error stack before `released channel`,
 * put a blank line before `released channel`, no blank line between the commands of a block, kept ORA_DISK_1 open across a manual allocation and printed the repository notice
 * after `Starting backup`.
 * Discriminated with git stash on src/terminal and src/database: 10 of the 11 cases fall; the witness that passes either way is a BACKUP DATABASE run outside a block, followed by its
 * autobackup on both sides once the lab turns the autobackup ON.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { buildRmanLab, type RmanLab } from '../../support/rmanLab';
import { resetCounters, MACAddress } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { resetAllOracleInstances } from '@/terminal/commands/database';
import { ReactiveRmanSubShell } from '@/terminal/subshells/rman/ReactiveRmanSubShell';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { getOracleDatabase } from '@/terminal/commands/database';
import { createRmanRunner } from '../../debug/rman/_rman-dump';

let lab: RmanLab;
let run: (line: string) => string;

beforeEach(async () => {
  resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); resetAllOracleInstances();
  lab = await buildRmanLab();
  const created = ReactiveRmanSubShell.create(lab.prod, ['target', '/']);
  run = line => created.subShell.processLine(line).output.join('\n');
  run('CONFIGURE CONTROLFILE AUTOBACKUP ON;');
});

const AUTOBACKUP = 'Starting Control File and SPFILE Autobackup at';
const count = (text: string, needle: string) => text.split(needle).length - 1;

describe('a RUN block as 19.3 runs it', () => {
  it('witness: BACKUP DATABASE outside a block is followed by its autobackup', () => {
    expect(count(run('BACKUP DATABASE;'), AUTOBACKUP)).toBe(1);
  });

  it('prints one blank line after the allocation and releases the channel right after the autobackup', () => {
    const text = run('run { allocate channel c1 device type disk; backup datafile 4; }');
    expect(text).toMatch(/allocated channel: c1\nchannel c1: SID=\d+ device type=DISK\n\nStarting backup at \S+\n/);
    expect(text).toMatch(/Finished backup at \S+\n\nStarting Control File and SPFILE Autobackup at \S+\npiece handle=\S+ comment=NONE\nFinished Control File and SPFILE Autobackup at \S+\nreleased channel: c1$/);
  });

  it('with the autobackup OFF releases the channel right after Finished backup', () => {
    run('CONFIGURE CONTROLFILE AUTOBACKUP OFF;');
    expect(run('run { allocate channel c1 device type disk; backup datafile 4; }')).toMatch(/Finished backup at \S+\nreleased channel: c1$/);
  });

  it('takes one autobackup at the end of a block that runs two backups', () => {
    const text = run('run { backup datafile 4; backup datafile 4; }');
    expect(count(text, 'Finished backup at')).toBe(2);
    expect(count(text, AUTOBACKUP)).toBe(1);
    expect(text.indexOf(AUTOBACKUP)).toBeGreaterThan(text.lastIndexOf('Finished backup at'));
  });

  it('stops at a failed command, releases the channel before the stack and takes no autobackup', () => {
    const text = run('run { allocate channel c1 device type disk; backup datafile 4; backup datafile 99; }');
    expect(text).toMatch(/Finished backup at \S+\n\nStarting backup at \S+\nreleased channel: c1\nRMAN-00571: =+\nRMAN-00569: =+ ERROR MESSAGE STACK FOLLOWS =+\n/);
    expect(text).not.toContain(AUTOBACKUP);
  });

  it('does not run the commands that follow a failed one', () => {
    const text = run('run { allocate channel c1 device type disk; backup datafile 99; backup datafile 4; }');
    expect(text).toMatch(/Starting backup at \S+\nreleased channel: c1\nRMAN-00571/);
    expect(text).not.toContain('starting full datafile backup set');
    expect(run('LIST BACKUP SUMMARY;')).toContain('specification does not match any backup in the repository');
  });

  it('separates the outputs of two commands of a block with one blank line', () => {
    run('CONFIGURE CONTROLFILE AUTOBACKUP OFF;');
    const text = run("run { set newname for datafile 4 to '/tmp/x4.dbf'; set newname for datafile 1 to '/tmp/x1.dbf'; allocate channel c1 device type disk; send 'abc'; backup datafile 4; }");
    expect(text).toMatch(/^executing command: SET NEWNAME\n\nexecuting command: SET NEWNAME\n\nallocated channel: c1\nchannel c1: SID=\d+ device type=DISK\n\nsent command to channel: c1\n\nStarting backup at \S+\n/);
    expect(run("run { backup datafile 4; sql 'alter system switch logfile'; backup datafile 4; }")).toMatch(/Finished backup at \S+\n\nsql statement: alter system switch logfile\n\nStarting backup at \S+\nusing channel ORA_DISK_1\n/);
  });

  it('releases the automatic channel before a manual allocation, and allocates it again after the block', () => {
    run('CONFIGURE CONTROLFILE AUTOBACKUP OFF;');
    run('BACKUP DATAFILE 4;');
    expect(run('run { allocate channel c1 device type disk; }')).toMatch(/^released channel: ORA_DISK_1\nallocated channel: c1\nchannel c1: SID=\d+ device type=DISK\nreleased channel: c1$/);
    const again = run('BACKUP DATAFILE 4;');
    expect(again).toMatch(/Starting backup at \S+\nallocated channel: ORA_DISK_1\nchannel ORA_DISK_1: SID=\d+ device type=DISK\n/);
    expect(again).not.toContain('using channel ORA_DISK_1');
  });

  it('a manual allocation as the first command prints the repository notice before it', () => {
    const fresh = ReactiveRmanSubShell.create(lab.prod, ['target', '/']).subShell;
    expect(fresh.processLine('run { allocate channel c1 device type disk; }').output.join('\n')).toMatch(/^using target database control file instead of recovery catalog\nallocated channel: c1\nchannel c1: SID=\d+ device type=DISK\nreleased channel: c1$/);
  });

  it('without an allocated channel the stack follows the channel in use and no autobackup is taken', () => {
    const text = run('run { backup datafile 4; backup datafile 99; }');
    expect(text).toMatch(/Finished backup at \S+\n\nStarting backup at \S+\nusing channel ORA_DISK_1\nRMAN-00571/);
    expect(text).not.toContain(AUTOBACKUP);
  });
});

describe('a recovery window keeps, for each file, the newest backup before the window', () => {
  it('the datafile backup taken before the window is not obsolete because its autobackup follows it', async () => {
    const server = new LinuxServer('linux-server', 'ora-window', 100, 100);
    await server.executeCommand('date -s "2026-01-10 08:00:00"');
    getOracleDatabase(server.id);
    const rman = createRmanRunner(server);
    rman.execute('CONFIGURE CONTROLFILE AUTOBACKUP ON;');
    rman.execute('CONFIGURE RETENTION POLICY TO RECOVERY WINDOW OF 7 DAYS;');
    expect(count(rman.execute("BACKUP DATABASE TAG 'janvier';"), AUTOBACKUP)).toBe(1);
    await server.executeCommand('date -s "2026-03-15 09:30:00"');
    expect(rman.execute('REPORT OBSOLETE;')).toContain('no obsolete backups found');
  });
});
