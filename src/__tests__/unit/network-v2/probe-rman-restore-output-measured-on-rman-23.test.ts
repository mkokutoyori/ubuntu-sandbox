/**
 * RESTORE output measured on RMAN 23.26.4 (container ora, pty transcripts, mounted and open database): no blank line before `Starting restore at` (nor before `Starting backup at`),
 * one `starting datafile backup set restore` / `specifying datafile(s) to restore from backup set` block PER BACKUP SET with a `restoring datafile 000NN to <path>` line per file, then
 * `reading from backup piece <p>`, `piece handle=<p> tag=<t>`, `restored backup piece 1` and ONE `restore complete, elapsed time` for the set; a datafile restored earlier and not recovered since is
 * announced `skipping datafile N; already restored to file <path>` and, when nothing is left, `restore not done; all files read only, offline, excluded, or already restored`; on an OPEN database
 * the restore starts, then stops on `ORA-19870: error while restoring backup piece <path>`, `ORA-19573`, `ORA-19890: data file already in use` and `ORA-45909`.
 * A blank line follows the channel lines of RESTORE and RECOVER (and only those).
 * Discriminated with git stash on src/terminal: 6 of the 7 cases fall; the witness that a restore is real again after RECOVER passes either way (the old engine never skipped a file).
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
});

function session() {
  const created = ReactiveRmanSubShell.create(lab.prod, ['target', '/']);
  const lines = (line: string): string[] => created.subShell.processLine(line).output;
  return { lines, text: (line: string): string => lines(line).join('\n') };
}

function mounted() {
  const s = session();
  s.text("BACKUP DATABASE TAG 'B1';");
  s.text('SHUTDOWN IMMEDIATE;');
  s.text('STARTUP MOUNT;');
  return s;
}

const SET_HEAD = 'channel ORA_DISK_1: starting datafile backup set restore\nchannel ORA_DISK_1: specifying datafile(s) to restore from backup set\n';

describe('RESTORE output', () => {
  it('prints no blank line before Starting restore or Starting backup', () => {
    const s = session();
    expect(s.lines("BACKUP DATABASE TAG 'B1';")[0]).toMatch(/^Starting backup at /);
    s.text('SHUTDOWN IMMEDIATE;');
    s.text('STARTUP MOUNT;');
    expect(s.lines('RESTORE DATAFILE 4;')[0]).toMatch(/^Starting restore at /);
  });

  it('RESTORE DATAFILE prints one backup set block and one restore complete', () => {
    const s = mounted();
    const text = s.text('RESTORE DATAFILE 4;');
    expect(text).toMatch(new RegExp(`(?:using channel ORA_DISK_1|channel ORA_DISK_1: SID=\\d+ device type=DISK)\\n\\n${SET_HEAD.replace(/[()]/g, '\\$&')}channel ORA_DISK_1: restoring datafile 00004 to \\S+\\nchannel ORA_DISK_1: reading from backup piece (\\S+)\\nchannel ORA_DISK_1: piece handle=\\1 tag=B1\\nchannel ORA_DISK_1: restored backup piece 1\\nchannel ORA_DISK_1: restore complete, elapsed time: \\d\\d:\\d\\d:\\d\\d\\nFinished restore at `));
    expect(text).not.toContain('starting datafile 4 restore');
  });

  it('RESTORE DATABASE lists every file of the set under one header and restores once', () => {
    const s = mounted();
    const text = s.text('RESTORE DATABASE;');
    expect(text.split('starting datafile backup set restore').length - 1).toBe(1);
    expect(text.split('restore complete, elapsed time').length - 1).toBe(1);
    expect(text.split('restoring datafile 0000').length - 1).toBeGreaterThan(1);
  });

  it('a file restored and not yet recovered is skipped, and nothing left prints restore not done', () => {
    const s = mounted();
    s.text('RESTORE DATAFILE 4;');
    const again = s.text('RESTORE TABLESPACE USERS;');
    expect(again).toMatch(/using channel ORA_DISK_1\n\nskipping datafile 4; already restored to file \S+\nrestore not done; all files read only, offline, excluded, or already restored\nFinished restore at /);
  });

  it('RESTORE DATABASE after RESTORE DATAFILE skips that file first, then restores the others', () => {
    const s = mounted();
    s.text('RESTORE DATAFILE 4;');
    const text = s.text('RESTORE DATABASE;');
    expect(text).toMatch(/skipping datafile 4; already restored to file \S+\nchannel ORA_DISK_1: starting datafile backup set restore/);
    expect(text).not.toContain('restoring datafile 00004');
  });

  it('on an open database the restore starts then stops on the enqueue with the piece in ORA-19870', () => {
    const s = session();
    s.text("BACKUP DATABASE TAG 'B1';");
    const text = s.text('RESTORE DATAFILE 4;');
    expect(text).toMatch(new RegExp(`${SET_HEAD.replace(/[()]/g, '\\$&')}channel ORA_DISK_1: restoring datafile 00004 to \\S+\\nchannel ORA_DISK_1: reading from backup piece (\\S+)\\n`));
    expect(text).toMatch(/\nORA-19870: error while restoring backup piece \S+\nORA-19573: cannot obtain exclusive enqueue for datafile 4\nORA-19890: data file already in use\nORA-45909: Restore, recover or block media recovery may be in progress\.$/);
  });

  it('WITNESS: after the media recovery a new restore is real again', () => {
    for (const statement of ['SHUTDOWN IMMEDIATE', 'STARTUP MOUNT', 'ALTER DATABASE ARCHIVELOG;', 'ALTER DATABASE OPEN;']) lab.sql(lab.prod, statement);
    const s = session();
    s.text("BACKUP DATABASE TAG 'B1';");
    lab.sql(lab.prod, 'ALTER SYSTEM SWITCH LOGFILE;');
    s.text('SHUTDOWN IMMEDIATE;');
    s.text('STARTUP MOUNT;');
    s.text('RESTORE DATABASE;');
    const recovered = s.text('RECOVER DATABASE;');
    expect(recovered).toMatch(/Starting recover at \S+\nusing channel ORA_DISK_1\n\nstarting media recovery\n/);
    expect(recovered).toMatch(/media recovery complete, elapsed time: \d\d:\d\d:\d\d\n\nFinished recover at /);
    const text = s.text('RESTORE DATAFILE 4;');
    expect(text).not.toContain('skipping datafile 4');
    expect(text).toContain('restoring datafile 00004');
  });
});
