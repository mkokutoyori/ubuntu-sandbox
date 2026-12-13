/**
 * VALIDATE DATABASE SKIP INACCESSIBLE|READONLY and VALIDATE PLUGGABLE DATABASE, measured on RMAN 23.26.4 (container ora, FREE; VALIDATE only reads): `validate database skip inaccessible` and `... skip readonly`
 * are accepted and validate the datafiles that remain (the container has none to skip, the output is the one of `validate database`); `validate pluggable database nosuch` prints `Starting validate`, the channel lines, then
 * RMAN-03002 and `RMAN-06813: could not translate pluggable database NOSUCH` with no `starting validation of datafile` line; `validate pluggable database;` expects `root, double-quoted-string, identifier,
 * single-quoted-string` (already right). The simulator answered `unknown command` to the first three forms. The skip criteria are EVALUATED, not stored (rule 6): a read-only tablespace is left out by SKIP READONLY and
 * a datafile that is gone from disk is left out by SKIP INACCESSIBLE, while plain VALIDATE DATABASE still fails on it (ORA-19505), a witness built in the same lab; the container has no read-only or missing file, so
 * these two evaluations follow the documented meaning of the clauses and are not a transcript.
 * Discriminated with git stash on src/terminal: 6 of the 8 cases fall; the two that pass either way are the lab witness (plain VALIDATE DATABASE lists file 4) and `validate pluggable database;` (already right).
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
    expect(batch('validate database;')).toContain('ORA-19505');
    const out = batch('validate database skip inaccessible;');
    expect(out).not.toContain('ORA-19505');
    expect(inputFiles(out)).toEqual([1, 2, 3]);
  });
});

describe('VALIDATE PLUGGABLE DATABASE', () => {
  it('an unknown name is RMAN-06813 after the channel lines', () => {
    const out = batch('validate pluggable database nosuch;');
    expect(out).toContain('Starting validate at');
    expect(out).toContain('allocated channel: ORA_DISK_1');
    expect(out).toContain('RMAN-06813: could not translate pluggable database NOSUCH');
    expect(out).not.toContain('starting validation of datafile');
  });
  it('an unquoted name is upper-cased', () => {
    expect(batch('validate pluggable database freepdb1;')).toContain('RMAN-06813: could not translate pluggable database FREEPDB1');
  });
  it('validate pluggable database; expects a name', () => {
    expect(batch('validate pluggable database;')).toContain('expecting one of: "root, double-quoted-string, identifier, single-quoted-string"');
  });
});
