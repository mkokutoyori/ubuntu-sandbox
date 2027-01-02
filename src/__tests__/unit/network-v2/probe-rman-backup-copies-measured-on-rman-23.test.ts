/**
 * BACKUP COPIES n, SET BACKUP COPIES n and CONFIGURE DATAFILE|ARCHIVELOG BACKUP COPIES measured on RMAN 23.26.4 (container ora_scratch, 14 forms): a duplexed backup set writes n pieces of the same
 * number, the copy number last in the default name (`..._1_1`, `..._1_2`) and `%c` in a FORMAT; the output is `finished piece 1 at DATE with 2 copies and tag T` followed by one
 * `piece handle=... comment=NONE` per copy (no tag on the handle lines); FORMAT 'a','b' gives each copy its own template (the last one repeats when the list is short, the extras are ignored);
 * LIST BACKUP SUMMARY shows #Copies 2; CHANGE BACKUPPIECE n[,m] UNAVAILABLE|AVAILABLE changes single pieces (`changed backup piece unavailable`, handle, `Changed n objects to ... status`, an unknown key is RMAN-20260 + RMAN-06092 under `failure of unavailable command`), a RESTORE whose first copy file is gone prints `errors found reading piece handle=` then `failover to piece handle=<second> tag=T` and CROSSCHECK marks that piece EXPIRED; a RESTORE with one copy unavailable lists and reads only the other in the layout of a single copy, with both it lists both, with none it is RMAN-06026/06023; LIST BACKUP uses another layout, a `BS Key  Type LV Size` table, the files, then one `Backup Set Copy #n of backup set K` block per copy with its own
 * piece table (the archived log sets use `BS Key  Size`); DELETE BACKUP lists every copy with its Cp# column; a count outside 1-4 is RMAN-06411 `backup copies setting out of range (1-4): 5`
 * after `using channel`; `SET BACKUP COPIES 3` inside a RUN block applies to the next backup, an explicit COPIES wins, and the CONFIGURE value is the default of a backup with no clause.
 * The simulator stored the CONFIGURE and the SET value and ignored them, and answered `unknown command` for the clause.
 * The layout of the two list forms is compared with the real transcripts after masking numbers, paths and dates, blank lines kept.
 * Not built: control file and SPFILE backups (never duplexed), duplexed AS COPY (refused by the real tool), V$BACKUP_PIECE.PIECE# (always 1), LIST BACKUP OF ARCHIVELOG ... TAG.
 * Discriminated with git stash on src/terminal and src/database in two steps: against the commit before the duplexing the first 9 cases fall; against the duplexing commit alone the 2 cases of the
 * restore from the available copy and of CHANGE BACKUPPIECE fall and the other 9 pass; no case passes against both.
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
  for (const statement of ['SHUTDOWN IMMEDIATE', 'STARTUP MOUNT', 'ALTER DATABASE ARCHIVELOG;', 'ALTER DATABASE OPEN;', 'ALTER SYSTEM SWITCH LOGFILE;', 'ALTER SYSTEM SWITCH LOGFILE;']) lab.sql(lab.prod, statement);
});

const rman = (...lines: string[]): string => lab.rman(lab.prod, ['CONNECT TARGET /;', ...lines].join('\n'));
const shapeLine = (line: string): string => line.replace(/\/\S+/g, '<path>').replace(/\b\d{2}-[A-Z]{3}-\d{2}\b/g, 'DATE').replace(/\d+/g, 'N').replace(/\s+/g, ' ').trim();
const shape = (text: string): string[] => text.split('\n').map(shapeLine);
const listing = (text: string): string[] => shape(text.slice(text.indexOf('List of Backup Sets') - 1));

const REAL_DATAFILE_SET = [
  '', 'List of Backup Sets', '===================', '', '',
  'BS Key  Type LV Size', '------- ---- -- ----------', '152     Full    6.07M',
  '  List of Datafiles in backup set 152', '  File LV Type Ckp SCN    Ckp Time  Abs Fuz SCN Sparse Name', '  ---- -- ---- ---------- --------- ----------- ------ ----',
  '  7       Full 2141685    13-DEC-26              NO    /opt/oracle/oradata/FREE/users01.dbf',
  '',
  '  Backup Set Copy #1 of backup set 152', '  Device Type Elapsed Time Completion Time Compressed Tag', '  ----------- ------------ --------------- ---------- ---', '  DISK        00:00:00     13-DEC-26       NO         CP',
  '',
  '    List of Backup Pieces for backup set 152 Copy #1', '    BP Key  Pc# Status      Piece Name', '    ------- --- ----------- ----------', '    196     1   AVAILABLE   /opt/oracle/product/26ai/dbhomeFree/dbs/d5ihujti_421_1_1',
  '',
  '  Backup Set Copy #2 of backup set 152', '  Device Type Elapsed Time Completion Time Compressed Tag', '  ----------- ------------ --------------- ---------- ---', '  DISK        00:00:00     13-DEC-26       NO         CP',
  '',
  '    List of Backup Pieces for backup set 152 Copy #2', '    BP Key  Pc# Status      Piece Name', '    ------- --- ----------- ----------', '    197     1   AVAILABLE   /opt/oracle/product/26ai/dbhomeFree/dbs/d5ihujti_421_1_2',
  '',
].map(shapeLine);

const REAL_ARCHIVELOG_SET_HEAD = [
  '', 'List of Backup Sets', '===================', '', '',
  'BS Key  Size', '------- ----------', '164     6.00K', '',
  '  List of Archived Logs in backup set 164', '  Thrd Seq     Low SCN    Low Time  Next SCN   Next Time', '  ---- ------- ---------- --------- ---------- ---------',
  '  1    3       2123869    13-DEC-26 2123885    13-DEC-26', '',
  '  Backup Set Copy #1 of backup set 164',
].map(shapeLine);

describe('BACKUP COPIES', () => {
  it('writes two pieces and prints the copies line then one handle per copy', () => {
    const out = rman("BACKUP COPIES 2 DATAFILE 4 TAG CP;");
    expect(out).toMatch(/channel ORA_DISK_1: finished piece 1 at \S+ with 2 copies and tag CP\npiece handle=\S+ comment=NONE\npiece handle=\S+ comment=NONE\nchannel ORA_DISK_1: backup set complete/);
    expect(out).not.toMatch(/piece handle=\S+ tag=/);
  });

  it('lists a duplexed datafile set with the layout of the real tool', () => {
    rman("BACKUP COPIES 2 DATAFILE 4 TAG CP;");
    const lines = listing(rman("LIST BACKUP TAG 'CP';"));
    expect(lines.slice(0, REAL_DATAFILE_SET.length)).toEqual(REAL_DATAFILE_SET);
  });

  it('lists a duplexed archived log set with the BS Key / Size table', () => {
    rman("BACKUP COPIES 2 ARCHIVELOG SEQUENCE 1 THREAD 1 TAG ALD;");
    const out = rman("LIST BACKUP OF ARCHIVELOG SEQUENCE 1;");
    const lines = listing(out);
    expect(lines.slice(0, REAL_ARCHIVELOG_SET_HEAD.length)).toEqual(REAL_ARCHIVELOG_SET_HEAD);
    expect(lines.filter(line => line.startsWith('Backup Set Copy')).length).toBe(2);
  });

  it('counts the copies in the summary and lists every copy at DELETE with its Cp#', () => {
    rman("BACKUP COPIES 2 DATAFILE 4 TAG CP;");
    expect(rman("LIST BACKUP SUMMARY TAG 'CP';")).toMatch(/\n\d+ +B +F +A +DISK +\S+ +1 +2 +NO +CP/);
    const out = rman('DELETE BACKUP TAG CP;');
    expect(out).toMatch(/BP Key  BS Key  Pc# Cp# Status      Device Type Piece Name\n[^\n]+\n\d+ +\d+ +1 +1 +AVAILABLE +DISK +\S+\n\d+ +\d+ +1 +2 +AVAILABLE +DISK +\S+/);
  });

  it('gives each copy its own FORMAT and repeats the last one', () => {
    const two = rman("BACKUP COPIES 2 DATAFILE 4 FORMAT '/tmp/a_%U','/tmp/b_%U' TAG CF;");
    expect(two).toMatch(/piece handle=\/tmp\/a_\w+_\d+_1 comment=NONE\npiece handle=\/tmp\/b_\w+_\d+_2 comment=NONE/);
    const one = rman("BACKUP COPIES 2 DATAFILE 4 FORMAT '/tmp/c_%U' TAG C1F;");
    expect(one).toMatch(/piece handle=\/tmp\/c_\w+_\d+_1 comment=NONE\npiece handle=\/tmp\/c_\w+_\d+_2 comment=NONE/);
  });

  it('refuses a count outside 1-4', () => {
    for (const count of ['5', '0']) {
      const out = rman(`BACKUP COPIES ${count} DATAFILE 4 TAG C5;`);
      expect(out).toContain(`RMAN-06411: backup copies setting out of range (1-4): ${count}`);
    }
  });

  it('SET BACKUP COPIES inside a RUN block applies to the next backup and an explicit clause wins', () => {
    const set = rman("RUN { SET BACKUP COPIES 3; BACKUP DATAFILE 4 TAG SET3; }");
    expect(set).toContain('with 3 copies and tag SET3');
    const explicit = rman("RUN { SET BACKUP COPIES 3; BACKUP COPIES 2 DATAFILE 4 TAG SET2; }");
    expect(explicit).toContain('with 2 copies and tag SET2');
    expect(rman('BACKUP DATAFILE 4 TAG AFTER;')).not.toContain('copies and tag');
  });

  it('records every copy in V$BACKUP_PIECE with its COPY# number', () => {
    rman('BACKUP COPIES 2 DATAFILE 4 TAG CP;');
    const rows = lab.sql(lab.prod, "SELECT copy#, tag FROM v$backup_piece WHERE tag = 'CP' ORDER BY copy#;");
    expect(rows).toMatch(/1\s+CP\s*\n\s*2\s+CP/);
  });

  it('restores from the copy that is still available, in the layout of a single copy', () => {
    rman('BACKUP COPIES 2 DATAFILE 4 TAG CP;');
    const keys = [...rman("LIST BACKUP TAG 'CP';").matchAll(/^ {4}(\d+) +1 +AVAILABLE +(\S+)$/gm)].map(match => ({ key: match[1], path: match[2] }));
    expect(keys.length).toBe(2);
    rman(`CHANGE BACKUPPIECE ${keys[1].key} UNAVAILABLE;`);
    const preview = rman('RESTORE DATAFILE 4 FROM TAG CP PREVIEW;');
    expect(preview).toContain(`BP Key: ${keys[0].key}   Status: AVAILABLE`);
    expect(preview).not.toContain('Backup Set Copy');
    expect(preview).not.toContain(keys[1].path);
    rman(`CHANGE BACKUPPIECE ${keys[1].key} AVAILABLE;`);
    expect(rman('RESTORE DATAFILE 4 FROM TAG CP PREVIEW;')).toContain('Backup Set Copy #2 of backup set');
    rman(`CHANGE BACKUPPIECE ${keys[1].key} UNAVAILABLE;`);
    rman(`CHANGE BACKUPPIECE ${keys[1].key} AVAILABLE;`);
    rman(`CHANGE BACKUPPIECE ${keys[0].key} UNAVAILABLE;`);
    const validate = rman('RESTORE DATAFILE 4 FROM TAG CP VALIDATE;');
    expect(validate).toContain(`reading from backup piece ${keys[1].path}`);
    rman(`CHANGE BACKUPPIECE ${keys[1].key} UNAVAILABLE;`);
    const none = rman('RESTORE DATAFILE 4 FROM TAG CP VALIDATE;');
    expect(none).toContain('RMAN-06026: some targets not found - aborting restore');
    expect(none).toContain('RMAN-06023: no backup or copy of datafile 4 found to restore');
  });

  it('CHANGE BACKUPPIECE changes one piece, lists it, and refuses an unknown key', () => {
    rman('BACKUP COPIES 2 DATAFILE 4 TAG CP;');
    const keys = [...rman("LIST BACKUP TAG 'CP';").matchAll(/^ {4}(\d+) +1 +AVAILABLE +(\S+)$/gm)].map(match => match[1]);
    const out = rman(`CHANGE BACKUPPIECE ${keys[0]},${keys[1]} UNAVAILABLE;`);
    expect(out.match(/changed backup piece unavailable\nbackup piece handle=\S+ RECID=\d+ STAMP=\d+/g)?.length).toBe(2);
    expect(out).toContain('Changed 2 objects to UNAVAILABLE status');
    expect(rman("LIST BACKUP TAG 'CP';").match(/UNAVAILABLE/g)?.length).toBe(2);
    const missing = rman('CHANGE BACKUPPIECE 99999 UNAVAILABLE;');
    expect(missing).toMatch(/RMAN-03002: failure of unavailable command at [^\n]+\nRMAN-20260: backup piece not found in the repository\nRMAN-06092: error while looking up backup piece/);
  });

  it('fails over to the second copy when the file of the first one is gone', () => {
    rman('BACKUP COPIES 2 DATAFILE 4 TAG M1;');
    const paths = [...rman("LIST BACKUP TAG 'M1';").matchAll(/^ {4}\d+ +1 +AVAILABLE +(\S+)$/gm)].map(match => match[1]);
    lab.prod.executeShellCommandSync(`mv ${paths[0]} ${paths[0]}.moved`);
    const out = rman('RESTORE DATAFILE 4 FROM TAG M1 VALIDATE;');
    expect(out).toContain(`reading from backup piece ${paths[0]}\nchannel ORA_DISK_1: errors found reading piece handle=${paths[0]}\nchannel ORA_DISK_1: failover to piece handle=${paths[1]} tag=M1\nchannel ORA_DISK_1: restored backup piece 1`);
    const crosscheck = rman('CROSSCHECK BACKUP TAG M1;');
    expect(crosscheck).toMatch(/crosschecked backup piece: found to be 'EXPIRED'\nbackup piece handle=\S+ RECID=\d+ STAMP=\d+\ncrosschecked backup piece: found to be 'AVAILABLE'/);
    expect(rman("LIST BACKUP TAG 'M1';")).toMatch(/EXPIRED +\S+[\s\S]*AVAILABLE +\S+/);
  });

  it('the CONFIGURE value is the default of a backup with no clause, per kind of backup', () => {
    rman('CONFIGURE DATAFILE BACKUP COPIES FOR DEVICE TYPE DISK TO 2;');
    expect(rman('BACKUP DATAFILE 4 TAG CFG;')).toContain('with 2 copies and tag CFG');
    expect(rman('BACKUP ARCHIVELOG SEQUENCE 1 THREAD 1 TAG CFA;')).not.toContain('copies and tag');
    rman('CONFIGURE ARCHIVELOG BACKUP COPIES FOR DEVICE TYPE DISK TO 2;');
    expect(rman('BACKUP ARCHIVELOG SEQUENCE 2 THREAD 1 TAG CFB;')).toContain('with 2 copies and tag CFB');
  });
});
