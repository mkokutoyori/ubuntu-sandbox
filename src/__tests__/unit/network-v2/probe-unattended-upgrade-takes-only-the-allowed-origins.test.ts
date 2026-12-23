/**
 * unattended-upgrade, as unattended-upgrades 2.8ubuntu1 (the jammy package) ships it, upgrades only what an allowed origin
 * offers. Sources, read outside the repository: the jammy .deb (its /usr/share/unattended-upgrades/50unattended-upgrades and
 * 20auto-upgrades, installed verbatim by the postinst through ucf), the source tarball's `unattended-upgrade` (run,
 * get_allowed_origins_legacy, match_whitelist_string, is_allowed_origin, ver_in_allowed_origin, find_kept_packages,
 * kept_package_excuse, _setup_logging, LogInstallProgress, the OptionParser of __main__), and apt 2.4.15ubuntu0.1
 * apt-pkg/contrib/configuration.cc (ReadConfigFile, the apt.conf grammar) with apt-pkg/contrib/fileutl.cc (which files of
 * apt.conf.d are read).
 * Measured before the change: `unattended-upgrade` was "command not found", /etc/apt/apt.conf.d was empty and nothing read it.
 * Discriminated with git stash on src/network: 10 of the 11 cases fall. Passes either way: the WITNESS that the same machine
 * offers apt the jammy-updates version of chrony, the one unattended-upgrade must leave alone.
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
const ALLOWED = 'Allowed origins are: o=Ubuntu,a=jammy, o=Ubuntu,a=jammy-security, o=UbuntuESMApps,a=jammy-apps-security, o=UbuntuESM,a=jammy-infra-security';

describe('unattended-upgrade takes only the allowed origins', () => {
  it('WITNESS: apt is offered chrony from jammy-updates only', async () => {
    expect(await server().executeCommand('apt list --upgradable 2>/dev/null | grep ^chrony/'))
      .toBe('chrony/jammy-updates 4.2-2ubuntu2.1 amd64 [upgradable from: 4.2-2ubuntu2]');
  });

  it('the image ships the two configuration files of the package', async () => {
    const machine = server();
    expect(await machine.executeCommand('cat /etc/apt/apt.conf.d/20auto-upgrades'))
      .toBe('APT::Periodic::Update-Package-Lists "1";\nAPT::Periodic::Unattended-Upgrade "1";');
    expect(await machine.executeCommand('grep -v "^\\s*//" /etc/apt/apt.conf.d/50unattended-upgrades | grep -v "^\\s*$"')).toBe([
      'Unattended-Upgrade::Allowed-Origins {',
      '\t"${distro_id}:${distro_codename}";',
      '\t"${distro_id}:${distro_codename}-security";',
      '\t"${distro_id}ESMApps:${distro_codename}-apps-security";',
      '\t"${distro_id}ESM:${distro_codename}-infra-security";',
      '};',
      'Unattended-Upgrade::Package-Blacklist {',
      '};',
      'Unattended-Upgrade::DevRelease "auto";',
    ].join('\n'));
  });

  it('a dry run lists the security upgrades and leaves jammy-updates alone', async () => {
    const machine = server();
    const out = await machine.executeCommand('unattended-upgrade --dry-run -v');
    const lines = out.split('\n');
    expect(lines.slice(1, 5)).toEqual([
      'Starting unattended upgrades script', ALLOWED, 'Initial blacklist: ', 'Initial whitelist (not strict): ',
    ]);
    expect(lines).toContain('Option --dry-run given, *not* performing real actions');
    const planned = lines.find((line) => line.startsWith('Packages that will be upgraded: '))!.split(': ')[1].split(' ');
    expect(planned).toContain('openssh-server');
    expect(planned).not.toContain('chrony');
    expect(lines[lines.length - 1]).toBe("The list of kept packages can't be calculated in dry-run mode.");
    expect(await machine.executeCommand('dpkg -l openssh-server | tail -n 1')).toContain('1:8.9p1-3ubuntu0.6');
  });

  it('without -v nothing is printed, and the log file gets every line with its time and level', async () => {
    const machine = server();
    expect(await machine.executeCommand('unattended-upgrade --dry-run; echo "rc=$?"')).toBe('rc=0');
    const log = await machine.executeCommand('cat /var/log/unattended-upgrades/unattended-upgrades.log');
    expect(log).toMatch(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2},\d{3} INFO Starting unattended upgrades script$/m);
    expect(log).toContain(`INFO ${ALLOWED}`);
  });

  it('a real run upgrades from jammy-security, one dpkg log and one history stanza per package', async () => {
    const machine = server();
    await machine.executeCommand('unattended-upgrade');
    expect(await machine.executeCommand('dpkg -l openssh-server | tail -n 1')).toContain('1:8.9p1-3ubuntu0.18');
    expect(await machine.executeCommand('dpkg -l chrony | tail -n 1')).toContain('4.2-2ubuntu2 ');
    const dpkgLog = await machine.executeCommand('cat /var/log/unattended-upgrades/unattended-upgrades-dpkg.log');
    expect(dpkgLog).toMatch(/Log started: \d{4}-\d{2}-\d{2}  \d{2}:\d{2}:\d{2}\nPreparing to unpack \.\.\.\/openssh-server_1%3a8\.9p1-3ubuntu0\.18_amd64\.deb \.\.\.\nUnpacking openssh-server \(1:8\.9p1-3ubuntu0\.18\) over \(1:8\.9p1-3ubuntu0\.6\) \.\.\.\nSetting up openssh-server \(1:8\.9p1-3ubuntu0\.18\) \.\.\.\nLog ended: /);
    const history = await machine.executeCommand('cat /var/log/apt/history.log');
    expect(history).toContain('Commandline: /usr/bin/unattended-upgrade\nUpgrade: openssh-server:amd64 (1:8.9p1-3ubuntu0.6, 1:8.9p1-3ubuntu0.18)\n');
    expect(await machine.executeCommand('unattended-upgrade -v | tail -n 1'))
      .toBe('No packages found that can be upgraded unattended and no pending auto-removals');
  });

  it('a blacklisted package is kept back, said in the log and written to kept-back', async () => {
    const machine = server();
    await machine.executeCommand(`sed -i 's#^Unattended-Upgrade::Package-Blacklist {#&\\n    "openssh-";#' /etc/apt/apt.conf.d/50unattended-upgrades`);
    const out = await machine.executeCommand('unattended-upgrade -v');
    expect(out).toContain('\nInitial blacklist: openssh-\n');
    expect(out).not.toMatch(/Packages that will be upgraded: .*openssh/);
    expect(out.split('\n').slice(-3)).toEqual(['Package openssh-client is blacklisted.', 'Package openssh-server is blacklisted.', 'Package openssh-sftp-server is blacklisted.']);
    expect(await machine.executeCommand('cat /var/lib/unattended-upgrades/kept-back')).toBe('openssh-client openssh-server openssh-sftp-server');
  });

  it('an origin added by Origins-Pattern is allowed too', async () => {
    const machine = server();
    await machine.executeCommand(`printf 'Unattended-Upgrade::Origins-Pattern { "origin=Ubuntu,archive=\${distro_codename}-updates"; };\\n' > /etc/apt/apt.conf.d/51updates`);
    const out = await machine.executeCommand('unattended-upgrade --dry-run -v');
    expect(out).toContain(`${ALLOWED}, origin=Ubuntu,archive=jammy-updates`);
    expect(out).toMatch(/Packages that will be upgraded: .*\bchrony\b/);
  });

  it('a file of apt.conf.d with a bad extension is not read', async () => {
    const machine = server();
    await machine.executeCommand(`printf 'Unattended-Upgrade::Package-Blacklist { "openssh-"; };\\n' > /etc/apt/apt.conf.d/52blacklist.bak`);
    expect(await machine.executeCommand('unattended-upgrade --dry-run -v')).toContain('\nInitial blacklist: \n');
  });

  it('an #include of apt.conf is followed, a directory part by part', async () => {
    const machine = server();
    await machine.executeCommand(`mkdir -p /etc/apt/extra.d; printf 'Unattended-Upgrade::Package-Blacklist { "vim"; };\\n' > /etc/apt/extra.d/10vim`);
    await machine.executeCommand(`printf '#include "/etc/apt/extra.d/";\\n' > /etc/apt/apt.conf.d/60include`);
    expect(await machine.executeCommand('unattended-upgrade --dry-run -v')).toContain('\nInitial blacklist: vim\n');
    await machine.executeCommand(`printf 'Foo "bar" baz;\\n' > /etc/apt/apt.conf.d/61bad`);
    expect(await machine.executeCommand('unattended-upgrade -v; echo rc=$?'))
      .toBe('SystemError: E:Syntax error /etc/apt/apt.conf.d/61bad:1: Extra junk after value\nrc=1');
  });

  it('it refuses to run without root, after parsing its options', async () => {
    const machine = server();
    await machine.executeCommand('useradd -m alice');
    expect(await machine.executeCommand('su alice -c "unattended-upgrade --dry-run"; echo "rc=$?"'))
      .toBe('You need to be root to run this application\nrc=1');
    expect(await machine.executeCommand('su alice -c "unattended-upgrade --d"; echo "rc=$?"'))
      .toBe('Usage: unattended-upgrade [options]\n\nunattended-upgrade: error: ambiguous option: --d (--debug, --download-only, --dry-run?)\nrc=2');
  });

  it('--help prints the optparse help', async () => {
    const out = await server().executeCommand('unattended-upgrade --help');
    expect(out.split('\n').slice(0, 4)).toEqual(['Usage: unattended-upgrade [options]', '', 'Options:', '  -h, --help            show this help message and exit']);
    expect(out).toContain('  --minimal-upgrade-steps\n                        Upgrade in minimal steps (and allow interrupting with\n                        SIGTERM) (default)');
  });
});
