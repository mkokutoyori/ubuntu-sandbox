/**
 * CHANGE BACKUP / BACKUPSET measured on RMAN 19.3.0.0.0 (container ora19; first captured on 23.26.4, container ora, no recovery catalog, pty transcripts). UNAVAILABLE prints no channel line and `changed backup piece unavailable` per piece then
 * `Changed n objects to UNAVAILABLE status`; AVAILABLE, KEEP and NOKEEP use the channel; `KEEP UNTIL TIME` prints `keep attributes for the backup are changed`, `backup will be obsolete on date` and
 * `backup set key=K RECID=K STAMP=S` per set, NOKEEP `keep attributes for the backup are deleted`; LIST BACKUP then shows `Keep: BACKUP_LOGS        Until: <date>` after the piece and the S column
 * of the summary reads U for an unavailable set; KEEP FOREVER (here and in BACKUP) is refused with RMAN-06522; no match prints `specification does not match any backup in the repository`;
 * CHANGE ... DELETE and UNCATALOG list the pieces and ask like DELETE (`uncataloged backup piece`, `Uncataloged n objects`) and the answer prints no channel line.
 * Discriminated with git stash on src/terminal: 9 of the 10 cases fall; CHANGE BACKUPSET n UNAVAILABLE (the witness) passes either way.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { buildRmanLab, type RmanLab } from '../../support/rmanLab';
import { resetCounters, MACAddress } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { resetAllOracleInstances } from '@/terminal/commands/database';
import { ReactiveRmanSubShell } from '@/terminal/subshells/rman/ReactiveRmanSubShell';

const QUESTION = 'Do you really want to delete the above objects (enter YES or NO)? ';
let lab: RmanLab;

beforeEach(async () => {
  resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); resetAllOracleInstances();
  lab = await buildRmanLab();
  lab.sql(lab.prod, 'SELECT 1 FROM dual;');
});

function session() {
  const created = ReactiveRmanSubShell.create(lab.prod, ['target', '/']);
  const run = (line: string) => created.subShell.processLine(line);
  const text = (line: string): string => run(line).output.join('\n');
  text("BACKUP TABLESPACE USERS TAG 'T1';");
  text("BACKUP TABLESPACE USERS TAG 'T2';");
  return { run, text };
}

describe('CHANGE BACKUP', () => {
  it('UNAVAILABLE changes the pieces without a channel line and the summary shows U', () => {
    const s = session();
    const out = s.text("CHANGE BACKUP TAG 'T1' UNAVAILABLE;");
    expect(out).toMatch(/^changed backup piece unavailable\nbackup piece handle=\S+ RECID=\d+ STAMP=\d+\nChanged 1 objects to UNAVAILABLE status\n\n$/);
    expect(s.text('LIST BACKUP SUMMARY;')).toMatch(/\n\d+ +B +F +U DISK[^\n]* T1\n/);
  });

  it('AVAILABLE brings it back through the channel', () => {
    const s = session();
    s.text("CHANGE BACKUP TAG 'T1' UNAVAILABLE;");
    expect(s.text("CHANGE BACKUP TAG 'T1' AVAILABLE;")).toMatch(/^using channel ORA_DISK_1\nchanged backup piece available\n/);
  });

  it('KEEP UNTIL TIME prints the three lines per set and LIST BACKUP shows the Keep line after the piece', () => {
    const s = session();
    const out = s.text("CHANGE BACKUP TAG 'T1' KEEP UNTIL TIME 'sysdate+7';");
    expect(out).toMatch(/keep attributes for the backup are changed\nbackup will be obsolete on date \d\d-[A-Z]{3}-\d\d\nbackup set key=(\d+) RECID=\1 STAMP=\d+\n/);
    expect(s.text("LIST BACKUP OF TABLESPACE USERS;")).toMatch(/ {8}Piece Name: \S+\n {8}Keep: BACKUP_LOGS {8}Until: \d\d-[A-Z]{3}-\d\d {6}\n/);
  });

  it('NOKEEP removes the keep attributes', () => {
    const s = session();
    s.text("CHANGE BACKUP TAG 'T1' KEEP UNTIL TIME 'sysdate+7';");
    expect(s.text("CHANGE BACKUP TAG 'T1' NOKEEP;")).toMatch(/keep attributes for the backup are deleted\nbackup set key=(\d+) RECID=\1 STAMP=\d+\n/);
    expect(s.text('LIST BACKUP OF TABLESPACE USERS;')).not.toContain('Keep:');
  });

  it('KEEP FOREVER is refused with RMAN-06522, in CHANGE and in BACKUP', () => {
    const s = session();
    expect(s.text("CHANGE BACKUP TAG 'T1' KEEP FOREVER;")).toMatch(/RMAN-03002: failure of KEEP command at \S+ \S+\nRMAN-06522: KEEP FOREVER option is not supported without the recovery catalog$/);
    expect(s.text('BACKUP TABLESPACE USERS KEEP FOREVER;')).toContain('RMAN-06522');
  });

  it('a tag that matches nothing prints the repository message', () => {
    const s = session();
    expect(s.text("CHANGE BACKUP TAG 'NOPE' UNAVAILABLE;")).toBe('specification does not match any backup in the repository\n');
  });

  it('CHANGE ... DELETE lists the pieces and asks, YES deletes without a channel line', () => {
    const s = session();
    const asked = s.run("CHANGE BACKUP TAG 'T1' DELETE;");
    expect(asked.output.join('\n')).toMatch(/List of Backup Pieces\nBP Key +BS Key/);
    expect(asked.prompt).toBe(QUESTION);
    const answered = s.run('YES').output.join('\n');
    expect(answered).toMatch(/^deleted backup piece\nbackup piece handle=\S+ RECID=\d+ STAMP=\d+\nDeleted 1 objects\n$/);
  });

  it('CHANGE ... UNCATALOG asks the same question and keeps the file', () => {
    const s = session();
    const path = /Piece Name: (\S+)/.exec(s.text('LIST BACKUP OF TABLESPACE USERS;'))?.[1] ?? '';
    expect(s.run("CHANGE BACKUP TAG 'T1' UNCATALOG;").prompt).toBe(QUESTION);
    expect(s.run('YES').output.join('\n')).toMatch(/^uncataloged backup piece\nbackup piece handle=\S+ RECID=\d+ STAMP=\d+\nUncataloged 1 objects\n$/);
    expect(lab.sh(lab.prod, `ls ${path}`)).toContain(path);
    expect(s.text('LIST BACKUP SUMMARY;')).not.toContain(' T1');
  });

  it('WITNESS: CHANGE BACKUPSET n UNAVAILABLE still lists the pieces', () => {
    const s = session();
    const key = /\n(\d+) +B +F +A DISK[^\n]* T1\n/.exec(s.text('LIST BACKUP SUMMARY;'))?.[1] ?? '0';
    expect(s.text(`CHANGE BACKUPSET ${key} UNAVAILABLE;`)).toMatch(/changed backup piece unavailable\nbackup piece handle=\S+ RECID=\d+ STAMP=\d+\nChanged 1 objects to UNAVAILABLE status/);
  });

  it('DELETE BACKUP TAG prints no channel line after YES either', () => {
    const s = session();
    expect(s.run("DELETE BACKUP TAG 'T2';").prompt).toBe(QUESTION);
    expect(s.run('YES').output.join('\n')).toMatch(/^deleted backup piece\n/);
  });
});
