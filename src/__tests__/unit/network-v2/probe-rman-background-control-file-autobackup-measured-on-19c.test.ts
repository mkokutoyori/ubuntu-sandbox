/**
 * Measured on Oracle 19.3 (docker exec ora19, alert log and V$ views followed for an hour), CONFIGURE CONTROLFILE AUTOBACKUP ON, ARCHIVELOG:
 * - ALTER DATABASE OPEN RESETLOGS takes a control file autobackup by itself, written in the alert log before the statement is completed;
 * - after a structural change an MMON slave (action `Autobackup Control File`) looks every 300 s from the OPEN and backs up when the last change is at
 *   least 300 s old (`_controlfile_autobackup_delay`): open 19:10:34, changes 19:10:40 and 19:16:43, one autobackup at 19:25:32; change 19:25:37, one at
 *   19:35:32. Several changes give one autobackup, and one taken by a BACKUP command settles them;
 * - the alert log says `Control autobackup written to DISK device` and `handle '<piece>'`, for the RMAN command as well; V$RMAN_STATUS has no row for the
 *   background ones, LIST BACKUP shows them. In NOARCHIVELOG mode there is none (Backup and Recovery Reference, CONFIGURE).
 * - a piece that cannot be written leaves a WARNING block then `Errors in file <..._m000_...trc>:` with the same ORA-19624, ORA-19504 stack, once: the
 *   next cycles do not try again. The autobackup of a BACKUP command that fails prints RMAN-03009 `failure of Control File and SPFILE Autobackup command
 *   on ORA_DISK_1 channel` right under the `Starting` line, and the alert log says `Control file autobackup failed with following error`.
 * Discriminated with `git stash push -- src/database src/adapters src/terminal`: 7 of the 9 cases fall. The NOARCHIVELOG and AUTOBACKUP OFF cases pass
 * either way (nothing was ever written); the witness for them is the first case, built in the same lab.
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { resetAllOracleInstances } from '@/terminal/commands/database';
import { VirtualTimeScheduler, __setDefaultScheduler, getDefaultScheduler } from '@/events/Scheduler';
import { buildRmanLab, type RmanLab } from '../../support/rmanLab';

const MINUTE = 60_000;
const ALERT = '/u01/app/oracle/diag/rdbms/orcl/ORCL/trace/alert_ORCL.log';

let lab: RmanLab;
let clock: VirtualTimeScheduler;
const previous = getDefaultScheduler();

const sql = (script: string): string => lab.sh(lab.prod, `sqlplus -s / as sysdba <<'Q'\nset lines 200\n${script}\nQ`);
const rman = (script: string): string => lab.sh(lab.prod, `rman target / <<'Q'\n${script}\nQ`);
const announced = (): string[] => [...lab.sh(lab.prod, `cat ${ALERT}`).matchAll(/Control autobackup written to DISK device\n\nhandle '([^']+)'/g)].map((found) => found[1]);
const switchLogMode = (mode: 'archivelog' | 'noarchivelog'): string => sql(`shutdown immediate\nstartup mount\nalter database ${mode};\nalter database open;`);
const addTablespace = (name: string): void => { sql(`create tablespace ${name} datafile '/u01/app/oracle/oradata/ORCL/${name}.dbf' size 1m;`); };

beforeEach(async () => {
  clock = new VirtualTimeScheduler();
  __setDefaultScheduler(clock);
  resetAllOracleInstances();
  lab = await buildRmanLab();
  switchLogMode('archivelog');
});

afterEach(() => {
  resetAllOracleInstances();
  __setDefaultScheduler(previous);
});

describe('background control file autobackup measured on 19.3', () => {
  it('backs up once the change is five minutes old, once for several changes', () => {
    addTablespace('z1');
    addTablespace('z2');
    clock.advance(4 * MINUTE);
    expect(announced()).toEqual([]);
    clock.advance(6 * MINUTE);
    const [handle, ...others] = announced();
    expect(others).toEqual([]);
    expect(lab.sh(lab.prod, `ls ${handle}`)).toContain(handle);
    clock.advance(20 * MINUTE);
    expect(announced()).toHaveLength(1);
  });

  it('shows in LIST BACKUP and leaves no row in V$RMAN_STATUS', () => {
    addTablespace('z1');
    clock.advance(10 * MINUTE);
    const [handle] = announced();
    expect(rman('LIST BACKUP OF CONTROLFILE;')).toContain(handle);
    expect(sql('select count(*) c from v$rman_status where operation like \'CONTROL%\';')).toMatch(/\n\s+0\s*$/);
  });

  it('announces the autobackup of a BACKUP command, which settles the change', () => {
    addTablespace('z1');
    const out = rman('BACKUP TABLESPACE users;');
    expect(announced()).toHaveLength(1);
    expect(out).toContain(announced()[0]);
    clock.advance(20 * MINUTE);
    expect(announced()).toHaveLength(1);
  });

  it('keeps the pending change across a restart', () => {
    addTablespace('z1');
    sql('shutdown immediate\nstartup');
    clock.advance(10 * MINUTE);
    expect(announced()).toHaveLength(1);
  });

  it('backs up at OPEN RESETLOGS, before the statement is completed', () => {
    rman('BACKUP DATABASE PLUS ARCHIVELOG;');
    const before = announced().length;
    const scn = /(\d+)\s*$/.exec(sql('set head off\nselect current_scn from v$database;').trim())?.[1];
    sql('alter system switch logfile;\nshutdown immediate\nstartup mount');
    rman(`RUN { SET UNTIL SCN ${scn}; RESTORE DATABASE; RECOVER DATABASE; }`);
    expect(sql('alter database open resetlogs;')).toContain('Database altered.');
    expect(announced()).toHaveLength(before + 1);
    expect(lab.sh(lab.prod, `cat ${ALERT}`)).toMatch(/handle '[^']+'\n\n(?:\S+\n)?Completed: alter database open resetlogs/);
  });

  it('warns in the alert log when the piece cannot be written, and does not try again', () => {
    rman("CONFIGURE CONTROLFILE AUTOBACKUP FORMAT FOR DEVICE TYPE DISK TO '/nonexist/%F';");
    addTablespace('z1');
    clock.advance(30 * MINUTE);
    const alert = lab.sh(lab.prod, `cat ${ALERT}`);
    expect(alert).toMatch(new RegExp([
      'autobackup failed with the following error:', 'ORA-19624: operation failed, retry possible', 'ORA-19504: failed to create file "/nonexist/c-\\d+-\\d{8}-00"',
      'ORA-27041: unable to open file', 'Linux-x86_64 Error: 2: No such file or directory', 'Additional information: 9', '',
      '\\*{20}  END OF WARNING \\*{19}', '',
    ].join('\\n')));
    expect(alert.match(/END OF WARNING/g)).toHaveLength(1);
  });

  it('reports the autobackup of a BACKUP command that cannot be written, on the screen and in the alert log', () => {
    const out = rman("CONFIGURE CONTROLFILE AUTOBACKUP FORMAT FOR DEVICE TYPE DISK TO '/nonexist/%F';\nBACKUP CURRENT CONTROLFILE;");
    const stack = ['ORA-19504: failed to create file "/nonexist/c-\\d+-\\d{8}-00"', 'ORA-27041: unable to open file',
      'Linux-x86_64 Error: 2: No such file or directory', 'Additional information: 9'];
    expect(out).toMatch(new RegExp(['Starting Control File and SPFILE Autobackup at \\S+', 'RMAN-00571: =+', 'RMAN-00569: .*', 'RMAN-00571: =+',
      'RMAN-03009: failure of Control File and SPFILE Autobackup command on ORA_DISK_1 channel at .*', ...stack].join('\\n')));
    expect(lab.sh(lab.prod, `cat ${ALERT}`)).toMatch(new RegExp(['Control file autobackup failed with following error', 'ORA-19624: operation failed, retry possible', ...stack].join('\\n')));
  });

  it('does nothing in NOARCHIVELOG mode', () => {
    switchLogMode('noarchivelog');
    addTablespace('z1');
    clock.advance(20 * MINUTE);
    expect(announced()).toEqual([]);
  });

  it('does nothing with CONFIGURE CONTROLFILE AUTOBACKUP OFF', () => {
    rman('CONFIGURE CONTROLFILE AUTOBACKUP OFF;');
    addTablespace('z1');
    clock.advance(20 * MINUTE);
    expect(announced()).toEqual([]);
  });
});
