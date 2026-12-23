/**
 * UNTIL RESTORE POINT, measured on RMAN 23.26.4 (container ora, FREE, no restore point FOO in the repository): `restore|recover database|tablespace|datafile ... until restore point <name>` is accepted by the parser
 * (an unquoted name is upper-cased, a quoted one is kept as typed) and, once the command has started (`Starting restore at`, the channel lines), fails with RMAN-03002 then
 * `RMAN-06749: restore point FOO does not exist.`; `until restore point;` and `until restore point 5` are syntax errors expecting a name (column of the `;` / of the integer); `until restore` alone still
 * expects `scn, sequence, time`; `run { set until restore point foo; }` answers `executing command: SET until clause (point)` (the point is looked up by the next RESTORE or RECOVER of the block) and, outside a block,
 * RMAN-03031. The simulator read `restore` as the offending word of every form (RMAN-01009 found "restore" expecting "scn, sequence, time"). A restore point created with CREATE RESTORE POINT is resolved to its SCN
 * (witness built in the same lab: the same statement no longer says RMAN-06749).
 * Discriminated with git stash on src/terminal: 20 of the 26 cases fall (6 of them against the state before the restore controlfile|spfile support); the four that pass either way are `restore database until restore point;` (the missing-name error was already right), `until restore` alone
 * (witness of the unchanged syntax error), the outside-a-block RMAN-03031 (non-regression) and the existing-point check (the old parser failed earlier with another error, so the absence of RMAN-06749 holds trivially; it guards the resolution once the clause parses).
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { buildRmanLab, type RmanLab } from '../../support/rmanLab';
import { resetCounters, MACAddress } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { resetAllOracleInstances } from '@/terminal/commands/database';

let lab: RmanLab;
const batch = (line: string): string => lab.prod.executeShellCommandSync(`printf 'set echo on;\n${line.replace(/'/g, "'\\''").replace(/%/g, '%%')}\n' | rman target /`);

beforeEach(async () => {
  resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); resetAllOracleInstances();
  lab = await buildRmanLab();
  batch('backup database;');
});

describe('a restore point that does not exist', () => {
  it.each([
    ['restore database until restore point foo', 'FOO'],
    ['restore database until restore point Foo', 'FOO'],
    ["restore database until restore point 'foo'", 'foo'],
    ['restore database until restore point "foo"', 'foo'],
    ["restore database until restore point 'FOO' preview", 'FOO'],
    ['restore tablespace users until restore point foo', 'FOO'],
    ['restore datafile 1 until restore point foo', 'FOO'],
    ["recover database until restore point 'Foo'", 'Foo'],
    ['recover tablespace users until restore point foo', 'FOO'],
    ['restore controlfile until restore point foo', 'FOO'],
    ['restore spfile until restore point foo', 'FOO'],
    ["restore controlfile to '/tmp/x.ctl' until restore point 'Foo'", 'Foo'],
    ['restore controlfile until restore point foo preview', 'FOO'],
    ["restore spfile to '/tmp/sp.ora' until restore point foo", 'FOO'],
  ])('%s', (typed, name) => {
    const out = batch(`${typed};`);
    expect(out).toContain(`RMAN-06749: restore point ${name} does not exist.`);
    expect(out).toMatch(/RMAN-03002: failure of (?:restore|recover) command at/);
  });
});

describe('syntax', () => {
  it.each([
    ['restore database until restore point', ';', 37],
    ['recover database until restore point', ';', 37],
    ['restore controlfile until restore point', ';', 40],
    ['restore spfile until restore point', ';', 35],
    ['restore database until restore point 5', 'integer', 38],
  ])('%s', (typed, found, column) => {
    const out = batch(`${typed};`);
    expect(out).toContain(`RMAN-01009: syntax error: found "${found}": expecting one of: "double-quoted-string, identifier, single-quoted-string"`);
    expect(out).toContain(`RMAN-01007: at line 1 column ${column} file: standard input`);
  });
  it.each([
    ['restore database until restore point foo bar', 42, 'asdecrypted, asencrypted, channel, check, device, file_name_convert, force, from, frompreplugin, from service, high, preview, section, skip preplugin, skip readonly, to restore point, until restore point, until, using, validate, ;'],
  ])('%s: the word after the name is refused', (typed, column, list) => {
    const out = batch(`${typed};`);
    expect(out).toContain(`RMAN-01009: syntax error: found "identifier": expecting one of: "${list}"`);
    expect(out).toContain('RMAN-01008: the bad identifier was: bar');
    expect(out).toContain(`RMAN-01007: at line 1 column ${column} file: standard input`);
  });
  it('restore controlfile from autobackup keeps its TO-clause refusal first', () => {
    expect(batch('restore controlfile from autobackup until restore point foo;')).toContain('RMAN-06496: must use the TO clause when the database is mounted or open');
  });
  it('restore archivelog until restore point is a syntax error naming the three-word keyword', () => {
    const out = batch('restore archivelog until restore point foo;');
    expect(out).toContain('RMAN> restore archivelog until restore point ');
    expect(out).toContain('RMAN-01009: syntax error: found "until restore point": expecting one of: "all, from, high, like, low, scn, sequence, time, until"');
    expect(out).toContain('RMAN-01007: at line 1 column 20 file: standard input');
  });
  it('until restore alone keeps expecting scn, sequence, time', () => {
    expect(batch('restore database until restore;')).toContain('found "restore": expecting one of: "scn, sequence, time"');
  });
});

describe('SET UNTIL RESTORE POINT', () => {
  it('answers as 19.3 does in a block and the next restore looks the point up', () => {
    const out = batch('run { set until restore point foo; restore database; }');
    expect(out).toContain('executing command: SET until clause\n');
    expect(out).toContain('RMAN-06749: restore point FOO does not exist.');
  });
  it('outside a block is RMAN-03031', () => {
    expect(batch('set until restore point foo;')).toContain('RMAN-03031: this option of set command needs to be used inside a run block');
  });
});

describe('an existing restore point', () => {
  it('is resolved, not reported as missing', () => {
    lab.sql(lab.prod, 'CREATE RESTORE POINT RP1;');
    expect(batch('list restore point all;')).toContain('RP1');
    expect(batch('restore database until restore point rp1 preview;')).not.toContain('RMAN-06749');
    expect(batch('recover database until restore point RP1;')).not.toContain('RMAN-06749');
  });
});
