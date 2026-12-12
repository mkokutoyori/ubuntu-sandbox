/**
 * LIST filters measured on RMAN 23.26.4 (container ora, FREE; 24 statements): `list backup like '<p>'` is RMAN-03002 + RMAN-06143 (LIKE may only be specified with COPY); `list backup [of <scope>] device type <d>` keeps the backup sets that have a piece on
 * that device (an unknown device matches nothing); `of datafile 1,2` and `of tablespace a, b` take comma lists (an unknown member is refused like a single one); `list copy tag <t>` / `list copy like '<p>'` print the datafile-copy and control-file-copy sections
 * only (no archived-log section), filtered on the tag or on the piece name; `list archivelog like '<p>'` without ALL prints `specification does not match any archived log in the repository`, with ALL it prints nothing (`list archivelog from sequence 1 like` too).
 * Combinations the simulator still refuses (list copy of X tag, list backup tag t device type d, list backup completed ... device type d) are recorded in TODO.md [rman-list-filter-combinations].
 * Discriminated with git stash on src/terminal: 9 of the 11 cases fall; the two witnesses (list archivelog all like, and the already measured `list backup device;` error) pass either way.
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
  it.each(["list copy tag foo;", "list copy like '%x%';"])('%s prints the two copy sections only', (statement) => {
    const out = batch(statement);
    expect(out).toContain('specification does not match any datafile copy in the repository\nspecification does not match any control file copy in the repository');
    expect(out).not.toContain('archived log');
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
