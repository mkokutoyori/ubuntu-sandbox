/**
 * The access time follows the inode's A attribute and the mount's atime option, and `chattr -v` on ext4 logs the kernel's
 * warning. Sources read outside the repository: Linux v5.15 fs/inode.c touch_atime/atime_needs_update (S_NOATIME from the
 * inode first, then MNT_NOATIME, then MNT_STRICTATIME or the default relatime_need_update), fs/ext4/inode.c
 * ext4_set_inode_flags (EXT4_NOATIME_FL gives S_NOATIME), fs/ext4/ioctl.c __ext4_ioctl EXT4_IOC_SETVERSION
 * (inode_owner_or_capable, then ext4_warning "Setting inode version is not supported with metadata_csum enabled." at line
 * 878 and -ENOTTY), fs/ext4/super.c __ext4_warning ("EXT4-fs warning (device %s): %s:%d: %pV").
 * Measured before: `chattr +A` and a noatime mount were stored and printed, and every read still moved the access time by
 * the relatime rule; `chattr -v` answered ENOTTY and the kernel log stayed silent.
 * Discriminated with git stash on src/network: 3 of the 4 cases fall. Pass either way: the WITNESS that an ordinary read
 * moves the access time.
 */
import { describe, it, expect } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';

function server(): LinuxServer {
  const machine = new LinuxServer('linux-server', 'SRV');
  machine.powerOn();
  return machine;
}

const READ_AND_STAT = (path: string): string => `touch -a -d 2020-01-01 ${path}; cat ${path} > /dev/null; stat -c %x ${path} | cut -c1-4`;

describe('the access time on read', () => {
  it('WITNESS: an ordinary read moves it', async () => {
    const s = server();
    await s.executeCommand('echo x > /srv/f');
    expect(await s.executeCommand(READ_AND_STAT('/srv/f'))).not.toBe('2020');
  });

  it('chattr +A keeps it', async () => {
    const s = server();
    await s.executeCommand('echo x > /srv/f; chattr +A /srv/f');
    expect(await s.executeCommand(READ_AND_STAT('/srv/f'))).toBe('2020');
  });

  it('a noatime mount keeps it', async () => {
    const s = server();
    await s.executeCommand('mkdir /mnt/n; mount -t tmpfs -o noatime tmpfs /mnt/n; echo x > /mnt/n/f');
    expect(await s.executeCommand(READ_AND_STAT('/mnt/n/f'))).toBe('2020');
  });
});

describe('chattr -v on ext4', () => {
  it('is refused with ENOTTY and logs the ext4 warning', async () => {
    const s = server();
    await s.executeCommand('echo x > /srv/f');
    expect(await s.executeCommand('chattr -v 5 /srv/f; echo $?')).toBe('chattr: Inappropriate ioctl for device while setting version on /srv/f\n1');
    expect(await s.executeCommand('dmesg | tail -1 | cut -d"]" -f2-')).toBe(
      ' EXT4-fs warning (device sda1): __ext4_ioctl:878: Setting inode version is not supported with metadata_csum enabled.',
    );
  });
});
