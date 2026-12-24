/*
 * A read-only mount refuses every change, not only the write of a file.
 *
 * Authority: Linux fs/namei.c and fs/open.c: mnt_want_write() returns EROFS in unlink, rmdir, mkdir, rename, symlink, chmod and chown
 * before the permissions of the caller are read; the target of a followed symbolic link is what decides.
 *
 * Measured before the change: on a bind mount remounted read-only, `rm`, `rmdir`, `mv`, `mkdir`, `ln -s`, `chmod` and `chown` changed the
 * directory; `truncate` answered "No space left on device" and `touch` on an existing file changed its date.
 *
 * 13 cases, 12 fall before the change. Passes either way: the WITNESS (once writable again, the directory takes the changes).
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { EquipmentRegistry } from '@/network/equipment/EquipmentRegistry';
import { resetCounters, MACAddress } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';

let host: LinuxServer;
const run = (command: string): Promise<string> => host.executeCommand(command);

beforeEach(async () => {
  EquipmentRegistry.resetInstance(); resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); Logger.reset();
  host = new LinuxServer('linux-server', 'SRV', 0, 0);
  await run('mkdir -p /srv/box/dir /srv/box/empty; echo text > /srv/box/file; ln -s /srv/box/file /tmp/link; mkdir /tmp/out');
  await run('mount --bind /srv/box /srv/box; mount -o remount,ro,bind /srv/box');
});

describe('EROFS on a read-only mount', () => {
  it.each([
    ['mkdir /srv/box/new', 'Read-only file system'],
    ['rmdir /srv/box/empty', 'Read-only file system'],
    ['rm -f /srv/box/file', 'Read-only file system'],
    ['rm -rf /srv/box/dir', 'Read-only file system'],
    ['mv /srv/box/file /tmp/out/', 'Read-only file system'],
    ['mv /tmp/link /srv/box/', 'Read-only file system'],
    ['ln -s x /srv/box/link', 'Read-only file system'],
    ['chmod 600 /srv/box/file', 'Read-only file system'],
    ['chown nobody /srv/box/file', 'Read-only file system'],
    ['touch /srv/box/file', 'Read-only file system'],
    ['truncate -s 0 /srv/box/file', 'Read-only file system'],
    ['chmod 600 /tmp/link', 'Read-only file system'],
  ])('%s', async (command, reason) => {
    expect(await run(command)).toContain(reason);
    expect((await run('ls /srv/box')).trim().split(/\s+/)).toEqual(['dir', 'empty', 'file']);
    expect(await run('cat /srv/box/file')).toContain('text');
  });

  it('WITNESS: once writable again, the same directory takes the changes', async () => {
    await run('mount -o remount,rw,bind /srv/box');
    await run('mkdir /srv/box/new; rm /srv/box/file');
    expect((await run('ls /srv/box')).trim().split(/\s+/)).toEqual(['dir', 'empty', 'new']);
  });
});
