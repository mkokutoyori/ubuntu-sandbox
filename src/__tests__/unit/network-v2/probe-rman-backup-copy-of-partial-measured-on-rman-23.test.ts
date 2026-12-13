/**
 * BACKUP COPY OF DATAFILE|TABLESPACE|DATABASE when only some of the files have an image copy, measured on RMAN 23.26.4 (container ora_scratch, copies of datafiles 7 and 11 taken with
 * BACKUP AS COPY, 8 forms, container removed afterwards): every file without a copy prints `no copy of datafile N found`; with at least one copy `COPY OF DATAFILE` and `COPY OF TABLESPACE`
 * back the found copies up and finish without a stack, with none they stop at RMAN-06587; `COPY OF DATABASE` with only some of the files copied prints the warnings, backs NOTHING up and
 * finishes without a stack (7 and 11 were left out of any set), with none at RMAN-06587. The simulator stopped at RMAN-06587 as soon as one file lacked a copy.
 * Not measured: why the database form differs (the copies of the other files may need to share a checkpoint), the order of the `including` lines (the real tool lists the largest file first,
 * the lab has no file where the size order and the number order differ, so it is not discriminated).
 * Discriminated with git stash on src/terminal: 3 of the 5 cases fall (datafile, tablespace and database with a partial set of copies); the two with no copy at all are witnesses that pass either way.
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
  for (const statement of ['SHUTDOWN IMMEDIATE', 'STARTUP MOUNT']) lab.sql(lab.prod, statement);
  const shell = ReactiveRmanSubShell.create(lab.prod, ['target', '/']).subShell;
  run = line => shell.processLine(line).output.join('\n');
});

describe('BACKUP COPY OF with a partial set of copies', () => {
  it('datafile: warns for the missing file and backs the found copy up', () => {
    run('BACKUP AS COPY DATAFILE 4 TAG C1;');
    const out = run('BACKUP COPY OF DATAFILE 4, 1 TAG B1;');
    expect(out).toContain('no copy of datafile 1 found');
    expect(out).toContain('including datafile copy of datafile 00004 in backup set');
    expect(out).not.toContain('RMAN-06587');
  });

  it('tablespace: same', () => {
    run('BACKUP AS COPY DATAFILE 4 TAG C1;');
    const out = run('BACKUP COPY OF TABLESPACE users, system TAG B2;');
    expect(out).toContain('no copy of datafile 1 found');
    expect(out).toContain('including datafile copy of datafile 00004 in backup set');
    expect(out).not.toContain('RMAN-06587');
  });

  it('database: warns and backs nothing up, without a stack', () => {
    run('BACKUP AS COPY DATAFILE 4 TAG C1;');
    const out = run('BACKUP COPY OF DATABASE TAG B3;');
    expect(out).toMatch(/no copy of datafile 1 found\nno copy of datafile 2 found\nno copy of datafile 3 found\nFinished backup at /);
    expect(out).not.toContain('RMAN-06587');
    expect(out).not.toContain('including datafile copy');
  });

  it('witness: a datafile with no copy at all stops at RMAN-06587', () => {
    const out = run('BACKUP COPY OF DATAFILE 1 TAG B4;');
    expect(out).toContain('no copy of datafile 1 found');
    expect(out).toContain('RMAN-06587: one or more datafile copies were not found');
  });

  it('witness: the database with no copy at all stops at RMAN-06587', () => {
    const out = run('BACKUP COPY OF DATABASE TAG B5;');
    expect(out).toContain('no copy of datafile 4 found');
    expect(out).toContain('RMAN-06587: one or more datafile copies were not found');
  });
});
