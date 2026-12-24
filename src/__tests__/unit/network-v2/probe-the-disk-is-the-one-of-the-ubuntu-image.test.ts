/**
 * The files, the links and the modes a fresh Linux machine shows are those of the official Ubuntu 22.04 server image.
 *
 * Authority: the root filesystem of the cloud image (jammy, amd64), compared path by path with the simulated disk; the
 * tmpfiles.d/systemd.conf of systemd 249.11-0ubuntu3 for the journal directory; debian/Re-enable-journal-forwarding-to-syslog.patch
 * for ForwardToSyslog.
 *
 * Measured before the change (57fbfd022): 67 of the 711 paths both disks hold differed by their type, mode or owner. Forty programs
 * were plain files where Ubuntu has a link (/bin/sh -> dash, vi -> /etc/alternatives/vi -> vim.basic, reboot -> /bin/systemctl,
 * lsmod -> /bin/kmod); ssh-agent was not setgid _ssh; /var/mail and /var/local were 755; /var/spool/mail was a second mailbox
 * directory; the journal belonged to adm instead of systemd-journal with an ACL for adm; /etc/shells listed two shells;
 * /etc/crontab, sysctl.conf, sshd_config, openssl.cnf, networks, protocols, journald.conf and nanorc were older or retyped texts;
 * a drop-in that Ubuntu does not ship turned ForwardToSyslog on.
 *
 * Discrimination (this file copied on 57fbfd022): 7 of the 8 cases fall. The one that passes on both sides is the witness: the programs
 * run under their usual names, whatever stands behind them.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { MACAddress, resetCounters } from '@/network/core/types';
import { Logger } from '@/network/core/Logger';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { EquipmentRegistry } from '@/network/equipment/EquipmentRegistry';

beforeEach(() => {
  resetCounters();
  resetDeviceCounters();
  MACAddress.resetCounter();
  Logger.reset();
  EquipmentRegistry.getInstance().clear();
});

function machine(): (command: string) => Promise<string> {
  const server = new LinuxServer('linux-server', 'srv', 0, 0);
  server.powerOn();
  return (command) => server.executeCommand(command);
}

describe('the programs', () => {
  it('witness: they run under their usual names', async () => {
    const type = machine();
    expect(await type("sh -c 'echo $0'; echo a b | awk '{print $2}'; echo x | /usr/bin/awk '{print 1}'")).toBe('sh\nb\n1');
  });

  it('many are links, some through /etc/alternatives', async () => {
    const type = machine();
    const targets = async (paths: string): Promise<string[]> => (await type(`readlink ${paths}`)).split('\n');
    expect(await targets('/bin/sh /usr/bin/vi /etc/alternatives/vi /usr/bin/awk /etc/alternatives/awk')).toEqual([
      'dash', '/etc/alternatives/vi', '/usr/bin/vim.basic', '/etc/alternatives/awk', '/usr/bin/gawk',
    ]);
    expect(await targets('/sbin/reboot /sbin/lsmod /sbin/iptables /etc/alternatives/iptables /usr/bin/ping6 /usr/bin/pidof')).toEqual([
      '/bin/systemctl', '/bin/kmod', '/etc/alternatives/iptables', '/usr/sbin/iptables-nft', 'ping', '/sbin/killall5',
    ]);
  });

  it('a program without the file behind its link is missing', async () => {
    const type = machine();
    await type('rm /usr/bin/gawk');
    expect(await type("awk 'BEGIN{print 1}'")).toBe('bash: /usr/bin/awk: No such file or directory');
  });

  it('ssh-agent is setgid _ssh', async () => {
    expect(await machine()('stat -c "%a %U %G" /usr/bin/ssh-agent')).toBe('2755 root _ssh');
  });
});

describe('the directories', () => {
  it('the mail, the local files and the machine identifier carry the modes of the image', async () => {
    const type = machine();
    expect(await type('stat -c "%a %U:%G %n" /var/mail /var/local /etc/machine-id'))
      .toBe('2775 root:mail /var/mail\n2775 root:staff /var/local\n444 root:root /etc/machine-id');
    expect(await type('readlink /var/spool/mail /etc/os-release')).toBe('../mail\n../usr/lib/os-release');
  });

  it('the journal belongs to systemd-journal, and an ACL lets adm read it', async () => {
    const type = machine();
    expect(await type('stat -c "%a %U:%G" /var/log/journal')).toBe('2755 root:systemd-journal');
    expect(await type('getfacl -cp /var/log/journal | grep adm')).toBe('group:adm:r-x\ndefault:group:adm:r-x');
    expect(await type('sh -c "ls -l /var/log/journal/*/system.journal"')).toMatch(/^-rw-r-----\+ 1 root systemd-journal /);
  });
});

describe('the files', () => {
  it('the shells, the crontab, the kernel settings and the SSH server are the texts of the image', async () => {
    const type = machine();
    expect(await type('wc -l < /etc/shells')).toBe('11');
    expect(await type('head -n 1 /etc/crontab; grep hourly /etc/crontab')).toBe('# /etc/crontab: system-wide crontab\n17 *\t* * *\troot    cd / && run-parts --report /etc/cron.hourly');
    expect(await type('grep accept_source_route /etc/sysctl.conf')).toBe('#net.ipv4.conf.all.accept_source_route = 0\n#net.ipv6.conf.all.accept_source_route = 0');
    expect(await type('grep ^Subsystem /etc/ssh/sshd_config')).toBe('Subsystem\tsftp\t/usr/lib/openssh/sftp-server');
    expect(await type('grep CipherString /etc/ssl/openssl.cnf')).toBe('CipherString = DEFAULT:@SECLEVEL=2');
  });

  it('journald forwards to syslog without a drop-in', async () => {
    const type = machine();
    expect(await type('grep ForwardToSyslog /etc/systemd/journald.conf; ls /usr/lib/systemd/journald.conf.d')).toContain('#ForwardToSyslog=yes\nls: cannot access');
    await type('logger -t probe forwarded');
    expect(await type('grep -c "probe: forwarded" /var/log/syslog')).toBe('1');
  });
});
