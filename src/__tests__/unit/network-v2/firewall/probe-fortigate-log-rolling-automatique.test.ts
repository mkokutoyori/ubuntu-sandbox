/**
 * Measured on a freshly booted FortiOS 7.6.2 unit: `execute log ?` offers no delete, delete-all or roll, so the log disk rolls on its own, by size (max-log-file-size) and by schedule (roll-schedule, roll-time), and rolled files older than maximum-log-age are removed.
 * Before the fix the roller did not exist: all 5 cases fall (the witness included, as the roll was reachable only through the removed commands).
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { FortiGate } from '@/network/devices/firewall/vendors/fortios/FortiGate';
import { FortiShell } from '@/network/devices/firewall/vendors/fortios/FortiShell';
import { VirtualTimeScheduler, __setDefaultScheduler } from '@/events/Scheduler';

const DAY = 86_400_000;
let clock: VirtualTimeScheduler;

beforeEach(() => {
  clock = new VirtualTimeScheduler();
  __setDefaultScheduler(clock);
});

function lab(...settings: string[]) {
  const fw = new FortiGate('firewall-fortinet', 'FGT', 0, 0);
  const sh = new FortiShell(fw);
  sh.execute('config log disk setting');
  for (const line of settings) sh.execute(line);
  sh.execute('end');
  return { fw, sh };
}

const MINUTE = 60_000;
const log = (fw: FortiGate, at: number, padding = ''): void => {
  fw.getLogStore().append({ at, id: String(at), type: 'traffic', subtype: 'forward', level: 'notice', fields: { action: 'accept', msg: padding } });
};
const untilNextMidnight = (fw: FortiGate): number => DAY - (fw.now() % DAY);

describe('automatic log rolling', () => {
  it('rolls by schedule at roll-time, once a day', () => {
    const { fw } = lab('set roll-time 01:30');
    log(fw, fw.now());
    clock.advance(untilNextMidnight(fw) + 60 * MINUTE);
    expect(fw.getLogDisk().rolledCount('tlog')).toBe(0);
    clock.advance(40 * MINUTE);
    expect(fw.getLogDisk().rolledCount('tlog')).toBe(1);
    expect(fw.getLogStore().count()).toBe(0);
  });

  it('rolls a weekly schedule once a week', () => {
    const { fw } = lab('set roll-schedule weekly', 'set roll-time 00:00');
    log(fw, fw.now());
    clock.advance(untilNextMidnight(fw) + 5 * DAY);
    expect(fw.getLogDisk().rolledCount('tlog')).toBe(0);
    clock.advance(2 * DAY);
    expect(fw.getLogDisk().rolledCount('tlog')).toBe(1);
  });

  it('rolls as soon as the current file reaches max-log-file-size', () => {
    const { fw } = lab('set max-log-file-size 1');
    const padding = 'x'.repeat(2000);
    for (let index = 0; index < 900 && fw.getLogDisk().rolledCount('tlog') === 0; index++) log(fw, fw.now(), padding);
    expect(fw.getLogDisk().rolledCount('tlog')).toBe(1);
  });

  it('removes rolled files older than maximum-log-age', () => {
    const { fw } = lab('set maximum-log-age 2');
    fw.getLogDisk().roll('tlog', 100, fw.now());
    clock.advance(1 * DAY);
    expect(fw.getLogDisk().rolledCount('tlog')).toBe(1);
    clock.advance(3 * DAY);
    expect(fw.getLogDisk().rolledCount('tlog')).toBe(0);
  });

  it('answers a parse error to the commands the box does not have', () => {
    const { sh } = lab();
    expect(sh.execute('execute log roll')).toContain("command parse error before 'roll'");
    expect(sh.execute('execute log delete-all')).toContain("command parse error before 'delete-all'");
  });
});
