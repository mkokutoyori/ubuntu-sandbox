/*
 * MEASURED: `mountpoint` and /proc/partitions did not exist, findmnt knew 7 of its 26 columns and ignored -D and -b; tune2fs refused -E -I -J -M -O -Q -U -j -o -s -z with a sentence no version ever printed; e2fsck, fsck, fsck.ext2/3/4 and e2undo did not exist; /dev held no node for a disk, and
 * /dev/disk was missing; an unmounted volume forgot where it had been mounted.
 * AUTHORITY: e2fsprogs v1.46.5 (misc/{tune2fs,util,e2undo}.c, lib/e2p/{feature,mntopts,hashstr,encoding,ls}.c, e2fsck/{unix,util,problem}.c), util-linux v2.37.2 (disk-utils/fsck.c, sys-utils/mountpoint.c, misc-utils/findmnt.c).
 * DISCRIMINATION: git stash push -- src/network: every case falls except the WITNESS (dumpe2fs of the same volume).
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { MACAddress, resetCounters } from '@/network/core/types';
import { EquipmentRegistry } from '@/network/equipment/EquipmentRegistry';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { LinuxTerminalSession } from '@/terminal/sessions/LinuxTerminalSession';

beforeEach(() => {
  resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); EquipmentRegistry.resetInstance();
});

function machine(): (command: string) => Promise<string> {
  const server = new LinuxServer('linux-server', 'SRV', 0, 0);
  return async (command) => (await server.executeCommand(command)).trimEnd();
}

const PASSES = [
  'Pass 1: Checking inodes, blocks, and sizes', 'Pass 2: Checking directory structure', 'Pass 3: Checking directory connectivity', 'Pass 4: Checking reference counts',
  'Pass 5: Checking group summary information',
];

describe('tune2fs', () => {
  it('WITNESS: dumpe2fs reads the volume mounted on /u01', async () => {
    expect(await machine()('dumpe2fs -h /dev/sdb1 2>/dev/null | grep "^Last mounted on"')).toBe('Last mounted on:          /u01');
  });

  it('refuses on a mounted volume what the kernel would trip over', async () => {
    const run = machine();
    expect(await run('tune2fs -O ^has_journal /dev/sda1 2>&1 >/dev/null; echo $?')).toBe('The has_journal feature may only be cleared when the filesystem is\nunmounted or mounted read-only.\n1');
    expect(await run('tune2fs -Q usrquota /dev/sda1 2>&1 >/dev/null')).toBe('The quota feature may only be changed when the filesystem is unmounted.');
    expect(await run('tune2fs -j /dev/sda1 2>&1 >/dev/null')).toBe('The filesystem already has a journal.');
    expect(await run('mount | grep -c sdb1; umount /u01; tune2fs -l /dev/sdb1 | grep -c needs_recovery')).toBe('1\n0');
  });

  it('writes nothing when one of the changes is refused', async () => {
    const run = machine();
    expect(await run('tune2fs -c 7 -O foo /dev/sdb1 2>&1')).toBe('tune2fs 1.46.5 (30-Dec-2021)\nSetting maximal mount count to 7\nInvalid filesystem option set: foo');
    expect(await run('tune2fs -l /dev/sdb1 | grep "^Maximum"')).toBe('Maximum mount count:      -1');
  });

  it('gives another UUID, that blkid and /dev/disk/by-uuid follow', async () => {
    const run = machine();
    const partUuid = await run('blkid -s PARTUUID -o value /dev/sdb1');
    await run('umount /u01; tune2fs -U 11111111-2222-3333-4444-555555555555 /dev/sdb1');
    expect(await run('blkid -s UUID -o value /dev/sdb1; blkid -s PARTUUID -o value /dev/sdb1')).toBe(`11111111-2222-3333-4444-555555555555\n${partUuid}`);
    expect(await run('readlink -f /dev/disk/by-uuid/11111111-2222-3333-4444-555555555555')).toBe('/dev/sdb1');
    expect(await run('tune2fs -U time /dev/sdb1 >/dev/null; blkid -s UUID -o value /dev/sdb1')).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-1[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  });

  it('asks for a fresh check before it rewrites a volume', async () => {
    const run = machine();
    await run('umount /u01; tune2fs -T 20200101 /dev/sdb1');
    expect(await run('tune2fs -U random /dev/sdb1')).toBe('tune2fs 1.46.5 (30-Dec-2021)\n\nThis operation requires a freshly checked filesystem.\n\nPlease run e2fsck -f on the filesystem.');
    expect(await run('e2fsck -fy /dev/sdb1 >/dev/null 2>&1; tune2fs -U random /dev/sdb1; echo $?')).toBe('tune2fs 1.46.5 (30-Dec-2021)\n0');
  });

  it('lists the options it was given, and e2undo puts the volume back', async () => {
    const run = machine();
    await run('umount /u01; tune2fs -O ^has_journal /dev/sdb1');
    expect(await run('tune2fs -J size=64 -o ^acl,journal_data -E stride=16,stripe_width=64,hash_alg=tea,mount_opts=noatime -Q usrquota -z /tmp/u.e2undo /dev/sdb1')).toBe([
      'tune2fs 1.46.5 (30-Dec-2021)', 'Overwriting existing filesystem; this can be undone using the command:', '    e2undo /tmp/u.e2undo /dev/sdb1', '',
      'Setting default hash algorithm to tea (2)', 'Creating journal inode: done', 'Setting stride size to 16', 'Setting stripe width to 64', "Setting extended default mount options to 'noatime'",
    ].join('\n'));
    const listed = (await run('dumpe2fs -h /dev/sdb1 2>/dev/null')).split('\n');
    for (const line of ['Default mount options:    journal_data user_xattr', 'Mount options:            noatime', 'RAID stride:              16', 'RAID stripe width:        64',
      'Default directory hash:   tea', 'User quota inode:         3', 'Total journal size:       64M']) expect(listed).toContain(line);
    await run('e2undo /tmp/u.e2undo /dev/sdb1');
    expect(await run('tune2fs -l /dev/sdb1 | grep -cE "RAID|quota|noatime|has_journal"')).toBe('0');
  });
});

describe('e2fsck and fsck', () => {
  it('leaves a clean volume alone, and reads it all with -f', async () => {
    const run = machine();
    await run('umount /u01');
    expect(await run('e2fsck -p /dev/sdb1; echo $?')).toMatch(/^\/dev\/sdb1: clean, 1\d\/6553600 files, \d+\/26214400 blocks\n0$/);
    const said = (await run('e2fsck -fy /dev/sdb1 2>/dev/null')).split('\n');
    expect(said.slice(0, 5)).toEqual(PASSES);
    expect(said[5]).toMatch(/^\/dev\/sdb1: 1\d\/6553600 files \(0\.0% non-contiguous\), \d+\/26214400 blocks$/);
  });

  it('does not write to a mounted volume, and wants a terminal to ask', async () => {
    const run = machine();
    expect(await run('e2fsck -y /dev/sda2 2>&1; echo $?')).toBe('e2fsck 1.46.5 (30-Dec-2021)\n/dev/sda2 is mounted.\ne2fsck: Cannot continue, aborting.\n\n\n8');
    expect(await run('umount /u01; e2fsck /dev/sdb1 2>&1; echo $?')).toBe('e2fsck 1.46.5 (30-Dec-2021)\ne2fsck: need terminal for interactive repairs\n8');
  });

  it('clears what tune2fs left behind, with the status of a repaired volume', async () => {
    const run = machine();
    await run('umount /u01; tune2fs -O ^resize_inode /dev/sdb1');
    expect(await run('e2fsck -p /dev/sdb1 >/dev/null; echo $?')).toBe('4');
    const said = await run('e2fsck -y /dev/sdb1 2>/dev/null; echo $?');
    expect(said).toMatch(/^\/dev\/sdb1 (was not cleanly unmounted|contains a file system with errors), check forced\.\nResize_inode not enabled, but the resize inode is non-zero\. {2}Clear\? yes\n\nPass 1/);
    expect(said).toMatch(/\n\n\/dev\/sdb1: \*{5} FILE SYSTEM WAS MODIFIED \*{5}\n.*\n1$/);
    expect(await run('tune2fs -l /dev/sdb1 | grep "^Filesystem state"')).toBe('Filesystem state:         clean');
  });

  it('is started by fsck, for the lines of /etc/fstab in their order', async () => {
    const run = machine();
    expect(await run('fsck -A -N')).toBe([
      'fsck from util-linux 2.37.2', '[/usr/sbin/fsck.ext4 (1) -- /] fsck.ext4 /dev/sda1 ', '[/usr/sbin/fsck.ext4 (2) -- /boot] fsck.ext4 /dev/sda2 ', '[/usr/sbin/fsck.ext4 (3) -- /u01] fsck.ext4 /dev/sdb1',
    ].join('\n'));
    expect(await run('umount /u01; fsck -p /u01')).toMatch(/^fsck from util-linux 2\.37\.2\n\/dev\/sdb1: clean, /);
  });

  it('asks its question on a terminal', async () => {
    const session = new LinuxTerminalSession('t', new LinuxServer('linux-server', 'SRV', 0, 0));
    const type = async (text: string): Promise<string> => {
      const before = session.lines.length;
      session.setInput(text);
      session.setInputBuf(text);
      session.handleKey({ key: 'Enter', ctrlKey: false, altKey: false, metaKey: false, shiftKey: false });
      for (let turn = 0; turn < 200; turn++) await new Promise((resolve) => { setTimeout(resolve, 1); });
      return session.lines.slice(before).map((line) => line.text).join('\n');
    };
    expect(await type('e2fsck /dev/sda2')).toMatch(/cause \*\*\*SEVERE\*\*\* filesystem damage\.\n[^]*Do you really want to continue<n>\? $/);
    expect(await type('n')).toBe('no\ncheck aborted.');
  });
});

describe('/dev', () => {
  it('holds a node for each disk and partition, that belongs to the group disk', async () => {
    const run = machine();
    expect(await run('stat -c "%n %A %U %G %t,%T" /dev/sd*')).toBe([
      '/dev/sda brw-rw---- root disk 8,0', '/dev/sda1 brw-rw---- root disk 8,1', '/dev/sda2 brw-rw---- root disk 8,2', '/dev/sdb brw-rw---- root disk 8,10', '/dev/sdb1 brw-rw---- root disk 8,11',
    ].join('\n'));
    expect(await run('umount /u01; e2label /dev/sdb1 data; readlink /dev/disk/by-label/data')).toBe('../../sdb1');
  });

  it('is what /proc/partitions, mountpoint and findmnt number', async () => {
    const run = machine();
    expect(await run('cat /proc/partitions')).toBe([
      'major minor  #blocks  name', '', '   8        0   52428800 sda', '   8        1   50331648 sda1', '   8        2    2097152 sda2', '   8       16  104857600 sdb', '   8       17  104857600 sdb1',
    ].join('\n'));
    expect(await run('mountpoint /u01; mountpoint -d /u01; mountpoint -x /dev/sdb1; mountpoint /etc; echo $?')).toBe('/u01 is a mountpoint\n8:17\n8:17\n/etc is not a mountpoint\n32');
    expect(await run('findmnt -rno TARGET,MAJ:MIN,SIZE,PARTUUID /u01')).toBe(`/u01 8:17 100G ${await run('blkid -s PARTUUID -o value /dev/sdb1')}`);
    expect(await run('findmnt -D /u01')).toMatch(/^SOURCE +FSTYPE +SIZE +USED +AVAIL USE% TARGET\n\/dev\/sdb1 ext4 +100G +\S+ +100G +0% \/u01$/);
  });
});
