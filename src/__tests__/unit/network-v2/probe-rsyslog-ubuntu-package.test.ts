/*
 * rsyslog as Ubuntu 22.04 installs it. The machine announces Ubuntu 22.04, and its /etc/rsyslog.conf, /etc/rsyslog.d/50-default.conf,
 * /etc/logrotate.d/rsyslog and /usr/lib/rsyslog/rsyslog-rotate were Debian's. The authority is the jammy package itself,
 * rsyslog_8.2112.0-2ubuntu2_amd64.deb from archive.ubuntu.com (its conffiles, /usr/share/rsyslog/50-default.conf, the tmpfiles entry
 * 00rsyslog.conf and the postinst), and adduser_3.118ubuntu5_all.deb for the account the postinst creates (`adduser --system --group
 * --no-create-home --quiet syslog`, then `adduser syslog adm`): first_avail_uid/first_avail_gid scan UPWARD from FIRST_SYSTEM_UID/GID,
 * where useradd -r searches downward from 999.
 *
 * What fell before the change: imklog dropped every /dev/kmsg line of a non-kernel facility (Ubuntu loads it with
 * permitnonkernelfacility="on"); user.* went to /var/log/user.log (commented out on Ubuntu); the daemon ran as root, so no
 * `rsyslogd's userid changed to` line and every file root-owned; there was no syslog account; /var/log was 0755 root:root where Ubuntu
 * has 0775 root:syslog, so logrotate's parent-directory check never fired; the rotate script HUPs only when /run/systemd/system exists,
 * which the machine did not have; `adduser --system --group` created a GROUP only, allocated downward from 999 and printed
 * `(uid)` where adduser prints `(UID n)`; `--quiet` was an unknown option; and `id -nG` listed the groups in /etc/group order where
 * getgrouplist() puts the primary group first (`syslog adm`, not `adm syslog`).
 * Discriminated with git stash: 9 of the 10 cases fall before the change. The WITNESS (a logger line reaches /var/log/syslog) passes
 * either way and proves the lab.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { MACAddress, resetCounters } from '@/network/core/types';
import { EquipmentRegistry } from '@/network/equipment/EquipmentRegistry';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';

beforeEach(() => {
  resetCounters();
  resetDeviceCounters();
  MACAddress.resetCounter();
  EquipmentRegistry.resetInstance();
  Logger.clear();
});

function server(): LinuxServer {
  const host = new LinuxServer('linux-server', 'srv-logs', 0, 0);
  host.powerOn();
  return host;
}

describe('rsyslog installed as the Ubuntu 22.04 package installs it', () => {
  it('WITNESS: a logger line reaches /var/log/syslog', async () => {
    const host = server();
    await host.executeCommand('logger -t probe lab-is-sound');
    expect(await host.executeCommand('cat /var/log/syslog')).toContain('probe: lab-is-sound');
  });

  it('/etc/rsyslog.conf is the package conffile: imklog keeps non-kernel facilities, privileges drop to syslog', async () => {
    const host = server();
    const conf = await host.executeCommand('cat /etc/rsyslog.conf');
    expect(conf).toContain('# /etc/rsyslog.conf configuration file for rsyslog');
    expect(conf).toContain('module(load="imklog" permitnonkernelfacility="on")');
    expect(conf).toContain('$PrivDropToUser syslog');
    expect(conf).toContain('$PrivDropToGroup syslog');
    expect(conf).toContain('$FileOwner syslog');
  });

  it('a /dev/kmsg line of the user facility reaches /var/log/syslog and not kern.log', async () => {
    const host = server();
    await host.executeCommand("echo '<3>probe-kmsg-user-facility' > /dev/kmsg");
    expect(await host.executeCommand('cat /var/log/syslog')).toMatch(/kernel: \[ *\d+\.\d{6}\] probe-kmsg-user-facility/);
    expect(await host.executeCommand('cat /var/log/kern.log')).not.toContain('probe-kmsg-user-facility');
  });

  it('user.* is not filed apart: there is no /var/log/user.log', async () => {
    const host = server();
    expect(await host.executeCommand('grep -n "user\\.\\*" /etc/rsyslog.d/50-default.conf')).toContain('#user.*');
    await host.executeCommand('logger -p user.info -t probe user-facility');
    expect(await host.executeCommand('ls /var/log/user.log 2>&1')).toContain('No such file');
    expect(await host.executeCommand('cat /var/log/syslog')).toContain('probe: user-facility');
  });

  it('the postinst created the syslog account upward from FIRST_SYSTEM_UID, in the adm group', async () => {
    const host = server();
    expect((await host.executeCommand('getent passwd syslog')).trim()).toBe('syslog:x:104:111::/home/syslog:/usr/sbin/nologin');
    expect((await host.executeCommand('getent group syslog')).trim()).toBe('syslog:x:111:');
    expect((await host.executeCommand('id -nG syslog')).trim()).toBe('syslog adm');
  });

  it('the daemon runs as syslog and says so in its own file', async () => {
    const host = server();
    expect((await host.executeCommand('ps -o user= -p $(pidof rsyslogd)')).trim()).toBe('syslog');
    const syslog = await host.executeCommand('cat /var/log/syslog');
    expect(syslog).toContain("rsyslogd: rsyslogd's groupid changed to 111");
    expect(syslog).toContain("rsyslogd: rsyslogd's userid changed to 104");
  });

  it('/var/log, the spool and the log files carry the ownership the package gives them', async () => {
    const host = server();
    expect((await host.executeCommand('stat -c "%a %U %G" /var/log')).trim()).toBe('775 root syslog');
    expect((await host.executeCommand('stat -c "%a %U %G" /var/spool/rsyslog')).trim()).toBe('700 syslog adm');
    expect((await host.executeCommand('stat -c "%a %U %G" /var/log/syslog')).trim()).toBe('640 syslog adm');
    expect((await host.executeCommand('stat -c "%a %U %G" /var/log/auth.log')).trim()).toBe('640 syslog adm');
  });

  it('logrotate on the package file alone refuses the group-writable /var/log; the main file rotates and the HUP reopens', async () => {
    const host = server();
    expect(await host.executeCommand('logrotate -f /etc/logrotate.d/rsyslog 2>&1'))
      .toContain('error: skipping "/var/log/syslog" because parent directory has insecure permissions');
    await host.executeCommand('logger -t probe before-rotation');
    await host.executeCommand('logrotate -f /etc/logrotate.conf');
    await host.executeCommand('logger -t probe after-rotation');
    expect(await host.executeCommand('cat /var/log/syslog')).toContain('probe: after-rotation');
    expect(await host.executeCommand('cat /var/log/syslog.1')).toContain('probe: before-rotation');
    expect(await host.executeCommand('cat /var/log/syslog.1')).not.toContain('probe: after-rotation');
  });

  it('adduser --system --group creates the account and its group upward, with the words of adduser', async () => {
    const host = server();
    expect(await host.executeCommand('adduser --system --group svc')).toBe([
      "Adding system user `svc' (UID 121) ...",
      "Adding new group `svc' (GID 127) ...",
      "Adding new user `svc' (UID 121) with group `svc' ...",
      "Creating home directory `/home/svc' ...",
    ].join('\n'));
    expect((await host.executeCommand('getent passwd svc')).trim()).toBe('svc:x:121:127::/home/svc:/usr/sbin/nologin');
  });

  it('adduser --system --quiet says nothing and puts the account in nogroup', async () => {
    const host = server();
    expect(await host.executeCommand('adduser --system --quiet --no-create-home svc')).toBe('');
    expect((await host.executeCommand('id -gn svc')).trim()).toBe('nogroup');
    expect(await host.executeCommand('adduser --system svc')).toBe("The system user `svc' already exists. Exiting.");
  });
});
