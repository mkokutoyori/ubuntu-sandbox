/**
 * CONFIGURE BACKUP OPTIMIZATION ON for data files, against the 19c CONFIGURE reference (Table 2-3, "Backup Optimization Algorithm"): a data file is identical to one already in a backup when it has the same checkpoint SCN
 * and is offline-normal, read-only or closed normally; with REDUNDANCY r RMAN skips it only once r+1 identical backups exist, with a recovery window on disk once one exists, with no retention policy once
 * BACKUP ... COPIES / CONFIGURE DATAFILE BACKUP COPIES (default 1) exist. Optimization applies to BACKUP DATABASE, not to BACKUP TABLESPACE; FORCE overrides it (BACKUP page). The skip line is RMAN-06498's text,
 * `skipping datafile %s; already backed up %s time(s)`. A read-only file keeps the checkpoint SCN it had when the tablespace became read only, so V$DATAFILE.CHECKPOINT_CHANGE# stops moving for it.
 * Before the fix the simulator never skipped a file of an open database, and on a mounted one counted every backup of the file, even those taken while it was still changing.
 * Discriminated with git stash on src/terminal and src/database: 5 of 7 cases fall (REDUNDANCY 1 needs two identical backups, no retention policy needs one, a backup taken before READ ONLY does not count,
 * V$DATAFILE freezes the read-only checkpoint, an open-database backup does not count on a mounted database). Pass either way: the witness (a read-write file of an open database is always backed up),
 * BACKUP TABLESPACE is not optimized and FORCE backs the file up (the simulator never skipped a file of an open database).
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { buildRmanLab, type RmanLab } from '../../support/rmanLab';
import { resetCounters, MACAddress } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { resetAllOracleInstances } from '@/terminal/commands/database';
import { ReactiveRmanSubShell } from '@/terminal/subshells/rman/ReactiveRmanSubShell';

const USERS_FILE = 'input datafile file number=00004';
let lab: RmanLab;
let run: (line: string) => string;

beforeEach(async () => {
  resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); resetAllOracleInstances();
  lab = await buildRmanLab();
  const created = ReactiveRmanSubShell.create(lab.prod, ['target', '/']);
  run = line => created.subShell.processLine(line).output.join('\n');
  run('CONFIGURE CONTROLFILE AUTOBACKUP OFF;');
  run('CONFIGURE BACKUP OPTIMIZATION ON;');
});

describe('backup optimization of data files', () => {
  it('WITNESS: a read-write file of an open database is backed up every time', () => {
    run('BACKUP DATABASE;');
    run('BACKUP DATABASE;');
    expect(run('BACKUP DATABASE;')).toContain(USERS_FILE);
  });

  it('with REDUNDANCY 1, a read-only file is skipped once two identical backups exist', () => {
    run('ALTER TABLESPACE users READ ONLY;');
    expect(run('BACKUP DATABASE;')).toContain(USERS_FILE);
    expect(run('BACKUP DATABASE;')).toContain(USERS_FILE);
    const third = run('BACKUP DATABASE;');
    expect(third).toMatch(/^skipping datafile 4; already backed up 2 time\(s\)$/m);
    expect(third).not.toContain(USERS_FILE);
    expect(third).toContain('input datafile file number=00001');
  });

  it('with no retention policy, one identical backup is enough', () => {
    run('CONFIGURE RETENTION POLICY TO NONE;');
    run('ALTER TABLESPACE users READ ONLY;');
    expect(run('BACKUP DATABASE;')).toContain(USERS_FILE);
    expect(run('BACKUP DATABASE;')).toMatch(/^skipping datafile 4; already backed up 1 time\(s\)$/m);
  });

  it('a backup taken before the tablespace became read only is not identical', () => {
    run('CONFIGURE RETENTION POLICY TO NONE;');
    run('BACKUP DATABASE;');
    run('ALTER TABLESPACE users READ ONLY;');
    expect(run('BACKUP DATABASE;')).toContain(USERS_FILE);
    expect(run('BACKUP DATABASE;')).toMatch(/^skipping datafile 4; already backed up 1 time\(s\)$/m);
  });

  it('BACKUP TABLESPACE is not optimized, and FORCE overrides optimization', () => {
    run('CONFIGURE RETENTION POLICY TO NONE;');
    run('ALTER TABLESPACE users READ ONLY;');
    run('BACKUP DATABASE;');
    expect(run('BACKUP TABLESPACE users;')).toContain(USERS_FILE);
    expect(run('BACKUP DATABASE FORCE;')).toContain(USERS_FILE);
  });

  it('V$DATAFILE keeps the checkpoint a read-only file had when it became read only', () => {
    run('ALTER TABLESPACE users READ ONLY;');
    lab.sql(lab.prod, 'ALTER SYSTEM CHECKPOINT;');
    const rows = lab.sql(lab.prod, 'SELECT file#, checkpoint_change# FROM v$datafile ORDER BY file#;');
    const checkpoints = new Map([...rows.matchAll(/^\s*(\d+)\s+(\d+)\s*$/gm)].map(match => [Number(match[1]), Number(match[2])]));
    expect(checkpoints.get(1)).toBeGreaterThan(0);
    expect(checkpoints.get(4)).toBeLessThan(checkpoints.get(1)!);
  });

  it('on a mounted database, a backup taken while the database was open is not identical', () => {
    run('BACKUP DATAFILE 4;');
    run('SHUTDOWN IMMEDIATE;');
    run('STARTUP MOUNT;');
    expect(run('BACKUP DATAFILE 4 NOT BACKED UP 1 TIMES;')).toContain(USERS_FILE);
    expect(run('BACKUP DATAFILE 4 NOT BACKED UP 1 TIMES;')).toMatch(/^skipping datafile 4; already backed up 1 time\(s\)$/m);
  });
});
