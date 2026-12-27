/*
 * The modification times of the files of a package. Authority: the headers of the data archives of archive.ubuntu.com (`tar -tv`) for the
 * version each machine announces; where that version left the archive, the date of its entry in debian/changelog, which is the
 * SOURCE_DATE_EPOCH dpkg-deb clamps to. dpkg gives the file the time of the header (src/main/archives.c, tarobject_set_mtime). Before,
 * every file was dated of the first boot, so `find -newer`, `find -mtime` and `ls -l` said nothing about an intruder's copy.
 *
 * On the parent commit 6 of the 8 cases fall; the two WITNESS cases (files the installation itself writes, dpkg -V) pass either way.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { LinuxPC } from '@/network/devices/LinuxPC';

let server: LinuxServer;
const run = async (command: string): Promise<string> => (await server.executeCommand(command)).trimEnd();

beforeEach(() => { server = new LinuxServer('linux-server', 'SRV'); });

describe('the image', () => {
  it('passwd has the date of the package the machine announces', async () => {
    expect(await run('dpkg-query -W -f \'${Version}\' passwd')).toBe('1:4.8.1-2ubuntu2.1');
    expect(await run('TZ=UTC stat -c %y /usr/bin/passwd')).toBe('2022-11-24 12:05:18.000000000 +0000');
    expect(await run('ls -l /usr/bin/passwd')).toMatch(/ 59976 Nov 24 {2}2022 \/usr\/bin\/passwd$/);
  });

  it('a configuration file, a link and a unit have the date of their package', async () => {
    expect(await run('TZ=UTC stat -c %y /etc/cron.d/e2scrub_all')).toBe('2022-06-01 23:15:15.000000000 +0000');
    expect(await run('TZ=UTC stat -c %y /bin/ls')).toBe('2022-02-07 16:03:08.000000000 +0000');
    expect(await run('TZ=UTC date -r /lib/systemd/system/cron.service +%Y')).toBe('2021');
    expect(await run('TZ=UTC stat -c %y /usr/bin/atq')).toBe('2022-04-14 00:23:36.000000000 +0000');
  });

  it('a set-uid copy is what find -newer finds', async () => {
    expect(await run('find / -xdev -perm -4000 -newer /usr/bin/passwd')).not.toContain('/usr/bin/su\n');
    await run('cp /bin/bash /usr/local/bin/backdoor; chmod 4755 /usr/local/bin/backdoor');
    const found = (await run('find / -xdev -perm -4000 -newer /usr/bin/passwd')).split('\n');
    expect(found).toContain('/usr/local/bin/backdoor');
    expect(await run('find /usr/bin /usr/sbin -type f -mtime -1 ! -name otelcol')).toBe('');
  });

  it('WITNESS the files the installation writes are of the installation', async () => {
    expect(await run('find /etc/hostname /etc/passwd -mtime -1')).toBe('/etc/hostname\n/etc/passwd');
  });

  it('a PC as well', async () => {
    const pc = new LinuxPC('linux-pc', 'PC');
    expect((await pc.executeCommand('stat -c %Y /usr/bin/passwd')).trim()).toBe('1669291518');
  });
});

describe('dpkg', () => {
  it('a package installed later brings its dates', async () => {
    await run('apt-get install -y zip');
    expect(await run('stat -c %Y /usr/bin/zip')).toBe('1796013835');
  });

  it('an upgrade brings the date of the new version, a reinstallation puts the date back', async () => {
    await run('touch /usr/bin/passwd; apt-get install -y --reinstall --no-upgrade passwd');
    await run('apt-get install -y passwd');
    expect(await run('dpkg-query -W -f \'${Version}\' passwd')).toBe('1:4.8.1-2ubuntu2.3');
    expect(await run('stat -c %Y /usr/bin/passwd')).toBe('1796397090');
    await run('touch /usr/bin/passwd');
    expect(await run('stat -c %Y /usr/bin/passwd')).not.toBe('1796397090');
    await run('apt-get install -y --reinstall passwd');
    expect(await run('stat -c %Y /usr/bin/passwd')).toBe('1796397090');
  });

  it('WITNESS dpkg -V has nothing to say about a date', async () => {
    await run('touch /usr/bin/passwd');
    expect(await run('dpkg -V passwd')).toBe('');
  });
});
