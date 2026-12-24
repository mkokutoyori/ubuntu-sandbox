/**
 * LIST filters measured on RMAN 19.3.0.0.0 (container ora19; first captured on 23.26.4, container ora, FREE; 24 statements): `list backup like '<p>'` is RMAN-03002 + RMAN-06143 (LIKE may only be specified with COPY); `list backup [of <scope>] device type <d>` keeps the backup sets that have a piece on
 * that device (an unknown device matches nothing); `of datafile 1,2` and `of tablespace a, b` take comma lists (an unknown member is refused like a single one); `list copy tag <t>` / `list copy like '<p>'` print the datafile-copy and control-file-copy sections
 * only (no archived-log section), filtered on the tag or on the piece name; `list archivelog like '<p>'` without ALL prints `specification does not match any archived log in the repository`, with ALL it prints nothing (`list archivelog from sequence 1 like` too).
 * The filters of LIST BACKUP (tag, completed, device type, recoverable) combine in any order after the scope and SUMMARY (core/listBackupGrammar.ts); `summary` after a filter is refused with the list that follows it. Combinations of LIST COPY are recorded in TODO.md [rman-list-filter-combinations].
 * Discriminated with git stash on src/terminal: 9 of the first 11 cases fall (8 of the 9 combination cases added with the grammar and the 6 `list copy` combinations added after fall alone against their parent commits); the two witnesses (list archivelog all like, and the already measured `list backup device;` error) pass either way.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { buildRmanLab, type RmanLab } from '../../support/rmanLab';
import { resetCounters, MACAddress } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { resetAllOracleInstances } from '@/terminal/commands/database';

let lab: RmanLab;
const batch = (...lines: string[]): string => lab.prod.executeShellCommandSync(`printf '${lines.join('\n').replace(/'/g, "'\\''").replace(/%/g, '%%')}\n' | rman target /`);

beforeEach(async () => {
  resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); resetAllOracleInstances();
  lab = await buildRmanLab();
});

describe('LIKE and DEVICE TYPE', () => {
  it('list backup like is refused', () => {
    const out = batch("list backup like '%x%';");
    expect(out).toMatch(/RMAN-03002: failure of list command at [^\n]+\nRMAN-06143: LIKE may only be specified with COPY/);
  });
  it('device type disk keeps the disk backups, sbt matches nothing', () => {
    const out = batch('backup database;', 'list backup device type disk;', 'list backup device type sbt;', 'list backup of database device type disk;');
    expect(out.match(/List of Backup Sets/g)?.length).toBe(2);
    expect(out.match(/specification does not match any backup in the repository/g)?.length).toBe(1);
  });
  it('a device type left incomplete expects the keyword type', () => {
    expect(batch('list backup device;')).toContain('RMAN-01009: syntax error: found ";": expecting one of: "type"');
  });
});

describe('filters combine in any order (list backup [of scope] [summary] then tag, completed, device type, recoverable)', () => {
  it.each([
    ["list backup tag 'T1' device type disk;", true],
    ["list backup device type disk tag 'T1';", true],
    ["list backup device type disk completed after 'sysdate-1';", true],
    ["list backup of database completed after 'sysdate-1' device type disk;", true],
    ["list backup of database tag 'T1' completed after 'sysdate-1' device type disk;", true],
    ["list backup tag 'T1' device type sbt;", false],
    ["list backup tag 'NOSUCH' device type disk;", false],
    ["list backup completed after 'sysdate-1' tag 'NOSUCH';", false],
  ])('%s', (statement, lists) => {
    const out = batch("backup database tag 'T1';", statement);
    const after = out.slice(out.indexOf('Finished backup'));
    expect(after.includes('List of Backup Sets')).toBe(lists);
    if (!lists) expect(after).toContain('specification does not match any backup in the repository');
  });
  it('summary must come before the filters: the word is refused with the list of what may follow', () => {
    expect(batch("list backup tag 'x' summary;")).toContain('found "summary": expecting one of: "backed, completed, device, for, guid, like, recoverable, tag, ;"');
    expect(batch('list backup device type disk summary;')).toContain('found "summary": expecting one of: "backed, completed, device, for, guid, like, recoverable, tag, comma, ;"');
  });
});

describe('comma lists', () => {
  it('of datafile 1,2 lists the sets that back up one of them', () => {
    const out = batch('backup database;', 'list backup of datafile 1,2;');
    expect(out).toContain('List of Backup Sets');
  });
  it('of datafile 1, 99 refuses the unknown member', () => {
    const out = batch('list backup of datafile 1, 99;');
    expect(out).toContain('RMAN-03002: failure of list command');
  });
  it('of tablespace system, sysaux lists the sets', () => {
    const out = batch('backup database;', 'list backup of tablespace system, sysaux;');
    expect(out).toContain('List of Backup Sets');
  });
});

describe('list copy tag and like', () => {
  it.each(["list copy tag foo;", "list copy like '%x%';"])('%s prints the datafile and control file copy notices, then the archived log one when no log is known', (statement) => {
    const out = batch(statement);
    expect(out).toContain('specification does not match any datafile copy in the repository\nspecification does not match any control file copy in the repository\nspecification does not match any archived log in the repository');
  });
});

describe('list copy: scope and filters in any order', () => {
  it.each([
    ["list copy of datafile 1 like '%x%';", ['datafile']],
    ["list copy of database like '%x%' tag foo;", ['datafile']],
    ["list copy of tablespace users tag foo;", ['datafile']],
    ["list copy of controlfile like '%x%';", ['control file']],
    ["list copy like '%x%' tag foo;", ['datafile', 'control file']],
    ["list copy tag foo completed after 'sysdate-1';", ['datafile', 'control file']],
  ])('%s', (statement, sections) => {
    const out = batch(statement);
    const answered = [...out.matchAll(/specification does not match any (datafile|control file) copy in the repository/g)].map(match => match[1]);
    expect(answered).toEqual(sections);
  });
});

describe('list archivelog like', () => {
  it('like alone is a specification that matches nothing', () => {
    expect(batch("list archivelog like '%nomatch%';")).toContain('specification does not match any archived log in the repository');
  });
  it('from sequence 1 like matches nothing', () => {
    expect(batch("list archivelog from sequence 1 like '%nomatch%';")).toContain('specification does not match any archived log in the repository');
  });
  it('WITNESS — all like prints nothing', () => {
    expect(batch("list archivelog all like '%nomatch%';")).not.toContain('specification does not match');
  });
});
