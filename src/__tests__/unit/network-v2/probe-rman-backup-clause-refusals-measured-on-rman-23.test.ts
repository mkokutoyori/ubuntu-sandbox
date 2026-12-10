/**
 * BACKUP clauses the simulator accepted and ignored, measured on RMAN 23.26.4 (container ora, pty transcripts): `backup incremental level 7 database` stops after `Starting backup at` and the
 * channel with RMAN-03002 and RMAN-06011 `invalid level specified: 7` (the simulator ran a level 1); `backup database maxsetsize 1` and the same with MAXPIECESIZE stop with RMAN-06192 (the limit
 * is 1 KB to 2048 GB); MAXSETSIZE with a valid size is accepted and now splits the backup like MAXPIECESIZE (before, the clause was ignored).
 * Discriminated with git stash on src/terminal: 2 of the 3 cases fall; the valid MAXSETSIZE passes either way as far as acceptance goes and is the witness.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { buildRmanLab, type RmanLab } from '../../support/rmanLab';
import { resetCounters, MACAddress } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { resetAllOracleInstances } from '@/terminal/commands/database';
import { ReactiveRmanSubShell } from '@/terminal/subshells/rman/ReactiveRmanSubShell';

let lab: RmanLab;

beforeEach(async () => {
  resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); resetAllOracleInstances();
  lab = await buildRmanLab();
  lab.sql(lab.prod, 'SELECT 1 FROM dual;');
  for (const statement of ['SHUTDOWN IMMEDIATE', 'STARTUP MOUNT']) lab.sql(lab.prod, statement);
});

const text = (line: string): string => ReactiveRmanSubShell.create(lab.prod, ['target', '/']).subShell.processLine(line).output.join('\n');

describe('BACKUP clauses that are refused', () => {
  it('INCREMENTAL LEVEL 7 is RMAN-06011', () => {
    const out = text('BACKUP INCREMENTAL LEVEL 7 DATABASE;');
    expect(out).toMatch(/^Starting backup at \S+\n/);
    expect(out).toMatch(/RMAN-03002: failure of backup command at \S+ \S+\nRMAN-06011: invalid level specified: 7$/);
    expect(out).not.toContain('starting incremental level');
  });

  it('MAXSETSIZE and MAXPIECESIZE below 1 KB are RMAN-06192', () => {
    expect(text('BACKUP DATABASE MAXSETSIZE 1;')).toContain('RMAN-06192: maximum value for MAXPIECESIZE or MAXSETSIZE must be between 1 KB and 2048 GB');
    expect(text('BACKUP DATABASE MAXPIECESIZE 1;')).toContain('RMAN-06192');
  });

  it('WITNESS: a valid MAXSETSIZE is accepted', () => {
    const out = text('BACKUP DATABASE MAXSETSIZE 100M;');
    expect(out).toContain('Finished backup at');
    expect(out).not.toContain('RMAN-06192');
  });
});
