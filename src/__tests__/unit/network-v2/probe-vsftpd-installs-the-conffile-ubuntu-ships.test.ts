/*
 * `apt install vsftpd` wrote the sample configuration of the upstream tarball (anonymous_enable=YES, local users off,
 * listen=YES), so a local account could not log in ("530 This FTP server is anonymous only.") and anyone could log in
 * anonymously. The jammy package vsftpd_3.0.5-0ubuntu1_amd64.deb ships its own /etc/vsftpd.conf, read from the .deb
 * itself (archive.ubuntu.com): listen=NO, listen_ipv6=YES, anonymous_enable=NO, local_enable=YES, use_localtime=YES,
 * secure_chroot_dir, pam_service_name=vsftpd, the snakeoil rsa_cert_file/rsa_private_key_file and ssl_enable=NO. The
 * installer now writes that file byte for byte; the parser accepts ssl_enable (refusing YES, since the simulator has no
 * FTPS) and the two certificate paths. The answers are those of vsftpd-3.0.5/prelogin.c (handle_user_command,
 * handle_pass_command).
 *
 * vsftpd reads its configuration when it starts, so a change needs `systemctl restart vsftpd`; the restart reopened the
 * listening socket without its owner (ServicePortProjection took the "port already bound by this process name" branch
 * and called `open(spec)` with no identity), and `ss -ltnp` showed port 21 with an empty Process column.
 *
 * A directory was listed with one link and a size of 0 (the LIST line hardcoded the link count, and the SFTP adapter it
 * reads reported a directory's inode size instead of the st_size `ls` shows); vsftpd-3.0.5 ls.c prints st_nlink and
 * st_size, the same values `ls -l` reads.
 *
 * Measured with `git stash push -- src/network`: against the tree before the conffile was ported, 4 of the first 5 cases
 * fell; against the tree before the listing fix, the directory-listing case alone falls. Passing either way: "a wrong
 * password is refused" is a WITNESS (before, the account was refused even earlier; the case proves PAM still decides).
 */
import { describe, it, expect } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';

async function ftpServer(): Promise<LinuxServer> {
  const server = new LinuxServer('linux-server', 'FTP');
  await server.executeCommand('useradd -m -s /bin/bash alice');
  await server.executeCommand('echo "alice:Alice-2024" | chpasswd');
  await server.executeCommand('apt install -y vsftpd');
  await server.executeCommand('systemctl start vsftpd');
  return server;
}

describe('vsftpd installs the conffile Ubuntu ships', () => {
  it('writes the jammy /etc/vsftpd.conf', async () => {
    const server = await ftpServer();
    expect(await server.executeCommand('grep -E "^(listen|listen_ipv6|anonymous_enable|local_enable|ssl_enable)=" /etc/vsftpd.conf'))
      .toBe('listen=NO\nlisten_ipv6=YES\nanonymous_enable=NO\nlocal_enable=YES\nssl_enable=NO');
  });

  it('lets a local account log in with its password', async () => {
    const server = await ftpServer();
    expect(await server.executeCommand('curl -s ftp://alice:Alice-2024@127.0.0.1/ -w "%{response_code}\\n"')).toMatch(/^226$/m);
  });

  it('refuses an anonymous login after asking its password', async () => {
    const server = await ftpServer();
    const out = await server.executeCommand('curl -sv ftp://127.0.0.1/ 2>&1');
    expect(out).toMatch(/^< 331 Please specify the password\.$/m);
    expect(out).toMatch(/^< 530 Login incorrect\.$/m);
  });

  it('a restart keeps the daemon on its listening socket', async () => {
    const server = await ftpServer();
    await server.executeCommand('systemctl restart vsftpd');
    const pid = (await server.executeCommand('systemctl show -p MainPID --value vsftpd')).trim();
    expect(await server.executeCommand('ss -ltnp')).toMatch(new RegExp(`0\\.0\\.0\\.0:21 .*users:\\(\\("vsftpd",pid=${pid},fd=\\d+\\)\\)`));
  });

  it('a directory is listed with its link count and size, as ls shows it', async () => {
    const server = await ftpServer();
    await server.executeCommand('mkdir -p /home/alice/docs/a /home/alice/docs/b');
    expect(await server.executeCommand('ls -ld /home/alice/docs')).toMatch(/^drwxr-xr-x 4 root root 4096 /);
    expect(await server.executeCommand('curl -s ftp://alice:Alice-2024@127.0.0.1/')).toMatch(/^drwxr-xr-x {4}4 0 {8}0 {12}4096 \w{3} [ \d]\d \d\d:\d\d docs$/m);
  });

  it('a wrong password is refused', async () => {
    const server = await ftpServer();
    expect(await server.executeCommand('curl -sv ftp://alice:wrong@127.0.0.1/ 2>&1')).toMatch(/^< 530 /m);
  });
});
