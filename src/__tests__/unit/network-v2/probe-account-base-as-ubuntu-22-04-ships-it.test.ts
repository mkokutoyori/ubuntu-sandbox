/**
 * The account base of a fresh machine is the one Ubuntu 22.04 installs, taken from the jammy packages themselves (archive.ubuntu.com):
 * base-passwd 3.5.52build1 (/usr/share/base-passwd/passwd.master and group.master), bash 5.1-6ubuntu1 (/etc/skel), login 1:4.8.1-2ubuntu2
 * (/etc/login.defs), adduser 3.118ubuntu5 (/usr/share/adduser/adduser.conf, get_dir_mode and ch_gecos in /usr/sbin/adduser) and
 * vsftpd 3.0.5-0ubuntu1 (DEBIAN/postinst); shadow 4.8.1 src/useradd.c (HOME_MODE) and src/chfn.c ("%s,%s,%s,%s%s%s") for the behaviour.
 * Measured before the fix: /etc/passwd held root, daemon and nobody only (no bin, no www-data although nginx runs as www-data), /etc/group
 * nine groups; /etc/skel/.bashrc and .profile were 282 and 337-byte stand-ins of the 3771 and 807-byte files; /etc/login.defs was a
 * 21-line rendering without HOME_MODE and with ENCRYPT_METHOD YESCRYPT; adduser.conf said DIR_MODE=0755; `useradd -m` and `adduser` made
 * homes 755; chfn wrote four commas; `adduser --gecos` bypassed chfn; vsftpd created ftp with `useradd -r` (UID 999, empty comment);
 * `adduser --quiet` still printed its progress.
 * Discriminated with git stash on src/network: 9 of the 11 cases fall. Two pass either way: the witness (root's line), and a home that
 * already exists, which useradd.c create_home leaves alone (a non-regression: the first port of HOME_MODE chmod'ed it too).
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

const server = (): LinuxServer => new LinuxServer('linux-server', 'SRV');

describe('the account base of Ubuntu 22.04', () => {
  it('WITNESS: root heads /etc/passwd', async () => {
    expect(await server().executeCommand('head -n 1 /etc/passwd')).toBe('root:x:0:0:root:/root:/bin/bash');
  });

  it('base-passwd installs its accounts and groups', async () => {
    const machine = server();
    expect(await machine.executeCommand("grep -E '^(bin|www-data|gnats):' /etc/passwd")).toBe([
      'bin:x:2:2:bin:/bin:/usr/sbin/nologin',
      'www-data:x:33:33:www-data:/var/www:/usr/sbin/nologin',
      'gnats:x:41:41:Gnats Bug-Reporting System (admin):/var/lib/gnats:/usr/sbin/nologin',
    ].join('\n'));
    expect(await machine.executeCommand("grep -E '^(shadow|staff):' /etc/group")).toBe('shadow:x:42:freerad\nstaff:x:50:');
  });

  it('/etc/skel holds the files of the bash package', async () => {
    expect(await server().executeCommand('wc -c /etc/skel/.bash_logout /etc/skel/.bashrc /etc/skel/.profile')).toMatch(
      /^ *220 \/etc\/skel\/\.bash_logout\n *3771 \/etc\/skel\/\.bashrc\n *807 \/etc\/skel\/\.profile\n/,
    );
  });

  it('/etc/login.defs is the file of the login package', async () => {
    const values = await server().executeCommand("grep -E '^(UMASK|HOME_MODE|ENCRYPT_METHOD|UID_MIN)' /etc/login.defs");
    expect(values).toBe('UMASK\t\t022\nHOME_MODE\t0750\nUID_MIN\t\t\t 1000\nENCRYPT_METHOD SHA512');
  });

  it('useradd -m makes the home with HOME_MODE, read from the file', async () => {
    const machine = server();
    await machine.executeCommand('useradd -m tom');
    await machine.executeCommand("sed -i 's/^HOME_MODE.*/HOME_MODE\t0700/' /etc/login.defs");
    await machine.executeCommand('useradd -m eve');
    expect(await machine.executeCommand('stat -c %a /home/tom /home/eve')).toBe('750\n700');
  });

  it('useradd -m leaves a home that already exists as it is, as create_home does', async () => {
    const machine = server();
    await machine.executeCommand('mkdir -p /home/ora/scripts');
    await machine.executeCommand('useradd -m ora');
    expect(await machine.executeCommand("stat -c '%a %U' /home/ora")).toBe('755 root');
  });

  it('adduser makes the home with DIR_MODE from adduser.conf', async () => {
    const machine = server();
    expect(await machine.executeCommand('grep ^DIR_MODE /etc/adduser.conf')).toBe('DIR_MODE=0750');
    await machine.executeCommand('adduser --disabled-password --gecos "" ann');
    expect(await machine.executeCommand('stat -c %a /home/ann')).toBe('750');
  });

  it('chfn writes the four fields and no empty fifth one', async () => {
    const machine = server();
    await machine.executeCommand('useradd -M bob');
    await machine.executeCommand('chfn -f "Bob Martin" bob');
    expect(await machine.executeCommand('grep ^bob: /etc/passwd')).toMatch(/^bob:x:\d+:\d+:Bob Martin,,,:/);
  });

  it('adduser --gecos goes through chfn, as ch_gecos does', async () => {
    const machine = server();
    await machine.executeCommand("adduser --system --no-create-home --quiet --gecos 'x daemon' --group xd");
    expect(await machine.executeCommand('grep ^xd: /etc/passwd')).toMatch(/^xd:x:\d+:\d+:x daemon,,,:\/home\/xd:\/usr\/sbin\/nologin$/);
  });

  it('installing vsftpd creates ftp the way its postinst does', async () => {
    const machine = server();
    await machine.executeCommand('apt install -y vsftpd');
    expect(await machine.executeCommand('grep ^ftp: /etc/passwd')).toMatch(/^ftp:x:1\d\d:1\d\d:ftp daemon,,,:\/srv\/ftp:\/usr\/sbin\/nologin$/);
  });

  it('adduser --quiet prints nothing', async () => {
    expect(await server().executeCommand('adduser --quiet --disabled-password --gecos "" kim')).toBe('');
  });
});
