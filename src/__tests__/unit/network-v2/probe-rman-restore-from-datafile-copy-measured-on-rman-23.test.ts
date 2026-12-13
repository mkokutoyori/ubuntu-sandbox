/**
 * RESTORE of a datafile that has both a backup set and an image copy, measured on RMAN 23.26.4 (a throwaway container started from the image of `ora`; ARCHIVELOG, datafile 7): the restore reads the source with the highest checkpoint SCN, a copy
 * winning a tie. A copy taken after the backup set is the source: `channel ORA_DISK_1: restoring datafile 00007`, `input datafile copy RECID=n STAMP=n file name=<copy>`, `destination for restore of datafile 00007: <path>`,
 * `channel ORA_DISK_1: copied datafile copy of datafile 00007, elapsed time:`, `output file name=<path> RECID=0 STAMP=0` (no `starting datafile backup set restore` block, no piece lines); a backup set taken after the copy is read as usual.
 * `set newname` applies to a restore from a copy as to one from a set. The simulator always read the backup set. A file covered only by copies is restored from the copy (backups deleted in the container, then `restore datafile 7`); a file covered by nothing is RMAN-06026 + RMAN-06023 `no backup or copy of datafile 3 found to restore`.
 * Discriminated with git stash on src/terminal: 4 of the 5 cases fall (DELETE BACKUP no longer deletes image copies, as measured: they stay listed); the one that passes either way is the witness (a backup set newer than the copy is read as a backup set).
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { buildRmanLab, type RmanLab } from '../../support/rmanLab';
import { resetCounters, MACAddress } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { resetAllOracleInstances } from '@/terminal/commands/database';

let lab: RmanLab;
const rman = (...lines: string[]): string => lab.rman(lab.prod, ['CONNECT TARGET /;', ...lines].join('\n'));

beforeEach(async () => {
  resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); resetAllOracleInstances();
  lab = await buildRmanLab();
  for (const statement of ['SHUTDOWN IMMEDIATE', 'STARTUP MOUNT', 'ALTER DATABASE ARCHIVELOG;', 'ALTER DATABASE OPEN;']) lab.sql(lab.prod, statement);
  rman('backup datafile 4;');
  lab.sql(lab.prod, 'ALTER SYSTEM SWITCH LOGFILE;');
});

const RESTORE = `run { sql "alter tablespace users offline immediate"; restore datafile 4; }`;

describe('the newest source wins', () => {
  it('a copy taken after the backup set is the source', () => {
    rman("backup as copy datafile 4 format '/tmp/c4.dbf';");
    const out = rman(RESTORE);
    expect(out).toContain('channel ORA_DISK_1: restoring datafile 00004\ninput datafile copy RECID=');
    expect(out).toMatch(/file name=\/tmp\/c4\.dbf\S*\ndestination for restore of datafile 00004: \S+users01\.dbf\nchannel ORA_DISK_1: copied datafile copy of datafile 00004, elapsed time: \d\d:\d\d:\d\d\noutput file name=\S+users01\.dbf RECID=0 STAMP=0\n/);
    expect(out).not.toContain('starting datafile backup set restore');
  });
  it('witness: a backup set taken after the copy is read as a backup set', () => {
    rman("backup as copy datafile 4 format '/tmp/c4.dbf';");
    lab.sql(lab.prod, 'ALTER SYSTEM SWITCH LOGFILE;');
    rman('backup datafile 4;');
    const out = rman(RESTORE);
    expect(out).toContain('channel ORA_DISK_1: starting datafile backup set restore');
    expect(out).not.toContain('input datafile copy');
  });
  it('set newname applies to a restore from a copy', () => {
    rman("backup as copy datafile 4 format '/tmp/c4.dbf';");
    const out = rman(`run { sql "alter tablespace users offline immediate"; set newname for datafile 4 to '/tmp/users_new.dbf'; restore datafile 4; }`);
    expect(out).toContain('destination for restore of datafile 00004: /tmp/users_new.dbf');
    expect(out).toContain('output file name=/tmp/users_new.dbf RECID=0 STAMP=0');
  });
  it('a datafile covered only by a copy is restored from it, and one covered by nothing is RMAN-06023 "no backup or copy"', () => {
    rman("backup as copy datafile 4 format '/tmp/c4.dbf';");
    rman('delete noprompt backup;');
    expect(rman('list copy of datafile 4;')).toContain('List of Datafile Copies');
    const out = rman(RESTORE);
    expect(out).toContain('input datafile copy RECID=');
    expect(out).not.toContain('RMAN-06026');
    for (const statement of ['SHUTDOWN IMMEDIATE', 'STARTUP MOUNT']) lab.sql(lab.prod, statement);
    expect(rman('run { restore datafile 3; }')).toContain('RMAN-06023: no backup or copy of datafile 3 found to restore');
  });
  it('the old file kept as a copy by SWITCH is the source of the next restore', () => {
    rman(`run { sql "alter tablespace users offline immediate"; set newname for datafile 4 to '/tmp/users_new.dbf'; restore datafile 4; switch datafile 4; }`);
    const out = rman('run { restore datafile 4; }');
    expect(out).toContain('input datafile copy RECID=');
  });
});
