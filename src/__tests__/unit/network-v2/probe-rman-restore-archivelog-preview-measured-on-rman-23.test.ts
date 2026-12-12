/**
 * RESTORE ARCHIVELOG ... PREVIEW and the time/SCN/LIKE forms measured on RMAN 23.26.4 (container ora, ARCHIVELOG, 45 logged files gone from disk and two still there; 13 forms): `preview` prints one
 * `no backup of archived log for thread 1 with sequence N and starting SCN of S found to restore` line per selected log that is neither on disk nor backed up (oldest first, no error stack), then a
 * `List of Archived Log Copies for database with db_unique_name X` table of the selected logs still on disk, then `Finished restore`; `preview validate` adds the `scanning archived log` lines after the table;
 * `restore archivelog like '...'` is RMAN-03002 + RMAN-06141 after the channel; `from time ... until time ...`, `until time`, `from scn ... until scn ...` and `until scn` select by the log times and SCNs, and a
 * selection by time or SCN that matches nothing is RMAN-06027 `no archived logs found that match specification` (a selection by sequence stays RMAN-20242). The simulator answered `unknown command` to all of them.
 * `logseq` is an alias of `sequence` in every archived log range (RESTORE, LIST and BACKUP ARCHIVELOG measured on 23.26.4). With a selected log backed up but missing from disk the preview output was not measured: the simulator answers `unknown command` there.
 * Discriminated with git stash on src/terminal: 5 of the 6 cases fall; the witness (the logs are on disk, plain RESTORE ARCHIVELOG names them) passes either way.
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
  for (const statement of ['SHUTDOWN IMMEDIATE', 'STARTUP MOUNT', 'ALTER DATABASE ARCHIVELOG;', 'ALTER DATABASE OPEN;']) lab.sql(lab.prod, statement);
  for (let index = 0; index < 3; index++) lab.sql(lab.prod, 'ALTER SYSTEM SWITCH LOGFILE;');
  const shell = ReactiveRmanSubShell.create(lab.prod, ['target', '/']).subShell;
  run = line => shell.processLine(line).output.join('\n');
});

describe('RESTORE ARCHIVELOG PREVIEW', () => {
  it('lists the logs still on disk in the archived log copies table', () => {
    const out = run('RESTORE ARCHIVELOG FROM SEQUENCE 2 UNTIL SEQUENCE 3 PREVIEW;');
    expect(out).toMatch(/List of Archived Log Copies for database with db_unique_name \w+\n=+\n\nKey +Thrd +Seq +S +Low Time/);
    expect(out).toMatch(/\n\d+ +1 +2 +A \S+\n +Name: \S+\n/);
    expect(out).toMatch(/Finished restore at \S+\s*$/);
    expect(out).not.toContain('is already on disk');
  });

  it('PREVIEW VALIDATE adds the scanning lines after the table', () => {
    const out = run('RESTORE ARCHIVELOG SEQUENCE 2 VALIDATE PREVIEW;');
    expect(out.indexOf('List of Archived Log Copies')).toBeGreaterThan(-1);
    expect(out.indexOf('channel ORA_DISK_1: scanning archived log')).toBeGreaterThan(out.indexOf('List of Archived Log Copies'));
  });

  it('names a selected log that is neither on disk nor backed up, oldest first, without a stack', () => {
    const names = lab.sql(lab.prod, 'SELECT name FROM v$archived_log ORDER BY sequence#;').split('\n').filter(line => line.startsWith('/')).map(line => line.trim());
    lab.prod.executeCommand(`rm -f ${names[0]} ${names[1]}`);
    const out = run('RESTORE ARCHIVELOG ALL PREVIEW;');
    const notices = out.split('\n').filter(line => line.startsWith('no backup of archived log for thread 1 with sequence'));
    expect(notices.length).toBe(2);
    expect(notices[0]).toMatch(/sequence 1 and starting SCN of \d+ found to restore$/);
    expect(notices[1]).toMatch(/sequence 2 and starting SCN of \d+ found to restore$/);
    expect(out).not.toContain('ERROR MESSAGE STACK');
    expect(out.indexOf('no backup of archived log')).toBeLessThan(out.indexOf('List of Archived Log Copies'));
  });

  it('LIKE is RMAN-06141 after the channel', () => {
    const out = run("RESTORE ARCHIVELOG LIKE '%';");
    expect(out).toMatch(/RMAN-03002: failure of restore command at [^\n]*\nRMAN-06141: cannot specify ARCHIVELOG LIKE option with RESTORE/);
  });

  it('a time or SCN selection that matches nothing is RMAN-06027, a sequence selection stays RMAN-20242', () => {
    expect(run('RESTORE ARCHIVELOG FROM SCN 999999999 PREVIEW;')).toContain('RMAN-06027: no archived logs found that match specification');
    expect(run('RESTORE ARCHIVELOG SEQUENCE 9999 PREVIEW;')).toContain('RMAN-20242: specification does not match any archived log in the repository');
  });

  it('LOGSEQ means SEQUENCE in RESTORE, LIST and BACKUP ARCHIVELOG', () => {
    expect(run('RESTORE ARCHIVELOG FROM LOGSEQ 2 UNTIL LOGSEQ 3 PREVIEW;')).toMatch(/\n\d+ +1 +2 +A [\s\S]*\n\d+ +1 +3 +A /);
    expect(run('LIST ARCHIVELOG LOGSEQ 2;')).toMatch(/\n\d+ +1 +2 +A /);
    expect(run('BACKUP ARCHIVELOG FROM LOGSEQ 2 UNTIL LOGSEQ 2 TAG LQ1;')).toContain('input archived log thread=1 sequence=2');
  });

  it('WITNESS: the logs are on disk and a plain restore names them', () => {
    expect(run('RESTORE ARCHIVELOG FROM SEQUENCE 2;')).toContain('archived log for thread 1 with sequence 2 is already on disk as file');
  });
});
