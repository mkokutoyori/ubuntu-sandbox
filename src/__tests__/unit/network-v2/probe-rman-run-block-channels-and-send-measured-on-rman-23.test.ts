/**
 * Manual channels and SEND measured on RMAN 23.26.4 (container ora; 6 forms).
 * `allocate channel c1 device type disk;` outside a RUN block is a syntax error (`found "identifier": expecting one of: "for"`, the bad identifier is the channel name, column 18); inside `run { }` it prints
 * the two allocation lines ONCE, and the block releases a channel it did not release itself (`released channel: c1` after the last command); `send 'x'` with a channel prints `sent command to channel: c1`
 * for each channel, `send device type disk 'x'` and `send channel c1 'x'` select by device type or name. The simulator printed the allocation lines twice (command output and pool event), kept the channel after
 * the block, answered `unknown command` to a `send` with a channel, and let `allocate channel c1` outside a block through. Jobs run in the block still use the automatic channel in the simulator (TODO.md).
 * Discriminated with git stash on src/terminal: 3 of the 5 cases fall; the two that pass either way are the explicit release (witness) and SEND with no channel (closed by an earlier change).
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { buildRmanLab, type RmanLab } from '../../support/rmanLab';
import { resetCounters, MACAddress } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { resetAllOracleInstances } from '@/terminal/commands/database';
import { ReactiveRmanSubShell } from '@/terminal/subshells/rman/ReactiveRmanSubShell';

let lab: RmanLab;
let run: (line: string) => string;

beforeEach(async () => {
  resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); resetAllOracleInstances();
  lab = await buildRmanLab();
  lab.sql(lab.prod, 'SELECT 1 FROM dual;');
  const shell = ReactiveRmanSubShell.create(lab.prod, ['target', '/']).subShell;
  run = line => shell.processLine(line).output.join('\n');
});

describe('manual channels', () => {
  it('ALLOCATE CHANNEL outside a RUN block is the identifier syntax error', () => {
    const out = run('ALLOCATE CHANNEL c1 DEVICE TYPE DISK;');
    expect(out).toContain('RMAN-01009: syntax error: found "identifier": expecting one of: "for"');
    expect(out).toContain('RMAN-01008: the bad identifier was: c1');
    expect(out).toContain('RMAN-01007: at line 1 column 18 file: standard input');
  });

  it('inside a RUN block the allocation lines are printed once and the block releases the channel', () => {
    const out = run('RUN { ALLOCATE CHANNEL c1 DEVICE TYPE DISK; SEND \'abc\'; }');
    expect(out.match(/allocated channel: c1/g)?.length).toBe(1);
    expect(out).toMatch(/channel c1: SID=\d+ device type=DISK\nsent command to channel: c1\nreleased channel: c1\s*$/);
  });

  it('SEND selects by device type or channel name', () => {
    expect(run("RUN { ALLOCATE CHANNEL c1 DEVICE TYPE DISK; SEND DEVICE TYPE DISK 'abc'; }")).toContain('sent command to channel: c1');
    expect(run("RUN { ALLOCATE CHANNEL c1 DEVICE TYPE DISK; SEND CHANNEL c1 'abc'; }")).toContain('sent command to channel: c1');
  });

  it('WITNESS: an explicit release is printed once', () => {
    const out = run('RUN { ALLOCATE CHANNEL c1 DEVICE TYPE DISK; RELEASE CHANNEL c1; }');
    expect(out.match(/released channel: c1/g)?.length).toBe(1);
  });

  it('SEND with no channel stays RMAN-06422', () => {
    expect(run("SEND 'abc';")).toContain('RMAN-06422: no channels found for SEND command');
  });
});
