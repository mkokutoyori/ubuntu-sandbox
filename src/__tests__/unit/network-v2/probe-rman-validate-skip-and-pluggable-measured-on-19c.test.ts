/**
 * VALIDATE DATABASE SKIP INACCESSIBLE|READONLY and VALIDATE PLUGGABLE DATABASE, measured on RMAN 19.3.0.0.0 (container ora19; first captured on 23.26.4, container ora, FREE; VALIDATE only reads): `validate database skip inaccessible` and `... skip readonly`
 * are accepted and validate the datafiles that remain (the container has none to skip, the output is the one of `validate database`); `validate pluggable database nosuch` prints `Starting validate`, the channel lines, then
 * RMAN-03002 and `RMAN-07537: command only allowed in a container database` with no `starting validation of datafile` line; `validate pluggable database;` expects `root, double-quoted-string, identifier,
 * single-quoted-string` (already right). The simulator answered `unknown command` to the first three forms. The skip criteria are EVALUATED, not stored (rule 6): a read-only tablespace is left out by SKIP READONLY and
 * a datafile that is gone from disk is left out by SKIP INACCESSIBLE, while plain VALIDATE DATABASE still fails on it, a witness built in the same lab. The messages of the missing file
 * (RMAN-06169 then RMAN-06056, `skipping inaccessible file n`, RMAN-06060) are a 19.3 transcript (container ora19); an earlier version of this file expected ORA-19505 without a capture.
 * `backup validate [check logical] database skip ...|tablespace x skip offline` are accepted (measured: Finished backup), `validate pluggable database root` is the two-word keyword error `found "database root" expecting "database"` at column 20 with the whole statement echoed.
 * Discriminated with git stash on src/terminal: 12 of the 14 cases fall against the state before the first VALIDATE SKIP commit (6 of them against the state just before this one); the two that pass either way are the lab witness (plain VALIDATE DATABASE lists file 4) and `validate pluggable database;` (already right).
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { buildRmanLab, type RmanLab } from '../../support/rmanLab';
import { resetCounters, MACAddress } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { resetAllOracleInstances } from '@/terminal/commands/database';

let lab: RmanLab;
const batch = (line: string): string => lab.prod.executeShellCommandSync(`printf '${line.replace(/'/g, "'\\''").replace(/%/g, '%%')}\n' | rman target /`);
const inputFiles = (out: string): number[] => [...out.matchAll(/input datafile file number=(\d+)/g)].map(match => Number(match[1]));

beforeEach(async () => {
  resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); resetAllOracleInstances();
  lab = await buildRmanLab();
});

describe('VALIDATE DATABASE SKIP', () => {
  it('witness: plain VALIDATE DATABASE lists every datafile', () => {
    expect(inputFiles(batch('validate database;'))).toEqual([1, 2, 3, 4]);
  });
  it.each(['inaccessible', 'readonly'])('skip %s validates what remains', (clause) => {
    const out = batch(`validate database skip ${clause};`);
    expect(out).toContain('Finished validate at');
    expect(inputFiles(out)).toEqual([1, 2, 3, 4]);
  });
  it('skip readonly leaves out the datafile of a read-only tablespace', () => {
    lab.sql(lab.prod, 'ALTER TABLESPACE USERS READ ONLY;');
    expect(inputFiles(batch('validate database;'))).toEqual([1, 2, 3, 4]);
    expect(inputFiles(batch('validate database skip readonly;'))).toEqual([1, 2, 3]);
  });
  it('skip inaccessible leaves out a datafile that is gone from disk, plain VALIDATE fails on it', () => {
    lab.prod.executeShellCommandSync('rm /u01/app/oracle/oradata/ORCL/users01.dbf');
    const refused = batch('validate database;');
    expect(refused).toContain('RMAN-06169: could not read file header for datafile 4 error reason');
    expect(refused).toContain('RMAN-06056: could not access datafile 4');
    const out = batch('validate database skip inaccessible;');
    expect(out).toContain('skipping inaccessible file 4');
    expect(out).toContain('RMAN-06060: warning: skipping datafile compromises tablespace USERS recoverability');
    expect(out).not.toContain('RMAN-06056');
    expect(inputFiles(out)).toEqual([1, 2, 3]);
  });
});

describe('BACKUP VALIDATE with a SKIP clause and SKIP OFFLINE', () => {
  it.each([
    'backup validate skip inaccessible database',
    'backup validate database skip readonly',
    'backup validate check logical database skip inaccessible',
    'backup validate tablespace users skip offline',
  ])('%s', (typed) => {
    const out = batch(`${typed};`);
    expect(out).toContain('Finished backup at');
    expect(out).not.toContain('unknown command');
  });
  it('skip offline leaves out the datafile of an offline tablespace, skip inaccessible does not (it is on the disk)', () => {
    lab.sql(lab.prod, 'ALTER TABLESPACE USERS OFFLINE;');
    expect(inputFiles(batch('validate database skip offline;'))).toEqual([1, 2, 3]);
    expect(inputFiles(batch('validate database skip inaccessible;'))).toEqual([1, 2, 3, 4]);
  });
});

describe('VALIDATE PLUGGABLE DATABASE', () => {
  it('ROOT after PLUGGABLE DATABASE is the two-word keyword "database root"', () => {
    const out = batch('set echo on;\nvalidate pluggable database root;');
    expect(out).toContain('RMAN> validate pluggable database root;');
    expect(out).toContain('RMAN-01009: syntax error: found "database root": expecting one of: "database"');
    expect(out).toContain('RMAN-01007: at line 1 column 20 file: standard input');
  });
  it('a name is RMAN-07537 after the channel lines', () => {
    const out = batch('validate pluggable database nosuch;');
    expect(out).toContain('Starting validate at');
    expect(out).toContain('allocated channel: ORA_DISK_1');
    expect(out).toContain('RMAN-07537: command only allowed in a container database');
    expect(out).not.toContain('starting validation of datafile');
  });
  it('another name gets the same answer: the database is no container', () => {
    expect(batch('validate pluggable database freepdb1;')).toContain('RMAN-07537: command only allowed in a container database');
  });
  it('validate pluggable database; expects a name', () => {
    expect(batch('validate pluggable database;')).toContain('expecting one of: "root, double-quoted-string, identifier, single-quoted-string"');
  });
});
