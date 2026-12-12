/**
 * ALLOCATE CHANNEL FOR MAINTENANCE measured on RMAN 23.26.4 (container ora, two sessions of 16 and 21 commands): the first allocation prints `allocated channel: ORA_MAINT_DISK_1` and its SID line (and
 * `released channel: ORA_DISK_1` first when the automatic channel is open), the second one prints RMAN-06908 and RMAN-06909 once per session, `release channel;` prints one line per maintenance channel
 * and a second one is RMAN-03002 + RMAN-06474, CROSSCHECK / DELETE / CHANGE then run on the maintenance channels without announcing any channel, a BACKUP still allocates ORA_DISK_1, and
 * `allocate channel for maintenance;` is a syntax error that expects "device, type". The simulator answered `unknown command` to every form. DEVICE TYPE SBT (ORA-27211 on the real box) and
 * `allocate channel <name>` refused outside RUN are not built and stay in TODO.md.
 * Discriminated with git stash on src/terminal: 5 of the 6 cases fall; the witness (the automatic channel of a plain CROSSCHECK ARCHIVELOG) passes either way and proves the lab announces channels.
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

const session = (): ((line: string) => string) => {
  const shell = ReactiveRmanSubShell.create(lab.prod, ['target', '/']).subShell;
  return line => shell.processLine(line).output.join('\n');
};

describe('maintenance channels', () => {
  it('the first allocation names ORA_MAINT_DISK_1 and the second one warns about parallelism once', () => {
    const run = session();
    expect(run('ALLOCATE CHANNEL FOR MAINTENANCE DEVICE TYPE DISK;')).toMatch(/allocated channel: ORA_MAINT_DISK_1\nchannel ORA_MAINT_DISK_1: SID=\d+ device type=DISK$/);
    const second = run('ALLOCATE CHANNEL FOR MAINTENANCE DEVICE TYPE DISK;');
    expect(second).toMatch(/^RMAN-06908: warning: operation will not run in parallel on the allocated channels\nRMAN-06909: warning: parallelism require Enterprise Edition\nallocated channel: ORA_MAINT_DISK_2\n/);
    expect(run('ALLOCATE CHANNEL FOR MAINTENANCE DEVICE TYPE DISK;')).not.toContain('RMAN-06908');
  });

  it('RELEASE CHANNEL releases every maintenance channel and fails when none is left', () => {
    const run = session();
    run('ALLOCATE CHANNEL FOR MAINTENANCE DEVICE TYPE DISK;');
    run('ALLOCATE CHANNEL FOR MAINTENANCE DEVICE TYPE DISK;');
    expect(run('RELEASE CHANNEL;')).toBe('released channel: ORA_MAINT_DISK_1\nreleased channel: ORA_MAINT_DISK_2');
    expect(run('RELEASE CHANNEL;')).toContain('RMAN-06474: maintenance channels are not allocated');
  });

  it('a CROSSCHECK on maintenance channels announces no channel, and the automatic channel comes back after the release', () => {
    const run = session();
    run('ALLOCATE CHANNEL FOR MAINTENANCE DEVICE TYPE DISK;');
    expect(run('CROSSCHECK ARCHIVELOG ALL;')).not.toMatch(/ORA_DISK_1/);
    run('RELEASE CHANNEL;');
    expect(run('CROSSCHECK ARCHIVELOG ALL;')).toContain('allocated channel: ORA_DISK_1');
  });

  it('an allocation closes the automatic channel that was open', () => {
    const run = session();
    run('CROSSCHECK ARCHIVELOG ALL;');
    expect(run('ALLOCATE CHANNEL FOR MAINTENANCE DEVICE TYPE DISK;')).toMatch(/^released channel: ORA_DISK_1\nallocated channel: ORA_MAINT_DISK_1/);
  });

  it('the form without DEVICE TYPE is a syntax error at column 33', () => {
    const out = session()('ALLOCATE CHANNEL FOR MAINTENANCE;');
    expect(out).toContain('RMAN-01009: syntax error: found ";": expecting one of: "device, type"');
    expect(out).toContain('RMAN-01007: at line 1 column 33 file: standard input');
  });

  it('WITNESS: a plain CROSSCHECK ARCHIVELOG announces the automatic channel', () => {
    expect(session()('CROSSCHECK ARCHIVELOG ALL;')).toContain('allocated channel: ORA_DISK_1');
  });
});
