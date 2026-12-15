/*
 * Probe: the lines of BACKUP AS COPY. Measured on the real RMAN 23.26.4 (gvenzl/oracle-free container, `backup as copy datafile 4;`): no backup set is announced, each file gets
 * `channel ORA_DISK_1: starting datafile copy`, `input datafile file number=00004 name=<path>`, `output file name=<copy> tag=<TAG> RECID=<n> STAMP=<n>` and
 * `channel ORA_DISK_1: datafile copy complete, elapsed time: hh:mm:ss`. The simulator wrote `starting full datafile backup set`, `specifying datafile(s) in backup set`, a `piece handle=`
 * line and `backup set complete`, which belong to a backup set. A copy of one file per datafile keeps its own set of lines. The plain BACKUP DATAFILE keeps the backup-set layout.
 *
 * The same change lets BACKUP AS COPY DATAFILE|TABLESPACE take TAG and FORMAT clauses, which the plain BACKUP DATAFILE already accepted and the AS COPY patterns refused (`unknown command`).
 *
 * Discriminated with git stash on src: 4 of 5 fall before the fix; the witness (a plain backup still says `backup set complete`) passes either way.
 
 * The lab turns CONTROLFILE AUTOBACKUP OFF: the measured outputs carry no autobackup, and 19c turns it ON by default (measured on RMAN 19.3.0.0.0).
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
  lab.rman(lab.prod, 'CONNECT TARGET /;\nCONFIGURE CONTROLFILE AUTOBACKUP OFF;');
});

const rman = (...lines: string[]): string => lab.rman(lab.prod, ['CONNECT TARGET /;', ...lines].join('\n'));

describe('the lines of BACKUP AS COPY', () => {
  it('announces a datafile copy, not a backup set', () => {
    const output = rman('BACKUP AS COPY DATAFILE 4;');
    expect(output).toContain('channel ORA_DISK_1: starting datafile copy');
    expect(output).not.toContain('backup set');
    expect(output).not.toContain('piece handle=');
  });
  it('names the input file and the output copy with its RECID and STAMP', () => {
    const output = rman('BACKUP AS COPY DATAFILE 4 TAG t1;');
    expect(output).toMatch(/input datafile file number=00004 name=\/\S+\noutput file name=\S+ tag=T1 RECID=\d+ STAMP=\d+\n/);
  });
  it('ends the file with the copy completion line', () => {
    expect(rman('BACKUP AS COPY DATAFILE 4;')).toMatch(/channel ORA_DISK_1: datafile copy complete, elapsed time: \d\d:\d\d:\d\d/);
  });
  it('repeats the three lines for every datafile of a database copy', () => {
    const output = rman('BACKUP AS COPY DATABASE;');
    const files = output.match(/input datafile file number=\d{5}/g)!.length;
    expect(files).toBeGreaterThan(1);
    expect(output.match(/output file name=/g)).toHaveLength(files);
    expect(output.match(/starting datafile copy/g)).toHaveLength(files);
  });
  it('witness: a plain backup keeps the backup set layout', () => {
    const output = rman('BACKUP DATAFILE 4;');
    expect(output).toContain('backup set complete');
    expect(output).toContain('piece handle=');
  });
});
