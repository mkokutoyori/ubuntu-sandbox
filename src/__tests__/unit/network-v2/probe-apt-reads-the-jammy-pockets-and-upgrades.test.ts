/**
 * apt reads the pockets the Ubuntu 22.04 cloud image declares and upgrades from them. Sources, read outside the repository:
 * cloud-init 22.1 templates/sources.list.ubuntu.tmpl rendered for jammy (four suites: jammy, jammy-updates, jammy-backports on
 * archive.ubuntu.com, jammy-security on security.ubuntu.com); the jammy, jammy-updates and jammy-security Packages indexes of
 * archive.ubuntu.com for main and universe (the versions of the catalogue); apt 2.4.15ubuntu0.1 apt-private/private-update.cc
 * ("%i packages can be upgraded. Run 'apt list --upgradable' to see them." / "All packages are up to date.", only for apt, not
 * apt-get), private-list.cc ("[upgradable from: %s]", "[installed,local]"), private-show.cc (policy: " *** " on the installed row,
 * priority 500 for an archive, 100 for /var/lib/dpkg/status), private-install.cc (the question "Do you want to continue? [Y/n] "
 * and "Abort." when nothing answers), apt-pkg/algorithms.cc (simulation lines "Inst p [old] (new origin [arch])" and "Conf"),
 * apt-pkg/deb/dpkgpm.cc (the history.log stanza Start-Date / Commandline / Upgrade: p:arch (old, new) / End-Date); dpkg
 * 1.21.1ubuntu2.7 lib/dpkg/version.c (verrevcmp), lib/dpkg/parsehelp.c (parseversion messages), src/enquiry.c (cmpversions
 * relation table) and src/main.c (printforhelp).
 * Measured before the fix: `apt update` printed one Hit line, `apt upgrade` answered "0 upgraded", `dpkg -l` showed no version
 * change ever, `systemctl --version` and the ssh banner were constants, and `dpkg --compare-versions` answered
 * "dpkg: need an action option".
 * Discriminated with git stash on src/network: 12 of the 14 cases fall. Pass either way: the WITNESS that the image ships
 * OpenSSH 8.9p1 (ssh -V had the same text before), and the NON-REGRESSION that `apt-get update` prints no upgrade count.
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
const OPENSSH_UPDATE = '1:8.9p1-3ubuntu0.18';
const OPENSSH_IMAGE = '1:8.9p1-3ubuntu0.6';

describe('apt reads the jammy pockets and upgrades from them', () => {
  it('WITNESS: the image ships OpenSSH 8.9p1 of jammy', async () => {
    expect(await server().executeCommand('ssh -V')).toBe('OpenSSH_8.9p1 Ubuntu-3ubuntu0.6, OpenSSL 3.0.2 15 Mar 2022');
  });

  it('apt update hits the four suites of sources.list and counts the upgrades', async () => {
    const out = await server().executeCommand('apt update');
    expect(out.split('\n').slice(0, 4)).toEqual([
      'Hit:1 http://archive.ubuntu.com/ubuntu jammy InRelease',
      'Hit:2 http://archive.ubuntu.com/ubuntu jammy-updates InRelease',
      'Hit:3 http://archive.ubuntu.com/ubuntu jammy-backports InRelease',
      'Hit:4 http://security.ubuntu.com/ubuntu jammy-security InRelease',
    ]);
    expect(out).toMatch(/\n\d+ packages can be upgraded\. Run 'apt list --upgradable' to see them\.$/);
  });

  it('NON-REGRESSION: apt-get update prints no upgrade count', async () => {
    expect(await server().executeCommand('apt-get update')).not.toContain('can be upgraded');
  });

  it('apt list --upgradable names the suites that carry the candidate', async () => {
    const out = await server().executeCommand('apt list --upgradable 2>/dev/null | grep ^openssh-server/');
    expect(out).toBe(`openssh-server/jammy-updates,jammy-security ${OPENSSH_UPDATE} amd64 [upgradable from: ${OPENSSH_IMAGE}]`);
  });

  it('a pocket commented out of sources.list no longer offers its versions', async () => {
    const machine = server();
    await machine.executeCommand("sed -i 's/^deb \\(.*jammy-updates\\)/# deb \\1/' /etc/apt/sources.list");
    expect(await machine.executeCommand('apt list --upgradable 2>/dev/null | grep ^openssh-server/'))
      .toBe(`openssh-server/jammy-security ${OPENSSH_UPDATE} amd64 [upgradable from: ${OPENSSH_IMAGE}]`);
  });

  it('apt-cache policy prints the version table with its priorities', async () => {
    expect(await server().executeCommand('apt-cache policy openssh-server')).toBe([
      'openssh-server:',
      `  Installed: ${OPENSSH_IMAGE}`,
      `  Candidate: ${OPENSSH_UPDATE}`,
      '  Version table:',
      `     ${OPENSSH_UPDATE} 500`,
      '        500 http://archive.ubuntu.com/ubuntu jammy-updates/main amd64 Packages',
      '        500 http://security.ubuntu.com/ubuntu jammy-security/main amd64 Packages',
      ` *** ${OPENSSH_IMAGE} 100`,
      '        100 /var/lib/dpkg/status',
      '     1:8.9p1-3 500',
      '        500 http://archive.ubuntu.com/ubuntu jammy/main amd64 Packages',
    ].join('\n'));
  });

  it('apt upgrade with nobody to answer aborts and changes nothing', async () => {
    const machine = server();
    const out = await machine.executeCommand('apt upgrade; echo "rc=$?"');
    expect(out).toMatch(/\nThe following packages will be upgraded:\n[\s\S]*\bopenssh-server\b[\s\S]*\n\d+ upgraded, 0 newly installed, 0 to remove and 0 not upgraded\.\nDo you want to continue\? \[Y\/n\] Abort\.\nrc=1$/);
    expect(await machine.executeCommand('dpkg -l openssh-server | tail -n 1')).toContain(OPENSSH_IMAGE);
  });

  it('the terminal asks the question of apt upgrade before running it', async () => {
    const plan = server().interactionPlanFor('apt upgrade', { currentUser: 'root', currentUid: 0 });
    expect(plan?.steps.map((step) => (step.kind === 'text' ? step.prompt : step.kind)))
      .toEqual(['output', 'Do you want to continue? [Y/n] ', 'run']);
  });

  it('apt-get -s upgrade prints the Inst line with the old and the new version', async () => {
    expect(await server().executeCommand('apt-get -s upgrade | grep "^Inst openssh-server"'))
      .toBe(`Inst openssh-server [${OPENSSH_IMAGE}] (${OPENSSH_UPDATE} Ubuntu:22.04/jammy-updates, Ubuntu:22.04/jammy-security [amd64])`);
  });

  it('apt upgrade -y installs the candidate, and dpkg then reports it', async () => {
    const machine = server();
    expect(await machine.executeCommand('apt upgrade -y')).toContain(`Unpacking openssh-server (${OPENSSH_UPDATE}) over (${OPENSSH_IMAGE}) ...`);
    expect(await machine.executeCommand('dpkg -l openssh-server | tail -n 1')).toContain(OPENSSH_UPDATE);
    expect(await machine.executeCommand('apt list --upgradable 2>/dev/null')).toBe('Listing... Done');
  });

  it('the upgrade is written to /var/log/apt/history.log', async () => {
    const machine = server();
    await machine.executeCommand('apt upgrade -y');
    const history = await machine.executeCommand('cat /var/log/apt/history.log');
    expect(history).toMatch(/\nStart-Date: \d{4}-\d{2}-\d{2}  \d{2}:\d{2}:\d{2}\nCommandline: apt upgrade -y\nUpgrade: .*\n/);
    expect(history).toContain(`openssh-server:amd64 (${OPENSSH_IMAGE}, ${OPENSSH_UPDATE})`);
    expect(history).toMatch(/\nEnd-Date: \d{4}-\d{2}-\d{2}  \d{2}:\d{2}:\d{2}\n?$/);
  });

  it('what announces a version follows the installed package', async () => {
    const machine = server();
    expect(await machine.executeCommand('systemctl --version | head -n 1')).toBe('systemd 249 (249.11-0ubuntu3)');
    await machine.executeCommand('apt upgrade -y');
    expect(await machine.executeCommand('systemctl --version | head -n 1')).toBe('systemd 249 (249.11-0ubuntu3.23)');
    expect(await machine.executeCommand('ssh -V')).toBe('OpenSSH_8.9p1 Ubuntu-3ubuntu0.18, OpenSSL 3.0.2 15 Mar 2022');
  });

  it('dpkg --compare-versions orders as verrevcmp and answers by exit status', async () => {
    const machine = server();
    expect(await machine.executeCommand(`dpkg --compare-versions ${OPENSSH_UPDATE} gt ${OPENSSH_IMAGE}; echo $?`)).toBe('0');
    expect(await machine.executeCommand('dpkg --compare-versions 1.0~rc1 lt 1.0; echo $?')).toBe('0');
    expect(await machine.executeCommand('dpkg --compare-versions 2:1 lt 1:9; echo $?')).toBe('1');
    expect(await machine.executeCommand('dpkg --compare-versions a1 lt 1; echo $?'))
      .toBe("dpkg: warning: version 'a1' has bad syntax: version number does not start with digit\n1");
  });

  it('dpkg --compare-versions refuses a bad relation with the help of dpkg', async () => {
    const out = await server().executeCommand('dpkg --compare-versions 1 zz 2; echo $?');
    expect(out.split('\n')[0]).toBe('dpkg: error: --compare-versions bad relation');
    expect(out).toMatch(/Use 'apt' or 'aptitude' for user-friendly package management;[\s\S]*\n2$/);
  });
});
