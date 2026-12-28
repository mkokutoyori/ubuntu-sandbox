/*
 * Probe — what the construction of a Linux machine asks of its own disk, and what it must still see there.
 *
 * Measured on 6a73db6a4 (second machine, so that shared tables are built): 42 758 path lookups, 180 ms in node. systemd asked, for each of its 155
 * units, whether a file existed in each search directory, each `.wants` of each target, each `.requires`; the inventory of packaged files read 11 000
 * paths one by one. Each directory is now listed once: about 22 700 lookups, 90 ms. The password of the shipped accounts is 5 000 rounds of SHA-512 per
 * account: the six hashes are constants, as in the image of a real distribution; `openssl passwd -6 -salt Ub2204Sandbox001 admin` gives the first one.
 *
 * On 6a73db6a4 two cases fall: the count, and the hashes (the constants did not exist). The three others pass on both sides: they are the witnesses that
 * a listing made once per reload still sees what an administrator writes by hand.
 */
import { describe, expect, it, vi } from 'vitest';
import '@/network/devices/platforms/linuxPlatform';
import { createDevice } from '@/network/devices/deviceFactoryCore';
import type { LinuxServer } from '@/network/devices/LinuxServer';
import { VirtualFileSystem } from '@/network/devices/linux/VirtualFileSystem';
import { sha512Crypt } from '@/crypto/passwords';

const MAX_LOOKUPS = 30_000;
const server = (): LinuxServer => createDevice('linux-server', 0, 0) as LinuxServer;

async function asRoot(machine: LinuxServer, ...lines: string[]): Promise<string> {
  let last = '';
  for (const line of lines) last = await machine.executeCommand(line);
  return last;
}

describe('a Linux machine boots without rereading its disk', () => {
  it('looks up less than thirty thousand paths', () => {
    createDevice('linux-pc', 0, 0);
    const lookups = vi.spyOn(VirtualFileSystem.prototype, 'resolveInode');
    createDevice('linux-pc', 0, 0);
    const count = lookups.mock.calls.length;
    lookups.mockRestore();
    expect(count).toBeGreaterThan(1_000);
    expect(count).toBeLessThan(MAX_LOOKUPS);
  });

  it('ships the accounts with the hash their password really gives', async () => {
    const { FACTORY_HASHES } = await import('@/network/devices/linux/iam/ShippedPasswordHashes');
    const pairs = Object.entries(FACTORY_HASHES);
    expect(pairs).toHaveLength(6);
    for (const [saltThenPassword, hash] of pairs) expect(hash).toBe(sha512Crypt(saltThenPassword.slice(16), saltThenPassword.slice(0, 16)));
    const shadow = await asRoot(server(), 'cat /etc/shadow');
    expect(shadow).toContain(`root:${FACTORY_HASHES.Ub2204Sandbox001admin}:`);
  });

  it('sees a unit linked by hand in a target after daemon-reload', async () => {
    const machine = server();
    const unit = '[Unit]\\nDescription=By hand\\n[Service]\\nType=oneshot\\nRemainAfterExit=yes\\nExecStart=/bin/true\\n';
    await asRoot(machine, `printf '${unit}' > /etc/systemd/system/byhand.service`, 'mkdir -p /etc/systemd/system/graphical.target.wants',
      'ln -s /etc/systemd/system/byhand.service /etc/systemd/system/graphical.target.wants/byhand.service', 'systemctl daemon-reload');
    expect(await asRoot(machine, 'systemctl show -p Wants graphical.target')).toContain('byhand.service');
    expect(await asRoot(machine, 'systemctl is-enabled byhand')).toContain('enabled');
  });

  it('sees a unit masked by hand after daemon-reload', async () => {
    const machine = server();
    await asRoot(machine, 'ln -s /dev/null /etc/systemd/system/cron.service', 'systemctl daemon-reload');
    expect(await asRoot(machine, 'systemctl is-enabled cron')).toContain('masked');
  });

  it('still opens the manual of a command, with the size of its file unchanged by the reading', async () => {
    const machine = server();
    const size = await asRoot(machine, 'stat -c %s $(readlink -f /usr/share/man/man1/pager.1.gz)');
    expect(Number(size)).toBeGreaterThan(100);
    expect(await asRoot(machine, 'zcat $(readlink -f /usr/share/man/man1/pager.1.gz)')).toMatch(/less/i);
    expect(await asRoot(machine, 'stat -c %s $(readlink -f /usr/share/man/man1/pager.1.gz)')).toBe(size);
  });
});
