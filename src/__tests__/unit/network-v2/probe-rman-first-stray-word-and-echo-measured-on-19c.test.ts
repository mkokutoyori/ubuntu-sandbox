/**
 * Stray words after a valid prefix, the echo of a rejected statement, `list incarnation of database <name>` and bare ALTER, measured on RMAN 19.3.0.0.0 (container ora19; first captured on 23.26.4, container ora, FREE; statements typed with `foo bar baz` tails).
 * RMAN stops at the FIRST word its grammar does not accept, wherever it sits in the statement: the simulator only looked at the LAST word and answered `unknown command` when more words followed. Statements whose prefix is measured now report that first word
 * (RMAN-01009 list, RMAN-01008, column), and `crosscheck|delete backuppiece|controlfilecopy all`, a stray word after a quoted SET value or after `list incarnation of database <name>` are refused too.
 * The batch echo of a rejected statement runs one token past the offending one for some statements (`delete backuppiece all foo;` is echoed whole, `list foo bar baz` stops after `foo `).
 * `list incarnation of database <name>` filters on the database name (an unknown name prints only the repository notice); `alter;` is ORA-00921 and `alter foo;` ORA-00940, the SQL*Plus answers.
 * Discriminated with git stash on src/terminal and src/database: 32 of the 34 cases fall; the two witnesses (the echo of `list foo bar baz`, which stops at the offending token, and alter database) pass either way.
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
});

const MEASURED: ReadonlyArray<readonly [string, readonly string[]]> = [
  ["change backupset foo bar baz;", ["RMAN-01009: syntax error: found \"identifier\": expecting one of: \"available, backed, completed, crosscheck, delete, device, for, guid, keep, like, nokeep, of, reset, tag, unavailable, uncatalog, validate, integer\"", "RMAN-01008: the bad identifier was: foo", "RMAN-01007: at line 1 column 18 file: standard input"]],
  ["catalog start foo bar baz;", ["RMAN-01009: syntax error: found \"identifier\": expecting one of: \"with\"", "RMAN-01008: the bad identifier was: foo", "RMAN-01007: at line 1 column 15 file: standard input"]],
  ["resync catalog foo bar baz;", ["RMAN-01009: syntax error: found \"identifier\": expecting one of: \"from, ;\"", "RMAN-01008: the bad identifier was: foo", "RMAN-01007: at line 1 column 16 file: standard input"]],
  ["report need foo bar baz;", ["RMAN-01009: syntax error: found \"identifier\": expecting one of: \"backup\"", "RMAN-01008: the bad identifier was: foo", "RMAN-01007: at line 1 column 13 file: standard input"]],
  ["duplicate target foo bar baz;", ["RMAN-01009: syntax error: found \"identifier\": expecting one of: \"database, pluggable\"", "RMAN-01008: the bad identifier was: foo", "RMAN-01007: at line 1 column 18 file: standard input"]],
  ["host foo bar baz;", ["RMAN-01009: syntax error: found \"identifier\": expecting one of: \"double-quoted-string, single-quoted-string, ;\"", "RMAN-01008: the bad identifier was: foo", "RMAN-01007: at line 1 column 6 file: standard input"]],
  ["reset database foo bar baz;", ["RMAN-01009: syntax error: found \"identifier\": expecting one of: \"to, ;\"", "RMAN-01008: the bad identifier was: foo", "RMAN-01007: at line 1 column 16 file: standard input"]],
  ["print script foo bar baz;", ["RMAN-01009: syntax error: found \"identifier\": expecting one of: \"to, ;\"", "RMAN-01008: the bad identifier was: bar", "RMAN-01007: at line 1 column 18 file: standard input"]],
  ["replace script foo bar baz;", ["RMAN-01009: syntax error: found \"identifier\": expecting one of: \"comment, from, {\"", "RMAN-01008: the bad identifier was: bar", "RMAN-01007: at line 1 column 20 file: standard input"]],
  ["backup archivelog foo bar baz;", ["RMAN-01009: syntax error: found \"identifier\": expecting one of: \"all, from, high, like, low, scn, sequence, time, until\"", "RMAN-01008: the bad identifier was: foo", "RMAN-01007: at line 1 column 19 file: standard input"]],
  ["backup as foo bar baz;", ["RMAN-01009: syntax error: found \"identifier\": expecting one of: \"backupset, compressed, copy, nonsparse, sparse\"", "RMAN-01008: the bad identifier was: foo", "RMAN-01007: at line 1 column 11 file: standard input"]],
  ["delete archivelog foo bar baz;", ["RMAN-01009: syntax error: found \"identifier\": expecting one of: \"all, from, high, like, low, scn, sequence, time, until, double-quoted-string, integer, single-quoted-string\"", "RMAN-01008: the bad identifier was: foo", "RMAN-01007: at line 1 column 19 file: standard input"]],
  ["delete expired foo bar baz;", ["RMAN-01009: syntax error: found \"identifier\": expecting one of: \"archivelog, backuppiece, backupset, backup, controlfilecopy, copy, datafilecopy, expired, force, foreign, noprompt, obsolete, proxy, preplugin\"", "RMAN-01008: the bad identifier was: foo", "RMAN-01007: at line 1 column 16 file: standard input"]],
  ["list archivelog foo bar baz;", ["RMAN-01009: syntax error: found \"identifier\": expecting one of: \"all, from, high, like, low, scn, sequence, time, until, double-quoted-string, integer, single-quoted-string\"", "RMAN-01008: the bad identifier was: foo", "RMAN-01007: at line 1 column 17 file: standard input"]],
  ["recover copy foo bar baz;", ["RMAN-01009: syntax error: found \"identifier\": expecting one of: \"of\"", "RMAN-01008: the bad identifier was: foo", "RMAN-01007: at line 1 column 14 file: standard input"]],
  ["list incarnation of database foo bar;", ["RMAN-01009: syntax error: found \"identifier\": expecting one of: \";\"", "RMAN-01008: the bad identifier was: bar", "RMAN-01007: at line 1 column 34 file: standard input"]],
  ["crosscheck backuppiece 1 foo;", ["RMAN-01009: syntax error: found \"identifier\": expecting one of: \"device, comma, ;\"", "RMAN-01008: the bad identifier was: foo", "RMAN-01007: at line 1 column 26 file: standard input"]],
  ["crosscheck backuppiece all foo;", ["RMAN-01009: syntax error: found \"all\": expecting one of: \"guid, tag, double-quoted-string, integer, single-quoted-string\"", "RMAN-01007: at line 1 column 24 file: standard input"]],
  ["delete controlfilecopy all foo;", ["RMAN-01009: syntax error: found \"all\": expecting one of: \"tag, double-quoted-string, integer, single-quoted-string\"", "RMAN-01007: at line 1 column 24 file: standard input"]],
  ["delete backuppiece all foo;", ["RMAN-01009: syntax error: found \"all\": expecting one of: \"guid, tag, double-quoted-string, integer, single-quoted-string\"", "RMAN-01007: at line 1 column 20 file: standard input"]],
  ["set controlfile autobackup format for device type disk to 'x' foo;", ["RMAN-01009: syntax error: found \"identifier\": expecting one of: \"newline, ;\"", "RMAN-01008: the bad identifier was: foo", "RMAN-01007: at line 1 column 63 file: standard input"]],
  ["set decryption identified by 'x' foo;", ["RMAN-01009: syntax error: found \"identifier\": expecting one of: \"newline, comma, ;\"", "RMAN-01008: the bad identifier was: foo", "RMAN-01007: at line 1 column 34 file: standard input"]],
];

describe('first unacceptable word', () => {
  it.each(MEASURED)('%s', (statement, lines) => {
    const out = batch(statement);
    expect(out.split('\n').filter(line => /^RMAN-010(?:07|08|09)/.test(line))).toEqual(lines);
  });
});

describe('echo of a rejected statement', () => {
  it.each([
    ['delete backuppiece all foo;', 'RMAN> delete backuppiece all foo;\n'],
    ['crosscheck backupset all foo bar;', 'RMAN> crosscheck backupset all foo \n'],
    ['print script foo bar baz;', 'RMAN> print script foo bar \n'],
    ['list foo bar baz;', 'RMAN> list foo \n'],
    ['show retention foo bar baz;', 'RMAN> show retention foo \n'],
  ])('%s', (statement, echoed) => {
    expect(batch(statement)).toContain(echoed);
  });
});

describe('list incarnation of database', () => {
  it('WITNESS — the database name lists its incarnations', () => {
    const name = /connected to target database: (\w+)/.exec(batch('exit;'))?.[1] ?? '';
    expect(name).not.toBe('');
    expect(batch(`list incarnation of database ${name};`)).toContain('List of Database Incarnations');
  });
  it.each(['foo', "'foo'", '"foo"'])('%s prints only the repository notice', (name) => {
    const out = batch(`list incarnation of database ${name};`);
    expect(out).toContain('using target database control file instead of recovery catalog');
    expect(out).not.toContain('List of Database Incarnations');
  });
});

describe('bare ALTER', () => {
  it('alter; is ORA-00921', () => {
    expect(batch('alter;')).toContain('ORA-00921: unexpected end of SQL command');
  });
  it('alter foo; is ORA-00940', () => {
    expect(batch('alter foo;')).toContain('ORA-00940: invalid ALTER command');
  });
  it('WITNESS — the same answers inside a RUN block', () => {
    expect(batch('run { alter; }')).toContain('RMAN-03002: failure of sql statement command');
    expect(batch('run { alter; }')).toContain('ORA-00921: unexpected end of SQL command');
    expect(batch('run { alter foo; }')).toContain('ORA-00940: invalid ALTER command');
  });
  it('WITNESS — alter database; stays ORA-02231', () => {
    expect(batch('alter database;')).toContain('ORA-02231');
  });
});
