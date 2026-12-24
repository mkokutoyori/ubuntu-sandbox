/**
 * Power off, power on and reboot of a Linux machine, ported from systemd 249:
 * src/systemctl/systemctl-compat-halt.c, systemctl-compat-shutdown.c,
 * systemctl-logind.c, src/login/logind-dbus.c, src/core/job.c and target.c.
 * Measured before the change: `reboot` left boot_id, uptime, wtmp, /run and
 * the kernel parameters untouched, `shutdown` with any argument rebooted in
 * silence, `poweroff` and `halt` did not exist.
 *
 * 12 of the 14 cases fall on the parent commit. The two that pass either way
 * are non-regressions: "restarts only the enabled services" and "runs the
 * @reboot entries".
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { Cable } from '@/network/hardware/Cable';

const BOOT_ID = 'cat /proc/sys/kernel/random/boot_id';

describe('a Linux machine really stops and really starts', () => {
  let server: LinuxServer;
  const run = (command: string): Promise<string> => server.executeCommand(command);

  beforeEach(() => {
    server = new LinuxServer('linux-server', 'srv');
  });

  it('gives each boot its own identifier and its own journal', async () => {
    const first = (await run(BOOT_ID)).trim();
    await run('systemctl reboot');
    const second = (await run(BOOT_ID)).trim();
    expect(second).not.toBe(first);
    const boots = (await run('journalctl --list-boots')).trim().split('\n').slice(1);
    expect(boots.map((line) => line.trim().split(/\s+/).slice(0, 2))).toEqual([
      ['-1', first.replace(/-/g, '')], ['0', second.replace(/-/g, '')],
    ]);
  });

  it('writes the end of the previous boot as systemd does', async () => {
    await run('systemctl reboot');
    const journal = await run('journalctl -b -1 -o cat');
    expect(journal).toContain('System is rebooting.');
    expect(journal.trim().split('\n').slice(-7)).toEqual([
      'Reached target Unmount All Filesystems.', 'Reached target System Shutdown.', 'Reached target Late Shutdown Services.',
      'Finished System Reboot.', 'Reached target System Reboot.', 'Shutting down.', 'Journal stopped',
    ]);
  });

  it('names a timer by its own name when it stops', async () => {
    await run('systemctl reboot');
    const journal = await run('journalctl -b -1 -o cat');
    expect(journal).toContain('apt-daily.timer: Deactivated successfully.\nStopped Daily apt download activities.');
    expect(journal).not.toContain('.timer.service');
    expect(journal).not.toContain('Stopping Daily apt download activities...');
  });

  it('forgets what lived in memory and keeps what was on disk', async () => {
    await run('touch /run/volatile /tmp/scratch /root/kept; sysctl -w net.ipv4.ip_forward=1; mount -t tmpfs tmpfs /mnt; iptables -A INPUT -p tcp --dport 81 -j DROP');
    await run('nohup sleep 1000 &');
    await run('reboot');
    expect(await run('ls /run/volatile /tmp/scratch 2>&1')).toContain("cannot access '/run/volatile'");
    expect(await run('ls /tmp/scratch 2>&1')).toContain("cannot access '/tmp/scratch'");
    expect((await run('ls /root/kept')).trim()).toBe('/root/kept');
    expect(await run('cat /proc/sys/net/ipv4/ip_forward')).toContain('0');
    expect((await run('findmnt /mnt')).trim()).toBe('');
    expect(await run('iptables -S INPUT')).not.toContain('--dport 81');
    expect((await run('pgrep sleep')).trim()).toBe('');
  });

  it('restarts only the enabled services', async () => {
    await run('systemctl start nginx');
    await run('systemctl disable nginx');
    await run('reboot');
    expect((await run('systemctl is-active nginx')).trim()).toBe('inactive');
    expect((await run('systemctl is-active ssh')).trim()).toBe('active');
  });

  it('records the shutdown and the boot in wtmp', async () => {
    await run('reboot');
    const last = (await run('last -x')).split('\n').map((line) => line.split(/\s+/)[0]);
    expect(last.filter((word) => word === 'reboot')).toHaveLength(2);
    expect(last.filter((word) => word === 'shutdown')).toHaveLength(1);
  });

  it('leaves no shutdown record after a power cut', async () => {
    server.powerOff();
    server.powerOn();
    const last = await run('last -x');
    expect(last).toContain('crash');
    expect(last).not.toContain('shutdown system down');
    expect(await run('journalctl -b -1 -o cat')).not.toContain('Shutting down.');
  });

  it('boots in seconds when no cable is plugged', async () => {
    await run('reboot');
    expect(await run('uptime')).toContain('up 0 min');
  });

  it('switches the machine off', async () => {
    for (const command of ['poweroff', 'halt', 'shutdown now', 'shutdown -h now', 'systemctl poweroff']) {
      await run(command);
      expect(server.getIsPoweredOn(), command).toBe(false);
      server.powerOn();
    }
  });

  it('schedules a shutdown and cancels it', async () => {
    expect(await run('shutdown -r +10 maintenance')).toMatch(/^Reboot scheduled for .*, use 'shutdown -c' to cancel\.$/m);
    expect(await run('cat /run/systemd/shutdown/scheduled')).toMatch(/^USEC=\d+\nWARN_WALL=1\nMODE=reboot\nWALL_MESSAGE=maintenance/);
    await run('shutdown -c');
    expect(await run('ls /run/systemd/shutdown/scheduled 2>&1')).toContain('No such file or directory');
    expect(server.getIsPoweredOn()).toBe(true);
  });

  it('refuses a time it cannot read', async () => {
    expect((await run('shutdown 99:99')).trim()).toBe('Failed to parse time specification: 99:99');
  });

  it('runs the @reboot entries', async () => {
    await run("echo '@reboot touch /root/booted' | crontab -");
    await run('reboot');
    expect((await run('ls /root/booted')).trim()).toBe('/root/booted');
  });

  it('gives the open terminal a new login shell', async () => {
    const pc = new LinuxPC('linux-pc', 'pc');
    const terminal = pc.openShellSession({ user: 'user' });
    await pc.executeCommandInSession('cd /tmp; NAME=kept; sudo reboot', terminal);
    expect((await pc.executeCommandInSession('echo "[$NAME] $PWD"', terminal)).trim()).toBe('[] /home/user');
    expect((await pc.executeCommandInSession('ps -o comm= -p $$', terminal)).trim()).toBe('bash');
  });

  it('keeps the address and still answers the network', async () => {
    const pc = new LinuxPC('linux-pc', 'pc');
    new Cable('c').connect(pc.getPort('eth0')!, server.getPort('eth0')!);
    await pc.executeCommand('sudo ip addr add 10.0.0.1/24 dev eth0');
    await run('ip addr add 10.0.0.2/24 dev eth0');
    expect(await pc.executeCommand('ping -c 1 10.0.0.2')).toContain(' 0% packet loss');
    await run('poweroff');
    expect(await pc.executeCommand('ping -c 1 -W 1 10.0.0.2')).toContain('100% packet loss');
    server.powerOn();
    expect(await pc.executeCommand('ping -c 1 10.0.0.2')).toContain(' 0% packet loss');
  });
});
