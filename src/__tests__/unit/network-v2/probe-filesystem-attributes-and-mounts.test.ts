/**
 * Inode attributes, tmpfs mounts and mount options as an Ubuntu 22.04 machine enforces them. Sources read outside the
 * repository: e2fsprogs v1.46.5 misc/chattr.c, misc/lsattr.c, lib/e2p/pf.c, fgetflags.c, fsetflags.c (flag letters and
 * order, usage, com_err wording); Linux v5.15 fs/ext4/ioctl.c and ext4.h (EXT4_FL_USER_MODIFIABLE/VISIBLE, the
 * CAP_LINUX_IMMUTABLE rule of fs/ioctl.c), fs/namei.c (may_delete, may_open, vfs_link), fs/attr.c (may_setattr), fs/exec.c
 * (path_noexec gives EACCES); shadow 4.8.1 src/useradd.c (pw_open failure "cannot open %s", E_PW_UPDATE); GNU sed 4.8
 * execute.c (ck_rename panic "cannot rename %s: %s", exit 4); util-linux v2.37.2 libmount/src/context_mount.c (EINVAL on
 * MS_REMOUNT: "mount point not mounted or bad option", MNT_EX_FAIL 32); the jammy packages passwd, login, mount,
 * util-linux, cron and iputils-ping (modes read with dpkg-deb -c, postinst: ping gets cap_net_raw, crontab 2755 by
 * dpkg-statoverride); systemd 249 systemd-sysctl (the sysctl.d directories at boot).
 * Measured before: chattr stored only `i`, lsattr printed 24 columns, an immutable file could be removed, moved, appended to
 * and rewritten by useradd, `mount -o remount` invented a mount, a tmpfs source printed as /root/tmpfs and left the
 * directory's content visible, noexec was ignored, ping and crontab were SUID, and a restored disk booted without its
 * sysctl.d settings.
 * Discriminated with git stash on src/network: 13 of the 15 cases fall. Pass either way: the WITNESS that an ordinary file is
 * still written and removed, and the WITNESS that a non-root user is refused `chattr +i` (the old code refused it too).
 */
import { describe, it, expect } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';

function server(): LinuxServer {
  const machine = new LinuxServer('linux-server', 'SRV');
  machine.powerOn();
  return machine;
}

async function run(machine: LinuxServer, line: string): Promise<string> {
  return machine.executeCommand(line);
}

describe('chattr and lsattr are e2fsprogs 1.46.5 on ext4', () => {
  it('lsattr prints the 22 flags of pf.c, an ext4 file carrying e', async () => {
    expect(await run(server(), 'lsattr /etc/hostname')).toBe('--------------e------- /etc/hostname');
  });

  it('an unknown letter prints the usage, a flag ext4 does not know is refused by the kernel', async () => {
    const s = server();
    expect(await run(s, 'chattr +w /etc/hostname; echo $?')).toBe('Usage: chattr [-pRVf] [-+=aAcCdDeijPsStTuFx] [-v version] files...\n1');
    expect(await run(s, 'chattr +C /etc/hostname; echo $?')).toBe('chattr: Operation not supported while setting flags on /etc/hostname\n1');
  });

  it('a tmpfs or proc file has no attributes', async () => {
    expect(await run(server(), 'lsattr /proc/cpuinfo; echo $?')).toBe('lsattr: Operation not supported While reading flags on /proc/cpuinfo\n1');
  });

  it('WITNESS: a non-root owner cannot set i, which needs CAP_LINUX_IMMUTABLE', async () => {
    const s = server();
    await run(s, 'useradd -m camille');
    expect(await run(s, 'su camille -c "touch /tmp/c; chattr +i /tmp/c"')).toBe('chattr: Operation not permitted while setting flags on /tmp/c');
  });
});

