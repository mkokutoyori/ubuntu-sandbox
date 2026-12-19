/**
 * A group member creates files in a directory its group may write, a setgid directory hands its group down, and /etc/shadow belongs to the
 * shadow group. Measured before the fix: `touch` by a member of the directory's group failed with "No such file or directory" (VirtualFileSystem.touch
 * did not pass the supplementary groups that createFileAt checks; a redirection and mkdir did, so only touch failed); a file or directory
 * created in a 2770 directory kept the creator's primary group and a subdirectory lost the setgid bit; /etc/shadow and /etc/gshadow were
 * root:root and their "-" backups 0600. Linux fs/inode.c inode_init_owner: a new inode takes the directory's group when the directory has
 * S_ISGID, and a directory inherits S_ISGID. shadow 4.8.1 lib/commonio.c create_backup gives the backup the owner and mode of the
 * original; Ubuntu ships /etc/shadow and /etc/gshadow as root:shadow 0640.
 * Discriminated with git stash on src/network: 3 of the 4 cases fall. The witness (touch in a 0777 directory) passes either way.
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

const withTeam = async (): Promise<LinuxServer> => {
  const machine = new LinuxServer('linux-server', 'SRV');
  for (const command of ['sudo groupadd team', 'sudo useradd -m -G team jo', 'sudo mkdir -p /srv/open /srv/team /srv/shared', 'sudo chmod 777 /srv/open',
    'sudo chgrp team /srv/team /srv/shared', 'sudo chmod 770 /srv/team', 'sudo chmod 2770 /srv/shared']) {
    await machine.executeCommand(command);
  }
  return machine;
};

describe('group directories, setgid and the shadow group', () => {
  it('WITNESS: touch creates a file in a 0777 directory', async () => {
    const machine = await withTeam();
    expect(await machine.executeCommand('sudo -u jo touch /srv/open/a')).toBe('');
    expect(await machine.executeCommand('sudo stat -c %U /srv/open/a')).toBe('jo');
  });

  it('touch creates a file where the group may write', async () => {
    const machine = await withTeam();
    expect(await machine.executeCommand('sudo -u jo touch /srv/team/a')).toBe('');
    expect(await machine.executeCommand('sudo stat -c %U:%G /srv/team/a')).toBe('jo:jo');
  });

  it('a setgid directory hands its group down, and its setgid bit to subdirectories', async () => {
    const machine = await withTeam();
    await machine.executeCommand('sudo -u jo touch /srv/shared/a');
    await machine.executeCommand('sudo -u jo mkdir /srv/shared/d');
    expect(await machine.executeCommand("sudo stat -c '%A %U:%G' /srv/shared/a /srv/shared/d")).toMatch(/^-\S+ jo:team\nd\S{5}s\S+ jo:team$/);
  });

  it('/etc/shadow and its backup belong to the shadow group', async () => {
    const machine = await withTeam();
    expect(await machine.executeCommand("sudo stat -c '%a %U:%G %n' /etc/shadow /etc/shadow- /etc/gshadow")).toBe(
      '640 root:shadow /etc/shadow\n640 root:shadow /etc/shadow-\n640 root:shadow /etc/gshadow',
    );
  });
});
