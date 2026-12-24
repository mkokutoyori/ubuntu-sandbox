/**
 * When the cron daemon runs its jobs. The simulated daemon ticked every 60 seconds counted from the moment the machine was switched on, so a machine
 * booted at 17:16:57 ran the job of 02:30 at 02:30:57. cron 3.0pl1-137 (Ubuntu 22.04, cron.c, cron_sleep) sleeps until the next minute and one more
 * second: "seconds_to_wait = (int)(target * SECONDS_PER_MINUTE - t) + 1", hence the hh:mm:01 of every real /var/log/syslog.
 *
 * 3 cases, 2 fall before the change. Passes either way: the WITNESS, one run per minute whatever the second of the boot.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { VirtualTimeScheduler, __setDefaultScheduler } from '@/events/Scheduler';

const BOOT = Date.UTC(2027, 0, 14, 17, 16, 57);

let scheduler: VirtualTimeScheduler;
let server: LinuxServer;

beforeEach(async () => {
  scheduler = new VirtualTimeScheduler();
  scheduler.setEpochOrigin(BOOT);
  __setDefaultScheduler(scheduler);
  server = new LinuxServer('linux-server', 'SRV', 0, 0);
  await server.executeCommand("echo '* * * * * root date +\\%T >> /tmp/runs' > /etc/cron.d/clock");
});

const runs = async (): Promise<string[]> => (await server.executeCommand('cat /tmp/runs')).trim().split('\n');

describe('the cron daemon wakes one second into the minute', () => {
  it('a machine booted at 17:16:57 runs its jobs at :01', async () => {
    scheduler.advance(130_000);
    expect(await runs()).toEqual(['17:17:01', '17:18:01', '17:19:01']);
  });

  it('the syslog line carries the same second', async () => {
    scheduler.advance(10_000);
    expect(await server.executeCommand('grep CMD /var/log/syslog')).toMatch(/17:17:01 \S+ CRON\[\d+\]: \(root\) CMD/);
  });

  it('WITNESS: one run per minute', async () => {
    scheduler.advance(10 * 60_000);
    expect(await runs()).toHaveLength(10);
  });
});
