/**
 * The programs of the image have the size and the links of the jammy packages.
 *
 * Measured before: `ls -l /usr/bin/passwd` showed 33 bytes, the length of the
 * text that stands for a program, hence `du`, `ls -s`, `stat -c %s` and
 * `find -size`; and atq, atrm, apropos, cal, mailq, newaliases, sg, snmpinform,
 * a2dismod, a2dissite, a2ensite, apachectl, apparmor_status, cpgr, e2label,
 * ifdown, vigr and the six iptables-nft programs were files of their own where
 * the package installs a symbolic link.
 *
 * Authority: `tar -tv` of the data archives of archive.ubuntu.com (jammy and
 * jammy-updates, 286 packages).
 *
 * Discrimination (worktree of the parent commit): 18 of the 19 cases fall.
 * "keep each name its own behaviour" passes either way: the non-regression.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';

let server: LinuxServer;
const run = async (command: string): Promise<string> => (await server.executeCommand(command)).replace(/\n$/, '');

beforeAll(() => {
  server = new LinuxServer('linux-server', 'srv', 0, 0);
});

describe('the size of a program', () => {
  it.each([
    ['/usr/bin/ls', '138216'], ['/usr/bin/bash', '1396520'], ['/usr/bin/sudo', '232416'], ['/usr/bin/passwd', '59976'], ['/usr/sbin/sshd', '921288'], ['/usr/sbin/cron', '51792'],
  ])('%s is %s bytes', async (path, bytes) => { expect(await run(`stat -c %s ${path}`)).toBe(bytes); });

  it('is what ls, du, wc and find read, and what a copy keeps', async () => {
    expect(await run('ls -l /usr/bin/passwd')).toMatch(/^-rwsr-xr-x 1 root root 59976 /);
    expect(await run('du -k /usr/bin/ls; ls -s /usr/bin/ls; wc -c /usr/bin/ls')).toBe('136\t/usr/bin/ls\n136 /usr/bin/ls\n138216 /usr/bin/ls');
    expect(await run('find /usr/bin/bash -size +1M')).toBe('/usr/bin/bash');
    expect(await run('cp /usr/bin/ls /tmp/l; stat -c %s /tmp/l; /tmp/l /etc/hostname')).toBe('138216\n/etc/hostname');
  });

  it('comes with a package installed later', async () => {
    expect(await run('apt install -y vsftpd > /dev/null; stat -c %s /usr/sbin/vsftpd')).toBe('160232');
  });
});

describe('the links between programs', () => {
  it.each([
    ['atq', '/usr/bin/at'], ['apropos', '/usr/bin/whatis'], ['mailq', '/usr/sbin/sendmail'], ['sg', '/usr/bin/newgrp'], ['ifdown', '/usr/sbin/ifup'], ['vigr', '/usr/sbin/vipw'],
    ['e2label', '/usr/sbin/tune2fs'], ['apparmor_status', '/usr/sbin/aa-status'], ['iptables', '/usr/sbin/xtables-nft-multi'], ['ip6tables-nft-save', '/usr/sbin/xtables-nft-multi'],
  ])('%s leads to %s', async (name, program) => { expect(await run(`readlink -f $(command -v ${name})`)).toBe(program); });

  it('keep each name its own behaviour', async () => {
    expect(await run('vigr --help 2>&1 | grep Usage; sg --help 2>&1 | grep Usage')).toBe('Usage: vigr [options]\nUsage: sg group [[-c] command]');
    expect(await run('iptables-nft -S INPUT; ip6tables-nft-save | grep -c INPUT')).toBe('-P INPUT ACCEPT\n1');
    expect(await run('dpkg -V')).toBe('');
  });
});
