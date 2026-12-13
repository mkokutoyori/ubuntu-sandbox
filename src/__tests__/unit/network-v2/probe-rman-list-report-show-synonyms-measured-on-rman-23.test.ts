/**
 * Valid LIST / REPORT / SHOW forms the simulator answered `unknown command`, measured on RMAN 23.26.4 (container ora, FREE). `list|report device type disk <form>` answers like the form without the clause
 * (`list device type disk backup|backupset [of ...]`, `report device type disk obsolete|need backup`, `report schema|unrecoverable device type disk`); after `list device type disk|sbt backup[set]` only `of` is accepted
 * (RMAN-01009 found "summary" expecting "of, ;" at the word's column, and after `of <scope>` the scope list of the real parser). `list recoverable archivelog all|backup|backupset` answers like the plain form,
 * `list foreign archivelog all` prints the foreign-log notice, `list datafilecopy all` answers like `list copy of database`, `list expired datafilecopy all` prints the datafile-copy notice, `list recoverable backup[set] <word>` and `... of <scope> <word>` are refused like the device-type form, `list recoverable archivelog all <word>` expects `;`, `list device type x archivelog|copy` is RMAN-06142, `list datafilecopy <key>` of a missing copy is RMAN-20230, `show auxiliary channel [for device type disk]` and `show encryption for tablespace` print
 * the header and `no stored or default parameters`, `show compression using` / `show encryption using` print the algorithm lines of `show compression|encryption algorithm`.
 * Discriminated with git stash on src/terminal: 34 of the 38 cases fall (the datafilecopy name and like cases, the recoverable copy case and the key cases included); the four that pass either way are the lab witness (the plain forms answer), `list recoverable backup` (already a synonym of `list backup recoverable`) and `list recoverable backup summary|tag x` (the bare refusals were already right); a copy listed by its key prints the table `list copy` already prints (not measured on the real tool: the container holds no datafile copy) (already a synonym of `list backup recoverable`).
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { buildRmanLab, type RmanLab } from '../../support/rmanLab';
import { resetCounters, MACAddress } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { resetAllOracleInstances } from '@/terminal/commands/database';

let lab: RmanLab;
const batch = (line: string): string => lab.prod.executeShellCommandSync(`printf '${line.replace(/'/g, "'\\''").replace(/%/g, '%%')}\n' | rman target /`);
const body = (out: string): string => out.replace(/Production on .*$/m, 'Production').replace(/^RMAN> .*$/m, 'RMAN> cmd').replace(/failure of \w+ command at [^\n]*/g, 'failure');

beforeEach(async () => {
  resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); resetAllOracleInstances();
  lab = await buildRmanLab();
  batch('backup database;');
});

describe('device type clause before the keyword', () => {
  it('witness: the plain forms answer', () => {
    expect(batch('list backup;')).toContain('List of Backup Sets');
    expect(batch('report schema;')).toContain('Report of database schema');
  });
  it.each([
    ['list device type disk backup', 'list backup'],
    ['list device type disk backupset', 'list backup'],
    ['list device type disk backup of database', 'list backup of database'],
    ['report device type disk obsolete', 'report obsolete'],
    ['report device type disk need backup', 'report need backup'],
    ['report schema device type disk', 'report schema'],
    ['report unrecoverable device type disk', 'report unrecoverable'],
  ])('%s answers like %s', (typed, plain) => {
    expect(body(batch(`${typed};`))).toBe(body(batch(`${plain};`)));
  });
});

describe('only OF follows list device type x backup', () => {
  it.each([
    ['list device type disk backup summary', 'summary', 30, 'of, ;'],
    ['list device type disk backup by file', 'by', 30, 'of, ;'],
    ['list device type disk backupset by file', 'by', 33, 'of, ;'],
    ['list device type sbt backup summary', 'summary', 29, 'of, ;'],
    ['list recoverable backup summary', 'summary', 25, 'of, ;'],
    ['list recoverable backup tag x', 'tag', 25, 'of, ;'],
    ['list recoverable backup of controlfile summary', 'summary', 40, 'application, archivelog, controlfile, database, database root, datafile, foreign, plugin file, pluggable, raftlog, spfile, tablespace, ;'],
    ['list recoverable backup of database summary', 'summary', 37, 'application, archivelog, controlfile, database, database root, datafile, foreign, plugin file, pluggable, raftlog, root, skip, spfile, tablespace, double-quoted-string, identifier, single-quoted-string, ;'],
    ['list recoverable archivelog all summary', 'summary', 33, ';'],
    ['list device type disk backup of controlfile summary', 'summary', 45, 'application, archivelog, controlfile, database, database root, datafile, foreign, plugin file, pluggable, raftlog, spfile, tablespace, ;'],
    ['list device type disk backupset of database summary', 'summary', 45, 'application, archivelog, controlfile, database, database root, datafile, foreign, plugin file, pluggable, raftlog, root, skip, spfile, tablespace, double-quoted-string, identifier, single-quoted-string, ;'],
  ])('%s', (typed, word, column, expected) => {
    const out = batch(`${typed};`);
    expect(out).toContain(`RMAN-01009: syntax error: found "${word}": expecting one of: "${expected}"`);
    expect(out).toContain(`RMAN-01007: at line 1 column ${column} file: standard input`);
  });
});

