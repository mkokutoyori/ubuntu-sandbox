/**
 * `apt purge` also runs what the package's maintainer script removes on purge, not only its conffiles. Sources: the jammy packages themselves
 * (archive.ubuntu.com, read outside the repository). auditd_3.0.7-1build1 `postrm purge`: `rm -rf /var/log/audit`, `rm -f /var/run/audit_events`,
 * `rm -f /etc/audit/audit.rules`, `rm -f /etc/audit/audit.rules.prev`. fail2ban_0.11.2-6 `postrm purge|disappear`: `rm -f /etc/fail2ban.conf`,
 * `rm -f /var/log/fail2ban*`, `rm -f /var/lib/fail2ban/fail2ban.sqlite3`. `remove` runs none of it.
 * Measured before the fix, on the Syslog book's lab: after `apt purge -y auditd fail2ban`, `ls /var/log` still listed `audit`.
 * Discriminated with git stash on src/network: 2 of the 5 cases fall (the audit directory and the fail2ban logs). Pass either way: the WITNESS
 * (the image ships /var/log/audit), the NON-REGRESSION of `remove`, which keeps the directory, and the WITNESS that a neighbour log survives the
 * fail2ban glob.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { resetCounters, MACAddress } from '@/network/core/types';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';
import { EquipmentRegistry } from '@/network/equipment/EquipmentRegistry';

beforeEach(() => {
  resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); EquipmentRegistry.resetInstance(); Logger.reset();
});

const server = (): LinuxServer => new LinuxServer('linux-server', 'SRV');
const MISSING_AUDIT_DIRECTORY = "ls: cannot access '/var/log/audit': No such file or directory";

describe('apt purge runs the removals of the postrm script', () => {
  it('WITNESS: the image ships /var/log/audit', async () => {
    expect(await server().executeCommand('ls -d /var/log/audit')).toBe('/var/log/audit');
  });

  it('purging auditd removes /var/log/audit', async () => {
    const machine = server();
    await machine.executeCommand('apt purge -y auditd');
    expect(await machine.executeCommand('ls -d /var/log/audit')).toBe(MISSING_AUDIT_DIRECTORY);
  });

  it('NON-REGRESSION: removing auditd keeps /var/log/audit', async () => {
    const machine = server();
    await machine.executeCommand('apt remove -y auditd');
    expect(await machine.executeCommand('ls -d /var/log/audit')).toBe('/var/log/audit');
  });

  it('purging fail2ban removes its logs and its old configuration file', async () => {
    const machine = server();
    await machine.executeCommand('apt install -y fail2ban');
    await machine.executeCommand('touch /var/log/fail2ban.log /var/log/fail2ban.log.1 /etc/fail2ban.conf');
    await machine.executeCommand('apt purge -y fail2ban');
    expect(await machine.executeCommand('ls /var/log/fail2ban.log /var/log/fail2ban.log.1 /etc/fail2ban.conf 2>&1 | grep -c "No such file"')).toBe('3');
  });

  it('WITNESS: the fail2ban glob leaves the other logs alone', async () => {
    const machine = server();
    await machine.executeCommand('apt install -y fail2ban');
    await machine.executeCommand('apt purge -y fail2ban');
    expect(await machine.executeCommand('ls /var/log/syslog')).toBe('/var/log/syslog');
  });
});
