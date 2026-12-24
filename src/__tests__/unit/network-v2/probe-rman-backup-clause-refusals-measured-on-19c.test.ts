/**
 * BACKUP clauses the simulator accepted and ignored, measured on RMAN 19.3.0.0.0 (container ora19; first captured on 23.26.4, container ora, pty transcripts): `backup incremental level 7 database` stops after `Starting backup at` and the
 * channel with RMAN-03002 and RMAN-06011 `invalid level specified: 7` (the simulator ran a level 1); `backup database maxsetsize 1` stops with RMAN-06192 (the limit is 1 KB to 2048 GB) while MAXPIECESIZE after BACKUP is a syntax error (RMAN-00558), the option belongs to CONFIGURE CHANNEL; MAXSETSIZE with a valid size is accepted and now splits the backup like MAXPIECESIZE (before, the clause was ignored).
 * Discriminated with git stash on src/terminal: 2 of the 3 cases fall (the refusal case, which now also pins ENCRYPTED, COMPRESSED and CUMULATIVE); the valid MAXSETSIZE passes either way as far as acceptance goes and is the witness.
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

  it('MAXSETSIZE below 1 KB is RMAN-06192 and MAXPIECESIZE after BACKUP is a syntax error', () => {
    expect(text('BACKUP DATABASE MAXSETSIZE 1;')).toContain('RMAN-06192: maximum value for MAXPIECESIZE or MAXSETSIZE must be between 1 KB and 2048 GB');
    expect(text('BACKUP DATABASE ENCRYPTED;')).toContain('RMAN-07537: command only allowed in a container database');
    expect(text('BACKUP DATABASE COMPRESSED;')).toContain('RMAN-00558');
    expect(text('BACKUP DATAFILE 1 CUMULATIVE;')).toContain('RMAN-00558');
    expect(text('BACKUP DATABASE MAXPIECESIZE 1;')).toContain('RMAN-00558');
  });

  it('a channel MAXPIECESIZE splits a datafile backup as it does a database backup', () => {
    const shell = ReactiveRmanSubShell.create(lab.prod, ['target', '/']).subShell;
    shell.processLine('CONFIGURE CHANNEL DEVICE TYPE DISK MAXPIECESIZE 3M;');
    const pieces = shell.processLine('BACKUP DATAFILE 4;').output.filter(line => line.startsWith('piece handle='));
    expect(pieces.length).toBeGreaterThan(1);
  });

  it('WITNESS: a valid MAXSETSIZE is accepted', () => {
    const out = text('BACKUP DATABASE MAXSETSIZE 100G;');
    expect(out).toContain('Finished backup at');
    expect(out).not.toContain('RMAN-06192');
  });
});
