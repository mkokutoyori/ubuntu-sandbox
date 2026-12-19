/**
 * `cd` needs the search (x) permission on the directory and on every directory above it. Measured before the fix: in a shell opened by
 * `su - cam`, `cd /root` (0700 root) succeeded silently and `pwd` printed /root; the interpreter's cd builtin only asked whether the path
 * existed and was a directory. chdir(2) returns EACCES when search permission is denied on a component of the path, and bash prints
 * "cd: /root: Permission denied" (the prefix is the shell's name, see TODO.md). ACLs and ancestors are read by VfsPath.canExecute.
 * Discriminated with git stash on src/network and src/bash: 2 of the 3 cases fall. The witness (cd into one's own home) passes either way.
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

const asCam = async (): Promise<(command: string) => Promise<string>> => {
  const machine = new LinuxServer('linux-server', 'SRV');
  const session = machine.openShellSession({ user: 'root' });
  for (const command of ['useradd -m -s /bin/bash cam', 'mkdir -p /srv/closed/inner', 'chmod 711 /srv/closed/inner', 'chmod 700 /srv/closed', 'su - cam']) {
    await machine.executeCommandInSession(command, session);
  }
  return (command) => machine.executeCommandInSession(command, session);
};

describe('cd needs the search permission', () => {
  it('WITNESS: cam enters its own home', async () => {
    const run = await asCam();
    await run('cd /tmp');
    await run('cd /home/cam');
    expect(await run('pwd')).toBe('/home/cam');
  });

  it('cd /root is refused, and the shell stays where it was', async () => {
    const run = await asCam();
    expect(await run('cd /root')).toBe('bash: cd: /root: Permission denied');
    expect(await run('pwd')).toBe('/home/cam');
  });

  it('a searchable directory under a closed one is refused too', async () => {
    const run = await asCam();
    expect(await run('cd /srv/closed/inner')).toBe('bash: cd: /srv/closed/inner: Permission denied');
  });
});
