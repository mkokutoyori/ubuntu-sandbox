/**
 * The System V side of Ubuntu 22.04: /etc/init.d, the rcN.d links, /lib/lsb and the synchronisation of `systemctl enable`.
 *
 * Measured before the change on a new `linux-server`: /etc/init.d held only init.ohasd, /etc/rc?.d, /lib/lsb, /lib/init,
 * getopt and update-rc.d were absent, `systemctl enable ssh` wrote only the unit links (and on standard output),
 * `service --status-all` listed every unit of the manager, timers and targets included, and an option written before the
 * verb (`systemctl -p LoadState --value show ssh`) printed the list of units.
 *
 * Sources: the 22.04 cloud image listing (24 of the scripts below or their siblings, sizes and modes compared), and the
 * texts of the packages of archive.ubuntu.com: openssh-server 1:8.9p1-3ubuntu0.18, cron 3.0pl1-137ubuntu3,
 * init-system-helpers 1.62 (update-rc.d, service), lsb-base 11.1.0ubuntu4 (init-functions), systemd 249.11-0ubuntu3.23
 * (systemd-sysv-install, init-functions.d/40-systemd), sysvinit-utils 3.01-1ubuntu1 (init-d-script, vars.sh);
 * systemd v249 src/systemctl/systemctl-sysv-compat.c and systemctl-enable.c; util-linux v2.37.2 misc-utils/getopt.c;
 * dpkg 1.21.1 utils/start-stop-daemon.c;
 * OpenSSH V_8_9_P1 sshd.c (usage).
 *
 * 20 of the 21 cases fall on the parent commit. The one that passes either way is the WITNESS: ssh.service is active and
 * its unit file is on the disk, so the lab is a working systemd machine.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { MACAddress, resetCounters } from '@/network/core/types';

let server: LinuxServer;
const run = (command: string): Promise<string> => server.executeCommand(command);
const linesOf = async (command: string): Promise<string[]> => (await run(command)).trimEnd().split('\n');

beforeEach(() => {
  resetCounters();
  resetDeviceCounters();
  MACAddress.resetCounter();
  server = new LinuxServer('linux-server', 'S1', 0, 0);
});

const INSTALL = '/lib/systemd/systemd-sysv-install';
const synchronizing = (verb: string, name: string): string[] => [
  `Synchronizing state of ${name}.service with SysV service script with ${INSTALL}.`, `Executing: ${INSTALL} ${verb} ${name}`,
];

describe('the files of the packages', () => {
  it('WITNESS: the machine runs systemd and its ssh.service', async () => {
    expect(await run('systemctl is-active ssh; test -f /lib/systemd/system/ssh.service && echo present')).toBe('active\npresent');
  });

  it('ships the init scripts with the size and mode of the image', async () => {
    expect(await linesOf("stat -c '%n %s %a %U:%G' /etc/init.d/ssh /etc/init.d/cron /etc/init.d/procps /lib/lsb/init-functions /lib/lsb/init-functions.d/40-systemd /lib/systemd/systemd-sysv-install")).toEqual([
      '/etc/init.d/ssh 4060 755 root:root', '/etc/init.d/cron 3062 755 root:root', '/etc/init.d/procps 959 755 root:root',
      '/lib/lsb/init-functions 11526 644 root:root', '/lib/lsb/init-functions.d/40-systemd 3251 644 root:root',
      '/lib/systemd/systemd-sysv-install 1360 755 root:root',
    ]);
  });

  it('links the runlevels as the packages do: S01 where the unit is enabled, K01 where it is not', async () => {
    expect(await linesOf('readlink /etc/rc2.d/S01ssh /etc/rcS.d/S01procps /etc/rc1.d/K01ufw /etc/rc6.d/K01unattended-upgrades')).toEqual([
      '../init.d/ssh', '../init.d/procps', '../init.d/ufw', '../init.d/unattended-upgrades',
    ]);
    expect(await run('ls -d /etc/rc?.d/*nginx | tr "\\n" " "')).toBe(
      '/etc/rc0.d/K01nginx /etc/rc1.d/K01nginx /etc/rc2.d/K01nginx /etc/rc3.d/K01nginx /etc/rc4.d/K01nginx /etc/rc5.d/K01nginx /etc/rc6.d/K01nginx ');
  });

  it('gives each file to its package', async () => {
    expect(await linesOf('dpkg -S /etc/init.d/ssh /lib/lsb/init-functions /lib/lsb/init-functions.d/40-systemd /lib/init/vars.sh /etc/init.d/dbus')).toEqual([
      'openssh-server: /etc/init.d/ssh', 'lsb-base: /lib/lsb/init-functions', 'systemd: /lib/lsb/init-functions.d/40-systemd',
      'sysvinit-utils: /lib/init/vars.sh', 'dbus: /etc/init.d/dbus',
    ]);
  });

  it('a package brings its script and links, and only a purge takes them away', async () => {
    await run('apt-get install -y vsftpd');
    expect(await linesOf('ls -1 /etc/init.d/vsftpd /etc/rc3.d/S01vsftpd')).toEqual(['/etc/init.d/vsftpd', '/etc/rc3.d/S01vsftpd']);
    await run('apt-get remove -y vsftpd');
    expect(await run('test -x /etc/init.d/vsftpd && echo kept')).toBe('kept');
    await run('apt-get purge -y vsftpd');
    expect(await run('ls -d /etc/init.d/vsftpd /etc/rc?.d/*vsftpd 2>/dev/null; echo $?')).toBe('2');
  });
});

describe('the scripts themselves', () => {
  it('/etc/init.d/ssh restart goes through the 40-systemd hook', async () => {
    const before = await run('systemctl show -p MainPID --value ssh');
    expect(await run('/etc/init.d/ssh restart')).toBe('Restarting ssh (via systemctl): ssh.service.');
    expect(await run('systemctl show -p MainPID --value ssh')).not.toBe(before);
  });

  it('/etc/init.d/cron stop stops cron.service, and status answers as systemctl', async () => {
    expect(await run('/etc/init.d/cron stop')).toBe('Stopping cron (via systemctl): cron.service.');
    expect(await run('systemctl is-active cron')).toBe('inactive');
    expect(await run('/etc/init.d/cron status > /dev/null; echo $?')).toBe('3');
  });

  it('a script built on init-d-script reaches the hook too', async () => {
    expect(await run('/etc/init.d/snmpd restart')).toBe('Restarting snmpd (via systemctl): snmpd.service.');
  });

  it('an unknown action is answered by the script itself, through service as well', async () => {
    const usage = ' * Usage: /etc/init.d/ssh {start|stop|reload|force-reload|restart|try-restart|status}';
    expect(await run('/etc/init.d/ssh bogus; echo $?')).toBe(`${usage}\n1`);
    expect(await run('service ssh bogus')).toBe(usage);
  });

  it('service --status-all lists the scripts, not the units of the manager', async () => {
    const listed = await linesOf('service --status-all');
    expect(listed.map((line) => line.slice(8))).toEqual(await linesOf('ls -1 /etc/init.d'));
    expect(listed).toContain(' [ + ]  ssh');
    expect(listed).toContain(' [ - ]  nginx');
    expect(listed).toContain(' [ - ]  hwclock.sh');
  });
});

describe('systemctl enable and disable', () => {
  it('disable synchronises, renames S to K, then removes the unit links', async () => {
    expect(await linesOf('systemctl disable ssh')).toEqual([
      ...synchronizing('disable', 'ssh'),
      'Removed /etc/systemd/system/multi-user.target.wants/ssh.service.', 'Removed /etc/systemd/system/sshd.service.',
    ]);
    expect(await run('ls -d /etc/rc?.d/*ssh | tr "\\n" " "')).toBe('/etc/rc2.d/K01ssh /etc/rc3.d/K01ssh /etc/rc4.d/K01ssh /etc/rc5.d/K01ssh ');
  });

  it('enable renames K to S, leaves the stop levels alone, and writes on standard error', async () => {
    expect((await linesOf('systemctl enable nginx')).slice(0, 2)).toEqual(synchronizing('enable', 'nginx'));
    expect(await run('ls -d /etc/rc?.d/*nginx | tr "\\n" " "')).toBe(
      '/etc/rc0.d/K01nginx /etc/rc1.d/K01nginx /etc/rc2.d/S01nginx /etc/rc3.d/S01nginx /etc/rc4.d/S01nginx /etc/rc5.d/S01nginx /etc/rc6.d/K01nginx ');
    expect(await run('systemctl disable nginx 2>/dev/null')).toBe('');
  });

  it('--quiet and SYSTEMCTL_SKIP_SYSV silence or skip the synchronisation', async () => {
    expect(await run('systemctl --quiet disable ssh')).toBe('');
    expect(await run('test -h /etc/rc2.d/K01ssh && echo renamed')).toBe('renamed');
    expect((await linesOf('SYSTEMCTL_SKIP_SYSV=1 systemctl enable ssh'))[0]).toMatch(/^Created symlink /);
    expect(await run('test -h /etc/rc2.d/K01ssh && echo untouched')).toBe('untouched');
  });

  it('a script without a unit is handed over to systemd-sysv-install', async () => {
    const script = '#!/bin/sh\\n### BEGIN INIT INFO\\n# Provides: old\\n# Default-Start: 2 3 4 5\\n# Default-Stop: 0 1 6\\n### END INIT INFO\\nexit 0\\n';
    await run(`printf '${script}' > /etc/init.d/old; chmod 755 /etc/init.d/old`);
    expect(await linesOf('systemctl enable old')).toEqual([
      'old.service is not a native service, redirecting to systemd-sysv-install.', `Executing: ${INSTALL} enable old`,
    ]);
    expect(await run('ls -d /etc/rc?.d/*old | wc -l')).toBe('7');
    expect((await linesOf('systemctl is-enabled old; echo $?')).slice(-2)).toEqual(['enabled', '0']);
    await run('systemctl disable old');
    expect((await linesOf('systemctl is-enabled old 2>/dev/null; echo $?'))).toEqual(['disabled', '1']);
  });

  it('a failing update-rc.d stops systemctl before the unit is touched', async () => {
    await run('rm /etc/rc?.d/*cron; sed -i "/Default-Start/d" /etc/init.d/cron');
    expect(await linesOf('systemctl disable cron; echo $?')).toEqual([
      ...synchronizing('disable', 'cron'), 'update-rc.d: error: cron Default-Start contains no runlevels, aborting.', '1',
    ]);
    expect(await run('systemctl is-enabled cron')).toBe('enabled');
  });
});

describe('the programs around them', () => {
  it('update-rc.d toggles both worlds and refuses what the script does', async () => {
    await run('update-rc.d cron disable');
    expect(await run('systemctl is-enabled cron; ls /etc/rc2.d/*cron')).toBe('disabled\n/etc/rc2.d/K01cron');
    expect(await linesOf('update-rc.d cron enable 1')).toEqual([
      'update-rc.d: warning: enable action will have no effect on runlevel 1', 'update-rc.d: error: no runlevel symlinks to modify, aborting!',
    ]);
    await run('update-rc.d cron remove');
    expect(await run('ls -d /etc/rc?.d/*cron 2>/dev/null; echo $?')).toBe('2');
    expect((await linesOf('update-rc.d cron; echo $?')).at(0)).toBe('update-rc.d: error: not enough arguments');
  });

  it('getopt(1) parses, quotes and refuses as util-linux', async () => {
    expect(await run("getopt -o ab: --long file:,opt:: -- -a word -b 'x y' --fi=\"it's\" --opt rest")).toBe(
      " -a -b 'x y' --file 'it'\\''s' --opt '' -- 'word' 'rest'");
    expect(await run('getopt ab: -a -b 1 z')).toBe(' -a -b 1 -- z');
    expect(await run('getopt -n prog -o a -- -z 2>&1; echo $?')).toBe("prog: invalid option -- 'z'\n --\n1");
    expect(await run('getopt -T; echo $?')).toBe('4');
  });

  it('start-stop-daemon starts, finds and stops a daemon by its executable and its pid file', async () => {
    expect(await run('start-stop-daemon --status --pidfile /run/sshd.pid --exec /usr/sbin/sshd; echo $?')).toBe('0');
    expect(await run('start-stop-daemon --stop --exec /usr/sbin/nginx; echo $?')).toBe('No /usr/sbin/nginx found running; none killed.\n1');
    await run('start-stop-daemon --start --background --make-pidfile --pidfile /run/nap.pid --exec /bin/sleep -- 500');
    const pid = await run('cat /run/nap.pid');
    expect(await run('pgrep -x sleep')).toBe(pid);
    expect(await run('start-stop-daemon --stop --retry 5 --verbose --remove-pidfile --pidfile /run/nap.pid --exec /bin/sleep')).toBe(`Stopped /bin/sleep (pid ${pid}).`);
    expect(await run('pgrep -x sleep; ls /run/nap.pid 2>/dev/null; echo $?')).toBe('2');
  });

  it('a service that cannot reload through its unit reloads through its script', async () => {
    expect(await run('service auditd reload')).toContain(' * Reloading audit daemon auditd');
  });

  it('systemctl reads its options before the verb', async () => {
    expect(await run('systemctl -p LoadState --value show ssh.service')).toBe('loaded');
    expect(await run('systemctl --no-pager is-active ssh')).toBe('active');
  });

  it('sshd answers an unknown option with its version and usage', async () => {
    expect(await linesOf('/usr/sbin/sshd -\\? 2>&1')).toEqual([
      'unknown option -- ?', expect.stringMatching(/^OpenSSH_8\.9p1 Ubuntu-\S+, OpenSSL /),
      'usage: sshd [-46DdeiqTt] [-C connection_spec] [-c host_cert_file]',
      '            [-E log_file] [-f config_file] [-g login_grace_time]',
      '            [-h host_key_file] [-o option] [-p port] [-u len]',
    ]);
  });
});
