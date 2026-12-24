/**
 * V$RMAN_OUTPUT line by line, and the moment a RUN block takes its control file autobackup, measured on RMAN 23.26.4 (gvenzl/oracle-free:full, ARCHIVELOG, autobackup ON) and, for the input read from a file or a here-document, on 19.3.0.0.0 (container ora19: the typed text is not journaled).
 * Measured: the session row owns `connected to target database: …`, the echoed command file (one row per line, each followed by a row holding one space, plus one for the end of the
 * file), or the typed statement (a RUN block is ONE row holding line feeds) and the line feed before each prompt. The lines a command prints up to the opening of its automatic
 * channel belong to no row (RMAN_STATUS_RECID 0). `executing command: SET …` and `Statement processed` belong to the session.
 * A BACKUP of a RUN block followed by a command that is not BACKUP takes its autobackup at once (also CONFIGURE CONTROLFILE AUTOBACKUP ON, Backup and Recovery Reference 19c); the
 * autobackup is a level 2 row under that BACKUP, and a level 1 row only after PLUS ARCHIVELOG: the previous probe attributed that to the RUN block because its only block had both.
 * In a command file transcript the first output follows the last prompt without a blank line; PLUS ARCHIVELOG prints one of its own, and CROSSCHECK one after its count.
 * The connection line says `not open` on a mounted instance and `not mounted` on a started one.
 * Discriminated with git stash on src outside the tests: 11 of the 12 cases fall; the witness passes either way.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { buildRmanLab, type RmanLab } from '../../support/rmanLab';
import { resetCounters, MACAddress } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { resetAllOracleInstances } from '@/terminal/commands/database';

let lab: RmanLab;
const sh = (command: string) => lab.prod.executeCommand(command);
const sql = (text: string) => sh(`sudo -iu oracle sqlplus -s / as sysdba <<'S'\nSET LINESIZE 200 PAGESIZE 0 FEEDBACK OFF\n${text}\nS`);
const rman = (script: string) => sh(`sudo -iu oracle rman target / <<'R'\n${script}\nR`);
const LAST_SESSION = '(SELECT MAX(recid) FROM v$rman_status WHERE row_level = 0)';

async function runFile(script: string): Promise<string> {
  await sh(`cat > /tmp/block.rman <<'F'\n${script}\nF`);
  return sh('sudo -iu oracle rman target / cmdfile=/tmp/block.rman');
}

async function rows(): Promise<string[]> {
  const listed = await sql(`SELECT 'L'||row_level||' '||operation||' < '||(SELECT p.operation FROM v$rman_status p WHERE p.recid = s.parent_recid) FROM v$rman_status s WHERE recid >= ${LAST_SESSION} ORDER BY recid;`);
  return listed.split('\n').map(line => line.trim()).filter(line => line !== '');
}

async function output(): Promise<string[]> {
  const listed = await sql(`SELECT NVL((SELECT s.operation FROM v$rman_status s WHERE s.recid = o.rman_status_recid), TO_CHAR(o.rman_status_recid))||': ['||REPLACE(o.output, CHR(10), '|')||']' FROM v$rman_output o WHERE o.session_recid = ${LAST_SESSION} ORDER BY o.recid;`);
  return listed.split('\n').map(line => line.trimEnd()).filter(line => line !== '');
}

beforeEach(async () => {
  resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); resetAllOracleInstances();
  lab = await buildRmanLab();
  await sql('SHUTDOWN IMMEDIATE\nSTARTUP MOUNT\nALTER DATABASE ARCHIVELOG;\nALTER DATABASE OPEN;');
  await rman('CONFIGURE CONTROLFILE AUTOBACKUP ON;');
});

describe('the autobackup of a RUN block', () => {
  it('witness: a block whose last command is BACKUP ends with its autobackup', async () => {
    expect(await runFile('RUN {\n  BACKUP DATAFILE 4;\n}')).toMatch(/Finished backup at \S+\n\nStarting Control File and SPFILE Autobackup at /);
  });

  it('is taken before the command that follows the BACKUP', async () => {
    const text = await runFile('RUN {\n  BACKUP DATAFILE 4;\n  REPORT OBSOLETE;\n}');
    expect(text).toMatch(/Finished backup at \S+\n\nStarting Control File and SPFILE Autobackup at \S+\n.+\nFinished Control File and SPFILE Autobackup at \S+\n\nRMAN retention policy will be applied/);
  });

  it('is taken twice when a SET separates two BACKUP commands, once when nothing does', async () => {
    const count = (text: string) => text.split('Starting Control File and SPFILE Autobackup').length - 1;
    expect(count(await runFile('RUN {\n  BACKUP DATAFILE 4;\n  SET MAXCORRUPT FOR DATAFILE 4 TO 1;\n  BACKUP DATAFILE 4;\n}'))).toBe(2);
    expect(count(await runFile('RUN {\n  BACKUP DATAFILE 4;\n  BACKUP DATAFILE 4;\n}'))).toBe(1);
  });

  it('is a recursive operation of the last BACKUP, and a command of the session after PLUS ARCHIVELOG', async () => {
    await runFile('RUN {\n  BACKUP DATAFILE 4;\n  BACKUP DATAFILE 4;\n}');
    expect(await rows()).toEqual(['L0 RMAN <', 'L1 BACKUP < RMAN', 'L1 BACKUP < RMAN', 'L2 CONTROL FILE AND SPFILE AUTOBACK < BACKUP']);
    await runFile('RUN {\n  BACKUP DATAFILE 4 PLUS ARCHIVELOG;\n}');
    expect((await rows()).at(-1)).toBe('L1 CONTROL FILE AND SPFILE AUTOBACK < RMAN');
  });
});

describe('V$RMAN_OUTPUT', () => {
  it('starts with the connection and the echoed command file, owned by the session', async () => {
    await runFile('RUN {\n  BACKUP DATAFILE 4;\n}');
    const lines = await output();
    expect(lines[0]).toMatch(/^RMAN: \[connected to target database: ORCL \(DBID=\d+\)\]$/);
    expect(lines.slice(1, 9)).toEqual(['RMAN: [ ]', 'RMAN: [RUN {]', 'RMAN: [ ]', 'RMAN: [  BACKUP DATAFILE 4;]', 'RMAN: [ ]', 'RMAN: [}]', 'RMAN: [ ]', 'RMAN: [ ]']);
  });

  it('ties the lines printed before the channel opened to no row, the next ones to the command', async () => {
    await runFile('BACKUP DATAFILE 4;');
    const text = (await output()).join('\n');
    expect(text).toMatch(/\n0: \[Starting backup at \S+\]\n0: \[using target database control file instead of recovery catalog\]\n0: \[allocated channel: ORA_DISK_1\]\n0: \[channel ORA_DISK_1: SID=\d+ device type=DISK\]\nBACKUP: \[channel ORA_DISK_1: starting full datafile backup set\]/);
    expect(text).toMatch(/\nBACKUP: \[ \]\nCONTROL FILE AND SPFILE AUTOBACK: \[Starting Control File/);
  });

  it('gives the lines of SET and SQL statements of a block to the session', async () => {
    await runFile('RUN {\n  BACKUP DATAFILE 4;\n  ALTER SYSTEM SWITCH LOGFILE;\n  REPORT OBSOLETE;\n}');
    expect((await output()).join('\n')).toMatch(/AUTOBACK: \[Finished Control File[^\n]*\nRMAN: \[ \]\nRMAN: \[Statement processed\]\nRMAN: \[ \]\nREPORT OBSOLETE: \[RMAN retention policy will be applied/);
  });

  it('does not record the text of a block read from a redirected input, only what RMAN printed for it', async () => {
    await rman('RUN {\n  SET MAXCORRUPT FOR DATAFILE 4 TO 1;\n  REPORT OBSOLETE;\n}\nexit');
    const lines = await output();
    expect(lines.slice(1, 7)).toEqual(['RMAN: [ ]', 'RMAN: [ ]', 'RMAN: [executing command: SET MAX CORRUPT]', 'RMAN: [using target database control file instead of recovery catalog]', 'RMAN: [ ]', 'REPORT OBSOLETE: [RMAN retention policy will be applied to the command]']);
    expect(lines.join('\n')).not.toContain('MAXCORRUPT FOR');
  });

  it('does not record a CONNECT typed before the session exists', async () => {
    await sh("sudo -iu oracle rman <<'R'\nCONNECT TARGET /\nREPORT OBSOLETE;\nR");
    const lines = await output();
    expect(lines[0]).toContain('connected to target database: ORCL');
    expect(lines.slice(1, 4)).toEqual(['RMAN: [ ]', 'RMAN: [ ]', 'REPORT OBSOLETE: [using target database control file instead of recovery catalog]']);
  });
});

describe('the blank lines of a command file transcript', () => {
  it('has none after the last prompt, except before BACKUP ... PLUS ARCHIVELOG, which prints its own', async () => {
    expect(await runFile('BACKUP DATAFILE 4;')).toMatch(/\n2> \nStarting backup at /);
    expect(await runFile('BACKUP DATAFILE 4 PLUS ARCHIVELOG;')).toMatch(/\n2> \n\nStarting backup at \S+\ncurrent log archived\n/);
    expect((await output()).slice(3, 7)).toEqual(['RMAN: [ ]', 'RMAN: [ ]', 'RMAN: [ ]', expect.stringMatching(/^0: \[Starting backup at /)]);
  });

  it('has two after the count of CROSSCHECK, the first one owned by the command', async () => {
    await rman('BACKUP DATAFILE 4;');
    expect(await runFile('CROSSCHECK BACKUP;\nREPORT OBSOLETE;')).toMatch(/Crosschecked \d+ objects\n\n\nRMAN retention policy/);
    expect((await output()).join('\n')).toMatch(/CROSSCHECK: \[Crosschecked \d+ objects\]\nCROSSCHECK: \[ \]\nRMAN: \[ \]\nREPORT OBSOLETE: /);
  });
});

describe('the connection line', () => {
  it('names the state of an instance that is not open', async () => {
    await sql('SHUTDOWN IMMEDIATE\nSTARTUP MOUNT');
    expect(await rman('')).toMatch(/^connected to target database: ORCL \(DBID=\d+, not open\)$/m);
    await sql('SHUTDOWN IMMEDIATE\nSTARTUP NOMOUNT');
    expect(await rman('')).toMatch(/^connected to target database: ORCL \(not mounted\)$/m);
  });
});