describe('recoverable, foreign, datafilecopy', () => {
  it('list recoverable archivelog all answers like list archivelog all', () => {
    expect(body(batch('list recoverable archivelog all;'))).toBe(body(batch('list archivelog all;')));
  });
  it.each(['backup', 'backupset'])('list recoverable %s answers like list backup recoverable', (word) => {
    expect(body(batch(`list recoverable ${word};`))).toBe(body(batch('list backup recoverable;')));
  });
  it('list recoverable copy answers like list copy recoverable, and prints nothing for a database or datafile scope', () => {
    expect(body(batch('list recoverable copy;'))).toBe(body(batch('list copy recoverable;')));
    expect(batch('list recoverable copy;')).toContain('specification does not match any control file copy in the repository');
    expect(batch('list recoverable copy of database;')).not.toContain('unknown command');
  });
  it('list foreign archivelog all', () => {
    expect(batch('list foreign archivelog all;')).toContain('specification does not match any foreign archived log in the repository');
  });
  it.each(['list device type disk archivelog all', 'list device type disk copy', 'list device type sbt copy of database'])('%s refuses the device type', (typed) => {
    expect(batch(`${typed};`)).toContain('RMAN-06142: DEVICE TYPE cannot be specified with this command');
  });
  it('list expired datafilecopy all', () => {
    expect(batch('list expired datafilecopy all;')).toContain('specification does not match any datafile copy in the repository');
  });
  it('list datafilecopy <key> of a missing copy is RMAN-20230', () => {
    const out = batch('list datafilecopy 1;');
    expect(out).toContain('RMAN-03002: failure of list command');
    expect(out).toContain('RMAN-20230: datafile copy not found in the repository');
  });
  it('list datafilecopy <key> lists the copy that holds the key', () => {
    batch('backup as copy datafile 1;');
    const key = /^\s*(\d+)\s+1\s+A\b/m.exec(batch('list copy of datafile 1;'))?.[1] ?? '';
    expect(key).not.toBe('');
    expect(batch(`list datafilecopy ${key};`)).toContain('List of Datafile Copies');
  });
  it('list datafilecopy of a name that is not catalogued is RMAN-20230 + RMAN-06015 with the resolved path', () => {
    const absolute = batch("list datafilecopy '/tmp/y.dbf';");
    expect(absolute).toContain('RMAN-20230: datafile copy not found in the repository');
    expect(absolute).toContain('RMAN-06015: error while looking up datafile copy name: /tmp/y.dbf');
    expect(batch("list datafilecopy 'x';")).toMatch(/RMAN-06015: error while looking up datafile copy name: \/.+\/dbs\/x\n/);
  });
  it('list datafilecopy like matching nothing prints the datafile-copy notice', () => {
    expect(batch("list datafilecopy like '%x%';")).toContain('specification does not match any datafile copy in the repository');
  });
  it('list datafilecopy all answers like list copy of database', () => {
    expect(body(batch('list datafilecopy all;'))).toBe(body(batch('list copy of database;')));
    expect(batch('list datafilecopy all;')).toContain('specification does not match any datafile copy in the repository');
  });
});

describe('show', () => {
  const noParameters = 'RMAN configuration has no stored or default parameters';
  it.each(['show auxiliary channel', 'show auxiliary channel for device type disk', 'show encryption for tablespace'])('%s', (typed) => {
    expect(batch(`${typed};`)).toContain(noParameters);
  });
  it('show compression using answers like show compression algorithm', () => {
    expect(body(batch('show compression using;'))).toBe(body(batch('show compression algorithm;')));
    expect(batch('show compression using;')).toContain("CONFIGURE COMPRESSION ALGORITHM 'BASIC'");
  });
  it('show encryption using answers like show encryption algorithm', () => {
    expect(body(batch('show encryption using;'))).toBe(body(batch('show encryption algorithm;')));
    expect(batch('show encryption using;')).toContain('CONFIGURE ENCRYPTION ALGORITHM');
  });
});
