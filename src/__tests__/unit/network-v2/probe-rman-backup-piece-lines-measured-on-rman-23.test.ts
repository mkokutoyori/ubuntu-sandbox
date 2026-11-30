/*
 * Probe: lines the simulator left out of a BACKUP, measured on the real RMAN 23.26.4 (gvenzl/oracle-free container, `backup datafile 4 tag t1;` then `backup spfile;`):
 *   - `using target database control file instead of recovery catalog` right after the first `Starting backup at`, once per session and only without a recovery catalog;
 *   - `channel ORA_DISK_1: starting piece 1 at <date>` and `channel ORA_DISK_1: finished piece 1 at <date>` before the piece handle;
 *   - `comment=NONE` after the tag on the piece handle line.
 * Also measured: the second command of a session prints `using channel ORA_DISK_1` instead of allocating again. Not reproduced, listed in TODO.md: the autobackup block (`input datafile` lines have their own probe).
 *
 * Discriminated with git stash on src: the four first cases fell before the notice and piece lines were written; the channel case (last describe) falls without the reuse of the automatic channel, its witness (the first command allocates) passes either way. The count of one of the second case needs the notice.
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

describe('the lines of a BACKUP', () => {
  it('names the control file as the repository after the first Starting line', () => {
    const output = rman('BACKUP DATAFILE 4;');
    expect(output.indexOf('using target database control file instead of recovery catalog')).toBeGreaterThan(output.indexOf('Starting backup at'));
  });
  it('witness: says it once per session', () => {
    const output = rman('BACKUP DATAFILE 4;', 'BACKUP SPFILE;');
    expect(output.match(/using target database control file instead of recovery catalog/g)).toHaveLength(1);
  });
  it('writes starting piece and finished piece before the handle', () => {
    const output = rman('BACKUP DATAFILE 4;');
    const starting = output.search(/channel ORA_DISK_1: starting piece 1 at \d\d-[A-Z]{3}-\d\d/);
    const finished = output.search(/channel ORA_DISK_1: finished piece 1 at \d\d-[A-Z]{3}-\d\d/);
    expect(starting).toBeGreaterThan(-1);
    expect(finished).toBeGreaterThan(starting);
    expect(output.indexOf('piece handle=')).toBeGreaterThan(finished);
  });
  it('ends the handle line with comment=NONE', () => {
    expect(rman('BACKUP DATAFILE 4 TAG t1;')).toMatch(/piece handle=\S+ tag=T1 comment=NONE/);
  });
});

describe('the automatic channel of a session', () => {
  it('is allocated by the first command and only reused by the next ones, as on RMAN 23.26', () => {
    const output = rman('BACKUP DATAFILE 4;', 'BACKUP SPFILE;');
    expect(output.match(/allocated channel: ORA_DISK_1/g)).toHaveLength(1);
    expect(output.match(/channel ORA_DISK_1: SID=/g)).toHaveLength(1);
    expect(output.match(/using channel ORA_DISK_1/g)).toHaveLength(1);
  });
  it('witness: the first command allocates it', () => {
    expect(rman('BACKUP DATAFILE 4;')).toContain('allocated channel: ORA_DISK_1');
  });
});
