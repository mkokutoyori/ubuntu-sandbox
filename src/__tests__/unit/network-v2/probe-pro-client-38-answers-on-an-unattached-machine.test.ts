/*
 * ubuntu-pro-client 38ubuntu0~22.04 (the package of jammy-updates, read: uaclient/cli/*.py, status.py, security_status.py, event_logger.py, messages/__init__.py) and the acceptance tests of
 * canonical/ubuntu-pro-client (features/cli/help.feature, status.feature, enable.feature), which hold what the real client printed on jammy: the help of every verb, the table of the services an unattached
 * jammy machine is offered, the refusals. /usr/bin/pro and /usr/bin/ua are links to ubuntu-advantage; ubuntu-security-status of update-manager-core 1:22.04.22 says it was replaced and runs pro security-status.
 *
 * The machine is never attached: the contract server is not simulated beyond the public list of services, so a token is refused (Invalid token), the code of a sign in expires, and the vulnerability data of
 * ubuntu.com is out of reach (Failed to connect).
 *
 * Measured against the commit before (git stash push -- src/network): the 9 cases fall (pro, ua, ubuntu-advantage and ubuntu-security-status were unknown commands).
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { MACAddress, resetCounters } from '@/network/core/types';
import { EquipmentRegistry } from '@/network/equipment/EquipmentRegistry';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';

let machine: LinuxServer;
const run = (command: string): Promise<string> => machine.executeCommand(command);

beforeEach(() => {
  resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); EquipmentRegistry.resetInstance();
  machine = new LinuxServer('linux-server', 'SRV');
  machine.powerOn();
});

describe('pro on an unattached jammy', () => {
  it('status lists the services on offer, --all the others too', async () => {
    expect(await run('pro status')).toBe([
      'SERVICE          AVAILABLE  DESCRIPTION',
      'anbox-cloud      yes        Scalable Android in the cloud',
      'esm-apps         yes        Expanded Security Maintenance for Applications',
      'esm-infra        yes        Expanded Security Maintenance for Infrastructure',
      'fips-preview     yes        Preview of FIPS crypto packages undergoing certification with NIST',
      'fips-updates     yes        FIPS compliant crypto packages with stable security updates',
      'livepatch        yes        Canonical Livepatch service',
      'realtime-kernel  yes        Ubuntu kernel with PREEMPT_RT patches integrated',
      'usg              yes        Security compliance and audit tools',
      '', "For a list of all Ubuntu Pro services, run 'pro status --all'", '',
      'This machine is not attached to an Ubuntu Pro subscription.', 'See https://ubuntu.com/pro',
    ].join('\n'));
    expect(await run('ua status --all')).toContain('landscape        no         Management and administration tool for Ubuntu\n');
  });

  it('status warns a pipe and speaks json and yaml', async () => {
    expect(await run('pro status | head -1')).toMatch(/^WARNING: this output is intended to be human readable, and subject to change\./);
    expect(JSON.parse(await run('pro status --format json'))).toMatchObject({ attached: false, execution_status: 'inactive', result: 'success', version: '38ubuntu0~22.04' });
    expect(await run('pro status --format yaml')).toContain("_schema_version: '0.1'\naccount:\n  created_at: ''\n");
  });

  it('help prints what the acceptance tests recorded and describes a service', async () => {
    expect(await run('pro')).toMatch(/^usage: pro \[-h\] \[--debug\] \[--version\] <command> \.\.\.\n\nQuick start commands:\n\n {2}status {11}current status of all Ubuntu Pro services\n/);
    expect(await run('pro config unset --help')).toContain('usage: pro config unset [-h] key\n\nUnset an Ubuntu Pro configuration setting, restoring the default value.\n');
    expect(await run('pro help livepatch')).toMatch(/^Name:\nlivepatch\n\nAvailable:\nyes\n\nHelp:\nLivepatch provides selected high and critical kernel CVE fixes/);
    expect(await run('pro help nothing; echo $?')).toBe("No help available for 'nothing'\n1");
  });

  it('attach, detach, enable and disable refuse in the words of the client', async () => {
    expect(await run('pro attach C1234; echo $?')).toBe('Invalid token. See https://ubuntu.com/pro/dashboard\n1');
    expect(await run('pro attach; echo $?')).toMatch(/^Initiating attach operation\.\.\.\n\nPlease sign in to your Ubuntu Pro account at this link:\nhttps:\/\/ubuntu\.com\/pro\/attach\nAnd provide the following code: [\s\S]*\nFailed to perform attach\.\.\.\nThe magic attach token is invalid, has expired or never existed\n1$/);
    expect(await run('pro detach')).toBe('This machine is not attached to an Ubuntu Pro subscription.\nSee https://ubuntu.com/pro');
    expect(await run('pro enable esm-infra; echo $?')).toBe(
      "Cannot enable services when unattached - nothing to do.\nTo use 'esm-infra' you need an Ubuntu Pro subscription.\nPersonal and community subscriptions are available at no charge.\nSee https://ubuntu.com/pro\n1");
    expect(await run('pro enable unknown')).toBe("Cannot enable unknown service 'unknown'.");
    expect(await run('useradd -m walter; su - walter -c "pro disable livepatch"')).toBe('This command must be run as root (try using sudo).');
    expect(await run('pro nothing; echo $?')).toMatch(/^usage: pro \[-h\] \[--debug\] \[--version\] <command> \.\.\.\npro: error: argument <command>: invalid choice: 'nothing' \(choose from 'api', 'attach', [\s\S]*\)\n2$/);
  });

  it('config keeps its settings in user-config.json and refuses the wrong ones', async () => {
    expect(await run('pro config set apt_news=false; pro config show apt_news; cat /var/lib/ubuntu-advantage/user-config.json')).toBe('apt_news False\n{"apt_news": false}');
    expect(await run('pro config unset apt_news; pro config show apt_news')).toBe('apt_news True');
    expect(await run('pro config set metering_timer=soon')).toMatch(/Cannot set metering_timer to soon: <value> for interval must be a positive integer\.$/);
    expect(await run('pro config set http_proxy=http://10.0.0.1:3128')).toBe('"http://10.0.0.1:3128" is not working. Not setting as proxy.');
    expect(await run('pro config show colour')).toMatch(/^\n'colour' must be one of: http_proxy, https_proxy, /);
  });

  it('fix, cve and cves check the name and then miss the network', async () => {
    expect(await run('pro fix log4shell')).toBe('Error: issue "log4shell" is not recognized.\nUsage: "pro fix CVE-yyyy-nnnn" or "pro fix USN-nnnn"');
    expect(await run('pro fix CVE-2021-44228; echo $?')).toBe('Failed to connect to https://ubuntu.com/security/cves/CVE-2021-44228.json\n[Errno -2] Name or service not known\n1');
  });
});

describe('what it counts', () => {
  it('security-status counts the installed packages by repository, and names those of universe', async () => {
    const total = Number(await run("dpkg-query -W -f '${db:Status-Abbrev}\\n' | grep -c ^ii"));
    const status = await run('pro security-status');
    const [, all, main, universe] = /^(\d+) packages installed:\n +(\d+) packages from Ubuntu Main\/Restricted repository\n +(\d+) packages from Ubuntu Universe\/Multiverse repository\n\n/.exec(status) as RegExpExecArray;
    expect(Number(all)).toBe(total);
    expect(Number(main) + Number(universe)).toBe(total);
    expect(status).toContain('The system apt cache may be outdated. Make sure to run\n    sudo apt update\n');
    expect(await run('apt-get update >/dev/null; pro security-status')).not.toContain('sudo apt update');
    expect(await run('pro security-status --esm-apps')).toMatch(/Installed packages covered by esm-apps:\n {2}[\s\S]*\bnmap\b/);
    expect(await run('ubuntu-security-status')).toBe(`This command has been replaced with 'pro security-status'.\n${await run('pro security-status')}`);
  });

  it('the reboot it reports is the one a package asked for', async () => {
    expect(await run('pro system reboot-required')).toBe('no');
    await run('apt-get install -y --reinstall dbus');
    expect(await run('pro system reboot-required')).toBe('yes');
    expect(JSON.parse(await run('pro api u.pro.security.status.reboot_required.v1')).data.attributes).toMatchObject({ reboot_required: 'yes', reboot_required_packages: { kernel_packages: [], standard_packages: ['dbus'] } });
    expect(await run('pro api u.pro.nothing.v1; echo $?')).toMatch(/"code": "api-invalid-endpoint"[\s\S]*"result": "failure"[\s\S]*\n1$/);
  });

  it('pro and ua are links of the package', async () => {
    expect(await run('readlink /usr/bin/pro /usr/bin/ua')).toBe('ubuntu-advantage\nubuntu-advantage');
    expect(await run('dpkg -S /usr/bin/ua /usr/bin/ubuntu-security-status')).toBe('ubuntu-pro-client: /usr/bin/ua\nupdate-manager-core: /usr/bin/ubuntu-security-status\n');
  });
});
