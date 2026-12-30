/**
 * `df` of a partition other than the root. Before: 16 % of its size, whatever it held, an inode count derived from that figure, and `/u01` mounted without a directory; its bytes were charged to `/`.
 * The first draft gave /u01 the next inode number: 130 files of /etc then differed from the AIDE database saved in a lab.
 * Discrimination (this file against the sources of the parent commit): 5 of 6 cases fail; `charges a file of the root to the root` passes either way (witness).
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';

let server: LinuxServer;

const run = (command: string) => server.executeCommand(command);
const df = async (mount: string, flags = '-k') => {
  const cells = (await run(`df ${flags} ${mount}`)).trim().split('\n')[1].split(/\s+/);
  return { size: Number(cells[1]), used: Number(cells[2]), free: Number(cells[3]), mount: cells[5] };
};

beforeEach(() => { server = new LinuxServer('linux-server', 'SRV'); });

describe('a partition is measured, not illustrated', () => {
  it('holds nothing but the listener program the image ships, and its mount point exists', async () => {
    const { size, used, free, mount } = await df('/u01');
    expect({ size, mount, held: used + free }).toEqual({ size: 104857600, mount: '/u01', held: 104857600 });
    expect(used).toBeLessThan(64);
    expect((await run('find /u01 -type f')).trim()).toBe('/u01/app/oracle/product/19c/dbhome_1/bin/lsnrctl');
    expect((await run('ls -ld /u01')).split(/\s+/)[0]).toBe('drwxr-xr-x');
  });

  it('takes no inode number of the root for its mount point, so the files of a saved machine keep theirs', async () => {
    const inode = async (path: string) => Number((await run(`stat -c %i ${path}`)).trim());
    await run('touch /srv/last');
    expect(await inode('/u01')).toBeGreaterThan(655360);
    expect(await inode('/srv/last')).toBeLessThan(655360);
  });

  it('charges a file to the partition that holds it, not to the root', async () => {
    const [root, shipped, inodes] = [await df('/'), (await df('/u01')).used, (await df('/u01', '-i')).used];
    await run('truncate -s 10M /u01/a.img; mkdir /u01/d; touch /u01/d/b');
    expect((await df('/u01')).used - shipped).toBe(10240);
    expect((await df('/u01', '-i')).used - inodes).toBe(3);
    expect((await df('/')).used - root.used).toBeLessThan(1024);
    await run('rm /u01/a.img');
    expect((await df('/u01')).used).toBe(shipped);
  });

  it('charges a file of the root to the root (witness)', async () => {
    const root = await df('/');
    await run('truncate -s 10M /srv/a.img');
    expect((await df('/')).used - root.used).toBeGreaterThanOrEqual(10240);
  });

  it('refuses what the partition cannot hold, even when the root could', async () => {
    const volume = (server as unknown as { executor: { vfs: { resizeFilesystem(path: string, bytes: number): void } } }).executor.vfs;
    volume.resizeFilesystem('/u01', 1024);
    await run('mkdir -p /u01/d; truncate -s 10M /u01/d/a.img');
    expect((await run('du -sk /u01/d')).split(/\s+/)[0]).toBe('4');
    await run('truncate -s 10M /srv/a.img');
    expect((await run('stat -c %s /srv/a.img')).trim()).toBe('10485760');
  });

  it('grows by the size of an Oracle data file, as du says', async () => {
    await run('echo exit | sqlplus -s / as sysdba');
    const before = await df('/u01');
    await run("echo \"create tablespace zt datafile '/u01/app/oracle/oradata/ORCL/zt01.dbf' size 50m;\" | sqlplus -s / as sysdba");
    const grown = (await df('/u01')).used - before.used;
    expect(grown).toBeGreaterThanOrEqual(51208);
    expect(grown).toBeLessThan(51300);
    const du = Number((await run('du -sk /u01')).split(/\s+/)[0]);
    expect(Math.abs(du - (await df('/u01')).used)).toBeLessThan(1024);
  });
});
