/**
 * A package removal takes away what the package installed, and systemctl acts on every unit it is given. Measured on the simulator before the fix:
 * `apt purge -y auditd` printed "Removing auditd" and "Purging configuration files" while auditd.service stayed loaded, enabled and running, auditctl
 * still answered and /etc/audit kept its files, because the catalogue entry named neither the unit nor the configuration; fail2ban and ufw, whose
 * commands declare their package, were missing from the catalogue (`dpkg -l fail2ban` answered "no packages found", `apt install
 * fail2ban` "Unable to locate package"); `systemctl disable --now oracle-ohasd freeradius fail2ban`, `stop`, `start` and `status` only handled their
 * first operand. Ubuntu 22.04 (dpkg 1.21, systemd 249): a removed package's binaries and unit are gone and its emptied configuration directories are
 * removed on purge; systemctl applies the verb to each unit and prints one "Removed" line per unit, `status` prints each unit and one "could not be
 * found" line per missing unit.
 * Discriminated with git stash on src/network: 5 of the 7 cases fall. Two pass either way: the witness (a shipped package, nginx, is listed by dpkg),
 * and the reinstall case, because before the fix the purge removed nothing and the reinstall found the service still running.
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

describe('apt purge takes away what the package installed', () => {
  it('WITNESS: dpkg lists a package the image ships', async () => {
    expect(await server().executeCommand('dpkg -l nginx')).toMatch(/^ii {2}nginx /m);
  });

  it('dpkg knows ufw, which the image runs, and fail2ban once apt installed it', async () => {
    const machine = server();
    expect(await machine.executeCommand('dpkg -l ufw')).toMatch(/^ii {2}ufw +0\.36\.1-4ubuntu0\.1 +all /m);
    await machine.executeCommand('apt install -y fail2ban');
    expect(await machine.executeCommand('dpkg -l fail2ban')).toMatch(/^ii {2}fail2ban +0\.11\.2-6 +all /m);
  });

  it('purging auditd stops and removes its unit, its commands and its configuration', async () => {
    const machine = server();
    await machine.executeCommand('apt purge -y auditd');
    expect(await machine.executeCommand('systemctl status auditd')).toBe('Unit auditd.service could not be found.');
    expect(await machine.executeCommand('auditctl -l')).toMatch(/auditctl: No such file or directory/);
    expect(await machine.executeCommand('ls -d /etc/audit')).toMatch(/cannot access '\/etc\/audit': No such file or directory/);
  });

  it('installing auditd again brings back a running service and its rules', async () => {
    const machine = server();
    await machine.executeCommand('apt purge -y auditd fail2ban');
    await machine.executeCommand('apt install -y auditd fail2ban');
    expect(await machine.executeCommand('systemctl is-active auditd fail2ban')).toBe('active\nactive');
    expect(await machine.executeCommand('auditctl -l')).toBe('No rules');
  });
});

describe('systemctl acts on every unit it is given', () => {
  it('disable --now removes each unit and stops each one', async () => {
    const machine = server();
    await machine.executeCommand('apt install -y fail2ban');
    expect(await machine.executeCommand('systemctl disable --now freeradius fail2ban')).toBe([
      'Synchronizing state of freeradius.service with SysV service script with /lib/systemd/systemd-sysv-install.', 'Executing: /lib/systemd/systemd-sysv-install disable freeradius',
      'Synchronizing state of fail2ban.service with SysV service script with /lib/systemd/systemd-sysv-install.', 'Executing: /lib/systemd/systemd-sysv-install disable fail2ban',
      'Removed /etc/systemd/system/multi-user.target.wants/freeradius.service.',
      'Removed /etc/systemd/system/multi-user.target.wants/fail2ban.service.',
    ].join('\n'));
    expect(await machine.executeCommand('systemctl is-active freeradius fail2ban')).toBe('inactive\ninactive');
  });

  it('stop stops each unit', async () => {
    const machine = server();
    await machine.executeCommand('systemctl stop cron atd');
    expect(await machine.executeCommand('systemctl is-active cron atd')).toBe('inactive\ninactive');
  });

  it('status reports each missing unit', async () => {
    expect(await server().executeCommand('systemctl status nosuch1 nosuch2')).toBe('Unit nosuch1.service could not be found.\nUnit nosuch2.service could not be found.');
  });
});
