/*
 * Probe — reboot, poweroff, halt and shutdown read their options, and shutdown knows how to wait.
 *
 * Measured first: `shutdown --help`, `shutdown -c` and `shutdown +5` rebooted the machine at once; `poweroff` and `halt`
 * were "command not found" although their files were in /usr/sbin.
 *
 * Authority: systemd v249, src/systemctl/systemctl-compat-shutdown.c, systemctl-compat-halt.c, systemctl-sysv-compat.c
 * (parse_shutdown_time_spec), systemctl-logind.c (logind_schedule_shutdown).
 *
 * Discrimination (the probe run on the parent commit): 5 of the 6 cases fall. Passing either way, the WITNESS: `reboot`
 * brings the enabled services back.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';

let server: LinuxServer;
const run = (line: string): Promise<string> => server.executeCommand(line);

beforeEach(() => {
  server = new LinuxServer('linux-server', 'SRV', 0, 0);
  server.powerOn();
});

afterEach(() => { vi.useRealTimers(); });

describe('power commands', () => {
  it('WITNESS: reboot brings the enabled services back', async () => {
    await run('systemctl stop cron; reboot');
    expect(await run('systemctl is-active cron')).toBe('active');
  });

  it('--help only helps', async () => {
    await run('systemctl stop cron');
    expect((await run('shutdown --help')).split('\n')[0]).toBe('shutdown [OPTIONS...] [TIME] [WALL...]');
    expect((await run('poweroff --help')).split('\n').slice(0, 3)).toEqual(['poweroff [OPTIONS...]', '', '\x1b[0;1;39mPower off the system.\x1b[0m']);
    expect(await run('systemctl is-active cron')).toBe('inactive');
  });

  it('shutdown +5 waits five minutes and -c cancels', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
    await run('systemctl stop cron');
    expect(await run('shutdown -r +5')).toMatch(/^Reboot scheduled for \w{3} \d{4}-\d\d-\d\d \d\d:\d\d:\d\d UTC, use 'shutdown -c' to cancel\.$/);
    expect(await run('shutdown -c')).toBe('');
    vi.advanceTimersByTime(6 * 60_000);
    expect(await run('systemctl is-active cron')).toBe('inactive');
    await run('shutdown -r +5');
    vi.advanceTimersByTime(4 * 60_000);
    expect(await run('systemctl is-active cron')).toBe('inactive');
    vi.advanceTimersByTime(2 * 60_000);
    expect(await run('systemctl is-active cron')).toBe('active');
  });

  it('a time it cannot read is refused', async () => {
    expect(await run('shutdown demain; echo $?')).toBe('Failed to parse time specification: demain\n1');
    expect(await run('shutdown 25:00')).toBe('Failed to parse time specification: 25:00');
    expect(server.getIsPoweredOn()).toBe(true);
  });

  it('poweroff, halt and shutdown now switch the machine off', async () => {
    for (const command of ['poweroff', 'halt', 'shutdown now', 'systemctl poweroff']) {
      server.powerOn();
      await run(command);
      expect([command, server.getIsPoweredOn()]).toEqual([command, false]);
    }
  });

  it('systemctl rescue leaves the ordinary services aside, default brings them back', async () => {
    await run('systemctl rescue');
    expect(await run('systemctl is-active cron; systemctl is-system-running')).toBe('inactive\nmaintenance');
    await run('systemctl default');
    expect(await run('systemctl is-active cron')).toBe('active');
  });
});
