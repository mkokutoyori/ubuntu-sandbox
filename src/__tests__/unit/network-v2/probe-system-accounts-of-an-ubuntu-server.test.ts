/*
 * Probe — the machine carries the system accounts of an Ubuntu Server 22.04, and each service runs as its own.
 *
 * Measured first: /etc/passwd stopped at the base-passwd accounts plus `syslog` (UID 100), so `id sshd` or
 * `id systemd-resolve` found nobody, and systemd-resolved, dbus and freeradius ran with UID 1, that of `daemon`.
 * systemd-networkd and chronyd ran as root, init.ohasd as an `oracle` that did not exist, and a second group `nobody` shared
 * the GID of `nogroup` in /etc/group.
 *
 * Authorities: /etc/passwd and /etc/group of the official image jammy-server-cloudimg-amd64-root (cloud-images.ubuntu.com,
 * 2026-12-16); the postinst of chrony, dnsmasq-base, freeradius-common, isc-dhcp-server, lldpd, nfs-common, rpcbind, postfix,
 * snmpd and bind9 in jammy for the packages preinstalled here, numbered by adduser's first free id.
 *
 * Discrimination (the probe run on commit 646fd0120): 6 of the 7 cases fall. The one that passes either way is the WITNESS:
 * the accounts of base-passwd keep their numbers.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';

let server: LinuxServer;
const run = (line: string): Promise<string> => server.executeCommand(line);

beforeEach(() => {
  server = new LinuxServer('linux-server', 'SRV', 0, 0);
  server.powerOn();
});

describe('the accounts', () => {
  it('those of the image, with their numbers', async () => {
    expect(await run('getent passwd systemd-network systemd-resolve messagebus syslog _apt sshd landscape')).toBe([
      'systemd-network:x:100:102:systemd Network Management,,,:/run/systemd:/usr/sbin/nologin',
      'systemd-resolve:x:101:103:systemd Resolver,,,:/run/systemd:/usr/sbin/nologin',
      'messagebus:x:102:105::/nonexistent:/usr/sbin/nologin',
      'syslog:x:104:111::/home/syslog:/usr/sbin/nologin',
      '_apt:x:105:65534::/nonexistent:/usr/sbin/nologin',
      'sshd:x:109:65534::/run/sshd:/usr/sbin/nologin',
      'landscape:x:111:116::/var/lib/landscape:/usr/sbin/nologin',
    ].join('\n'));
  });

  it('those of the preinstalled packages, and their groups', async () => {
    expect(await run('id _chrony; id freerad; id postfix; id statd')).toBe([
      'uid=112(_chrony) gid=120(_chrony) groups=120(_chrony)',
      'uid=114(freerad) gid=121(freerad) groups=121(freerad),42(shadow)',
      'uid=119(postfix) gid=124(postfix) groups=124(postfix)',
      'uid=118(statd) gid=65534(nogroup) groups=65534(nogroup)',
    ].join('\n'));
  });

  it('pwck names only the home directories Ubuntu never creates, grpck nothing', async () => {
    expect((await run('pwck -r; grpck -r')).split('\n').filter((line) => !/^user '\w+': directory '.*' does not exist$/.test(line))).toEqual(['pwck: no changes']);
  });

  it('installing bind9 creates its account', async () => {
    expect(await run('id bind')).toContain('no such user');
    await run('apt install -y bind9');
    expect(await run('getent passwd bind')).toMatch(/^bind:x:\d+:\d+::\/var\/cache\/bind:\/usr\/sbin\/nologin$/);
  });

  it('WITNESS: base-passwd keeps its numbers', async () => {
    expect(await run('id www-data')).toBe('uid=33(www-data) gid=33(www-data) groups=33(www-data)');
  });
});

describe('the services', () => {
  it('each runs as its own account', async () => {
    const rows = (await run('ps -eo user:20,uid,comm')).split('\n').map((line) => line.trim().replace(/ +/g, ' '));
    for (const row of ['_chrony 112 chronyd', 'syslog 104 rsyslogd', 'daemon 1 atd', 'systemd-resolve 101 systemd-resolve', 'messagebus 102 dbus-daemon', 'systemd-network 100 systemd-network', 'freerad 114 freeradius', 'root 0 cron']) {
      expect(rows).toContain(row);
    }
  });

  it('and keeps it after a restart', async () => {
    await run('systemctl restart chrony systemd-resolved');
    expect((await run('ps -C chronyd,systemd-resolve -o user:20,uid')).replace(/ +/g, ' ')).toContain('_chrony 112');
  });
});
