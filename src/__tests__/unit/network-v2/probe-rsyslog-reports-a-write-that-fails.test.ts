/**
 * rsyslogd says when it cannot write a file.
 *
 * Measured before the change, with a full disk: every message was lost and nothing said so, neither in the journal nor on
 * the console. rsyslog v8.2610.0 reports each failed write (runtime/stream.c, doWriteCall: "file '%s'[%d] write error - see
 * https://www.rsyslog.com/solving-rsyslog-write-errors/ for help OS error", with strerror) and the lost message
 * (runtime/action.c, handleActionExecResult), keeps the file open, does not suspend the action, and limits its own messages
 * to 100 per 60 seconds (runtime/rsconf.c, intMsgRateLimitItv and intMsgRateLimitBurst).
 *
 * Before the change 2 of the 3 cases fall. Passes either way: "writes again as soon as there is space" (non-regression).
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { VirtualTimeScheduler, __setDefaultScheduler } from '@/events/Scheduler';

let clock: VirtualTimeScheduler;
let server: LinuxServer;
const run = (command: string): Promise<string> => server.executeCommand(command);
const reports = async (): Promise<number> => Number(await run("journalctl -u rsyslog --no-pager | grep -c 'write error'"));

beforeEach(async () => {
  clock = new VirtualTimeScheduler();
  __setDefaultScheduler(clock);
  server = new LinuxServer('linux-server', 'SRV');
  server.powerOn();
  await run('fallocate -l $(df -B1 --output=avail / | tail -1) /root/big; for n in 512 256 128 64 32 16 8 4 2 1; do fallocate -l $n /root/pad$n; done');
});

describe('rsyslogd on a full disk', () => {
  it('names the file, its descriptor and the reason, then the lost message', async () => {
    await run('logger -p user.info lost');
    const journal = await run('journalctl -u rsyslog --no-pager');
    expect(journal).toContain("file '/var/log/syslog'[3] write error - see https://www.rsyslog.com/solving-rsyslog-write-errors/ for help OS error: "
      + 'No space left on device [v8.2610.0 try https://www.rsyslog.com/e/2027 ]');
    expect(journal).toMatch(/action 'action-\d+-builtin:omfile' \(module 'builtin:omfile'\) message lost, could not be processed\. /);
    expect(journal).not.toContain('suspended');
    expect(await run('ls -l /proc/$(pidof rsyslogd)/fd/3')).toMatch(/ -> \/var\/log\/syslog$/);
  });

  it('writes again as soon as there is space', async () => {
    await run('logger lost');
    await run('rm /root/big; logger kept');
    const written = await run('cat /var/log/syslog');
    expect(written).toContain('root: kept');
    expect(written).not.toContain('root: lost');
  });

  it('limits its own complaints to a hundred lines a minute', async () => {
    await run('logger lost');
    clock.advance(5_000);
    const first = await reports();
    expect(first).toBeGreaterThan(10);
    expect(first).toBeLessThanOrEqual(100);
    await run('logger lost-again');
    clock.advance(5_000);
    expect(await reports()).toBe(first);
  });
});
