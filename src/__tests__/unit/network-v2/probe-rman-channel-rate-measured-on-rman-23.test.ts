/**
 * Channel RATE measured on RMAN 23.26.4 (throwaway container from the image of `ora`, `run { allocate channel c1 device type disk rate <r>; backup datafile 20; }` on a 10 MB file): after
 * `backup set complete, elapsed time: hh:mm:ss` the channel prints `channel c1: throttle time: h:mm:ss` (hour with ONE digit), and the elapsed time includes the throttle (rates 500k, 1m, 2m, 10m gave
 * throttle 14, 7, 4 and 1 seconds: the volume read divided by the rate). A channel without RATE prints no throttle line. The simulator parsed RATE and ignored it (rule 6).
 * Modelled: the throttle of a backup is the volume of its backup set divided by the rate, rounded up to the second. The real tool divides what it actually reads (used blocks, about 7 MB
 * for the 10 MB file); the cases first divided the whole file, which the storage could not size, and now divide the 3080192 bytes USERS occupies, since a backup set holds only the
 * occupied blocks (probe-rman-backup-set-holds-only-occupied-blocks). Applies to the RATE of an allocated channel and to CONFIGURE CHANNEL ... RATE.
 * Measured on the same file with `rate 1m`: VALIDATE DATAFILE and BACKUP VALIDATE DATAFILE throttle too (10 seconds for 10 MB: validation reads the whole file), while RESTORE DATAFILE and
 * RESTORE ... VALIDATE print no throttle line.
 * Discriminated with git stash on src/terminal: 5 of the 8 cases fall; the witnesses (no rate, no throttle line; restore and restore validate stay unthrottled) pass either way.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { buildRmanLab } from '../../support/rmanLab';
import { resetCounters, MACAddress } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { resetAllOracleInstances } from '@/terminal/commands/database';
import { ReactiveRmanSubShell } from '@/terminal/subshells/rman/ReactiveRmanSubShell';

let run: (line: string) => string;

beforeEach(async () => {
  resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); resetAllOracleInstances();
  const lab = await buildRmanLab();
  lab.sql(lab.prod, 'SELECT 1 FROM dual;');
  for (const statement of ['SHUTDOWN IMMEDIATE', 'STARTUP MOUNT']) lab.sql(lab.prod, statement);
  const shell = ReactiveRmanSubShell.create(lab.prod, ['target', '/']).subShell;
  run = line => shell.processLine(line).output.join('\n');
});

const seconds = (text: string): number => text.split(':').reduce((total, part) => total * 60 + Number(part), 0);

describe('channel RATE', () => {
  it('prints the throttle time with a one-digit hour and counts it in the elapsed time', () => {
    const out = run("run { allocate channel c1 device type disk rate 150k; backup datafile 4 tag 'RT1'; }");
    const throttle = /channel c1: throttle time: (\d:\d\d:\d\d)$/m.exec(out);
    expect(throttle).not.toBeNull();
    expect(seconds(throttle![1])).toBe(21);
    expect(seconds(/backup set complete, elapsed time: (\S+)/.exec(out)![1])).toBeGreaterThanOrEqual(21);
  });

  it('a slower rate throttles longer', () => {
    const fast = /throttle time: (\S+)/.exec(run("run { allocate channel c1 device type disk rate 2m; backup datafile 4 tag 'RT1'; }"))![1];
    const slow = /throttle time: (\S+)/.exec(run("run { allocate channel c2 device type disk rate 200k; backup datafile 4 tag 'RT2'; }"))![1];
    expect(seconds(slow)).toBeGreaterThan(seconds(fast));
  });

  it('applies the rate of CONFIGURE CHANNEL', () => {
    run('CONFIGURE CHANNEL DEVICE TYPE DISK RATE 300K;');
    const out = run("BACKUP DATAFILE 4 TAG RT3;");
    expect(seconds(/throttle time: (\S+)/.exec(out)![1])).toBe(11);
  });

  it('witness: a channel without RATE prints no throttle line', () => {
    expect(run("run { allocate channel c1 device type disk; backup datafile 4 tag 'RT0'; }")).not.toContain('throttle time');
  });
  it('throttles VALIDATE DATAFILE by the whole file', () => {
    const out = run("run { allocate channel c1 device type disk rate 10m; validate datafile 4; }");
    expect(seconds(/throttle time: (\S+)/.exec(out)![1])).toBe(10);
    expect(out.indexOf('validation complete')).toBeLessThan(out.indexOf('throttle time'));
  });

  it('throttles BACKUP VALIDATE DATAFILE', () => {
    const out = run("run { allocate channel c1 device type disk rate 10m; backup validate datafile 4; }");
    expect(out).toMatch(/backup set complete, elapsed time: \S+\nchannel c1: throttle time: 0:00:10/);
  });

  it('witness: RESTORE ... VALIDATE is not throttled', () => {
    run('BACKUP DATAFILE 4 TAG R0;');
    expect(run("run { allocate channel c1 device type disk rate 10m; restore datafile 4 validate; }")).not.toContain('throttle time');
  });

  it('witness: RESTORE is not throttled', () => {
    run('BACKUP DATAFILE 4 TAG R0;');
    expect(run("run { allocate channel c1 device type disk rate 10m; restore datafile 4; }")).not.toContain('throttle time');
  });
});
