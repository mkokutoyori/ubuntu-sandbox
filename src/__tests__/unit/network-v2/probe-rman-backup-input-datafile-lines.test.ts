/*
 * Probe: the lines that name the files of a BACKUP. Measured on the real RMAN 23.26.4 (gvenzl/oracle-free container, `backup datafile 4 tag t1;`): after
 * `channel ORA_DISK_1: starting full datafile backup set` and `channel ORA_DISK_1: specifying datafile(s) in backup set` comes one
 * `input datafile file number=00004 name=<path>` line per file, and no `backing up database` / `datafile 4` wording. The simulator wrote `starting full datafile 4 backup set`,
 * `specifying datafile 4` and, for a database, `backing up database`, and never named a file path. BACKUP AS COPY keeps its own layout (`starting datafile copy`), not reproduced yet.
 *
 * Discriminated with git stash on src: 3 of 5 fall before the fix; the two cases that name no datafile (SPFILE, ARCHIVELOG) are witnesses and pass either way.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { buildRmanLab, type RmanLab } from '../../support/rmanLab';
import { resetCounters, MACAddress } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { resetAllOracleInstances } from '@/terminal/commands/database';

let lab: RmanLab;

beforeEach(async () => {
  resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); resetAllOracleInstances();
  lab = await buildRmanLab();
  lab.sql(lab.prod, 'SELECT 1 FROM dual;');
});

const rman = (...lines: string[]): string => lab.rman(lab.prod, ['CONNECT TARGET /;', ...lines].join('\n'));

describe('the files of a BACKUP are named', () => {
  it('BACKUP DATAFILE 4 lists that file after the generic specifying line', () => {
    const output = rman('BACKUP DATAFILE 4;');
    expect(output).toContain('channel ORA_DISK_1: starting full datafile backup set');
    expect(output).toContain('channel ORA_DISK_1: specifying datafile(s) in backup set');
    expect(output).toMatch(/input datafile file number=00004 name=\/\S+\n/);
    expect(output).not.toContain('specifying datafile 4');
  });
  it('BACKUP DATABASE lists every datafile and no longer says `backing up database`', () => {
    const output = rman('BACKUP DATABASE;');
    expect(output.match(/input datafile file number=\d{5} name=/g)!.length).toBeGreaterThan(1);
    expect(output).not.toContain('backing up database');
  });
  it('the paths are the ones V$DATAFILE reports', () => {
    const output = rman('BACKUP DATAFILE 4;');
    const path = /\/\S+/.exec(lab.sql(lab.prod, 'SELECT name FROM v$datafile WHERE file# = 4;'))![0];
    expect(output).toContain(`input datafile file number=00004 name=${path}`);
  });
  it('BACKUP SPFILE names no datafile', () => {
    expect(rman('BACKUP SPFILE;')).not.toContain('input datafile');
  });
  it('witness: BACKUP ARCHIVELOG names no datafile either', () => {
    expect(rman('BACKUP ARCHIVELOG ALL;')).not.toContain('input datafile');
  });
});
