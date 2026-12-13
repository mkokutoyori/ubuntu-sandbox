/**
 * BLOCKRECOVER forms, measured on RMAN 23.26.4 (container ora, FREE): `blockrecover datafile 7` with no block prints `Starting recover`, the channel lines, then RMAN-03002 and
 * `RMAN-05060: block specifier must be specified to recover block`; `blockrecover datafile 7 block 1 from backupset` runs like the form without the clause (`starting media recovery`,
 * `media recovery complete`). The simulator refused both as an unknown top-level verb. The lab's datafiles are 1 to 4, so the cases use datafile 1; the order of the file lookup and of the
 * block-specifier check for a file that does not exist was not measured (the simulator looks the file up first).
 * Discriminated with git stash on src/terminal: 3 of the 4 cases fall; the one that passes either way is `blockrecover datafile 1 block 1` (the existing form, witness that the lab recovers a block).
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { buildRmanLab, type RmanLab } from '../../support/rmanLab';
import { resetCounters, MACAddress } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { resetAllOracleInstances } from '@/terminal/commands/database';

let lab: RmanLab;
const batch = (line: string): string => lab.prod.executeShellCommandSync(`printf '${line.replace(/'/g, "'\\''").replace(/%/g, '%%')}\n' | rman target /`);

beforeEach(async () => {
  resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); resetAllOracleInstances();
  lab = await buildRmanLab();
  batch('backup database;');
});

describe('BLOCKRECOVER', () => {
  it('witness: blockrecover datafile 1 block 1 recovers', () => {
    expect(batch('blockrecover datafile 1 block 1;')).toContain('Finished recover at');
  });
  it('without a block specifier is RMAN-05060 after the channel lines', () => {
    const out = batch('blockrecover datafile 1;');
    expect(out).toContain('Starting recover at');
    expect(out).toContain('allocated channel: ORA_DISK_1');
    expect(out).toContain('RMAN-03002: failure of recover command at');
    expect(out).toContain('RMAN-05060: block specifier must be specified to recover block');
  });
  it.each(['blockrecover', 'recover'])('%s datafile 1 block 1 from backupset runs', (verb) => {
    const out = batch(`${verb} datafile 1 block 1 from backupset;`);
    expect(out).toContain('Finished recover at');
    expect(out).not.toContain('RMAN-01009');
  });
});
