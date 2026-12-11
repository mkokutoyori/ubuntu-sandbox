/**
 * CONFIGURE DEVICE TYPE DISK BACKUP TYPE measured on RMAN 23.26.4 (container ora, 22 forms, configuration cleared in the same batch): `... backup type to compressed backupset` is shown as
 * `CONFIGURE DEVICE TYPE DISK BACKUP TYPE TO COMPRESSED BACKUPSET PARALLELISM 1;` (the clause typed first comes first; `parallelism 2 backup type to backupset` shows PARALLELISM first), and it decides
 * the default of BACKUP DATABASE|TABLESPACE|DATAFILE: `starting compressed full datafile backup set` and Compressed YES in LIST BACKUP, `backup as backupset` overriding it; `... backup type to copy`
 * makes the same statements write image copies (`starting datafile copy`), `backup as backupset` overriding it. The simulator refused the BACKUP TYPE form without PARALLELISM first and never read the type.
 * `configure device type sbt ...` is no longer stored on the disk line (it is refused until the SBT_TAPE line exists, TODO.md).
 * Discriminated with git stash on src/terminal: 4 of the 6 cases fall; the CLEAR case and the witness (the default is a plain backup set) pass either way.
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

describe('the configured backup type', () => {
  it('is rendered in the order it was typed', () => {
    expect(run('CONFIGURE DEVICE TYPE DISK BACKUP TYPE TO COMPRESSED BACKUPSET;')).toContain('CONFIGURE DEVICE TYPE DISK BACKUP TYPE TO COMPRESSED BACKUPSET PARALLELISM 1;');
    expect(run('CONFIGURE DEVICE TYPE DISK PARALLELISM 2 BACKUP TYPE TO BACKUPSET;')).toContain('CONFIGURE DEVICE TYPE DISK PARALLELISM 2 BACKUP TYPE TO BACKUPSET;');
    expect(run('SHOW DEVICE TYPE;')).toContain('CONFIGURE DEVICE TYPE DISK PARALLELISM 2 BACKUP TYPE TO BACKUPSET;');
  });

  it('COMPRESSED BACKUPSET compresses a plain BACKUP, AS BACKUPSET does not', () => {
    run('CONFIGURE DEVICE TYPE DISK BACKUP TYPE TO COMPRESSED BACKUPSET;');
    expect(run('BACKUP DATAFILE 4 TAG C1;')).toContain('starting compressed full datafile backup set');
    expect(run('LIST BACKUP SUMMARY TAG C1;')).toMatch(/\d+ +B +F +A +DISK +\S+ +1 +1 +YES +C1/);
    const plain = run('BACKUP AS BACKUPSET DATAFILE 4 TAG C2;');
    expect(plain).toContain('starting full datafile backup set');
    expect(plain).not.toContain('compressed');
  });

  it('COPY turns BACKUP DATAFILE and TABLESPACE into image copies, AS BACKUPSET restores the set', () => {
    run('CONFIGURE DEVICE TYPE DISK BACKUP TYPE TO COPY;');
    expect(run('BACKUP DATAFILE 4 TAG K1;')).toContain('starting datafile copy');
    expect(run('BACKUP TABLESPACE USERS TAG K2;')).toContain('starting datafile copy');
    expect(run('LIST COPY;')).toContain('Tag: K1');
    expect(run('BACKUP AS BACKUPSET DATAFILE 4 TAG K3;')).toContain('starting full datafile backup set');
  });

  it('CLEAR puts the type and the order back', () => {
    run('CONFIGURE DEVICE TYPE DISK BACKUP TYPE TO COPY;');
    run('CONFIGURE DEVICE TYPE DISK CLEAR;');
    expect(run('SHOW DEVICE TYPE;')).toContain('CONFIGURE DEVICE TYPE DISK PARALLELISM 1 BACKUP TYPE TO BACKUPSET; # default');
    expect(run('BACKUP DATAFILE 4 TAG D1;')).toContain('starting full datafile backup set');
  });

  it('a TAPE device type is not stored on the disk line', () => {
    expect(run('CONFIGURE DEVICE TYPE SBT PARALLELISM 1;')).not.toContain('successfully stored');
    expect(run('SHOW DEVICE TYPE;')).toContain('CONFIGURE DEVICE TYPE DISK PARALLELISM 1 BACKUP TYPE TO BACKUPSET; # default');
  });

  it('WITNESS: the default is a plain backup set', () => {
    const out = run('BACKUP DATAFILE 4 TAG W1;');
    expect(out).toContain('starting full datafile backup set');
    expect(out).not.toContain('compressed');
  });
});
