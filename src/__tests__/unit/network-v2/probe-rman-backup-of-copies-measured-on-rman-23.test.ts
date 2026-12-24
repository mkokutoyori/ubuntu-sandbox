/**
 * BACKUP of image copies and of the recovery area measured on RMAN 23.26.4 (container ora, 29 forms; the probe made one datafile copy and one control file copy and removed them): without a copy
 * `backup copy of database|datafile n|tablespace t` lists `no copy of datafile N found` and stops with RMAN-06587, `backup datafilecopy all` is RMAN-20230, `backup datafilecopy 'x'` adds RMAN-06015 with the
 * name resolved under $ORACLE_HOME/dbs, `backup controlfilecopy all` is RMAN-20220; with copies, the same forms write one FULL set that announces `including datafile copy of datafile 0000N in backup set` and
 * `input file name=<copy>` (the control file form `input control file copy name=`); `backup datafilecopy tag x` is a syntax error at column 21; `backup recovery area|db_recovery_file_dest` with an empty
 * recovery area is `backup cancelled because there are no files to backup` after three notices. The simulator answered `unknown command` to the copy forms and, for the recovery area, backed up
 * the datafiles ("scanning recovery area"), which no real run does: that invented output is gone, and the forms with recovery files present answer `unknown command` until their output is measured.
 * Not built: `backup recovery files` (RMAN-06603 without TO DESTINATION on disk), `backup recovery area to destination`, `backup copy of ... plus archivelog`.
 * Discriminated with git stash on src/terminal: 6 of the 7 cases fall; the witness (the copies exist) passes either way.
 * The lab turns CONTROLFILE AUTOBACKUP OFF: the measured outputs carry no autobackup, and 19c turns it ON by default (measured on RMAN 19.3.0.0.0).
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
  const shell = ReactiveRmanSubShell.create(lab.prod, ['target', '/']).subShell;
  run = line => shell.processLine(line).output.join('\n');
  run('CONFIGURE CONTROLFILE AUTOBACKUP OFF;');
});

describe('BACKUP of copies without any copy', () => {
  it('COPY OF DATABASE|DATAFILE names the missing copies and stops with RMAN-06587', () => {
    const database = run('BACKUP COPY OF DATABASE;');
    expect(database).toContain('no copy of datafile 1 found\nno copy of datafile 2 found');
    expect(database).toContain('RMAN-03002: failure of backup command');
    expect(database).toContain('RMAN-06587: one or more datafile copies were not found');
    expect(run('BACKUP COPY OF DATAFILE 1;')).toContain('no copy of datafile 1 found');
  });

  it('DATAFILECOPY ALL is RMAN-20230, a name adds RMAN-06015, CONTROLFILECOPY ALL is RMAN-20220', () => {
    expect(run('BACKUP DATAFILECOPY ALL;')).toContain('RMAN-20230: datafile copy not found in the repository');
    expect(run("BACKUP DATAFILECOPY 'x';")).toMatch(/RMAN-20230: datafile copy not found in the repository\nRMAN-06015: error while looking up datafile copy name: \S+\/dbs\/x/);
    expect(run('BACKUP CONTROLFILECOPY ALL;')).toContain('RMAN-20220: control file copy not found in the repository');
  });

  it('DATAFILECOPY TAG is a syntax error at column 21', () => {
    const out = run('BACKUP DATAFILECOPY TAG X;');
    expect(out).toContain('found "tag": expecting one of: "all, from, like, double-quoted-string, single-quoted-string"');
    expect(out).toContain('at line 1 column 21 file: standard input');
  });

  it('RECOVERY AREA and DB_RECOVERY_FILE_DEST with an empty area are cancelled after three notices', () => {
    for (const line of ['BACKUP RECOVERY AREA;', 'BACKUP DB_RECOVERY_FILE_DEST;']) {
      const out = run(line);
      expect(out).toContain('specification does not match any archived log in the repository\nspecification does not match any datafile copy in the repository\nspecification does not match any backup set in the repository\nbackup cancelled because there are no files to backup');
      expect(out).not.toContain('scanning recovery area');
    }
  });
});

describe('BACKUP of existing copies', () => {
  beforeEach(() => {
    run('BACKUP AS COPY DATAFILE 4 TAG DCX1;');
    run('BACKUP AS COPY CURRENT CONTROLFILE TAG CFX1;');
  });

  it('DATAFILECOPY ALL, COPY OF DATAFILE and COPY OF TABLESPACE write one set each from the copy', () => {
    for (const line of ['BACKUP DATAFILECOPY ALL TAG B1;', 'BACKUP COPY OF DATAFILE 4 TAG B2;', 'BACKUP COPY OF TABLESPACE USERS TAG B3;']) {
      const out = run(line);
      expect(out).toMatch(/channel ORA_DISK_1: starting full datafile backup set\nchannel ORA_DISK_1: including datafile copy of datafile 00004 in backup set\ninput file name=\S+\nchannel ORA_DISK_1: starting piece 1/);
      expect(out).toContain('Finished backup at');
    }
    expect(run('LIST BACKUP SUMMARY;').split('\n').filter(row => /^\d+\s+B\s/.test(row)).length).toBe(3);
  });

  it('CONTROLFILECOPY ALL writes a set from the control file copy', () => {
    expect(run('BACKUP CONTROLFILECOPY ALL TAG B4;')).toMatch(/specifying datafile\(s\) in backup set\ninput control file copy name=\S+\nchannel ORA_DISK_1: starting piece 1/);
  });

  it('WITNESS: the copies exist', () => {
    expect(run('LIST COPY;')).toContain('Tag: DCX1');
  });
});
