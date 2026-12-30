/**
 * A tmpfs holds no more than its size, and two filesystems mounted on one directory stack. Sources read outside the
 * repository: Linux v5.15 mm/shmem.c (size= limits the blocks a tmpfs may allocate, a write beyond it fails with ENOSPC; the
 * default size is half of the RAM; remount changes it), fs/namespace.c (a mount on an existing mount point hides it until
 * umount removes the top one), coreutils v8.32 src/head.c xwrite_stdout ("error writing %s" with 'standard output'),
 * src/copy.c ("error writing %s"), bash 5.1 (a builtin's "write error"), util-linux v2.37.2 libmount (a remount size= in
 * the kernel's own form).
 * Measured before: `head -c 6000 /dev/zero` twice into a size=8k tmpfs succeeded, printf likewise, cp answered "No such
 * file or directory", a remount with size=1m was not normalised, and a second tmpfs mounted on the same directory replaced
 * the first in the mount table and was refused by the filesystem.
 * Discriminated with git stash on src/network and src/bash: 4 of the 5 cases fall. Pass either way: the WITNESS that a
 * write within the size succeeds.
 */
import { describe, it, expect } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';

async function withTmpfs(size: string): Promise<LinuxServer> {
  const machine = new LinuxServer('linux-server', 'SRV');
  machine.powerOn();
  await machine.executeCommand(`mkdir /mnt/t; mount -t tmpfs -o size=${size} tmpfs /mnt/t`);
  return machine;
}

describe('a tmpfs holds no more than its size', () => {
  it('WITNESS: a write within the size succeeds', async () => {
    const s = await withTmpfs('8k');
    expect(await s.executeCommand('head -c 6000 /dev/zero > /mnt/t/a; echo $?; stat -c %s /mnt/t/a')).toBe('0\n6000');
  });

  it('a write beyond it fails with ENOSPC, in each program\'s words', async () => {
    const s = await withTmpfs('8k');
    await s.executeCommand('head -c 6000 /dev/zero > /mnt/t/a');
    expect(await s.executeCommand('head -c 6000 /dev/zero > /mnt/t/b; echo $?')).toBe("head: error writing 'standard output': No space left on device\n1");
    expect(await s.executeCommand('printf "%04000d" 0 > /mnt/t/c; echo $?')).toBe('-bash: printf: write error: No space left on device\n1');
    expect(await s.executeCommand('cp /etc/services /mnt/t/; echo $?')).toBe("cp: error writing '/mnt/t/services': No space left on device\n1");
  });

  it('a remount changes the size, written in the kernel\'s form', async () => {
    const s = await withTmpfs('8k');
    await s.executeCommand('mount -o remount,size=1m /mnt/t');
    expect(await s.executeCommand('findmnt -n -o OPTIONS /mnt/t')).toBe('rw,relatime,size=1024k,inode64');
    expect(await s.executeCommand('cp /etc/services /mnt/t/; echo $?')).toBe('0');
  });
});

describe('two filesystems mounted on one directory stack', () => {
  it('the second hides the first until umount', async () => {
    const s = await withTmpfs('1m');
    await s.executeCommand('echo un > /mnt/t/f; mount -t tmpfs -o size=2m tmpfs /mnt/t');
    expect(await s.executeCommand('ls /mnt/t; df -h /mnt/t | tail -1 | awk \'{print $2}\'')).toBe('2.0M');
    expect(await s.executeCommand('umount /mnt/t; ls /mnt/t; df -h /mnt/t | tail -1 | awk \'{print $2}\'')).toBe('f\n1.0M');
  });

  it('a second umount leaves the directory of the root filesystem', async () => {
    const s = await withTmpfs('1m');
    await s.executeCommand('mount -t tmpfs tmpfs /mnt/t');
    expect(await s.executeCommand('umount /mnt/t; umount /mnt/t; findmnt -n /mnt/t; echo $?')).toBe('1');
  });
});
