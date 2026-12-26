/*
 * Probe — the unit files of the services started at boot are those Ubuntu 22.04 ships, with what surrounds them.
 *
 * Measured first: the simulator wrote its own short unit files. `systemctl cat ssh` had neither EnvironmentFile= nor ExecStartPre=,
 * dbus and systemd-logind were `enabled` where they are `static`, `ps` showed `cron -f`, no .socket unit existed,
 * `systemctl list-sockets` was empty and `sshd.service` was unknown to `systemctl is-enabled`.
 *
 * Authorities: the unit files, /etc/default files and *.wants directories of the official image jammy-server-cloudimg-amd64-root
 * (2026-12-16); auditd 1:3.0.7-1build1, chrony 4.2-2ubuntu2, freeradius 3.0.26 and at 3.2.5-1ubuntu1 for theirs;
 * systemd 249.11 src/shared/install.c (UNIT_FILE_ALIAS).
 *
 * Discrimination (the probe run on commit 00aa02dd4): 7 of the 8 cases fall; the ninth, on an opened
 * topology (systemd v249 src/core/socket.c, status_message_formats), falls on commit 38962c5f6. The one that passes either way is the WITNESS:
 * the services started at boot still run, and none failed.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { exportTopology, importTopology } from '@/store/topologySerializer';

let server: LinuxServer;
const run = (line: string): Promise<string> => server.executeCommand(line);

beforeEach(() => {
  server = new LinuxServer('linux-server', 'SRV', 0, 0);
  server.powerOn();
});

describe('the unit files', () => {
  it('ssh.service as openssh-server ships it', async () => {
    expect(await run('systemctl cat ssh')).toContain([
      'EnvironmentFile=-/etc/default/ssh', 'ExecStartPre=/usr/sbin/sshd -t', 'ExecStart=/usr/sbin/sshd -D $SSHD_OPTS',
      'ExecReload=/usr/sbin/sshd -t', 'ExecReload=/bin/kill -HUP $MAINPID', 'KillMode=process', 'Restart=on-failure',
    ].join('\n'));
  });

  it('the command is the expanded one', async () => {
    expect(await run('ps -C cron,chronyd,freeradius -o args= | sort')).toBe('/usr/sbin/chronyd -F 1\n/usr/sbin/cron -f -P\n/usr/sbin/freeradius -f');
    expect(await run('ps -ww -C dbus-daemon -o args=')).toBe('@dbus-daemon --system --address=systemd: --nofork --nopidfile --systemd-activation --syslog-only');
  });

  it('/etc/default/cron decides after a restart', async () => {
    await run('echo EXTRA_OPTS=\\"-L 5\\" >> /etc/default/cron; systemctl restart cron');
    expect(await run('ps -C cron -o args=')).toBe('/usr/sbin/cron -f -P -L 5');
  });

  it('a unit without [Install] is static, an alias says so', async () => {
    expect(await run('systemctl is-enabled dbus systemd-logind systemd-journald ssh sshd')).toBe('static\nstatic\nstatic\nenabled\nalias');
    expect(await run('systemctl status sshd | head -n 1')).toContain('ssh.service - OpenBSD Secure Shell server');
  });

  it('disabling ssh removes its alias too', async () => {
    expect((await run('systemctl disable ssh')).split('\n').slice(2).sort()).toEqual([
      'Removed /etc/systemd/system/multi-user.target.wants/ssh.service.', 'Removed /etc/systemd/system/sshd.service.',
    ]);
  });

  it('systemd-analyze security reads their sandbox', async () => {
    const scores = (await run('systemd-analyze security --no-pager')).split('\n').map((line) => line.trim().split(/\s+/).slice(0, 2).join(' '));
    expect(scores).toEqual(expect.arrayContaining(['ssh.service 9.6', 'chrony.service 3.9', 'systemd-resolved.service 2.1', 'systemd-logind.service 2.8']));
  });
});

describe('the sockets', () => {
  it('are open, and name what they activate', async () => {
    const rows = (await run('systemctl list-sockets | cat')).split('\n').map((line) => line.replace(/ {2,}/g, ' '));
    expect(rows).toEqual(expect.arrayContaining([
      '/run/dbus/system_bus_socket dbus.socket dbus.service', '/run/systemd/journal/syslog syslog.socket rsyslog.service',
      'route 1361 systemd-networkd.socket systemd-networkd.service', '8 sockets listed.',
    ]));
    expect(await run('systemctl is-active syslog.socket')).toBe('active');
  });

  it('listen before the services they activate when a saved topology is opened', async () => {
    const saved = JSON.parse(JSON.stringify(exportTopology('p', new Map([[server.getId(), server]]), [])));
    const { deviceInstances } = await importTopology(saved);
    server = [...deviceInstances.values()][0] as LinuxServer;
    expect(await run('systemctl is-active syslog.socket dbus.socket systemd-journald.socket')).toBe('active\nactive\nactive');
    const journal = await run('journalctl --no-pager');
    expect(journal).not.toMatch(/already active, refusing/);
    expect(journal).toMatch(/Listening on Syslog Socket\.[\s\S]*Started System Logging Service\./);
  });

  it('WITNESS: the services started at boot run, and none failed', async () => {
    expect(await run('systemctl is-active ssh cron rsyslog dbus chrony systemd-resolved')).toBe(Array(6).fill('active').join('\n'));
    expect(await run('systemctl --failed | cat')).toContain('0 loaded units listed.');
  });
});
