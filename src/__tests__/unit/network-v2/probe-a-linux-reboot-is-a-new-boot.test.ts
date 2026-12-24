/**
 * MEASURED: after `reboot`, `uptime` went on counting, `last` showed one single
 * boot, `journalctl --list-boots` too, /proc/sys/kernel/random/boot_id did not
 * change, a file of /run (reboot-required among them) was still there, and four
 * ports without a DHCP server held the boot for four minutes.
 * AUTHORITY: systemd 249 (systemd-update-utmp: shutdown and boot records), proc(5)
 * for boot_id, file-hierarchy(7) for /run ("flushed at boot"), journald.conf(5) for
 * Storage=, systemd.network(5) (networkd acquires its leases in the background).
 * DISCRIMINATION: 6 of the 8 cases fall before. Pass either way: the WITNESS (the
 * enabled services run again) and a non-regression (no background job survives).
 */
import { describe, it, expect } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';

async function rebooted(before = 'true'): Promise<(command: string) => Promise<string>> {
  const server = new LinuxServer('linux-server', 'SRV', 0, 0);
  const run = async (command: string): Promise<string> => (await server.executeCommand(command)).trimEnd();
  await run(`${before}; sleep 600`);
  await run('reboot');
  return run;
}

describe('a reboot', () => {
  it('WITNESS: starts the enabled services again', async () => {
    expect(await (await rebooted())('systemctl is-active ssh cron rsyslog')).toBe('active\nactive\nactive');
  });

  it('starts the uptime again, within a minute', async () => {
    expect(await (await rebooted())('uptime')).toMatch(/ up 0 min, {2}1 user,/);
  });

  it('is recorded in wtmp: the shutdown, the boot, and the console login after it', async () => {
    const run = await rebooted();
    expect((await run('last -x')).split('\n').map((line) => line.slice(0, 21).trimEnd()).slice(0, 7)).toEqual([
      'root     tty1', 'runlevel (to lvl 5)', 'reboot   system boot', 'shutdown system down', 'root     tty1', 'runlevel (to lvl 5)', 'reboot   system boot',
    ]);
    expect(await run('last | grep -c "still logged in"')).toBe('1');
  });

  it('has its own boot id, in /proc and in the journal', async () => {
    const run = await rebooted('cat /proc/sys/kernel/random/boot_id > /root/before');
    const id = (await run('cat /proc/sys/kernel/random/boot_id')).replace(/-/g, '');
    expect(id).not.toBe((await run('cat /root/before')).replace(/-/g, ''));
    expect((await run('journalctl --list-boots --no-pager')).split('\n').map((line) => line.trim().split(/\s+/).slice(0, 2)).slice(1)).toEqual([['-1', expect.any(String)], ['0', id]]);
    expect(await run('journalctl -b --no-pager -o cat | head -1')).toMatch(/^Linux version 5\.15/);
    expect(await run('journalctl -b -1 --no-pager -o cat | tail -1')).toBe('Journal stopped');
  });

  it('loses the journal when it is kept in memory only', async () => {
    const run = await rebooted("mkdir -p /etc/systemd/journald.conf.d; printf '[Journal]\\nStorage=volatile\\n' > /etc/systemd/journald.conf.d/v.conf; systemctl restart systemd-journald; logger trace-perdue");
    expect(await run('journalctl --no-pager | grep -c trace-perdue')).toBe('0');
  });

  it('empties /run, so a restart that was required no longer is', async () => {
    const run = await rebooted("echo '*** System restart required ***' > /run/reboot-required");
    expect(await run('ls /run/reboot-required; test -s /run/sshd.pid && echo sshd')).toBe("ls: cannot access '/run/reboot-required': No such file or directory\nsshd");
  });

  it('kills what was running in the background', async () => {
    const run = await rebooted('sleep 100000 &');
    expect(await run('pgrep -c sleep')).toBe('0');
  });

  it('does not wait for a DHCP server that never answers', async () => {
    const run = await rebooted('date +%s > /root/before');
    expect(Number(await run('echo $(( $(date +%s) - $(cat /root/before) ))'))).toBeLessThan(600 + 60);
  });
});
