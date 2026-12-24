/**
 * LIST option conflicts and tails, measured on RMAN 19.3.0.0.0 (container ora19; first captured on 23.26.4, container ora, FREE; read-only statements): `list expired expired backup` is RMAN-03002 + `RMAN-06543: duplicate or conflicting LIST options: expired and expired`;
 * `list preplugin backup` finds no backup in the repository; `raftlog` is no word of 19.3, a bad identifier at column 6; `list datafilecopy all tag|like ...` expects `for, noduplicates, ;` at column 23; `list datafilecopy tag 'x'` of a tag that matches nothing is RMAN-20232; `list controlfilecopy all`
 * expects `tag, double-quoted-string, integer, single-quoted-string` at column 22. The simulator answered `unknown command` to all of them.
 * Discriminated with git stash on src/terminal: 8 of the 9 cases fall; the one that passes either way is `list datafilecopy all for db_unique_name x` (RMAN-05037, already right: witness that the tail check lets `for` through).
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { buildRmanLab, type RmanLab } from '../../support/rmanLab';
import { resetCounters, MACAddress } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { resetAllOracleInstances } from '@/terminal/commands/database';

let lab: RmanLab;
const batch = (line: string): string => lab.prod.executeShellCommandSync(`printf '${line.replace(/'/g, "'\\''").replace(/%/g, '%%')}\n' | rman target /`);

beforeEach(async () => {
  resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); resetAllOracleInstances();
  lab = await buildRmanLab();
});

describe('conflicting options', () => {
  it('list expired expired backup', () => {
    const out = batch('list expired expired backup;');
    expect(out).toContain('RMAN-03002: failure of list command at');
    expect(out).toContain('RMAN-06543: duplicate or conflicting LIST options: expired and expired');
  });
  it('list preplugin backup', () => {
    expect(batch('list preplugin backup;')).toContain('specification does not match any backup in the repository');
  });
});

describe('tails', () => {
  it.each([
    ['list datafilecopy all tag', 'tag', 23, 'for, noduplicates, ;'],
    ['list datafilecopy all like', 'like', 23, 'for, noduplicates, ;'],
    ['list controlfilecopy all', 'all', 22, 'tag, double-quoted-string, integer, single-quoted-string'],
  ])('%s', (typed, word, column, list) => {
    const out = batch(`${typed} 'x';`);
    expect(out).toContain(`RMAN-01009: syntax error: found "${word}": expecting one of: "${list}"`);
    expect(out).toContain(`RMAN-01007: at line 1 column ${column} file: standard input`);
  });
  it('witness: list datafilecopy all for db_unique_name x reaches the nocatalog refusal', () => {
    expect(batch('list datafilecopy all for db_unique_name x;')).toContain('RMAN-05037');
  });
});

describe('forms that print or fail without a listing', () => {
  it('raftlog is no word of 19.3', () => {
    const out = batch('list raftlog all;');
    expect(out).toContain('RMAN-01009: syntax error: found "identifier": expecting one of: "all, archivelog, backed, backuppiece, backupset, backup, completed, controlfilecopy, copy, datafilecopy, db_unique_name, device, expired, failure, foreign, global, guid, incarnation, like, proxy, preplugin, recoverable, restore, script, tag"');
    expect(out).toContain('RMAN-01008: the bad identifier was: raftlog');
    expect(out).toContain('RMAN-01007: at line 1 column 6 file: standard input');
  });
  it("list datafilecopy tag 'x'", () => {
    expect(batch("list datafilecopy tag 'x';")).toContain('RMAN-20232: tag does not match any datafile copy in the recovery catalog');
  });
});
