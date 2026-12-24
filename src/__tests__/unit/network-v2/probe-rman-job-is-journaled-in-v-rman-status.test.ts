/**
 * Authority: the 19c Database Reference, V$RMAN_STATUS ("finished and on-going RMAN jobs"; ROW_LEVEL 0 is the SESSION row whose OPERATION is RMAN, 1 a COMMAND; STATUS RUNNING,
 * COMPLETED, FAILED...; COMMAND_ID "by default ... the time at which RMAN is invoked, in ISO standard format", changed by SET COMMAND ID), V$RMAN_OUTPUT (the messages RMAN reports, each
 * tied to its V$RMAN_STATUS row by RMAN_STATUS_RECID/STAMP), V$RMAN_BACKUP_JOB_DETAILS (one row per RMAN session that ran BACKUP commands; INPUT_TYPE by precedence; *_DISPLAY sizes,
 * TIME_TAKEN_DISPLAY hh:mm:ss), V$BACKUP_PIECE.RMAN_STATUS_RECID/STAMP (the job that wrote the piece); the 19c RMAN reference, SET COMMAND ID ("id=string" in V$SESSION.CLIENT_INFO of the
 * target connection, "cleared" when the job completes; Example 3-57 sets it inside RUN).
 * Measured before the fix, while preparing chapter 14 of the RMAN book: V$RMAN_STATUS held one row per backup SET (no session, no command, every row FAILED once its piece was deleted),
 * V$RMAN_OUTPUT held invented lines ("Starting FULL backup ..."), V$RMAN_BACKUP_JOB_DETAILS was empty in the book lab, V$BACKUP_PIECE.RMAN_STATUS_RECID was 0, RMAN opened no session of its
 * own (`rman target /` left nothing in V$SESSION), SET COMMAND ID was accepted and ignored, and UNIFIED_AUDIT_TRAIL numbered RMAN sessions from a private counter of its own.
 * Discriminated with git stash on src/database and src/terminal: against the sources before the journal, 7 of the first 8 cases fall. Passes either way: the witness, the interactive
 * BACKUP itself completes in the lab. The journal's first version, measured on the book's nightly script (chapter 14), left the control file autobackup that closes a RUN block outside its
 * BACKUP command (a level 1 job of 9 MB read 48K) and gave the job the generated COMMAND_ID where the reference says "either a user-specified SET COMMAND ID or a unique command ID generated
 * by RMAN": against that version, the 2 cases added with the fix fall.
 * A capture on RMAN 23.26.4 (gvenzl/oracle-free:full) then contradicted three cases, rewritten here: a session whose command failed ends COMPLETED WITH ERRORS (only its command
 * row is FAILED), the control file autobackup is a row of its own (CONTROL FILE AND SPFILE AUTOBACK) and not part of the BACKUP command, and a COMMAND_ID set inside RUN still names
 * the commands that follow the block. probe-rman-job-journal-measured-on-rman-23 holds the rest of that capture.
 * A second capture corrected two of them again: the autobackup of a RUN block is a level 2 row under its BACKUP (only PLUS ARCHIVELOG puts it at level 1), and the lines printed
 * before the automatic channel opened belong to no row (probe-rman-output-session-lines-and-run-block-autobackup).
 * Measured on 19.3 (container ora19): a line longer than 128 characters is cut at 128 in V$RMAN_OUTPUT, the rest is not journaled.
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

const statusRows = (): string[][] => rows('SELECT recid, parent_recid, row_level, row_type, operation, status, object_type, output_device_type, output_bytes, command_id FROM v$rman_status ORDER BY recid;');

describe('an RMAN job is journaled in V$RMAN_STATUS, V$RMAN_OUTPUT and V$RMAN_BACKUP_JOB_DETAILS', () => {
  it('WITNESS: the interactive BACKUP completes in the lab', () => {
    expect(run('BACKUP TABLESPACE users;')).toMatch(/^Finished backup at /m);
  });

  it('RMAN opens its two sessions, named rman@host (TNS V1-V3), and closes them at EXIT', () => {
    const open = rows("SELECT sid, program FROM v$session WHERE program LIKE 'rman%';");
    expect(open).toHaveLength(2);
    for (const [, program] of open) expect(program).toMatch(/^rman@\S+ \(TNS V1-V3\)$/);
    run('EXIT;');
    expect(rows("SELECT sid, program FROM v$session WHERE program LIKE 'rman%';")).toEqual([]);
  });

  it('a SESSION row RUNNING while RMAN is open, COMPLETED at EXIT, parent of the BACKUP command row', () => {
    run('BACKUP TABLESPACE users;');
    const [session, command] = statusRows();
    expect(session.slice(1, 6)).toEqual(['', '0', 'SESSION', 'RMAN', 'RUNNING']);
    expect(command.slice(1, 8)).toEqual([session[0], '1', 'COMMAND', 'BACKUP', 'COMPLETED', 'DATAFILE FULL', 'DISK']);
    expect(command[9]).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}$/);
    run('EXIT;');
    expect(statusRows()[0][5]).toBe('COMPLETED');
  });

  it('the pieces a command wrote point back to its row, and their bytes are its OUTPUT_BYTES', () => {
    run('BACKUP TABLESPACE users;');
    const command = statusRows()[1];
    const pieces = rows(`SELECT bytes, handle FROM v$backup_piece WHERE rman_status_recid = ${command[0]};`);
    expect(pieces.length).toBeGreaterThan(0);
    expect(pieces.reduce((total, [bytes]) => total + Number(bytes), 0)).toBe(Number(command[8]));
  });

  it('V$RMAN_OUTPUT holds the lines RMAN printed, tied to the row that printed them', () => {
    const printed = run('BACKUP TABLESPACE users;').split('\n');
    const [, command, autobackup] = statusRows();
    const lines = rows(`SELECT rman_status_recid, NVL(output, ' ') FROM v$rman_output ORDER BY recid;`);
    const journaled = lines.filter(([owner]) => owner === '0' || owner === command[0] || owner === autobackup[0]).map(([, output]) => output);
    expect(lines.filter(([owner]) => owner === autobackup[0]).map(([, output]) => output)[0]).toMatch(/^Starting Control File and SPFILE Autobackup at /);
    expect(journaled.join('')).toBe(printed.map(line => line.trim().slice(0, 128)).join(''));
    expect(journaled.length).toBe(printed.length - 1);
    expect(Math.max(...journaled.map(output => output.length))).toBe(128);
  });

  it('V$RMAN_BACKUP_JOB_DETAILS sums the BACKUP commands of the session', () => {
    run('BACKUP TABLESPACE users;');
    run('BACKUP CURRENT CONTROLFILE;');
    run('EXIT;');
    const commands = statusRows().filter(row => row[4] === 'BACKUP');
    const [job] = rows('SELECT session_key, input_type, status, output_bytes, time_taken_display, output_device_type FROM v$rman_backup_job_details;');
    expect(job[0]).toBe(statusRows()[0][0]);
    expect(job.slice(1, 3)).toEqual(['DATAFILE FULL', 'COMPLETED']);
    expect(Number(job[3])).toBe(commands.reduce((total, row) => total + Number(row[8]), 0));
    expect(job[4]).toMatch(/^\d{2}:\d{2}:\d{2}$/);
    expect(job[5]).toBe('DISK');
  });

  it('a failed command makes its row FAILED and the session COMPLETED WITH ERRORS', () => {
    run('BACKUP DATAFILE 99;');
    run('EXIT;');
    const [session, command] = statusRows();
    expect([command[4], command[5]]).toEqual(['BACKUP', 'FAILED']);
    expect(session[5]).toBe('COMPLETED WITH ERRORS');
  });

  it('the control file autobackup that closes a RUN block is a recursive operation of its BACKUP, and its piece points to it', () => {
    run('RUN { BACKUP TABLESPACE users; }');
    const autobackup = statusRows().find(row => row[4] === 'CONTROL FILE AND SPFILE AUTOBACK')!;
    expect(autobackup.slice(1, 4)).toEqual([statusRows()[1][0], '2', 'RECURSIVE OPERATION']);
    const pieces = rows(`SELECT bytes, handle FROM v$backup_piece WHERE rman_status_recid = ${autobackup[0]};`);
    expect(pieces.map(([, handle]) => /\/autobackup\//.test(handle))).toEqual([true]);
    expect(Number(pieces[0][0])).toBe(Number(autobackup[8]));
  });

  it('a job named by SET COMMAND ID carries that name in V$RMAN_BACKUP_JOB_DETAILS', () => {
    run("RUN { SET COMMAND ID TO 'nightly'; BACKUP TABLESPACE users; }");
    run('EXIT;');
    expect(rows("SELECT command_id, input_type FROM v$rman_backup_job_details;")).toEqual([['nightly', 'DATAFILE FULL']]);
  });

  it('SET COMMAND ID inside RUN names the job and the commands after it, fills CLIENT_INFO of the sessions and keeps it after the block, as on 19c; the audit trail numbers the same session', () => {
    const block = run("RUN { SET COMMAND ID TO 'nightly'; BACKUP TABLESPACE users; SQL \"CREATE TABLE seen_by_rman AS SELECT NVL(client_info, '-') info FROM v$session WHERE program LIKE 'rman%'\"; }");
    expect(block).toMatch(/^sql statement: CREATE TABLE seen_by_rman /m);
    run('LIST BACKUP SUMMARY;');
    expect(rows("SELECT info, 'x' FROM seen_by_rman ORDER BY 1;").map(([info]) => info)).toEqual(['-', 'id=nightly', 'id=nightly,rman channel=ORA_DISK_1']);
    expect(rows("SELECT NVL(client_info, '-'), 'x' FROM v$session WHERE program LIKE 'rman%' ORDER BY 1;").map(([info]) => info)).toEqual(['-', 'id=nightly', 'id=nightly,rman channel=ORA_DISK_1']);
    const status = statusRows();
    expect(status.find(row => row[4] === 'BACKUP')?.[9]).toBe('nightly');
    expect(status.find(row => row[4] === 'LIST')?.[9]).toBe('nightly');
    expect(status[0][9]).toMatch(/^\d{4}-\d{2}-\d{2}T/);
    const audited = rows("SELECT DISTINCT rman_session_recid, 'x' FROM unified_audit_trail WHERE audit_type = 'RMAN_AUDIT';");
    expect(audited.map(([recid]) => recid)).toEqual([status[0][0]]);
  });
});