describe('an immutable file refuses everyone, root included', () => {
  it('removal, rename, link, chmod and redirection are refused with EPERM', async () => {
    const s = server();
    await run(s, 'chattr +i /etc/passwd');
    expect(await run(s, 'rm -f /etc/passwd; echo $?')).toBe("rm: cannot remove '/etc/passwd': Operation not permitted\n1");
    expect(await run(s, 'mv /etc/passwd /etc/p2; echo $?')).toBe("mv: cannot move '/etc/passwd' to '/etc/p2': Operation not permitted\n1");
    expect(await run(s, 'ln /etc/passwd /root/p; echo $?')).toBe("ln: failed to create hard link '/root/p' => '/etc/passwd': Operation not permitted\n1");
    expect(await run(s, 'chmod 644 /etc/passwd; echo $?')).toBe("chmod: changing permissions of '/etc/passwd': Operation not permitted\n1");
    expect(await run(s, 'echo x >> /etc/passwd; echo $?')).toBe('-bash: /etc/passwd: Operation not permitted\n1');
  });

  it('useradd cannot open the account file, as shadow 4.8.1 says', async () => {
    const s = server();
    await run(s, 'chattr +i /etc/passwd');
    expect(await run(s, 'useradd intrus; echo $?')).toBe('useradd: cannot open /etc/passwd\n1');
    expect(await run(s, 'chattr -i /etc/passwd; id intrus')).toBe('id: ‘intrus’: no such user');
  });

  it('sed -i fails on the rename of its temporary file', async () => {
    const s = server();
    await run(s, 'chattr +i /etc/hostname');
    expect(await run(s, 'sed -i s/a/b/ /etc/hostname; echo $?')).toMatch(/^sed: cannot rename \/etc\/sed[A-Za-z0-9]{6}: Operation not permitted\n4$/);
  });

  it('an append-only file takes >> and refuses > and rm', async () => {
    const s = server();
    await run(s, 'touch /srv/acces.log; chattr +a /srv/acces.log; echo un >> /srv/acces.log');
    expect(await run(s, 'echo deux > /srv/acces.log; rm -f /srv/acces.log; cat /srv/acces.log'))
      .toBe("-bash: /srv/acces.log: Operation not permitted\nrm: cannot remove '/srv/acces.log': Operation not permitted\nun");
  });

  it('WITNESS: an ordinary file is still written and removed', async () => {
    const s = server();
    expect(await run(s, 'echo ok > /srv/f; cat /srv/f; rm /srv/f; ls /srv/f')).toBe("ok\nls: cannot access '/srv/f': No such file or directory");
  });
});

describe('mounts', () => {
  it('a remount needs a mount point', async () => {
    expect(await run(server(), 'mount -o remount,noexec /tmp; echo $?')).toBe('mount: /tmp: mount point not mounted or bad option.\n32');
  });

  it('a tmpfs covers the directory, shows the kernel options, and umount gives the old content back', async () => {
    const s = server();
    await run(s, 'echo ancien > /tmp/ancien.txt');
    await run(s, 'mount -t tmpfs -o noexec,nosuid,nodev,size=512M tmpfs /tmp');
    expect(await run(s, 'grep " /tmp " /proc/mounts')).toBe('tmpfs /tmp tmpfs rw,nosuid,nodev,noexec,relatime,size=524288k,inode64 0 0');
    expect(await run(s, 'ls -A /tmp; df -h /tmp | tail -n 1')).toBe('tmpfs           512M     0  512M   0% /tmp');
    await run(s, 'umount /tmp');
    expect(await run(s, 'cat /tmp/ancien.txt')).toBe('ancien');
  });

  it('noexec refuses the execution, not the reading by sh', async () => {
    const s = server();
    await run(s, 'mount -t tmpfs -o noexec tmpfs /mnt');
    await run(s, 'printf "#!/bin/sh\\necho tourne\\n" > /mnt/x.sh; chmod +x /mnt/x.sh');
    expect(await run(s, '/mnt/x.sh; echo $?; sh /mnt/x.sh')).toBe('-bash: /mnt/x.sh: Permission denied\n126\ntourne');
  });

  it('a remount changes the options of a mount in place', async () => {
    const s = server();
    await run(s, 'mount -t tmpfs -o noexec tmpfs /mnt');
    expect(await run(s, 'mount -o remount,exec /mnt; findmnt -n -o OPTIONS /mnt')).toBe('rw,relatime,inode64');
  });
});

describe('the image', () => {
  it('ping and crontab are not SUID on jammy, chage is SGID shadow', async () => {
    const s = server();
    const suid = await run(s, 'find / -xdev -perm -4000 -type f 2>/dev/null');
    expect(suid).not.toMatch(/\/ping$|\/crontab$/m);
    expect(suid).toMatch(/^\/usr\/bin\/passwd$/m);
    expect(await run(s, 'stat -c "%a %G" /usr/bin/chage')).toBe('2755 shadow');
  });

  it('a restored disk boots with its sysctl.d settings, as systemd-sysctl applies them', async () => {
    const s = server();
    await run(s, 'echo "net.ipv4.conf.all.log_martians = 1" > /etc/sysctl.d/60-test.conf');
    expect(await run(s, 'sysctl net.ipv4.conf.all.log_martians')).toBe('net.ipv4.conf.all.log_martians = 0');
    s.bootFromRestoredDisk();
    expect(await run(s, 'sysctl net.ipv4.conf.all.log_martians')).toBe('net.ipv4.conf.all.log_martians = 1');
  });
});
