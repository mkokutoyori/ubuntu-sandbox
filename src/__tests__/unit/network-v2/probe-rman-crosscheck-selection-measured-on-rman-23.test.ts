/**
 * CROSSCHECK with a selection, measured on RMAN 23.26.4 (container ora, `rman target /` fed through stdin). `CROSSCHECK BACKUP OF DATABASE|DATAFILE n|TABLESPACE t|ARCHIVELOG ALL|CONTROLFILE`, `TAG 't'` and
 * `COMPLETED BEFORE|AFTER ...` crosscheck only the pieces of the matching sets (`Crosschecked n objects`) and, when nothing matches, print `specification does not match any backup in the repository` after
 * `using channel`; `CROSSCHECK BACKUPSET n` of a set that does not exist is RMAN-03002 + RMAN-20215 + RMAN-06159 and `CROSSCHECK BACKUPPIECE 'x'` RMAN-03002 + RMAN-20260 + RMAN-06092;
 * `CROSSCHECK ARCHIVELOG FROM|UNTIL SEQUENCE ...|SEQUENCE n|LIKE 'pattern'` validates only the selected logs (`Crosschecked n objects`, a fresh channel `released channel` / `allocated channel`) and prints
 * `specification does not match any archived log in the repository` when none matches; `CROSSCHECK COPY OF DATAFILE n` prints `specification does not match any datafile copy in the repository` without the other two messages.
 * Discriminated with git stash on src/terminal: 6 of the 7 cases fall (the forms were unknown commands); the case that passes either way is the witness that the bare CROSSCHECK BACKUP still covers everything.
 
 * The lab turns CONTROLFILE AUTOBACKUP OFF: the measured outputs carry no autobackup, and 19c turns it ON by default (measured on RMAN 19.3.0.0.0).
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
  for (let index = 0; index < 3; index++) lab.sql(lab.prod, 'ALTER SYSTEM SWITCH LOGFILE;');
});

function session() {
  const created = ReactiveRmanSubShell.create(lab.prod, ['target', '/']);
  const text = (line: string): string => created.subShell.processLine(line).output.join('\n');
  text('CONFIGURE CONTROLFILE AUTOBACKUP OFF;');
  text("BACKUP TABLESPACE USERS TAG 'T1';");
  text("BACKUP DATAFILE 1 TAG 'T2';");
  return text;
}

describe('CROSSCHECK BACKUP selection', () => {
  it('WITNESS: the bare CROSSCHECK BACKUP covers every piece', () => {
    expect(session()('CROSSCHECK BACKUP;')).toMatch(/Crosschecked 3 objects/);
  });

  it('TAG narrows the crosscheck to one set', () => {
    expect(session()("CROSSCHECK BACKUP TAG 'T1';")).toMatch(/crosschecked backup piece: found to be 'AVAILABLE'\nbackup piece handle=\S+ RECID=\d+ STAMP=\d+\nCrosschecked 1 objects/);
  });

  it('OF DATAFILE n and OF DATABASE select by content, a tag nobody has matches nothing', () => {
    const text = session();
    expect(text('CROSSCHECK BACKUP OF DATAFILE 1;')).toMatch(/Crosschecked 1 objects/);
    expect(text('CROSSCHECK BACKUP OF DATABASE;')).toMatch(/Crosschecked 2 objects/);
    expect(text("CROSSCHECK BACKUP TAG 'NOPE';")).toMatch(/^using channel ORA_DISK_1\nspecification does not match any backup in the repository\n?$/);
  });

  it('BACKUPSET and BACKUPPIECE that do not exist are stacks', () => {
    const text = session();
    expect(text('CROSSCHECK BACKUPSET 999;')).toMatch(/RMAN-03002: failure of crosscheck command at \S+ \S+\nRMAN-20215: backup set not found\nRMAN-06159: error while looking up backup set$/);
    expect(text("CROSSCHECK BACKUPPIECE 'x';")).toMatch(/RMAN-03002: failure of crosscheck command at \S+ \S+\nRMAN-20260: backup piece not found in the repository\nRMAN-06092: error while looking up backup piece$/);
  });
});

describe('CROSSCHECK ARCHIVELOG and COPY selection', () => {
  it('a sequence range crosschecks only the selected logs', () => {
    const out = session()('CROSSCHECK ARCHIVELOG FROM SEQUENCE 2 UNTIL SEQUENCE 2;');
    expect(out).toMatch(/validation succeeded for archived log\narchived log file name=\S+ RECID=\d+ STAMP=\d+\nCrosschecked 1 objects/);
  });

  it('LIKE selects by file name and a pattern nobody matches prints the specification message', () => {
    const text = session();
    expect(text("CROSSCHECK ARCHIVELOG LIKE '%nothing%';")).toContain('specification does not match any archived log in the repository');
    expect(text("CROSSCHECK ARCHIVELOG LIKE '%arc%';")).toMatch(/Crosschecked \d+ objects/);
  });

  it('COPY OF DATAFILE n without a copy names only the datafile copy', () => {
    const out = session()('CROSSCHECK COPY OF DATAFILE 4;');
    expect(out).toContain('specification does not match any datafile copy in the repository');
    expect(out).not.toContain('control file copy');
    expect(out).not.toContain('archived log in the repository');
  });
});
