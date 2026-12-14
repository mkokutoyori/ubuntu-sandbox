/**
 * SET NEWNAME, RESTORE to the new name and SWITCH DATAFILE, measured on RMAN 23.26.4 (a throwaway container started from the image of `ora`, ARCHIVELOG, one tablespace USERS = datafile 7): `set newname for datafile 7 to '/tmp/users_new.dbf'`
 * answers `executing command: SET NEWNAME`; a RESTORE of that datafile from a backup set prints `restoring datafile 00007 to /tmp/users_new.dbf` and writes the file THERE, the database keeps its old name (REPORT SCHEMA unchanged) and the restored
 * file is catalogued as a datafile copy without a tag (LIST COPY shows its Key, File, status A and Name with no Tag line); `switch datafile 7` inside the run block prints `datafile 7 switched to datafile copy` and
 * `input datafile copy RECID=<key> STAMP=<stamp> file name=<path>`, renames the datafile (REPORT SCHEMA shows the new path), consumes that copy and catalogues the OLD file as a datafile copy; `switch datafile 7` without a SET NEWNAME is
 * RMAN-03002 + RMAN-06039 `SET NEWNAME command has not been issued for datafile 7`; with a SET NEWNAME and no restored file at that path it is RMAN-20230 + RMAN-06015 naming the path; outside a block `switch datafile 7;` expects `to, comma` and
 * `switch datafile all;` expects a name or integer after `datafile` (found "all"). `set newname for tablespace users to '/tmp/%b'` expands %b to the base name of each file. The simulator stored the name and never read it.
 * Not reproduced: a restore that picks an existing datafile copy as its source (`input datafile copy ... destination for restore of datafile`), the STAMP value (a clock figure), and the recover/online steps (the simulator's recover needs archived logs the lab does not hold).
 * Discriminated with git stash on src/terminal: 9 of the 10 cases fall; the one that passes either way is the witness (a restore without SET NEWNAME writes where the datafile is).
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { buildRmanLab, type RmanLab } from '../../support/rmanLab';
import { resetCounters, MACAddress } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { resetAllOracleInstances } from '@/terminal/commands/database';

let lab: RmanLab;
const rman = (...lines: string[]): string => lab.rman(lab.prod, ['CONNECT TARGET /;', ...lines].join('\n'));
const batch = (line: string): string => lab.prod.executeShellCommandSync(`printf '${line.replace(/'/g, "'\\''").replace(/%/g, '%%')}\n' | rman target /`);

beforeEach(async () => {
  resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); resetAllOracleInstances();
  lab = await buildRmanLab();
  for (const statement of ['SHUTDOWN IMMEDIATE', 'STARTUP MOUNT', 'ALTER DATABASE ARCHIVELOG;', 'ALTER DATABASE OPEN;']) lab.sql(lab.prod, statement);
  rman('backup tablespace users;');
});

const RESTORE_TO_NEW_NAME = `run { sql "alter tablespace users offline immediate"; set newname for datafile 4 to '/tmp/users_new.dbf'; restore tablespace users; }`;

describe('restore to a new name', () => {
  it('prints the new destination and leaves the database on its old name', () => {
    const out = rman(RESTORE_TO_NEW_NAME);
    expect(out).toContain('executing command: SET NEWNAME');
    expect(out).toContain('channel ORA_DISK_1: restoring datafile 00004 to /tmp/users_new.dbf');
    expect(rman('report schema;')).toContain('/u01/app/oracle/oradata/ORCL/users01.dbf');
    expect(lab.prod.executeShellCommandSync('ls /tmp/users_new.dbf')).toContain('/tmp/users_new.dbf');
  });
  it('catalogues the restored file as a datafile copy without a tag', () => {
    rman(RESTORE_TO_NEW_NAME);
    const out = rman('list copy;');
    expect(out).toMatch(/\n\d+ +4 +A +\S+ +\d+ +\S+ +NO +\n {8}Name: \/tmp\/users_new\.dbf\n/);
    expect(out).not.toMatch(/Name: \/tmp\/users_new\.dbf\n {8}Tag:/);
  });
  it('set newname for tablespace expands %b', () => {
    const out = rman(`run { sql "alter tablespace users offline immediate"; set newname for tablespace users to '/tmp/%b'; restore tablespace users; }`);
    expect(out).toContain('restoring datafile 00004 to /tmp/users01.dbf');
  });
  it('witness: without SET NEWNAME the datafile is restored where it is', () => {
    const out = rman(`run { sql "alter tablespace users offline immediate"; restore tablespace users; }`);
    expect(out).toContain('restoring datafile 00004 to /u01/app/oracle/oradata/ORCL/users01.dbf');
  });
});

describe('SWITCH DATAFILE', () => {
  it('renames the datafile, consumes the copy and catalogues the old file as a copy', () => {
    const out = rman(`run { sql "alter tablespace users offline immediate"; set newname for datafile 4 to '/tmp/users_new.dbf'; restore tablespace users; switch datafile 4; }`);
    expect(out).toMatch(/datafile 4 switched to datafile copy\ninput datafile copy RECID=\d+ STAMP=\d+ file name=\/tmp\/users_new\.dbf\n/);
    expect(rman('report schema;')).toMatch(/\n4 +\d+ +USERS +NO +\/tmp\/users_new\.dbf\n/);
    const copies = rman('list copy;');
    expect(copies).toContain('Name: /u01/app/oracle/oradata/ORCL/users01.dbf');
    expect(copies).not.toContain('Name: /tmp/users_new.dbf');
    expect(lab.prod.executeShellCommandSync('ls /u01/app/oracle/oradata/ORCL/users01.dbf /tmp/users_new.dbf')).not.toContain('No such file');
  });
  it('the output keeps the order of the statements of the block', () => {
    const out = rman(`run { sql "alter tablespace users offline immediate"; set newname for datafile 4 to '/tmp/users_new.dbf'; restore tablespace users; switch datafile 4; sql "alter tablespace users online"; }`);
    expect(out.indexOf('Finished restore')).toBeLessThan(out.indexOf('datafile 4 switched to datafile copy'));
    expect(out.indexOf('datafile 4 switched to datafile copy')).toBeLessThan(out.lastIndexOf('sql statement: alter tablespace users online'));
  });
  it('without a SET NEWNAME is RMAN-06039', () => {
    const out = rman('run { switch datafile 4; }');
    expect(out).toContain('RMAN-03002: failure of switch command at');
    expect(out).toContain('RMAN-06039: SET NEWNAME command has not been issued for datafile 4');
  });
  it('with a SET NEWNAME and no restored file at that path is RMAN-20230 + RMAN-06015', () => {
    const out = rman(`run { set newname for datafile 4 to '/tmp/u4.dbf'; switch datafile 4; }`);
    expect(out).toContain('RMAN-20230: datafile copy not found in the repository');
    expect(out).toContain('RMAN-06015: error while looking up datafile copy name: /tmp/u4.dbf');
  });
  it('outside a block a bare datafile number expects TO', () => {
    const out = batch('switch datafile 4;');
    expect(out).toContain('RMAN-01009: syntax error: found ";": expecting one of: "to, comma"');
    expect(out).toContain('RMAN-01007: at line 1 column 18 file: standard input');
  });
  it('outside a block ALL is refused where a name or integer is expected', () => {
    const out = batch('switch datafile all;');
    expect(out).toContain('RMAN-01009: syntax error: found "all": expecting one of: "double-quoted-string, integer, single-quoted-string"');
    expect(out).toContain('RMAN-01007: at line 1 column 17 file: standard input');
  });
});
