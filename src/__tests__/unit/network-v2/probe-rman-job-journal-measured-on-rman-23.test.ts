/**
 * Measured on RMAN 23.26.4 (gvenzl/oracle-free:full, ARCHIVELOG, retention window of 7 days, autobackup ON), one cmdfile per session with log=, then V$RMAN_STATUS,
 * V$RMAN_OUTPUT and V$RMAN_BACKUP_JOB_DETAILS read back:
 * - BACKUP ... PLUS ARCHIVELOG is three BACKUP command rows (ARCHIVELOG, DB INCR, ARCHIVELOG); the control file autobackup is a row of its own, CONTROL FILE AND SPFILE AUTOBACK,
 *   a COMMAND at level 1 under the session after such a statement or a RUN block, a RECURSIVE OPERATION at level 2 under a standalone BACKUP; AUTOBACKUP_COUNT counts only the
 *   level 2 ones and the job's bytes leave every autobackup out;
 * - OPERATION is BACKUP VALIDATE, DELETE OBSOLETE, REPORT OBSOLETE, RESTORE PREVIEW, RESTORE VALIDATE for those forms, the verb otherwise; LIST BACKUP SUMMARY, CROSSCHECK BACKUP,
 *   VALIDATE DATABASE, RESTORE ... PREVIEW, REPORT NEED BACKUP, DELETE EXPIRED BACKUP carry OBJECT_TYPE DB FULL, CROSSCHECK and LIST ARCHIVELOG carry ARCHIVELOG, the two OBSOLETE
 *   forms none; CONFIGURE and SHOW leave no row;
 * - BACKUP VALIDATE is a backup job: INPUT_BYTES the blocks read, OUTPUT_BYTES_DISPLAY 0.00K, COMPRESSION_RATIO 1; RESTORE VALIDATE reads the pieces (its INPUT_BYTES), VALIDATE
 *   DATABASE reads 0;
 * - a session whose BACKUP failed is COMPLETED WITH ERRORS, its job FAILED; the error stack lines belong to the session row in V$RMAN_OUTPUT, the channel lines before it to the command;
 * - BACKUP DATAFILE 99 prints `Starting backup at`, the repository notice and the channel allocation, then the stack; inside a RUN block the same (19.3 and 23.26 agree);
 * - BACKUP ... PLUS ARCHIVELOG prints `current log archived` right after `Starting backup at`, BEFORE the repository notice and the channel allocation;
 * - DELETE NOPROMPT OBSOLETE with nothing obsolete prints the two retention lines, then the channel line (allocated in a fresh session, `using channel` on an open one), then
 *   `no obsolete backups found`, with no table header;
 * - `rman target / cmdfile=f log=l` writes the transcript to l and prints only its prompts on the terminal, `RMAN> 2> 3> ` for a two-line file, with no newline:
 *   `rman ... log=l; echo rc=$?` shows `RMAN> 2> 3> rc=0`;
 * - SHUTDOWN IMMEDIATE then STARTUP empties V$RMAN_OUTPUT (826 rows, then 0) and keeps V$RMAN_STATUS (46 rows) and V$RMAN_BACKUP_JOB_DETAILS (7 rows), as the 19c reference says.
 * Discriminated with git stash on src/terminal, src/database and src/network: 11 of the 13 cases fall. Pass either way: the WITNESS, a standalone BACKUP is a COMPLETED
 * DATAFILE FULL command row, and the non-regression of BACKUP DATAFILE 99, whose lines the simulator already printed in the measured order.
 * Not reproduced: the trailing `RMAN Client Diagnostic Trace file :` line of 23ai (the simulator announces 19c), and the echoed command lines V$RMAN_OUTPUT gives the session row.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { buildRmanLab, type RmanLab } from '../../support/rmanLab';
import { resetCounters, MACAddress } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { resetAllOracleInstances } from '@/terminal/commands/database';
import { ReactiveRmanSubShell } from '@/terminal/subshells/rman/ReactiveRmanSubShell';
import { SqlPlusSubShell } from '@/terminal/subshells/SqlPlusSubShell';

let lab: RmanLab;
let shell: ReactiveRmanSubShell;
const run = (line: string): string => shell.processLine(line).output.join('\n');

beforeEach(async () => {
  resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); resetAllOracleInstances();
  lab = await buildRmanLab();
  shell = ReactiveRmanSubShell.create(lab.prod, ['target', '/']).subShell as ReactiveRmanSubShell;
});

function rows(select: string): string[][] {
  const sqlplus = SqlPlusSubShell.create(lab.prod, ['/', 'as', 'sysdba']).subShell;
  sqlplus.processLine("SET PAGESIZE 0 FEEDBACK OFF LINESIZE 32767 COLSEP '|'");
  const out = sqlplus.processLine(select).output;
  sqlplus.dispose();
  return out.filter(line => line.includes('|')).map(line => line.split('|').map(cell => cell.trim()));
}

const statusRows = (): string[][] => rows('SELECT recid, parent_recid, row_level, row_type, operation, status, object_type, input_bytes, output_bytes FROM v$rman_status ORDER BY recid;');
const commands = (): string[][] => statusRows().filter(row => row[2] !== '0').map(row => [row[4], row[6]]);

describe('the RMAN job journal answers like RMAN 23.26', () => {
  it('WITNESS: a standalone BACKUP is a COMPLETED DATAFILE FULL command row', () => {
    run('BACKUP TABLESPACE users;');
    expect(statusRows().find(row => row[4] === 'BACKUP')?.slice(4, 7)).toEqual(['BACKUP', 'COMPLETED', 'DATAFILE FULL']);
  });

  it('BACKUP ... PLUS ARCHIVELOG is three BACKUP rows, and its autobackup a command of the session', () => {
    run('BACKUP INCREMENTAL LEVEL 0 DATABASE PLUS ARCHIVELOG;');
    const session = statusRows()[0][0];
    expect(commands()).toEqual([['BACKUP', 'ARCHIVELOG'], ['BACKUP', 'DB INCR'], ['BACKUP', 'ARCHIVELOG'], ['CONTROL FILE AND SPFILE AUTOBACK', '']]);
    expect(statusRows()[4].slice(1, 4)).toEqual([session, '1', 'COMMAND']);
  });

  it('a standalone BACKUP owns its autobackup as a recursive operation, counted by the job and left out of its bytes', () => {
    run('BACKUP TABLESPACE users;');
    run('EXIT;');
    const [, backup, autobackup] = statusRows();
    expect(autobackup.slice(1, 5)).toEqual([backup[0], '2', 'RECURSIVE OPERATION', 'CONTROL FILE AND SPFILE AUTOBACK']);
    const [job] = rows('SELECT autobackup_count, autobackup_done, output_bytes FROM v$rman_backup_job_details;');
    expect(job).toEqual(['1', 'YES', backup[8]]);
  });

  it('names the operations and their objects as the capture does, and leaves CONFIGURE and SHOW out', () => {
    run('CONFIGURE RETENTION POLICY TO RECOVERY WINDOW OF 7 DAYS;');
    run('SHOW ALL;');
    for (const command of ['LIST BACKUP SUMMARY;', 'REPORT OBSOLETE;', 'CROSSCHECK ARCHIVELOG ALL;', 'RESTORE DATABASE PREVIEW;', 'REPORT NEED BACKUP;', 'DELETE NOPROMPT OBSOLETE;']) run(command);
    expect(commands()).toEqual([
      ['LIST', 'DB FULL'], ['REPORT OBSOLETE', ''], ['CROSSCHECK', 'ARCHIVELOG'], ['RESTORE PREVIEW', 'DB FULL'], ['REPORT', 'DB FULL'], ['DELETE OBSOLETE', ''],
    ]);
  });

  it('BACKUP VALIDATE is a backup job that read the database and wrote nothing', () => {
    run('BACKUP VALIDATE DATABASE;');
    run('EXIT;');
    const command = statusRows().find(row => row[4] === 'BACKUP VALIDATE')!;
    expect(command[6]).toBe('DB FULL');
    expect(Number(command[7])).toBeGreaterThan(0);
    expect(command[8]).toBe('0');
    expect(rows('SELECT input_type, status, output_bytes_display, compression_ratio, input_bytes FROM v$rman_backup_job_details;')).toEqual([['DB FULL', 'COMPLETED', '0.00K', '1', command[7]]]);
  });

  it('a session whose BACKUP failed is COMPLETED WITH ERRORS, and its job FAILED', () => {
    run('BACKUP DATAFILE 99;');
    run('EXIT;');
    expect(statusRows()[0][5]).toBe('COMPLETED WITH ERRORS');
    expect(rows('SELECT status, input_bytes_display FROM v$rman_backup_job_details;')).toEqual([['FAILED', '0.00K']]);
  });

  it('the error stack belongs to the session row of V$RMAN_OUTPUT, the channel lines to the command', () => {
    run('BACKUP DATAFILE 99;');
    const [session, command] = statusRows();
    const owned = (recid: string): string[] => rows(`SELECT rman_status_recid, NVL(output, ' ') FROM v$rman_output ORDER BY recid;`).filter(([owner]) => owner === recid).map(([, output]) => output);
    expect(owned(command[0])).toContain('allocated channel: ORA_DISK_1');
    expect(owned(command[0]).some(line => line.startsWith('RMAN-'))).toBe(false);
    expect(owned(session[0])).toContain('RMAN-06010: error while looking up datafile: 99');
  });

  it('BACKUP DATAFILE 99 starts the backup, allocates its channel, then fails', () => {
    expect(run('BACKUP DATAFILE 99;')).toMatch(/^Starting backup at \S+\nusing target database control file instead of recovery catalog\nallocated channel: ORA_DISK_1\nchannel ORA_DISK_1: SID=\d+ device type=DISK\nRMAN-00571: /m);
  });

  it('BACKUP ... PLUS ARCHIVELOG archives the current log before the repository notice', () => {
    const sqlplus = SqlPlusSubShell.create(lab.prod, ['/', 'as', 'sysdba']).subShell;
    for (const line of ['SHUTDOWN IMMEDIATE', 'STARTUP MOUNT', 'ALTER DATABASE ARCHIVELOG;', 'ALTER DATABASE OPEN;']) sqlplus.processLine(line);
    sqlplus.dispose();
    shell = ReactiveRmanSubShell.create(lab.prod, ['target', '/']).subShell as ReactiveRmanSubShell;
    expect(run('BACKUP INCREMENTAL LEVEL 1 DATABASE PLUS ARCHIVELOG;')).toMatch(/^Starting backup at \S+\ncurrent log archived\nusing target database control file instead of recovery catalog\nallocated channel: ORA_DISK_1\n/m);
  });

  it('DELETE NOPROMPT OBSOLETE with nothing obsolete, in a fresh session: retention lines, then the channel, then the verdict', () => {
    expect(run('DELETE NOPROMPT OBSOLETE;')).toMatch(/^using target database control file instead of recovery catalog\nRMAN retention policy will be applied to the command\nRMAN retention policy is set to redundancy 1\nallocated channel: ORA_DISK_1\nchannel ORA_DISK_1: SID=\d+ device type=DISK\nno obsolete backups found$/m);
  });

  it('DELETE NOPROMPT OBSOLETE on an open channel says `using channel` once, after the retention lines, and prints no table header', () => {
    run('CONFIGURE RETENTION POLICY TO RECOVERY WINDOW OF 7 DAYS;');
    run('BACKUP TABLESPACE users;');
    const out = run('DELETE NOPROMPT OBSOLETE;');
    expect(out).toMatch(/^RMAN retention policy will be applied to the command\nRMAN retention policy is set to recovery window of 7 days\nusing channel ORA_DISK_1\nno obsolete backups found$/m);
    expect(out.match(/using channel/g)).toHaveLength(1);
    expect(out).not.toMatch(/Deleting the following|Filename\/Handle/);
  });

  it('an instance restart empties V$RMAN_OUTPUT and keeps V$RMAN_STATUS and the job details', () => {
    run('BACKUP TABLESPACE users;');
    run('EXIT;');
    const count = (view: string): string => rows(`SELECT 'n', COUNT(*) FROM ${view};`)[0][1];
    const before = [count('v$rman_status'), count('v$rman_backup_job_details')];
    expect(Number(count('v$rman_output'))).toBeGreaterThan(0);
    const sqlplus = SqlPlusSubShell.create(lab.prod, ['/', 'as', 'sysdba']).subShell;
    sqlplus.processLine('SHUTDOWN IMMEDIATE');
    sqlplus.processLine('STARTUP');
    sqlplus.dispose();
    expect([count('v$rman_output'), count('v$rman_status'), count('v$rman_backup_job_details')]).toEqual(['0', ...before]);
  });

  it('rman with cmdfile and log prints only its prompts on the terminal', () => {
    expect(lab.sh(lab.prod, "printf 'LIST BACKUP SUMMARY;\\nREPORT OBSOLETE;\\n' > /tmp/two.rman; rman target / cmdfile=/tmp/two.rman log=/tmp/two.log")).toBe('RMAN> 2> 3> ');
    expect(lab.sh(lab.prod, 'cat /tmp/two.log')).toMatch(/^RMAN> LIST BACKUP SUMMARY;\n2> REPORT OBSOLETE;\n3> $/m);
    expect(lab.sh(lab.prod, 'rman target / cmdfile=/tmp/two.rman log=/tmp/two.log; echo rc=$?')).toBe('RMAN> 2> 3> rc=0');
  });
});
