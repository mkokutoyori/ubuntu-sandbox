/**
 * MEASURED: `dumpe2fs`, `tune2fs` and `e2label` did not exist, so the
 * update-motd-fsck-at-reboot script of Ubuntu stopped on a status 127 and the
 * whole login message was refused; no volume was ever due for a check.
 * AUTHORITY: e2fsprogs 1.46.5 (misc/{dumpe2fs,tune2fs}.c, lib/e2p/{ls,ljs}.c,
 * lib/ext2fs/{initialize,mkjournal}.c, misc/mke2fs.conf.in).
 * DISCRIMINATION: 5 of the 6 cases fall before. The one that passes either way is
 * the WITNESS `blkid names the same volume`.
 */
import { describe, it, expect } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';

function machine(): (command: string) => Promise<string> {
  const server = new LinuxServer('linux-server', 'SRV', 0, 0);
  return async (command) => (await server.executeCommand(command)).trimEnd();
}

describe('the superblock of an ext4 volume', () => {
  it('WITNESS: blkid names the same volume', async () => {
    expect(await machine()('blkid /dev/sda1')).toMatch(/^\/dev\/sda1: UUID="[0-9a-f-]{36}" TYPE="ext4"/);
  });

  it('has the geometry mke2fs gives a 48 GiB partition', async () => {
    const run = machine();
    const header = await run('dumpe2fs -h /dev/sda1 2>/dev/null');
    const uuid = await run('blkid -s UUID -o value /dev/sda1');
    for (const line of ['Last mounted on:          /', `Filesystem UUID:          ${uuid}`, 'Inode count:              3145728', 'Block count:              12582912',
      'Reserved block count:     629145', 'Reserved GDT blocks:      1024', 'Inodes per group:         8192', 'Check interval:           0 (<none>)',
      'Inode size:\t          256', 'Total journal size:       256M']) expect(header.split('\n')).toContain(line);
  });

  it('keeps what tune2fs sets, in its words', async () => {
    const run = machine();
    expect(await run('tune2fs -c 3 -i 2w -m 2 -e remount-ro /dev/sda1')).toBe([
      'tune2fs 1.46.5 (30-Dec-2021)', 'Setting maximal mount count to 3', 'Setting interval between checks to 1209600 seconds',
      'Setting reserved blocks percentage to 2% (251658 blocks)', 'Setting error behavior to 2',
    ].join('\n'));
    const listed = await run('tune2fs -l /dev/sda1');
    expect(listed).toContain('Maximum mount count:      3\n');
    expect(listed).toContain('Check interval:           1209600 (2 weeks)\nNext check after:');
    expect(listed).toContain('Errors behavior:          Remount read-only');
  });

  it('is checked at the boot where its mount count is reached, and counted again from there', async () => {
    const run = machine();
    await run('tune2fs -c 5 -C 5 /dev/sda1; reboot');
    expect(await run('journalctl -t systemd-fsck --no-pager -o cat')).toBe('/dev/sda1 has been mounted 5 times without being checked, check forced.');
    expect(await run('tune2fs -l /dev/sda1 | grep "^Mount count"')).toBe('Mount count:              1');
  });

  it('lends its label to blkid', async () => {
    const run = machine();
    await run('e2label /dev/sda2 amorce');
    expect(await run('e2label /dev/sda2; blkid -s LABEL -o value /dev/sda2')).toBe('amorce\namorce');
  });

  it('is refused to an ordinary user, and to a disk that does not exist', async () => {
    const run = machine();
    expect(await run('su alice -c "dumpe2fs -h /dev/sda1" 2>&1 >/dev/null')).toBe('dumpe2fs 1.46.5 (30-Dec-2021)\ndumpe2fs: Permission denied while trying to open /dev/sda1');
    expect(await run('dumpe2fs -h /dev/sdz 2>/dev/null; echo $?')).toBe("Couldn't find valid filesystem superblock.\n1");
  });
});
