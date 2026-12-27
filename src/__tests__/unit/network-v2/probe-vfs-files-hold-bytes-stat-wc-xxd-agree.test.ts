/*
 * Probe: a file of the virtual file system holds BYTES, and every reader counts the same bytes. coreutils 8.32 `stat` and `ls` read st_size, `wc -c`
 * and `xxd` read the content; a gzip member is RFC 1952 bytes (reference: CPython gzip at level 6 on "hello\n" named "a" gives the 18 trailing bytes
 * 61 00 cb 48 cd c9 c9 e7 02 00 20 30 3a 36 06 00 00 00, the 28-byte member); scp and NFS carry those bytes unchanged.
 *
 * Measured before the fix (git stash push -- src/network src/crypto): a binary producer (gzip, tar -z, the utmp/wtmp/lastlog writers) stored one character
 * per byte, so every byte above 0x7f was read back as a two-byte UTF-8 sequence (`xxd` showed 1f c2 8b, `wc -c` 34 for a 28-byte member), and st_size
 * counted UTF-16 units (`printf 'é'` gave `stat` 1 and `wc -c` 2; `tar czf` 143 against 197; wtmp 1152 against 1158; lastlog 292 against 293; `stat`
 * through the mount 4 for the 5 bytes of 'café'). `head -c` on an NFS mount printed nothing: the byte read never asked the mount.
 *
 * 12 cases, 9 fall before the fix. Pass either way: the WITNESS (an ASCII file, where characters and bytes coincide), `head -c 1` of a local 'é' (the
 * byte read already took the first byte of the UTF-8 encoding), and the NFS text read back by `wc -c` and `xxd` (the mount already encoded a text in
 * UTF-8): non-regression checks.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { GenericSwitch } from '@/network/devices/GenericSwitch';
import { Cable } from '@/network/hardware/Cable';
import { IPAddress, MACAddress, SubnetMask, resetCounters } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';
import { EquipmentRegistry } from '@/network/equipment/EquipmentRegistry';

const GZIP_TAIL = '6100cb48cdc9c9e7020020303a3606000000';

const hexOf = (dump: string): string => dump.split('\n').map((line) => line.slice(10, 49).replace(/ /g, '')).join('');

let client: LinuxServer;
let server: LinuxServer;

beforeEach(() => {
  resetCounters(); MACAddress.resetCounter(); resetDeviceCounters(); Logger.reset(); EquipmentRegistry.resetInstance();
  client = new LinuxServer('linux-server', 'client', 0, 0);
  server = new LinuxServer('linux-server', 'server', 0, 0);
  const sw = new GenericSwitch('switch-generic', 'sw', 8, 0, 0);
  [client, server].forEach((device, index) => new Cable(`c${index}`).connect(device.getPorts()[0], sw.getPorts()[index]));
  const mask = new SubnetMask('255.255.255.0');
  client.getPorts()[0].configureIP(new IPAddress('10.0.0.1'), mask);
  server.getPorts()[0].configureIP(new IPAddress('10.0.0.2'), mask);
});

const sizes = async (device: LinuxServer, path: string): Promise<[string, string]> =>
  [await device.executeCommand(`stat -c %s ${path}`), await device.executeCommand(`wc -c < ${path}`)];

const gzipHello = async (): Promise<void> => {
  await client.executeCommand("sh -c 'echo hello > /tmp/a'");
  await client.executeCommand('gzip -k /tmp/a');
};

const exportShare = async (): Promise<void> => {
  await server.executeCommand('mkdir -p /srv/share');
  await server.executeCommand('chmod 777 /srv/share');
  await server.executeCommand('sh -c \'echo "/srv/share 10.0.0.0/24(rw,sync,no_root_squash)" > /etc/exports\'');
  await server.executeCommand('systemctl start rpcbind');
  await server.executeCommand('systemctl start nfs-kernel-server');
  await client.executeCommand('mkdir -p /mnt/share');
  await client.executeCommand('mount -t nfs 10.0.0.2:/srv/share /mnt/share');
};

describe('local files hold bytes', () => {
  it('WITNESS: an ASCII file has the same size for stat and wc', async () => {
    await client.executeCommand("sh -c 'echo hello > /tmp/a'");
    expect(await sizes(client, '/tmp/a')).toEqual(['6', '6']);
  });

  it("printf 'é' writes two bytes, and stat, ls and wc say so", async () => {
    await client.executeCommand("sh -c \"printf 'é' > /tmp/x\"");
    expect(await sizes(client, '/tmp/x')).toEqual(['2', '2']);
    expect((await client.executeCommand('ls -l /tmp/x')).split(/\s+/)[4]).toBe('2');
  });

  it("head -c 1 of 'é' is its first byte", async () => {
    await client.executeCommand("sh -c \"printf 'é' > /tmp/x\"");
    expect(hexOf(await client.executeCommand('head -c 1 /tmp/x | xxd'))).toBe('c3');
  });

  it('gzip writes the 28 bytes of an RFC 1952 member, as stat, wc and xxd read them', async () => {
    await gzipHello();
    expect(await sizes(client, '/tmp/a.gz')).toEqual(['28', '28']);
    expect(await client.executeCommand('xxd /tmp/a.gz | head -1')).toMatch(/^00000000: 1f8b 0808 /);
    expect(hexOf(await client.executeCommand('tail -c 18 /tmp/a.gz | xxd'))).toBe(GZIP_TAIL);
  });

  it('tar -z writes a file whose stat size is its byte count', async () => {
    await client.executeCommand("sh -c 'echo hello > /tmp/a'");
    await client.executeCommand('tar czf /tmp/t.tgz /tmp/a');
    const [stat, wc] = await sizes(client, '/tmp/t.tgz');
    expect(stat).toBe(wc);
    expect(hexOf(await client.executeCommand('xxd -l 2 /tmp/t.tgz'))).toBe('1f8b');
  });

  it('wtmp and utmp are whole 384-byte records for stat and wc alike', async () => {
    for (const path of ['/var/log/wtmp', '/var/run/utmp']) {
      const [stat, wc] = await sizes(client, path);
      expect(stat).toBe(wc);
      expect(Number(wc) % 384).toBe(0);
    }
  });
});

describe('the bytes cross the wire unchanged', () => {
  it('scp delivers the 28 bytes of the member, which gunzip opens', async () => {
    const users = (server as unknown as { executor: { userMgr: { useradd(user: string, options?: object): void; setPassword(user: string, password: string): void } } }).executor.userMgr;
    users.useradd('alice', { m: true, s: '/bin/bash' });
    users.setPassword('alice', 'admin');
    await gzipHello();
    await client.executeCommand('sshpass -p admin scp -o StrictHostKeyChecking=no /tmp/a.gz alice@10.0.0.2:/home/alice/a.gz');
    expect(await sizes(server, '/home/alice/a.gz')).toEqual(['28', '28']);
    expect(hexOf(await server.executeCommand('tail -c 18 /home/alice/a.gz | xxd'))).toBe(GZIP_TAIL);
    expect(await server.executeCommand('gunzip -c /home/alice/a.gz')).toBe('hello');
  });

  it('a member copied onto an NFS mount is the same 28 bytes on the server', async () => {
    await exportShare();
    await gzipHello();
    await client.executeCommand('cp /tmp/a.gz /mnt/share/a.gz');
    expect(await sizes(server, '/srv/share/a.gz')).toEqual(['28', '28']);
    expect(hexOf(await server.executeCommand('tail -c 18 /srv/share/a.gz | xxd'))).toBe(GZIP_TAIL);
    expect(await server.executeCommand('gunzip -c /srv/share/a.gz')).toBe('hello');
  });

  it('head -c on an NFS mount reads the bytes of the remote file', async () => {
    await exportShare();
    await gzipHello();
    await client.executeCommand('cp /tmp/a.gz /mnt/share/a.gz');
    expect(hexOf(await client.executeCommand('head -c 2 /mnt/share/a.gz | xxd'))).toBe('1f8b');
  });

  it('a UTF-8 text written on the server is read through the mount as its bytes', async () => {
    await exportShare();
    await server.executeCommand("sh -c \"printf 'café' > /srv/share/t\"");
    expect(await client.executeCommand('wc -c < /mnt/share/t')).toBe('5');
    expect(hexOf(await client.executeCommand('xxd /mnt/share/t'))).toBe('636166c3a9');
  });

  it('stat on the mount gives the byte size the server holds', async () => {
    await exportShare();
    await server.executeCommand("sh -c \"printf 'café' > /srv/share/t\"");
    expect(await client.executeCommand('stat -c %s /mnt/share/t')).toBe('5');
  });

  it('the lastlog file keeps 292-byte records', async () => {
    const [stat, wc] = await sizes(client, '/var/log/lastlog');
    expect(stat).toBe(wc);
    expect(Number(wc) % 292).toBe(0);
  });
});
