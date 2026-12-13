/**
 * LIST option conflicts and tails, measured on RMAN 23.26.4 (container ora, FREE; read-only statements): `list expired expired backup` is RMAN-03002 + `RMAN-06543: duplicate or conflicting LIST options: expired and expired`;
 * `list preplugin backup` is RMAN-07546 `no preplugin container set`; `list raftlog all` prints nothing, `list raftlog all summary` expects `backed, completed, device, for, guid, like, of, recoverable, ruincarnation, tag, ;`
 * at column 18; `list datafilecopy all tag|like ...` expects `for, noduplicates, ;` at column 23; `list datafilecopy tag 'x'` of a tag that matches nothing is RMAN-20232; `list controlfilecopy all`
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
    expect(batch('list preplugin backup;')).toContain('RMAN-07546: no preplugin container set');
  });
});

describe('tails', () => {
  it.each([
    ['list datafilecopy all tag', 'tag', 23, 'for, noduplicates, ;'],
    ['list datafilecopy all like', 'like', 23, 'for, noduplicates, ;'],
    ['list raftlog all summary', 'summary', 18, 'backed, completed, device, for, guid, like, of, recoverable, ruincarnation, tag, ;'],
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
  it('list raftlog all prints nothing', () => {
    const out = batch('list raftlog all;');
    expect(out).not.toContain('unknown command');
    expect(out).not.toContain('RMAN-00558');
  });
  it("list datafilecopy tag 'x'", () => {
    expect(batch("list datafilecopy tag 'x';")).toContain('RMAN-20232: tag does not match any datafile copy in the recovery catalog');
  });
});
