/**
 * Measured on RMAN 23.26.4 (Docker container `ora`, pseudo-terminal, ARCHIVELOG): DELETE EXPIRED ARCHIVELOG without NOPROMPT lists the expired logs (`List of Archived Log Copies for database
 * with db_unique_name FREE`, status X, no blank line before the title, one blank line after each row and one more before the prompt) and asks `Do you really want to delete the above objects
 * (enter YES or NO)? `; YES prints `deleted archived log`, `archived log file name=... RECID=n STAMP=n` and `Deleted 1 EXPIRED objects`, NO deletes nothing. The same listing shape (no leading
 * blank line, one blank after the last row) holds for DELETE ARCHIVELOG with or without NOPROMPT; with NOPROMPT the expired form prints no listing.
 * DELETE [NOPROMPT] COPY [TAG 't' | OF DATAFILE n | OF TABLESPACE t] opens a fresh channel (`released channel`, `allocated channel`), prints `specification does not match any datafile copy in
 * the repository` when no datafile copy matches, `... control file copy ...` for the bare and the TAG forms and `... archived log ...` for the bare form when no log matches, then
 * `List of Datafile Copies` (the table of LIST COPY, then one blank line) and, for the bare form, the archived logs; without NOPROMPT a second blank line and the question follow; the
 * deletions print `deleted datafile copy`, `datafile copy file name=... RECID=n STAMP=n` per copy (then the logs), `Deleted n objects`; nothing matching prints the messages and no question.
 * DELETE without NOPROMPT inside RUN { ... } prints its listing when the block runs, then reads the answer from the NEXT input line, after the closing brace (`run {`, `delete copy tag 'cp6';`,
 * `backup as copy ...;`, `}` then `NO`: the question is asked, NO skips the deletion and the backup still runs; YES deletes, prints `Deleted 1 objects` and the backup runs; any other text is
 * `is an invalid response - please re-enter.`). Measured for RUN only: a stored script goes through the same code here, which is unmeasured.
 * DELETE [NOPROMPT] EXPIRED COPY lists the copies whose file is gone and was crosschecked (status X) and ends in `Deleted n EXPIRED objects`; `COPY OF ARCHIVELOG <range>` answers like DELETE
 * ARCHIVELOG; `OF DATAFILE n TAG 't'` and `OF TABLESPACE t TAG 't'` are accepted (a tag that matches nothing prints only the datafile message); LIST COPY and DELETE COPY list the copies by file number
 * and, for one file, newest first. `COPY TAG 't' OF DATAFILE n` is a syntax error on the real tool (RMAN-01009 at column 22).
 * Discriminated with git stash on src/terminal, in two steps: 12 of the first 13 cases fell before the first change (DELETE COPY was an unknown command, DELETE EXPIRED ARCHIVELOG deleted without asking,
 * the ARCHIVELOG listings had an extra leading and trailing blank line, a DELETE in a block was answered as NOPROMPT; the one that passed either way is the witness that NOPROMPT on the expired form
 * deletes at once with no listing) and the 5 cases of the last block before the second (EXPIRED COPY, COPY OF ARCHIVELOG, OF DATAFILE ... TAG, the order of the copies, the X status of a crosschecked copy).
 *
 * Control file copies (measured on 23.26.4, container ora in ARCHIVELOG mode): BACKUP AS COPY CURRENT CONTROLFILE prints `copying current control file`, LIST COPY [OF CONTROLFILE] and DELETE [EXPIRED] COPY [OF CONTROLFILE]
 * print `List of Control File Copies` after the datafile copies, DELETE prints `deleted control file copy`, CROSSCHECK COPY announces every missing kind (datafile, control file, archived log) before validating, and LIST BACKUP
 * does not list any copy. In ARCHIVELOG mode DELETE COPY TAG 't' also announces the missing archived log (the earlier witness without it was taken in another state and is corrected here).
 * Discriminated with git stash on src/terminal: 8 of the 24 cases fall (the two corrected TAG cases, and the six control file cases); the 16 others pass either way (witnesses and non-regression).
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { buildRmanLab, type RmanLab } from '../../support/rmanLab';
import { resetCounters, MACAddress } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { resetAllOracleInstances } from '@/terminal/commands/database';
import { ReactiveRmanSubShell } from '@/terminal/subshells/rman/ReactiveRmanSubShell';

const QUESTION = 'Do you really want to delete the above objects (enter YES or NO)? ';
let lab: RmanLab;
let movedPath: string;

beforeEach(async () => {
  resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); resetAllOracleInstances();
  lab = await buildRmanLab();
  lab.sql(lab.prod, 'SELECT 1 FROM dual;');
  for (const statement of ['SHUTDOWN IMMEDIATE', 'STARTUP MOUNT', 'ALTER DATABASE ARCHIVELOG;', 'ALTER DATABASE OPEN;']) lab.sql(lab.prod, statement);
  for (let index = 0; index < 3; index++) lab.sql(lab.prod, 'ALTER SYSTEM SWITCH LOGFILE;');
  movedPath = /Name: (\S+)/.exec(lab.rman(lab.prod, 'CONNECT TARGET /;\nLIST ARCHIVELOG SEQUENCE 2;'))?.[1] ?? '';
});

function shell() {
  const created = ReactiveRmanSubShell.create(lab.prod, ['target', '/']);
  const run = (line: string) => created.subShell.processLine(line);
  return { run, text: (line: string) => run(line).output.join('\n') };
}

const expireSequenceTwo = (s: ReturnType<typeof shell>): void => {
  lab.sh(lab.prod, `mv ${movedPath} /tmp/moved.arc`);
  s.run('CROSSCHECK ARCHIVELOG ALL;');
};

describe('DELETE EXPIRED ARCHIVELOG and DELETE ARCHIVELOG', () => {
  it('DELETE EXPIRED ARCHIVELOG lists the expired logs and waits for the answer', () => {
    const s = shell();
    expireSequenceTwo(s);
    const first = s.run('DELETE EXPIRED ARCHIVELOG ALL;');
    expect(first.output.join('\n')).toMatch(/^(?:released channel: ORA_DISK_1\n)?allocated channel: ORA_DISK_1\nchannel ORA_DISK_1: SID=\d+ device type=DISK\nList of Archived Log Copies for database with db_unique_name \w+\n={69}\n\nKey {5}Thrd Seq {5}S Low Time \n[- ]+\n\d+ {7}1 {4}2 {7}X \S+\n {8}Name: \S+\n\n$/);
    expect(first.prompt).toBe(QUESTION);
    expect(first.output.join('\n')).not.toContain('deleted archived log');
    const no = s.run('NO');
    expect(no.output).toEqual([]);
    expect(s.text('LIST ARCHIVELOG SEQUENCE 2;')).toMatch(/ 2 {7}X /);
  });

  it('answering YES deletes the expired log and counts EXPIRED objects', () => {
    const s = shell();
    expireSequenceTwo(s);
    s.run('DELETE EXPIRED ARCHIVELOG ALL;');
    const answered = s.run('YES');
    expect(answered.output.join('\n')).toMatch(/^deleted archived log\narchived log file name=\S+ RECID=\d+ STAMP=\d+\nDeleted 1 EXPIRED objects\n\n$/);
    expect(s.text('LIST ARCHIVELOG ALL;')).not.toMatch(/ 2 {7}X /);
  });

  it('WITNESS: with NOPROMPT the expired form deletes at once and prints no listing', () => {
    const s = shell();
    expireSequenceTwo(s);
    const out = s.run('DELETE NOPROMPT EXPIRED ARCHIVELOG ALL;');
    expect(out.output.join('\n')).not.toContain('List of Archived Log Copies');
    expect(out.output).toContain('deleted archived log');
    expect(out.prompt).toBe('RMAN> ');
  });

  it('DELETE ARCHIVELOG lists without a leading blank line, one blank after each row and one more before the question', () => {
    const s = shell();
    const out = s.run('DELETE ARCHIVELOG SEQUENCE 1;');
    expect(out.output.join('\n')).toMatch(/channel ORA_DISK_1: SID=\d+ device type=DISK\nList of Archived Log Copies for database with db_unique_name \w+\n={69}\n\nKey {5}Thrd Seq {5}S Low Time \n[- ]+\n\d+ {7}1 {4}1 {7}A \S+\n {8}Name: \S+\n\n$/);
    expect(out.prompt).toBe(QUESTION);
  });

  it('DELETE NOPROMPT ARCHIVELOG puts one blank line between the listing and the deletions', () => {
    const s = shell();
    const out = s.text('DELETE NOPROMPT ARCHIVELOG SEQUENCE 1;');
    expect(out).toMatch(/ {8}Name: \S+\n\ndeleted archived log\narchived log file name=\S+ RECID=\d+ STAMP=\d+\nDeleted 1 objects\n/);
  });
});

describe('DELETE COPY', () => {
  const copy = (s: ReturnType<typeof shell>, tag: string): void => { s.run(`BACKUP AS COPY TABLESPACE USERS TAG '${tag}';`); };
  const tableOf = /List of Datafile Copies\n={23}\n\nKey {5}File S Completion Time Ckp SCN {4}Ckp Time {8}Sparse\n[- ]+\n\d+ +\d+ +A \S+ +\d+ +\S+ +NO +\n {8}Name: \S+\n {8}Tag: CP1\n\n/;

  it('TAG: the missing control file copy is announced, the datafile copy is listed and the question follows', () => {
    const s = shell();
    copy(s, 'CP1');
    const first = s.run("DELETE COPY TAG 'cp1';");
    expect(first.output.join('\n')).toMatch(new RegExp(`device type=DISK\\nspecification does not match any control file copy in the repository\\nspecification does not match any archived log in the repository\\n${tableOf.source}$`));
    expect(first.prompt).toBe(QUESTION);
    const answered = s.run('YES');
    expect(answered.output.join('\n')).toMatch(/^deleted datafile copy\ndatafile copy file name=\S+ RECID=\d+ STAMP=\d+\nDeleted 1 objects\n\n$/);
    expect(s.text('LIST COPY OF DATAFILE 4;')).toContain('specification does not match any datafile copy in the repository');
  });

  it('NO keeps the copy', () => {
    const s = shell();
    copy(s, 'CP1');
    s.run("DELETE COPY TAG 'cp1';");
    expect(s.run('NO').output).toEqual([]);
    expect(s.text('LIST COPY OF DATAFILE 4;')).toContain('Tag: CP1');
  });

  it('NOPROMPT OF TABLESPACE lists, then deletes, with no control file message', () => {
    const s = shell();
    copy(s, 'CP1');
    const out = s.run('DELETE NOPROMPT COPY OF TABLESPACE USERS;');
    expect(out.output.join('\n')).toMatch(new RegExp(`device type=DISK\\n${tableOf.source}deleted datafile copy\\ndatafile copy file name=\\S+ RECID=\\d+ STAMP=\\d+\\nDeleted 1 objects\\n`));
    expect(out.output.join('\n')).not.toContain('control file copy');
    expect(out.prompt).toBe('RMAN> ');
  });

  it('the bare form also lists and deletes the archived logs, and names the control file copy', () => {
    const s = shell();
    copy(s, 'CP1');
    const first = s.run('DELETE COPY;');
    expect(first.output.join('\n')).toMatch(new RegExp(`specification does not match any control file copy in the repository\\n${tableOf.source}List of Archived Log Copies for database with db_unique_name \\w+\\n={69}\\n\\nKey {5}Thrd Seq`));
    const answered = s.run('YES').output.join('\n');
    expect(answered).toMatch(/^deleted datafile copy\ndatafile copy file name=\S+ RECID=\d+ STAMP=\d+\ndeleted archived log\narchived log file name=\S+ RECID=\d+ STAMP=\d+\n(?:deleted archived log\narchived log file name=\S+ RECID=\d+ STAMP=\d+\n)*Deleted \d+ objects\n\n$/);
  });

  it('WITNESS: nothing matching prints the messages of its form and does not ask', () => {
    const s = shell();
    const tag = s.run("DELETE COPY TAG 'NOPE';");
    expect(tag.output.join('\n')).toMatch(/device type=DISK\nspecification does not match any datafile copy in the repository\nspecification does not match any control file copy in the repository\nspecification does not match any archived log in the repository\n$/);
    expect(tag.prompt).toBe('RMAN> ');
    const scoped = s.run('DELETE COPY OF TABLESPACE USERS;');
    expect(scoped.output.join('\n')).toMatch(/device type=DISK\nspecification does not match any datafile copy in the repository\n$/);
    expect(scoped.output.join('\n')).not.toContain('control file copy');
  });
});

describe('DELETE inside a RUN block', () => {
  const block = (s: ReturnType<typeof shell>, tag: string) => {
    s.run("BACKUP AS COPY TABLESPACE USERS TAG 'CP1';");
    s.run('RUN {');
    s.run(`DELETE COPY TAG 'cp1';`);
    s.run(`BACKUP AS COPY TABLESPACE USERS TAG '${tag}';`);
    return s.run('}');
  };

  it('lists at the closing brace, waits for the next input line and carries on with the block after YES', () => {
    const s = shell();
    const closed = block(s, 'AFTER');
    expect(closed.output.join('\n')).toContain('List of Datafile Copies');
    expect(closed.output.join('\n')).not.toContain('deleted datafile copy');
    expect(closed.output.join('\n')).not.toContain('Starting backup');
    expect(closed.prompt).toBe(QUESTION);
    const answered = s.run('YES').output.join('\n');
    expect(answered).toMatch(/deleted datafile copy\ndatafile copy file name=\S+ RECID=\d+ STAMP=\d+\nDeleted 1 objects\n/);
    expect(answered).toContain('Starting backup at');
    expect(s.text('LIST COPY OF DATAFILE 4;')).not.toContain('Tag: CP1');
    expect(s.text('LIST COPY OF DATAFILE 4;')).toContain('Tag: AFTER');
  });

  it('WITNESS: NO skips the deletion and the rest of the block still runs', () => {
    const s = shell();
    block(s, 'AFTER');
    const answered = s.run('NO');
    expect(answered.output.join('\n')).not.toContain('deleted datafile copy');
    expect(answered.output.join('\n')).toContain('Starting backup at');
    expect(answered.prompt).toBe('RMAN> ');
    expect(s.text('LIST COPY OF DATAFILE 4;')).toContain('Tag: CP1');
  });

  it('refuses another text with the invalid response message and asks again', () => {
    const s = shell();
    block(s, 'AFTER');
    const refused = s.run('maybe');
    expect(refused.output).toEqual(['"maybe" is an invalid response - please re-enter.']);
    expect(refused.prompt).toBe(QUESTION);
  });
});

describe('DELETE EXPIRED COPY, COPY OF ARCHIVELOG, OF DATAFILE ... TAG and the order of the copies', () => {
  const copy = (s: ReturnType<typeof shell>, tag: string): void => { s.run(`BACKUP AS COPY TABLESPACE USERS TAG '${tag}';`); };
  const nameOf = (text: string, tag: string): string => new RegExp(`Name: (\\S+)\\n {8}Tag: ${tag}\\b`).exec(text)?.[1] ?? '';

  it('EXPIRED COPY lists the crosschecked copies whose file is gone and counts EXPIRED objects', () => {
    const s = shell();
    copy(s, 'CP1');
    lab.sh(lab.prod, `rm -f ${nameOf(s.text('LIST COPY;'), 'CP1')}`);
    s.run('CROSSCHECK COPY;');
    const first = s.run('DELETE EXPIRED COPY;');
    expect(first.output.join('\n')).toMatch(/specification does not match any control file copy in the repository\nspecification does not match any archived log in the repository\nList of Datafile Copies\n={23}\n\nKey {5}File S Completion Time Ckp SCN {4}Ckp Time {8}Sparse\n[- ]+\n\d+ +\d+ +X \S+ +\d+ +\S+ +NO +\n {8}Name: \S+\n {8}Tag: CP1\n\n/);
    expect(first.prompt).toBe(QUESTION);
    expect(s.run('YES').output.join('\n')).toMatch(/deleted datafile copy\ndatafile copy file name=\S+ RECID=\d+ STAMP=\d+\n.*Deleted 1 EXPIRED objects\n/s);
  });

  it('WITNESS: with nothing expired, EXPIRED COPY prints the messages and does not ask', () => {
    const s = shell();
    copy(s, 'CP1');
    const out = s.run('DELETE EXPIRED COPY;');
    expect(out.output.join('\n')).toContain('specification does not match any datafile copy in the repository');
    expect(out.prompt).toBe('RMAN> ');
  });

  it('COPY OF ARCHIVELOG ALL lists the logs and asks like DELETE ARCHIVELOG ALL', () => {
    const s = shell();
    const out = s.run('DELETE COPY OF ARCHIVELOG ALL;');
    expect(out.output.join('\n')).toMatch(/List of Archived Log Copies for database with db_unique_name \w+\n={69}\n\nKey {5}Thrd Seq/);
    expect(out.prompt).toBe(QUESTION);
  });

  it('OF DATAFILE n TAG names one copy; a tag that matches nothing prints the datafile message only', () => {
    const s = shell();
    copy(s, 'CP1');
    copy(s, 'CP2');
    const fileNo = /\n(\d+) +(\d+) +A /.exec(s.text('LIST COPY OF TABLESPACE USERS;'))?.[2] ?? '0';
    const one = s.run(`DELETE COPY OF DATAFILE ${fileNo} TAG 'cp2';`);
    expect(one.output.join('\n')).toContain('Tag: CP2');
    expect(one.output.join('\n')).not.toContain('Tag: CP1');
    expect(one.prompt).toBe(QUESTION);
    s.run('NO');
    const none = s.run(`DELETE COPY OF DATAFILE ${fileNo} TAG 'zz';`);
    expect(none.output.join('\n')).toMatch(/device type=DISK\nspecification does not match any datafile copy in the repository\n$/);
    expect(none.prompt).toBe('RMAN> ');
  });

  it('lists the copies of one file newest first', () => {
    const s = shell();
    copy(s, 'CP1');
    copy(s, 'CP2');
    const listing = s.text('LIST COPY OF TABLESPACE USERS;');
    expect(listing.indexOf('Tag: CP2')).toBeGreaterThan(-1);
    expect(listing.indexOf('Tag: CP2')).toBeLessThan(listing.indexOf('Tag: CP1'));
  });
});

describe('control file copies: BACKUP AS COPY CURRENT CONTROLFILE, LIST, DELETE, CROSSCHECK', () => {
  const controlCopy = (s: ReturnType<typeof shell>, tag: string): void => { s.run(`BACKUP AS COPY CURRENT CONTROLFILE TAG '${tag}';`); };
  const table = /List of Control File Copies\n={27}\n\nKey {5}S Completion Time Ckp SCN {4}Ckp Time {7}\n-{7} - -{15} -{10} -{15}\n\d+ {6,}A \S+ +\d+ +\S+ +\n {8}Name: \S+\n {8}Tag: C1\n/;

  it('BACKUP AS COPY CURRENT CONTROLFILE copies the file, LIST COPY OF CONTROLFILE shows it', () => {
    const s = shell();
    const made = s.text("BACKUP AS COPY CURRENT CONTROLFILE TAG 'C1';");
    expect(made).toMatch(/channel ORA_DISK_1: starting datafile copy\ncopying current control file\noutput file name=\S+ tag=C1 RECID=\d+ STAMP=\d+\nchannel ORA_DISK_1: datafile copy complete, elapsed time: \d\d:\d\d:\d\d\n/);
    expect(s.text('LIST COPY OF CONTROLFILE;')).toMatch(table);
    expect(s.text('LIST BACKUP SUMMARY;')).not.toContain('C1');
  });

  it('LIST COPY prints the datafile copies, then the control file copies', () => {
    const s = shell();
    s.run("BACKUP AS COPY TABLESPACE USERS TAG 'D1';");
    controlCopy(s, 'C1');
    const listing = s.text('LIST COPY;');
    expect(listing.indexOf('List of Datafile Copies')).toBeGreaterThan(-1);
    expect(listing.indexOf('List of Datafile Copies')).toBeLessThan(listing.indexOf('List of Control File Copies'));
    expect(listing).not.toContain('specification does not match any control file copy');
  });

  it('DELETE COPY OF CONTROLFILE lists, asks, and YES deletes with the control file wording', () => {
    const s = shell();
    controlCopy(s, 'C1');
    const first = s.run('DELETE COPY OF CONTROLFILE;');
    expect(first.output.join('\n')).toMatch(table);
    expect(first.prompt).toBe(QUESTION);
    expect(s.run('YES').output.join('\n')).toMatch(/^deleted control file copy\ncontrol file copy file name=\S+ RECID=\d+ STAMP=\d+\nDeleted 1 objects\n\n$/);
    expect(s.text('LIST COPY OF CONTROLFILE;')).toContain('specification does not match any control file copy in the repository');
  });

  it('DELETE COPY TAG on a control file copy announces the missing datafile copy and archived log', () => {
    const s = shell();
    controlCopy(s, 'C1');
    const out = s.run("DELETE COPY TAG 'C1';").output.join('\n');
    expect(out).toMatch(/device type=DISK\nspecification does not match any datafile copy in the repository\nspecification does not match any archived log in the repository\nList of Control File Copies\n/);
    expect(s.run('NO').prompt).toBe('RMAN> ');
  });

  it('CROSSCHECK COPY then DELETE EXPIRED COPY OF CONTROLFILE counts EXPIRED objects', () => {
    const s = shell();
    controlCopy(s, 'C1');
    const path = /Name: (\S+)/.exec(s.text('LIST COPY OF CONTROLFILE;'))?.[1] ?? '';
    expect(s.text('CROSSCHECK COPY;')).toMatch(/validation succeeded for control file copy\ncontrol file copy file name=\S+ RECID=\d+ STAMP=\d+\n(validation succeeded for archived log\narchived log file name=\S+ RECID=\d+ STAMP=\d+\n)*Crosschecked \d+ objects/);
    lab.sh(lab.prod, `rm -f ${path}`);
    expect(s.text('CROSSCHECK COPY;')).toContain('validation failed for control file copy');
    expect(s.text('LIST COPY OF CONTROLFILE;')).toMatch(/\n\d+ +X /);
    const asked = s.run('DELETE EXPIRED COPY OF CONTROLFILE;');
    expect(asked.prompt).toBe(QUESTION);
    expect(s.run('YES').output.join('\n')).toContain('Deleted 1 EXPIRED objects');
  });

  it('WITNESS: with no copy CROSSCHECK COPY announces the missing datafile and control file copies, then validates the archived logs', () => {
    const s = shell();
    const out = s.text('CROSSCHECK COPY;');
    expect(out).toMatch(/specification does not match any datafile copy in the repository\nspecification does not match any control file copy in the repository\nvalidation succeeded for archived log\n/);
  });
});
