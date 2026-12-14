/**
 * Commands that name an object the database does not have, measured on RMAN 23.26.4 (container ora, `rman target /` fed through stdin; 51 commands, 25 already matched). REPORT NEED BACKUP DATAFILE 999 and TABLESPACE nope
 * are RMAN-03002 + RMAN-20201/06010 or RMAN-20202/06019 after the two retention policy lines; CROSSCHECK, DELETE and CHANGE COPY OF DATAFILE 999 open a fresh channel and fail the same way (the CHANGE verb is `available`);
 * REPORT OBSOLETE REDUNDANCY 0 is RMAN-06148, RECOVERY WINDOW OF 0 DAYS is `no obsolete backups found`, REPORT NEED BACKUP REDUNDANCY 0 is a valid report `with less than 0 redundant backups`; BACKUP ARCHIVELOG SEQUENCE 99999
 * and BLOCKRECOVER DATAFILE 999 print no step line before the stack; CATALOG DATAFILECOPY of a missing file is RMAN-03009 on the default channel (ORA_DISK_1 once a command of the session opened a channel) + ORA-19625 + ORA-27037 + the Linux error, CATALOG BACKUPPIECE puts ORA-19870, ORA-19505
 * and ORA-27037 BEFORE the stack and lists the piece as a failed object (RMAN-06209 ... RMAN-06214); SET NEWNAME, SET UNTIL and SET MAXCORRUPT outside a RUN block are RMAN-03031; RELEASE CHANNEL with a name outside a block is a
 * syntax error (`found "identifier": expecting one of: ";"`) and a bare RELEASE CHANNEL is RMAN-03002 + RMAN-06474.
 * Discriminated with git stash on src/terminal and src/database: 9 of the 11 cases fall; the two that pass either way are witnesses: a known datafile is still backed up, and SET UNTIL inside a RUN block is still accepted.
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
  for (const statement of ['SHUTDOWN IMMEDIATE', 'STARTUP MOUNT', 'ALTER DATABASE ARCHIVELOG;', 'ALTER DATABASE OPEN;']) lab.sql(lab.prod, statement);
  lab.sql(lab.prod, 'ALTER SYSTEM SWITCH LOGFILE;');
});

function session() {
  const created = ReactiveRmanSubShell.create(lab.prod, ['target', '/']);
  return (line: string): string => created.subShell.processLine(line).output.join('\n');
}

describe('objects that do not exist', () => {
  it('WITNESS: a known datafile is backed up', () => {
    expect(session()('BACKUP DATAFILE 4;')).toContain('Finished backup at');
  });

  it('REPORT NEED BACKUP names the missing datafile or tablespace after the policy lines', () => {
    const text = session();
    expect(text('REPORT NEED BACKUP DATAFILE 999;')).toMatch(/RMAN retention policy is set to redundancy 1\nRMAN-00571[^\n]*\nRMAN-00569[^\n]*\nRMAN-00571[^\n]*\nRMAN-03002: failure of report command at \S+ \S+\nRMAN-20201: datafile not found in the recovery catalog\nRMAN-06010: error while looking up datafile: 999$/);
    expect(text('REPORT NEED BACKUP TABLESPACE nope;')).toMatch(/RMAN-20202: Tablespace not found in the recovery catalog\nRMAN-06019: could not translate tablespace name "NOPE"$/);
  });

  it('CROSSCHECK, DELETE and CHANGE COPY OF DATAFILE 999 fail on the datafile after a fresh channel', () => {
    const text = session();
    expect(text('CROSSCHECK COPY OF DATAFILE 999;')).toMatch(/RMAN-03002: failure of crosscheck command at \S+ \S+\nRMAN-20201: datafile not found in the recovery catalog\nRMAN-06010: error while looking up datafile: 999$/);
    expect(text('DELETE NOPROMPT COPY OF DATAFILE 999;')).toMatch(/RMAN-03002: failure of delete command at \S+ \S+\nRMAN-20201/);
    expect(text('CHANGE COPY OF DATAFILE 999 AVAILABLE;')).toMatch(/RMAN-03002: failure of available command at \S+ \S+\nRMAN-20201/);
  });

  it('REPORT OBSOLETE with a zero count and REPORT NEED BACKUP REDUNDANCY 0', () => {
    const text = session();
    expect(text('REPORT OBSOLETE REDUNDANCY 0;')).toMatch(/RMAN-03002: failure of report command at \S+ \S+\nRMAN-06148: redundancy count must be greater than zero$/);
    expect(text('REPORT OBSOLETE RECOVERY WINDOW OF 0 DAYS;')).toContain('no obsolete backups found');
    expect(text('REPORT NEED BACKUP REDUNDANCY 0;')).toContain('Report of files with less than 0 redundant backups');
  });

  it('BACKUP ARCHIVELOG SEQUENCE 99999 and BLOCKRECOVER DATAFILE 999 fail without a step line', () => {
    const text = session();
    text('SHOW ALL;');
    const archivelog = text('BACKUP ARCHIVELOG SEQUENCE 99999;');
    expect(archivelog.match(/RMAN-03002/g)?.length).toBe(1);
    expect(archivelog).toMatch(/channel ORA_DISK_1[^\n]*\nRMAN-00571[^\n]*\nRMAN-00569[^\n]*\nRMAN-00571[^\n]*\nRMAN-03002: failure of backup command at \S+ \S+\nRMAN-20242:/);
    const block = text('BLOCKRECOVER DATAFILE 999 BLOCK 1;');
    expect(block).not.toContain('restoring block(s)');
    expect(block).toMatch(/RMAN-20201: datafile not found in the recovery catalog\nRMAN-06010: error while looking up datafile: 999$/);
  });

  it('RESTORE ARCHIVELOG SEQUENCE 99999 names its failure once', () => {
    const out = session()('RESTORE ARCHIVELOG SEQUENCE 99999;');
    expect(out.match(/RMAN-03002/g)?.length).toBe(1);
  });

  it('CATALOG DATAFILECOPY of a missing file', () => {
    const out = session()("CATALOG DATAFILECOPY '/nonexistent/x.dbf';");
    expect(out).toMatch(/RMAN-03009: failure of catalog command on default channel at \S+ \S+\nORA-19625: error identifying file \/nonexistent\/x\.dbf\nORA-27037: unable to obtain file status\nLinux-x86_64 Error: 2: No such file or directory\nAdditional information: 7$/);
  });

  it('CATALOG BACKUPPIECE of a missing file prints the ORA lines first and lists the failed object', () => {
    const out = session()("CATALOG BACKUPPIECE '/nonexistent/x.bkp';");
    expect(out).toMatch(/^using target database control file instead of recovery catalog\nORA-19870: error while restoring backup piece \/nonexistent\/x\.bkp\nORA-19505: failed to identify file "\/nonexistent\/x\.bkp"\nORA-27037: unable to obtain file status\nLinux-x86_64 Error: 2: No such file or directory\nAdditional information: 7\nRMAN-00571/);
    expect(out).toMatch(/RMAN-03002: failure of catalog command at \S+ \S+\nRMAN-06209: List of failed objects\nRMAN-06211: =+\nRMAN-06212:   Object Type   Filename\/Handle\nRMAN-06213: -+ -+\nRMAN-06214: Backup Piece    \/nonexistent\/x\.bkp$/);
  });

  it('SET NEWNAME, SET UNTIL and SET MAXCORRUPT outside a block are RMAN-03031', () => {
    const text = session();
    for (const statement of ["SET NEWNAME FOR DATAFILE 4 TO '/tmp/x';", 'SET UNTIL SCN 5;', 'SET MAXCORRUPT FOR DATAFILE 4 TO 1;']) {
      expect(text(statement)).toMatch(/^RMAN-00571[^\n]*\nRMAN-00569[^\n]*\nRMAN-00571[^\n]*\nRMAN-03031: this option of set command needs to be used inside a run block$/);
    }
  });

  it('RELEASE CHANNEL', () => {
    const text = session();
    expect(text('RELEASE CHANNEL nope;')).toMatch(/found "identifier": expecting one of: ";"\nRMAN-01008: the bad identifier was: nope\nRMAN-01007: at line 1 column 17 file: standard input$/);
    expect(text('RELEASE CHANNEL;')).toMatch(/RMAN-03002: failure of release command at \S+ \S+\nRMAN-06474: maintenance channels are not allocated$/);
  });

  it('inside a RUN block SET UNTIL is still accepted', () => {
    expect(session()('RUN { SET UNTIL SCN 5; }')).toContain('executing command: SET until clause');
  });
});
