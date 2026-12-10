/**
 * LIST BACKUP clause combinations measured on RMAN 23.26.4 (container ora, pty transcripts): `OF <scope>` takes SUMMARY or TAG, SUMMARY takes TAG (`list backup of database summary tag 't'`), BY FILE
 * takes TAG, `OF ARCHIVELOG ALL TAG 't'` lists the log backups of that tag; the filters narrow the sets before the usual view is rendered, and a tag that matches nothing prints
 * `specification does not match any backup in the repository`. The simulator answered every one of these with RMAN-00558 (unknown command).
 * Discriminated with git stash on src/terminal: 7 of the first 8 cases fell before the combinations were declared (LIST BACKUP TAG alone is the witness); the clause-order syntax errors of the last case fell before their own change.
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
});

function session() {
  const created = ReactiveRmanSubShell.create(lab.prod, ['target', '/']);
  const text = (line: string): string => created.subShell.processLine(line).output.join('\n');
  text("BACKUP DATABASE TAG 'DB3';");
  text("BACKUP TABLESPACE USERS TAG 'U1';");
  text("BACKUP ARCHIVELOG ALL TAG 'AL1';");
  return { text };
}

describe('LIST BACKUP combinations', () => {
  it('OF DATABASE TAG lists the detail of that tag only', () => {
    const out = session().text("LIST BACKUP OF DATABASE TAG 'DB3';");
    expect(out).toContain('List of Backup Sets');
    expect(out).toContain('Tag: DB3');
    expect(out).not.toContain('Tag: U1');
  });

  it('OF TABLESPACE t TAG narrows by both', () => {
    const out = session().text("LIST BACKUP OF TABLESPACE USERS TAG 'U1';");
    expect(out).toContain('Tag: U1');
    expect(out).not.toContain('Tag: DB3');
  });

  it('SUMMARY TAG and OF scope SUMMARY TAG print the summary of the tag', () => {
    const s = session();
    for (const line of ["LIST BACKUP SUMMARY TAG 'U1';", "LIST BACKUP OF DATABASE SUMMARY TAG 'U1';"]) {
      const out = s.text(line);
      expect(out).toMatch(/List of Backups\n=+\nKey +TY LV S Device Type/);
      expect(out).toMatch(/\d+ +B +F +A DISK +\S+ +1 +1 +NO +U1/);
      expect(out).not.toMatch(/ DB3\b/);
    }
  });

  it('OF scope SUMMARY filters by the scope', () => {
    const out = session().text('LIST BACKUP OF DATAFILE 4 SUMMARY;');
    expect(out).toMatch(/ DB3\b/);
    expect(out).toMatch(/ U1\b/);
    expect(out).not.toMatch(/ AL1\b/);
  });

  it('BY FILE TAG lists the datafile backups of that tag', () => {
    const out = session().text("LIST BACKUP BY FILE TAG 'U1';");
    expect(out).toMatch(/List of Datafile Backups\n=+\n\nFile Key/);
    expect(out).toMatch(/ U1\n/);
    expect(out).not.toMatch(/ DB3\n/);
  });

  it('OF ARCHIVELOG ALL TAG lists the log backups of the tag', () => {
    const out = session().text("LIST BACKUP OF ARCHIVELOG ALL TAG 'AL1';");
    expect(out).toContain('List of Archived Logs in backup set');
    expect(out).toContain('Tag: AL1');
  });

  it('a tag that matches nothing prints the repository message', () => {
    expect(session().text("LIST BACKUP OF TABLESPACE USERS TAG 'NOPE';")).toContain('specification does not match any backup in the repository');
  });

  it('WITNESS: LIST BACKUP TAG alone still works', () => {
    expect(session().text("LIST BACKUP TAG 'U1';")).toContain('Tag: U1');
  });

  it('SUMMARY after a TAG or a COMPLETED filter (column 23 on the transcript with the 3-letter tag DB3, 22 here), and OF after SUMMARY, are syntax errors with the measured list and column', () => {
    const s = session();
    const after = s.text("LIST BACKUP TAG 'U1' SUMMARY;");
    expect(after).toContain('RMAN-01009: syntax error: found "summary": expecting one of: "backed, completed, device, for, guid, like, recoverable, tag, ;"');
    expect(after).toContain('RMAN-01007: at line 1 column 22 file: standard input');
    expect(s.text("LIST BACKUP OF TABLESPACE USERS TAG 'NOPE' SUMMARY;")).toContain('RMAN-01007: at line 1 column 44 file: standard input');
    const of = s.text('LIST BACKUP SUMMARY OF TABLESPACE USERS;');
    expect(of).toContain('found "of": expecting one of: "backed, completed, device, for, guid, like, recoverable, tag, ;"');
    expect(of).toContain('RMAN-01007: at line 1 column 21 file: standard input');
  });
});
