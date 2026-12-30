/*
 * Probe — what every machine of a type has in common is worked out once, and answers what it answered.
 *
 * Measured on e420b5d4c while looking for the time an opening takes (closing lab of the Linux book: 1.5 s in Node, 1.0 s after). Every machine hashed the
 * 2 500 files of its packages again, a daemon-reload read again every unit file, each manual page looked behind every link of man1, and reading a kernel
 * parameter rebuilt the process tree. /etc/postfix/main.cf was declared as a conffile of postfix, so the status file of dpkg carried the host name and could
 * not be shared; the real package (postfix_3.6.4-1ubuntu1_amd64.deb) does not list it: its postinst copies main.cf.debian, its postrm removes /etc/postfix.
 *
 * On e420b5d4c five cases of seven fall: the package database that changes with the name of the machine, main.cf, the unit read again, the links followed for
 * a manual page, and the process tree refreshed by /proc/sys. The two others pass on both sides: the unit edited, dropped in or disabled before a
 * daemon-reload, and a program that finds itself in /proc.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import '@/network/devices/platforms/linuxPlatform';
import { createDevice } from '@/network/devices/deviceFactoryCore';
import type { LinuxServer } from '@/network/devices/LinuxServer';
import type { LinuxService } from '@/network/devices/linux/service/LinuxService';
import type { VirtualFileSystem } from '@/network/devices/linux/VirtualFileSystem';
import { restoreProductionDefaults } from '../../support/productionDefaults';

interface Inside {
  readonly vfs: VirtualFileSystem;
  readonly serviceMgr: { readonly units: ReadonlyMap<string, LinuxService> };
}

const DPKG_FILES = 'cd /var/lib/dpkg && sha256sum status info/* | sha256sum';

const typed = async (device: LinuxServer, line: string): Promise<string> => String(await device.executeCommand(line)).trimEnd();
const inside = (device: LinuxServer): Inside => (device as unknown as { executor: Inside }).executor;
const server = (name: string): LinuxServer => createDevice('linux-server', 0, 0, name) as LinuxServer;

beforeEach(() => restoreProductionDefaults());
afterEach(() => vi.restoreAllMocks());

describe('what the machines of one type have in common', () => {
  it('the package database handed over is the one dpkg would have written, whatever the name of the machine', async () => {
    const [computed, first, second] = ['A', 'SRV-WEB', 'C'].map(server);
    await typed(computed, 'dpkg -l');
    for (const machine of [first, second]) machine.openPackageDatabase();
    const expected = await typed(computed, DPKG_FILES);
    expect(expected).toMatch(/^[0-9a-f]{64} /);
    expect(await typed(first, DPKG_FILES)).toBe(expected);
    expect(await typed(second, DPKG_FILES)).toBe(expected);
  });

  it('main.cf belongs to the postinst of postfix: dpkg does not know it, a purge takes it away', async () => {
    const machine = server('SRV');
    expect(await typed(machine, 'dpkg -S /etc/postfix/postfix-files')).toBe('postfix: /etc/postfix/postfix-files');
    expect(await typed(machine, "grep -c '/etc/postfix/main.cf' /var/lib/dpkg/status")).toBe('0');
    await typed(machine, "sudo postconf -e 'relayhost = [mail.exemple.fr]'");
    expect(await typed(machine, 'dpkg --verify postfix')).toBe('');
    await typed(machine, 'sudo apt-get purge -y postfix');
    expect(await typed(machine, 'ls -d /etc/postfix')).toBe("ls: cannot access '/etc/postfix': No such file or directory");
  });

  it('a daemon-reload does not read again a unit that did not change', async () => {
    const machine = server('SRV');
    const before = inside(machine).serviceMgr.units.get('cron')!.fragments;
    await typed(machine, 'sudo systemctl daemon-reload');
    expect(inside(machine).serviceMgr.units.get('cron')!.fragments).toBe(before);
  });

  it('a daemon-reload reads the unit that was edited, dropped in or disabled', async () => {
    const machine = server('SRV');
    const description = 'systemctl show -p Description --value cron';
    const original = await typed(machine, description);
    await typed(machine, "sudo sed -i 's/^Description=.*/Description=Retouchee/' /lib/systemd/system/cron.service");
    await typed(machine, 'sudo systemctl daemon-reload');
    expect(await typed(machine, description)).toBe('Retouchee');
    await typed(machine, 'sudo mkdir -p /etc/systemd/system/cron.service.d');
    await typed(machine, "printf '[Unit]\\nDescription=Surchargee\\n' | sudo tee /etc/systemd/system/cron.service.d/a.conf");
    await typed(machine, 'sudo systemctl daemon-reload');
    expect(await typed(machine, description)).toBe('Surchargee');
    await typed(machine, 'sudo rm -r /etc/systemd/system/cron.service.d');
    await typed(machine, `sudo sed -i 's/^Description=.*/Description=${original}/' /lib/systemd/system/cron.service`);
    await typed(machine, 'sudo systemctl daemon-reload');
    expect(await typed(machine, description)).toBe(original);
    await typed(machine, 'sudo rm /etc/systemd/system/multi-user.target.wants/cron.service');
    await typed(machine, 'sudo systemctl daemon-reload');
    expect(await typed(machine, 'systemctl is-enabled cron')).toContain('disabled');
  });

  it('a manual page is looked for behind its own link only', async () => {
    const machine = server('SRV');
    const { vfs } = inside(machine);
    const links = vfs.listDirectory('/usr/share/man/man1')!.filter(({ inode }) => inode.type === 'symlink').length;
    const followed = vi.spyOn(vfs, 'realpath');
    expect(await typed(machine, 'man -w nc')).toBe('/usr/share/man/man1/nc_openbsd.1.gz');
    const manuals = followed.mock.calls.filter(([path]) => path.startsWith('/usr/share/man/man1/')).map(([path]) => path);
    expect(links).toBeGreaterThan(5);
    expect(new Set(manuals)).toEqual(new Set(['/usr/share/man/man1/nc.1.gz']));
  });

  it('reading a kernel parameter leaves the process tree alone, reading a process refreshes it', () => {
    const { vfs } = inside(server('SRV'));
    const refresh = vi.fn();
    vfs.refreshProcesses = refresh;
    expect(vfs.readFile('/proc/sys/kernel/ostype')).toContain('Linux');
    expect(refresh).not.toHaveBeenCalled();
    vfs.exists('/proc/1/status');
    expect(refresh).toHaveBeenCalled();
  });

  it('a program finds itself in /proc though nothing painted it beforehand', async () => {
    const machine = server('SRV');
    expect(await typed(machine, "nice -n 5 bash -c 'cat /proc/$$/comm; readlink /proc/self | grep -c .'")).toBe('bash\n1');
    expect(await typed(machine, "sudo -u nobody bash -c 'ls -d /proc/$$'")).toMatch(/^\/proc\/\d+$/);
  });
});
