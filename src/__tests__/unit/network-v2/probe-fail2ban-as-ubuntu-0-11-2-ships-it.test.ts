/**
 * fail2ban as the jammy package (0.11.2-6) installs it and as its source reads, bans and reports.
 * AUTHORITY: the package fail2ban_0.11.2-6_all.deb (archive.ubuntu.com) for /etc/fail2ban (jail.conf, jail.d/defaults-debian.conf, no
 * jail.local); fail2ban 0.11.2 for the behaviour: client/configreader.py (jail.conf, jail.d/*.conf, jail.local, jail.d/*.local, [DEFAULT]
 * then the jail), server/mytime.py str2seconds ("1h" is 3600), filter.d/sshd.conf in normal mode (the log line, not an event, is what
 * counts), server/filter.py ("[%s] Found %s - %s", "[%s] Ignore %s by %s"), helpers.py (log format "%(name)-24s[%(process)d]:
 * %(levelname)-7s"), client/beautifier.py ("%s %s:\t%s"), action.d/iptables-multiport.conf and iptables-common.conf (multiport --dports,
 * REJECT --reject-with icmp-port-unreachable), version.py (0.11.2).
 * Discriminated with git stash on src/network: 9 of the 10 cases fall. Before: fail2ban.service ran on a machine where dpkg knew no
 * fail2ban package, install wrote a jail.local of its own (bantime 300, findtime
 * 60), `bantime = 1h` was parseInt'ed to 1 second, [DEFAULT] and ignoreip were not read, `enabled = false` was ignored, the version was
 * 1.0.2, status aligned with spaces, Found lines came from fail2ban.actions at WARNING, the hook rule matched --dport 22 with tcp and the
 * ban was a bare REJECT. Passes either way: the WITNESS, a brute force from one address ends refused at the TCP connection.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { resetCounters, MACAddress } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';
import { EquipmentRegistry } from '@/network/equipment/EquipmentRegistry';
import { linuxPair } from '../../support/linuxPair';

beforeEach(() => {
  resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); EquipmentRegistry.resetInstance(); Logger.reset();
});

const withFail2ban = async (jailLocal?: string) => {
  const { a, b } = linuxPair();
  await b.executeCommand('sudo apt install -y fail2ban');
  if (jailLocal !== undefined) {
    await b.executeCommand(`printf '${jailLocal}' | sudo tee /etc/fail2ban/jail.local && sudo systemctl restart fail2ban`);
  }
  const attack = async (accounts: readonly string[]): Promise<string> => {
    const lines: string[] = [];
    for (const account of accounts) lines.push(await a.executeCommand(`ssh -o BatchMode=yes -o StrictHostKeyChecking=no ${account}@10.0.0.2 true`));
    return lines.join('\n');
  };
  return { a, b, attack };
};

describe('the package lays out /etc/fail2ban as jammy does', () => {
  it('there is no fail2ban.service before the package is installed', async () => {
    const { b } = linuxPair();
    expect(await b.executeCommand('dpkg -l fail2ban 2>&1 | tail -n 1')).toBe('dpkg-query: no packages found matching fail2ban');
    expect(await b.executeCommand('systemctl is-active fail2ban')).toBe('inactive');
    expect(await b.executeCommand('ls /lib/systemd/system/fail2ban.service 2>&1')).toMatch(/No such file or directory/);
  });

  it('jail.conf and jail.d/defaults-debian.conf, and no jail.local', async () => {
    const { b } = await withFail2ban();
    expect(await b.executeCommand('ls /etc/fail2ban/jail.d')).toMatch(/^defaults-debian\.conf$/m);
    expect(await b.executeCommand('cat /etc/fail2ban/jail.d/defaults-debian.conf')).toBe('[sshd]\nenabled = true');
    expect(await b.executeCommand("grep -E '^(bantime|findtime|maxretry) ' /etc/fail2ban/jail.conf | head -n 3")).toBe('bantime  = 10m\nfindtime  = 10m\nmaxretry = 5');
    expect(await b.executeCommand('ls /etc/fail2ban/jail.local; echo "status $?"')).toMatch(/No such file or directory\nstatus 2$/);
  });

  it('fail2ban-client version and status sshd as 0.11.2 prints them', async () => {
    const { b } = await withFail2ban();
    expect(await b.executeCommand('sudo fail2ban-client version')).toBe('0.11.2');
    expect(await b.executeCommand('sudo fail2ban-client status sshd')).toBe([
      'Status for the jail: sshd', '|- Filter', '|  |- Currently failed:\t0', '|  |- Total failed:\t0',
      '|  `- File list:\t/var/log/auth.log', '`- Actions', '   |- Currently banned:\t0', '   |- Total banned:\t0', '   `- Banned IP list:\t',
    ].join('\n'));
  });
});

describe('the jail reads its configuration as configreader.py does', () => {
  it('time abbreviations of jail.local and [DEFAULT] values reach the jail', async () => {
    const { b } = await withFail2ban('[DEFAULT]\\nbantime = 1h\\nmaxretry = 2\\n');
    expect(await b.executeCommand('sudo fail2ban-client get sshd bantime')).toBe('3600');
    expect(await b.executeCommand('sudo fail2ban-client get sshd maxretry')).toBe('2');
    expect(await b.executeCommand('sudo fail2ban-client get sshd findtime')).toBe('600');
  });

  it('enabled = false in jail.local removes the jail', async () => {
    const { b } = await withFail2ban('[sshd]\\nenabled = false\\n');
    expect(await b.executeCommand('sudo fail2ban-client status')).toBe('Status\n|- Number of jail:\t0\n`- Jail list:\t');
  });

  it('ignoreip spares the listed network and says so in fail2ban.log', async () => {
    const { b, attack } = await withFail2ban('[DEFAULT]\\nmaxretry = 2\\nignoreip = 10.0.0.0/24\\n');
    expect(await attack(['zed', 'yan', 'xia'])).not.toMatch(/Connection refused/);
    expect(await b.executeCommand('sudo grep -c "\\[sshd\\] Ignore 10.0.0.1 by ip" /var/log/fail2ban.log')).toBe('3');
  });
});

describe('the ban as the filter, the failmanager and iptables-multiport make it', () => {
  it('WITNESS: a brute force ends refused at the TCP connection', async () => {
    const { attack } = await withFail2ban('[sshd]\\nenabled = true\\nmaxretry = 2\\n');
    expect(await attack(['zed', 'yan', 'xia', 'wu', 'vic'])).toMatch(/ssh: connect to host 10\.0\.0\.2 port 22: Connection refused$/);
  });

  it('fail2ban.log holds the Found lines of fail2ban.filter at INFO, then the Ban', async () => {
    const { b, attack } = await withFail2ban('[DEFAULT]\\nmaxretry = 2\\n');
    await attack(['zed', 'yan']);
    const log = (await b.executeCommand('sudo cat /var/log/fail2ban.log')).split('\n');
    expect(log[0]).toMatch(/^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d,\d{3} fail2ban\.filter {9}\[\d+\]: INFO {4}\[sshd\] Found 10\.0\.0\.1 - \d{4}-\d\d-\d\d \d\d:\d\d:\d\d$/);
    expect(log[2]).toMatch(/ fail2ban\.actions {8}\[\d+\]: NOTICE {2}\[sshd\] Ban 10\.0\.0\.1$/);
  });

  it('the chain hooks INPUT with multiport and the ban rejects with icmp-port-unreachable', async () => {
    const { b, attack } = await withFail2ban('[DEFAULT]\\nmaxretry = 2\\n');
    await attack(['zed', 'yan']);
    const rules = await b.executeCommand('sudo iptables -S');
    expect(rules).toMatch(/^-A INPUT -p tcp -m multiport --dports 22 -j f2b-sshd$/m);
    expect(rules).toMatch(/^-A f2b-sshd -s 10\.0\.0\.1\/32 -j REJECT --reject-with icmp-port-unreachable$/m);
  });

  it('a restart keeps the ban and writes Restore Ban', async () => {
    const { b, attack } = await withFail2ban('[DEFAULT]\\nmaxretry = 2\\n');
    await attack(['zed', 'yan']);
    await b.executeCommand('sudo systemctl restart fail2ban');
    expect(await b.executeCommand('sudo fail2ban-client status sshd')).toMatch(/Banned IP list:\t10\.0\.0\.1$/);
    expect(await b.executeCommand('sudo tail -n 1 /var/log/fail2ban.log')).toMatch(/NOTICE {2}\[sshd\] Restore Ban 10\.0\.0\.1$/);
  });
});
