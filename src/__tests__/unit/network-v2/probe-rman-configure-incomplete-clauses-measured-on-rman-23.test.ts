/**
 * CONFIGURE syntax errors measured on RMAN 23.26.4 (container ora; 85 statements, every one an incomplete clause or a stray word, so refused at parse time with nothing stored: `show all` compared identical to the
 * capture taken before). The simulator answered `unrecognized CONFIGURE clause: <text>` at column 1 for all of them but the few already measured. The incomplete prefixes join INCOMPLETE_COMMANDS (retention
 * policy to|redundancy|recovery|window|of|N, default device type, controlfile autobackup format for device type disk to, backup type, copies, archivelog deletion policy to applied|backed ..., encryption for database,
 * snapshot controlfile name, auxname for datafile N to, channel, ...), the stray words join the prefix table (`retention policy foo`, `... of 3 days foo`, `device type disk parallelism foo`, `compression algorithm foo`,
 * `configure foo`), `... format for` / `copies for` are found "for" (the real token is `for device`), and DB_UNIQUE_NAME with a name, `connect`, `connect identifier` end on clear/connect, identifier, quoted strings.
 * Long lists are compared by their first 30 and last 24 characters. Discriminated with git stash on src/terminal: 51 of the 85 cases fall.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { buildRmanLab } from '../../support/rmanLab';
import { resetCounters, MACAddress } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { resetAllOracleInstances } from '@/terminal/commands/database';
import { ReactiveRmanSubShell } from '@/terminal/subshells/rman/ReactiveRmanSubShell';

let run: (line: string) => string;

beforeEach(async () => {
  resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); resetAllOracleInstances();
  const lab = await buildRmanLab();
  lab.sql(lab.prod, 'SELECT 1 FROM dual;');
  const shell = ReactiveRmanSubShell.create(lab.prod, ['target', '/']).subShell;
  run = line => shell.processLine(line).output.join('\n');
});

const escape = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

describe('CONFIGURE syntax errors', () => {
  it.each<[string, string, string, string | undefined, number]>([
    ["configure;", ";", "archivelog, auxiliary, auxname…g, retention, snapshot, ", undefined, 10],
    ["configure retention;", ";", "policy", undefined, 20],
    ["configure retention policy;", ";", "clear, to", undefined, 27],
    ["configure retention policy to;", ";", "none, recovery, redundancy", undefined, 30],
    ["configure retention policy to redundancy;", ";", "integer, ", undefined, 41],
    ["configure retention policy to recovery;", ";", "window", undefined, 39],
    ["configure retention policy to recovery window;", ";", "of", undefined, 46],
    ["configure retention policy to recovery window of;", ";", "integer", undefined, 49],
    ["configure retention policy to recovery window of 3;", ";", "days", undefined, 51],
    ["configure retention policy to recovery window of 3 days foo;", "identifier", "for, ;", "foo", 57],
    ["configure retention policy foo;", "identifier", "clear, to", "foo", 28],
    ["configure backup;", ";", "optimization", undefined, 17],
    ["configure backup optimization;", ";", "clear, off, on", undefined, 30],
    ["configure backup optimization foo;", "identifier", "clear, off, on", "foo", 31],
    ["configure default;", ";", "device", undefined, 18],
    ["configure default device;", ";", "type", undefined, 25],
    ["configure default device type;", ";", "clear, to", undefined, 30],
    ["configure default device type to;", ";", "disk, double-quoted-string, identifier, single-quoted-string", undefined, 33],
    ["configure controlfile;", ";", "autobackup", undefined, 22],
    ["configure controlfile autobackup;", ";", "clear, format, off, on", undefined, 33],
    ["configure controlfile autobackup format;", ";", "for device", undefined, 40],
    ["configure controlfile autobackup format for;", "for", "for device", undefined, 41],
    ["configure controlfile autobackup format for device;", ";", "type", undefined, 51],
    ["configure controlfile autobackup format for device type;", ";", "disk, double-quoted-string, id…, single-quoted-string, ", undefined, 56],
    ["configure controlfile autobackup format for device type disk;", ";", "clear, to", undefined, 61],
    ["configure controlfile autobackup format for device type disk to;", ";", "double-quoted-string, single-quoted-string", undefined, 64],
    ["configure device;", ";", "type", undefined, 17],
    ["configure device type;", ";", "disk, double-quoted-string, id…, single-quoted-string, ", undefined, 22],
    ["configure device type disk parallelism foo;", "identifier", "integer", "foo", 40],
    ["configure device type disk backup;", ";", "type", undefined, 34],
    ["configure device type disk backup type;", ";", "to", undefined, 39],
    ["configure device type disk backup type to;", ";", "backupset, compressed, copy", undefined, 42],
    ["configure device type sbt;", ";", "backup, clear, parallelism, sparse", undefined, 26],
    ["configure datafile;", ";", "backup", undefined, 19],
    ["configure datafile backup;", ";", "copies", undefined, 26],
    ["configure datafile backup copies;", ";", "for device", undefined, 33],
    ["configure datafile backup copies for;", "for", "for device", undefined, 34],
    ["configure datafile backup copies for device type disk;", ";", "clear, to", undefined, 54],
    ["configure datafile backup copies for device type disk to;", ";", "integer", undefined, 57],
    ["configure archivelog;", ";", "backup, deletion", undefined, 21],
    ["configure archivelog backup;", ";", "copies", undefined, 28],
    ["configure archivelog backup copies;", ";", "for device", undefined, 35],
    ["configure archivelog deletion;", ";", "policy", undefined, 30],
    ["configure archivelog deletion policy;", ";", "clear, to", undefined, 37],
    ["configure archivelog deletion policy to;", ";", "applied, backed, none, shipped", undefined, 40],
    ["configure archivelog deletion policy to applied;", ";", "on", undefined, 48],
    ["configure archivelog deletion policy to applied on;", ";", "all, standby", undefined, 51],
    ["configure archivelog deletion policy to backed;", ";", "up", undefined, 47],
    ["configure archivelog deletion policy to backed up;", ";", "integer", undefined, 50],
    ["configure archivelog deletion policy to backed up 1;", ";", "times", undefined, 52],
    ["configure archivelog deletion policy to backed up 1 times;", ";", "to", undefined, 58],
    ["configure archivelog deletion policy to backed up 1 times to;", ";", "device, disk, double-quoted-st…er, single-quoted-string", undefined, 61],
    ["configure maxsetsize;", ";", "clear, to", undefined, 21],
    ["configure maxsetsize to;", ";", "unlimited, integer", undefined, 24],
    ["configure encryption;", ";", "algorithm, for, using", undefined, 21],
    ["configure encryption for;", ";", "database, tablespace", undefined, 25],
    ["configure encryption for database;", ";", "clear, off, on", undefined, 34],
    ["configure encryption algorithm;", ";", "clear, double-quoted-string, single-quoted-string", undefined, 31],
    ["configure compression;", ";", "algorithm, using", undefined, 22],
    ["configure compression algorithm;", ";", "clear, double-quoted-string, single-quoted-string", undefined, 32],
    ["configure compression algorithm foo;", "identifier", "clear, double-quoted-string, single-quoted-string", "foo", 33],
    ["configure snapshot;", ";", "controlfile", undefined, 19],
    ["configure snapshot controlfile;", ";", "name", undefined, 31],
    ["configure snapshot controlfile name;", ";", "clear, to", undefined, 36],
    ["configure snapshot controlfile name to;", ";", "default, double-quoted-string, single-quoted-string", undefined, 39],
    ["configure exclude;", ";", "for", undefined, 18],
    ["configure exclude for;", ";", "tablespace", undefined, 22],
    ["configure exclude for tablespace;", ";", "root, double-quoted-string, identifier, single-quoted-string", undefined, 33],
    ["configure auxname;", ";", "for", undefined, 18],
    ["configure auxname for;", ";", "datafile", undefined, 22],
    ["configure auxname for datafile;", ";", "double-quoted-string, integer, single-quoted-string", undefined, 31],
    ["configure auxname for datafile 1;", ";", "clear, to", undefined, 33],
    ["configure auxname for datafile 1 to;", ";", "double-quoted-string, single-quoted-string", undefined, 36],
    ["configure channel;", ";", "device, integer", undefined, 18],
    ["configure channel device;", ";", "type", undefined, 25],
    ["configure channel device type;", ";", "disk, double-quoted-string, id…, single-quoted-string, ", undefined, 30],
    ["configure channel 1;", ";", "device", undefined, 20],
    ["configure channel 1 device;", ";", "type", undefined, 27],
    ["configure db_unique_name;", ";", "double-quoted-string, identifier, single-quoted-string", undefined, 25],
    ["configure db_unique_name 'x';", ";", "clear, connect", undefined, 29],
    ["configure db_unique_name 'x' connect;", ";", "identifier", undefined, 37],
    ["configure db_unique_name 'x' connect identifier;", ";", "double-quoted-string, single-quoted-string", undefined, 48],
    ["configure rman;", ";", "output", undefined, 15],
    ["configure rman output;", ";", "clear, to", undefined, 22],
    ["configure foo;", "identifier", "archivelog, auxiliary, auxname…g, retention, snapshot, ", "foo", 11],
  ])('%s', (line, found, list, bad, column) => {
    const out = run(line);
    const [first, last] = list.split('\u2026');
    const body = last === undefined ? escape(first) : `${escape(first)}.*${escape(last)}`;
    expect(out).toMatch(new RegExp(`RMAN-01009: syntax error: found "${escape(found)}": expecting one of: "${body}"`));
    if (bad !== undefined) expect(out).toContain(`RMAN-01008: the bad identifier was: ${bad}`);
    expect(out).toContain(`RMAN-01007: at line 1 column ${column} file: standard input`);
  });
});
