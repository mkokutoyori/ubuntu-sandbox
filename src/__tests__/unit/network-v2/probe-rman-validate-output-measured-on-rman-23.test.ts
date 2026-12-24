/**
 * VALIDATE and BACKUP VALIDATE measured on RMAN 23.26.4 (container ora, no recovery catalog, pty transcripts). VALIDATE DATAFILE/TABLESPACE prints `starting validation of datafile`, `specifying datafile(s) for validation`,
 * one `input datafile file number=0000n name=<path>` per file, then `validation complete, elapsed time`, and only then `List of Datafiles` with, per file, the header row, the rule, the row, an indented
 * `File Name:` and the Block Type table (Data, Index, Other). VALIDATE BACKUPSET n prints `starting validation of datafile backup set`, `reading from backup piece`, `piece handle= tag=`, `restored backup piece 1`
 * and `validation complete`; an unknown set ends with RMAN-03002, RMAN-20215, RMAN-06159. BACKUP VALIDATE prints `starting full datafile backup set` and ends with `backup set complete`.
 * The counts of the Block Type table are not part of this capture: the layout is. They used to be pinned at Data 0 and Index 0, a simplification of the engine rather than a measure; they now
 * come from DBA_EXTENTS and DBA_FREE_SPACE, which probe-rman-validate-counts-the-blocks-the-dictionary-counts asserts.
 * Discriminated with git stash on src/terminal: all 5 cases fall; the `Starting validate at` banner asserted inside the first case is the part that passes either way (non-regression).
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
});

function text(line: string): string {
  const created = ReactiveRmanSubShell.create(lab.prod, ['target', '/']);
  return created.subShell.processLine(line).output.join('\n');
}

describe('VALIDATE output', () => {
  it('VALIDATE DATAFILE lists the inputs, then the completion line, then the report', () => {
    const out = text('VALIDATE DATAFILE 4;');
    expect(out).toMatch(/^Starting validate at /m);
    const order = ['starting validation of datafile', 'specifying datafile(s) for validation', 'input datafile file number=00004 name=', 'validation complete, elapsed time: 00:00:01', 'List of Datafiles']
      .map(needle => out.indexOf(needle));
    expect(order.every(i => i >= 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
  });

  it('the report carries the indented file name and the block type table', () => {
    const out = text('VALIDATE DATAFILE 4;');
    expect(out).toMatch(/File Status Marked Corrupt Empty Blocks Blocks Examined High SCN\n---- ------ -------------- ------------ --------------- ----------\n4 +OK +0 +\d+ +\d+ +\d+ *\n {2}File Name: \S+\n {2}Block Type Blocks Failing Blocks Processed\n {2}---------- -------------- ----------------\n {2}Data +0 +\d+ *\n {2}Index +0 +\d+ *\n {2}Other +0 +\d+ *\n\n/);
  });

  it('VALIDATE BACKUPSET prints the piece lines and no report', () => {
    text("BACKUP TABLESPACE USERS TAG 'T1';");
    const out = text('VALIDATE BACKUPSET 1;');
    expect(out).toMatch(/channel ORA_DISK_1: starting validation of datafile backup set\nchannel ORA_DISK_1: reading from backup piece \S+\nchannel ORA_DISK_1: piece handle=\S+ tag=T1\nchannel ORA_DISK_1: restored backup piece 1\nchannel ORA_DISK_1: validation complete, elapsed time: 00:00:01\n/);
    expect(out).not.toContain('List of Datafiles');
  });

  it('VALIDATE BACKUPSET of an unknown set ends with the three-line stack', () => {
    const out = text('VALIDATE BACKUPSET 999;');
    expect(out).toMatch(/RMAN-03002: failure of validate command at [^\n]+\nRMAN-20215: backup set not found\nRMAN-06159: error while looking up backup set/);
  });

  it('BACKUP VALIDATE reports a backup set, not a validation', () => {
    const out = text('BACKUP VALIDATE DATAFILE 4;');
    expect(out).toContain('channel ORA_DISK_1: starting full datafile backup set');
    expect(out).toContain('channel ORA_DISK_1: backup set complete, elapsed time: 00:00:01');
    expect(out).toMatch(/Finished backup at /);
  });
});
