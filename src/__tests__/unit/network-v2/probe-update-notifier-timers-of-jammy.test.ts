/**
 * MEASURED: four timers the jammy server image enables were absent (update-notifier-download,
 * update-notifier-motd, ua-timer, apport-autoreport) with the programs they start;
 * `do-release-upgrade` answered `command not found`, a condition of a unit started by the first
 * boot was never evaluated, and a network command named by its path under /usr/lib was not found.
 * AUTHORITY: unit files, scripts and Python sources of the .debs update-notifier-common
 * 3.192.54.8, ubuntu-release-upgrader-core 1:22.04.21, python3-update-manager 1:22.04.22
 * (MetaRelease.py), ubuntu-pro-client 38ubuntu0~22.04 and apport 2.20.11-0ubuntu82.10; the
 * option texts are those optparse prints for the declared options.
 * DISCRIMINATION: all the cases fall before, the WITNESS excepted.
 */
import { describe, it, expect } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { Cable } from '@/network/hardware/Cable';

const server = (name = 'SRV'): { device: LinuxServer; run: (line: string) => Promise<string> } => {
  const device = new LinuxServer('linux-server', name, 0, 0);
  device.powerOn();
  return { device, run: async (line) => (await device.executeCommand(line)).trimEnd() };
};

const META_RELEASE = [
  ['jammy', '22.04 LTS', 'Thu, 21 April 2022 22:04:00 UTC'], ['noble', '24.04.1 LTS', 'Thu, 25 April 2024 00:24:04 UTC'],
].map(([dist, version, date]) => `Dist: ${dist}\nName: x\nVersion: ${version}\nDate: ${date}\nSupported: 1\n`).join('\n');

async function withUpstream(): Promise<{ run: (line: string) => Promise<string> }> {
  const client = server('CLI');
  const web = server('WEB');
  new Cable('c').connect(client.device.getPort('eth0')!, web.device.getPort('eth0')!);
  await client.run('ip addr add 10.0.0.1/24 dev eth0; ip link set eth0 up');
  await web.run(`ip addr add 10.0.0.2/24 dev eth0; ip link set eth0 up; systemctl start nginx; printf '${META_RELEASE.replace(/\n/g, '\\n')}' > /var/www/html/meta-release-lts`);
  await client.run("sed -i 's#^URI_LTS.*#URI_LTS = http://10.0.0.2/meta-release-lts#' /etc/update-manager/meta-release");
  return client;
}

describe('the update timers of an Ubuntu 22.04 server', () => {
  it('WITNESS: the timers of the other packages are there', async () => {
    expect(await server().run('systemctl is-enabled fstrim.timer')).toBe('enabled');
  });

  it('lists the ones whose conditions hold, and --all adds ua-timer and apport-autoreport', async () => {
    const { run } = server();
    const shown = await run('systemctl list-timers');
    expect(shown).toContain('update-notifier-download.timer update-notifier-download.service');
    expect(shown).toContain('update-notifier-motd.timer');
    expect(shown).not.toMatch(/ua-timer|apport/);
    expect(shown).toContain('12 timers listed.');
    expect(await run('systemctl list-timers --all | tail -1')).toBe('14 timers listed.');
    expect(await run('systemctl is-enabled ua-timer.timer apport-autoreport.timer')).toBe('enabled\nenabled');
  });

  it('a unit the first boot skipped says which condition was not met, and never started', async () => {
    const { run } = server();
    const status = await run('systemctl status ua-timer.timer');
    expect(status).toContain('Active: inactive (dead)');
    expect(status).toContain('└─ ConditionPathExists=/var/lib/ubuntu-advantage/private/machine-token.json was not met');
    expect(await run('journalctl -u ua-timer.timer -o cat')).toBe('Condition check resulted in Ubuntu Pro Timer for running repeated jobs being skipped.');
    expect(await run('dpkg -S /lib/systemd/system/ua-timer.timer /lib/systemd/system/apport-autoreport.service /usr/bin/do-release-upgrade')).toBe(
      'ubuntu-pro-client: /lib/systemd/system/ua-timer.timer\napport: /lib/systemd/system/apport-autoreport.service\nubuntu-release-upgrader-core: /usr/bin/do-release-upgrade');
  });

  it('package-data-downloader records the packages whose data could not be fetched', async () => {
    const { run } = server();
    expect(await run('systemctl start update-notifier-download; systemctl show update-notifier-download -p Result')).toBe('Result=success');
    await run("printf 'Url: http://nowhere.example/a.exe\\nSha256: aa\\n\\nScript: /bin/true\\n' > /usr/share/package-data-downloads/ttf-demo");
    expect(await run('/usr/lib/update-notifier/package-data-downloader')).toContain('ttf-demo: processing...\nttf-demo: downloading http://nowhere.example/a.exe');
    expect(await run('ls -1 /var/lib/update-notifier/package-data-downloads; grep -c ttf-demo /var/lib/update-notifier/user.d/data-downloads-failed')).toBe('partial\nttf-demo.failed\n1');
    await run('rm /usr/share/package-data-downloads/ttf-demo; systemctl start update-notifier-download');
    expect(await run('ls /var/lib/update-notifier/user.d')).toBe('');
  });
});

describe('do-release-upgrade', () => {
  it('reads its options as optparse', async () => {
    const { run } = server();
    expect(await run('do-release-upgrade -V')).toBe('do-release-upgrade: version 22.04.21');
    expect(await run('do-release-upgrade --zz 2>&1; echo $?')).toBe('Usage: do-release-upgrade [options]\n\ndo-release-upgrade: error: no such option: --zz\n2');
    expect(await run('do-release-upgrade -m 2>&1 | tail -1')).toBe('do-release-upgrade: error: -m option requires 1 argument');
    expect(await run('do-release-upgrade -d -p; echo $?')).toBe('The options --devel-release and --proposed are\nmutually exclusive. Please use only one of them.\n1');
  });

  it('without the network it says so and finds nothing', async () => {
    const { run } = server();
    expect(await run('do-release-upgrade -c; echo $?')).toBe([
      'Checking for a new Ubuntu release', 'Failed to connect to https://changelogs.ubuntu.com/meta-release-lts. Check your Internet connection or proxy settings',
      'There is no development version of an LTS available.', 'To upgrade to the latest non-LTS development release ', 'set Prompt=normal in /etc/update-manager/release-upgrades.', '1'].join('\n'));
    expect(await run("sed -i 's/Prompt=lts/Prompt=never/' /etc/update-manager/release-upgrades; do-release-upgrade | tail -1")).toBe('is set to never so upgrading is not possible.');
  });

  it('reads the meta-release file over HTTP, and the message of the day repeats it', async () => {
    const { run } = await withUpstream();
    const announced = "New release '24.04.1 LTS' available.\nRun 'do-release-upgrade' to upgrade to it.";
    expect(await run('/usr/lib/ubuntu-release-upgrader/check-new-release -q; echo $?')).toBe(`${announced}\n0`);
    expect(await run('ls /var/lib/update-manager; do-release-upgrade | tail -1')).toBe('meta-release-lts\nPlease install all available updates for your release before upgrading.');
    await run('/usr/lib/ubuntu-release-upgrader/release-upgrade-motd; sleep 2');
    expect(await run('cat /var/lib/ubuntu-release-upgrader/release-upgrade-available')).toBe(announced);
    expect(await run('/etc/update-motd.d/91-release-upgrade')).toBe(announced);
  });
});
