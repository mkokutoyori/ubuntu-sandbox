/**
 * An open file is the file, not its name.
 *
 * Measured before the change, on a server whose rsyslogd holds /var/log/syslog:
 *   - `rm /var/log/syslog` gave the space back at once, whereas the kernel keeps the blocks until the last
 *     descriptor is closed; what was logged afterwards was counted as lost and could not be read back;
 *   - /proc/PID/fd kept the old name after `mv`, and never said "(deleted)";
 *   - `lsof` listed no regular file but a deleted log, and accepted `+L1` without applying it
 *     (lsof 4.95.0: main.c case 'L', dnode.c SELNLINK, print.c NLINK column);
 *   - /proc/PID/fd showed lrwx------ for a file opened for writing only (Linux v5.15, fs/proc/fd.c);
 *   - `dd if=/dev/zero of=FILE` without count wrote nothing, and a copy larger than the free space wrote nothing either,
 *     whereas dd writes until ENOSPC (coreutils v8.32, src/dd.c iwrite and dd_copy);
 *   - logrotate.timer and logrotate.service (logrotate 3.19.0, examples/) were not installed: nothing rotated the logs.
 *
 * Before the change 11 of the 14 cases fall. Pass either way: "a hard link keeps the content" and "takes the lowest free
 * number again once reopened" (non-regression), and "dd with a count that fits" (witness of the dd lab).
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { VirtualTimeScheduler, __setDefaultScheduler } from '@/events/Scheduler';

const DAY_MS = 24 * 3600 * 1000;

let clock: VirtualTimeScheduler;
let server: LinuxServer;
const run = (command: string): Promise<string> => server.executeCommand(command);
const freeKib = async (): Promise<number> => Number((await run('df -k --output=avail / | tail -1')).trim());
const descriptorsOfRsyslog = (): Promise<string> => run('ls -l /proc/$(pidof rsyslogd)/fd');

beforeEach(() => {
  clock = new VirtualTimeScheduler();
  __setDefaultScheduler(clock);
  server = new LinuxServer('linux-server', 'SRV');
  server.powerOn();
});

describe('a file held open by a daemon', () => {
  it('follows a rename: the descriptor shows the new name and the next line goes there', async () => {
    await run('mv /var/log/syslog /var/log/syslog.old');
    await run('logger after-the-rename');
    expect(await run('cat /var/log/syslog.old')).toContain('after-the-rename');
    expect(await descriptorsOfRsyslog()).toMatch(/ -> \/var\/log\/syslog\.old$/m);
  });

  it('keeps its blocks after rm, and gives them back when the daemon reopens its files', async () => {
    await run('fallocate -l 1G /var/log/syslog');
    const full = await freeKib();
    await run('rm /var/log/syslog');
    expect(await freeKib()).toBe(full);
    expect(Number((await run('du -sk /var/log')).split(/\s/)[0])).toBeLessThan(1024 * 100);
    await run('systemctl kill -s HUP rsyslog');
    expect(await freeKib()).toBeGreaterThan(full + 1000 * 1000);
  });

  it('gives the blocks back when the daemon is stopped, and when the machine restarts', async () => {
    await run('fallocate -l 1G /var/log/syslog; rm /var/log/syslog');
    const held = await freeKib();
    await run('systemctl stop rsyslog.service syslog.socket');
    expect(await freeKib()).toBeGreaterThan(held + 1000 * 1000);
    await run('systemctl start rsyslog; logger again; fallocate -l 1G /var/log/syslog; rm /var/log/syslog');
    expect(await freeKib()).toBeLessThan(held + 1000);
    await run('reboot');
    clock.advance(120_000);
    expect(await freeKib()).toBeGreaterThan(held + 1000 * 1000);
  });

  it('is still readable and can be emptied through /proc/PID/fd', async () => {
    await run('logger before; rm /var/log/syslog; logger written-without-a-name');
    expect(await descriptorsOfRsyslog()).toMatch(/ 3 -> \/var\/log\/syslog \(deleted\)$/m);
    expect(await run('cat /proc/$(pidof rsyslogd)/fd/3')).toContain('written-without-a-name');
    await run('pid=$(pidof rsyslogd); fallocate -l 1G /proc/$pid/fd/3');
    const held = await freeKib();
    await run('pid=$(pidof rsyslogd); : > /proc/$pid/fd/3');
    expect(await freeKib()).toBeGreaterThan(held + 1000 * 1000);
  });

  it('a hard link keeps the content', async () => {
    await run('ln /var/log/syslog /root/copy; rm /var/log/syslog; logger through-the-other-name');
    expect(await run('cat /root/copy')).toContain('through-the-other-name');
  });

  it('shows a write-only descriptor as l-wx------', async () => {
    expect(await descriptorsOfRsyslog()).toMatch(/^l-wx------ .* 3 -> \/var\/log\/syslog$/m);
  });

  it('takes the lowest free number again once reopened', async () => {
    await run('systemctl kill -s HUP rsyslog; logger again');
    expect(await descriptorsOfRsyslog()).toMatch(/ 3 -> \/var\/log\/syslog$/m);
  });
});

describe('lsof', () => {
  it('lists the regular files a process holds, and finds the holder of a file', async () => {
    expect(await run('lsof /var/log/auth.log')).toMatch(/^COMMAND .*NODE NAME\nrsyslogd +\d+ syslog +\d+w +REG .* \/var\/log\/auth\.log$/);
  });

  it('+L1 keeps only the files without a name, with their link count', async () => {
    expect(await run('lsof +L1; echo "rc $?"')).toBe('rc 1');
    await run('rm /var/log/syslog');
    const lines = (await run('lsof +L1')).split('\n');
    expect(lines).toHaveLength(2);
    expect(lines[0]).toMatch(/SIZE\/OFF NLINK NODE NAME$/);
    expect(lines[1]).toMatch(/ REG +8,1 +\d+ +0 +\d+ \/var\/log\/syslog \(deleted\)$/);
  });

  it('refuses a number after -L', async () => {
    expect(await run('lsof -L1 2>&1 | head -1')).toBe('lsof: no number may follow -L');
  });
});

describe('dd fills the disk', () => {
  it('writes until there is no space left when nothing limits it', async () => {
    const out = await run('dd if=/dev/zero of=/root/big bs=1M');
    expect(out).toMatch(/^dd: error writing '\/root\/big': No space left on device\n(\d+)\+0 records in\n\d+\+0 records out\n/);
    expect(await freeKib()).toBe(0);
    expect(await run('echo x > /root/one; echo "rc $?"')).toBe('bash: echo: write error: No space left on device\nrc 1');
  });

  it('dd with a count that fits copies exactly that', async () => {
    expect(await run('dd if=/dev/zero of=/root/ten bs=1M count=10 2>&1 | head -2')).toBe('10+0 records in\n10+0 records out');
    expect((await run('stat -c %s /root/ten')).trim()).toBe('10485760');
  });
});

describe('logrotate.timer', () => {
  it('is installed, enabled, and triggers logrotate.service every day', async () => {
    expect((await run('systemctl is-enabled logrotate.timer')).trim()).toBe('enabled');
    expect(await run('systemctl list-timers logrotate.timer')).toMatch(/logrotate\.timer logrotate\.service/);
    expect((await run('dpkg -S /lib/systemd/system/logrotate.timer')).trim()).toBe('logrotate: /lib/systemd/system/logrotate.timer');
  });

  it('really rotates: once the next Sunday is over the weekly logs have their .1', async () => {
    await run('logger first-week');
    const weekday = Number(await run('date +%w'));
    const SATURDAY = 6;
    const daysUntilASundayAfterTheFirstRun = weekday === SATURDAY ? 9 : 8 - weekday;
    clock.advance(daysUntilASundayAfterTheFirstRun * DAY_MS);
    expect(await run('cat /var/log/syslog.1')).toContain('first-week');
    expect(await run('cat /var/lib/logrotate/status')).toMatch(/^logrotate state -- version 2$/m);
  });
});
