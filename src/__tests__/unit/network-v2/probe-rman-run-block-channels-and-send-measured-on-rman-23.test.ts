/**
 * Manual channels and SEND measured on RMAN 23.26.4 (container ora; 6 forms).
 * `allocate channel c1 device type disk;` outside a RUN block is a syntax error (`found "identifier": expecting one of: "for"`, the bad identifier is the channel name, column 18); inside `run { }` it prints
 * the two allocation lines ONCE, and the block releases a channel it did not release itself (`released channel: c1` after the last command); `send 'x'` with a channel prints `sent command to channel: c1`
 * for each channel, `send device type disk 'x'` and `send channel c1 'x'` select by device type or name. The simulator printed the allocation lines twice (command output and pool event), kept the channel after
 * the block, answered `unknown command` to a `send` with a channel, and let `allocate channel c1` outside a block through. A job run in the block names the allocated channel in its channel lines and announces no automatic channel (with several channels the first one runs the job, as on the Free edition, which runs nothing in parallel).
 * Discriminated with git stash on src/terminal: 3 of the 5 first cases fall; the jobs case, added with its change, falls alone before it; the two that pass either way are the explicit release (witness) and SEND with no channel (closed by an earlier change).
 * The lab turns CONTROLFILE AUTOBACKUP OFF: the measured outputs carry no autobackup, and 19c turns it ON by default (measured on RMAN 19.3.0.0.0).
 * RMAN 19.3 prints one blank line between the outputs of two commands of a block, after the allocation lines among them (measured on 19.3.0.0.0, probe-rman-run-block-autobackup-19c);
 * 23.26.4 printed none. The simulator announces 19.3, so the layout cases expect the blank line; where the Free edition's parallelism warning falls relative to it is not measured.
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
  run('CONFIGURE CONTROLFILE AUTOBACKUP OFF;');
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
    expect(out).toMatch(/channel c1: SID=\d+ device type=DISK\n\nsent command to channel: c1\nreleased channel: c1\s*$/);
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

describe('jobs in a RUN block use the allocated channel', () => {
  it('names it in every channel line and announces no automatic channel', () => {
    const out = run('RUN { ALLOCATE CHANNEL c1 DEVICE TYPE DISK; BACKUP DATAFILE 1; }');
    expect(out).toMatch(/allocated channel: c1\nchannel c1: SID=\d+ device type=DISK\n\nStarting backup at /);
    expect(out).toContain('channel c1: starting full datafile backup set');
    expect(out).toContain('channel c1: backup set complete');
    expect(out).not.toContain('ORA_DISK_1');
    expect(out).toMatch(/Finished backup at [^\n]*\n+released channel: c1\s*$/);
  });
});

describe('two allocated channels', () => {
  it('warn once about parallelism, run the job on the first channel and release only that one in the output', () => {
    const out = run('RUN { ALLOCATE CHANNEL c1 DEVICE TYPE DISK; ALLOCATE CHANNEL c2 DEVICE TYPE DISK; BACKUP VALIDATE DATAFILE 1; }');
    expect(out).toMatch(/allocated channel: c1\nchannel c1: SID=\d+ device type=DISK\n\n(?:RMAN-06908: warning: operation will not run in parallel on the allocated channels\nRMAN-06909: warning: parallelism require Enterprise Edition\n)?allocated channel: c2\nchannel c2: SID=\d+ device type=DISK\n\n(?:RMAN-06908[^\n]*\nRMAN-06909[^\n]*\n)?Starting backup at /);
    expect(out.match(/RMAN-06908/g)).toHaveLength(1);
    expect(out).toContain('channel c1: starting full datafile backup set');
    expect(out).not.toContain('channel c2: starting');
    expect(out).toMatch(/Finished backup at [^\n]*\n+released channel: c1\s*$/);
    expect(out).not.toContain('released channel: c2');
  });

  it('the warning is printed once per session', () => {
    run('RUN { ALLOCATE CHANNEL c1 DEVICE TYPE DISK; ALLOCATE CHANNEL c2 DEVICE TYPE DISK; }');
    expect(run('RUN { ALLOCATE CHANNEL c1 DEVICE TYPE DISK; ALLOCATE CHANNEL c2 DEVICE TYPE DISK; }')).not.toContain('RMAN-06908');
  });
});
