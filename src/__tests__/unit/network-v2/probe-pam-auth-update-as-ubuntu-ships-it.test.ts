/**
 * MEASURED: a fresh machine had pam_pwquality in common-password and an
 * /etc/security/pwquality.conf, although the image of Ubuntu 22.04 has neither and
 * `dpkg -l libpam-pwquality` knew no such package; `pam-auth-update` did not exist.
 * AUTHORITY: libpam-runtime 1.4.0-11ubuntu2 (/usr/sbin/pam-auth-update), the profiles
 * of /usr/share/pam-configs and the common-* files of the official cloud image,
 * libpam-pwquality 1.4.4-1build2 (postinst, prerm);
 * debian/patches-applied/007_modules_pam_unix of pam 1.4.0 for `obscure` and minlen=6.
 * DISCRIMINATION: 6 of the 6 cases fall before; the lab is witnessed inside the first
 * one, by the four stacks of the image whose md5 already matched.
 */
import { describe, it, expect } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';

function machine(): (command: string) => Promise<string> {
  const server = new LinuxServer('linux-server', 'SRV', 0, 0);
  return async (command) => (await server.executeCommand(command)).trimEnd();
}

const PASSWORD_LINES = "grep '^password' /etc/pam.d/common-password";
const STOCK = 'password\t[success=1 default=ignore]\tpam_unix.so obscure yescrypt\npassword\trequisite\t\t\tpam_deny.so\npassword\trequired\t\t\tpam_permit.so';
const SUMS_OF_THE_IMAGE = [
  '9d50c7dda6ba8b6a8422fd4453722324', 'fc5813ef3b294a8bcc0fc6bedfed1f94', '50e40975879ee40bc1e857877968e44a', '2b3a7884b41be467061c0bef6aa23e41', '9b6806ffd5a2c24ff9bac6f2031e3183',
].join('\n');

describe('pam-auth-update', () => {
  it('writes the common files of the image to the byte', async () => {
    const run = machine();
    expect(await run("md5sum /etc/pam.d/common-* | cut -d' ' -f1")).toBe(SUMS_OF_THE_IMAGE);
    expect(await run("pam-auth-update --package; md5sum /etc/pam.d/common-* | cut -d' ' -f1")).toBe(SUMS_OF_THE_IMAGE);
  });

  it('is run by the installation of libpam-pwquality, which adds the module', async () => {
    const run = machine();
    expect(await run(PASSWORD_LINES)).toBe(STOCK);
    await run('apt-get install -y libpam-pwquality');
    expect(await run(PASSWORD_LINES)).toBe([
      'password\trequisite\t\t\tpam_pwquality.so retry=3', 'password\t[success=1 default=ignore]\tpam_unix.so obscure use_authtok try_first_pass yescrypt',
      'password\trequisite\t\t\tpam_deny.so', 'password\trequired\t\t\tpam_permit.so',
    ].join('\n'));
  });

  it('is run by its removal, which takes the module out', async () => {
    const run = machine();
    await run('apt-get install -y libpam-pwquality; apt-get remove -y libpam-pwquality');
    expect(await run(PASSWORD_LINES)).toBe(STOCK);
  });

  it('keeps the options an administrator added to a line', async () => {
    const run = machine();
    await run("apt-get install -y libpam-pwquality; sed -i 's/retry=3/retry=3 minlen=14/' /etc/pam.d/common-password; pam-auth-update --enable mkhomedir");
    expect(await run(PASSWORD_LINES)).toContain('pam_pwquality.so retry=3 minlen=14\n');
    expect(await run('grep mkhomedir /etc/pam.d/common-session')).toBe('session\toptional\t\t\tpam_mkhomedir.so umask=0027');
  });

  it('does not touch a stack with a line of its own, unless forced to, and then keeps a copy', async () => {
    const run = machine();
    await run("sed -i '/Primary/a auth required pam_faillock.so preauth' /etc/pam.d/common-auth");
    expect(await run('pam-auth-update')).toBe('pam-auth-update: Local modifications to /etc/pam.d/common-*, not updating.\npam-auth-update: Run pam-auth-update --force to override.'.replace(/^/, '\n'));
    await run('pam-auth-update --force');
    expect(await run('grep -c faillock /etc/pam.d/common-auth; grep -c faillock /etc/pam.d/common-auth.pam-old')).toBe('0\n1');
  });

  it('without the module, pam_unix refuses a user what its obscure option refuses, in its words', async () => {
    const run = machine();
    await run('useradd -m julien; echo julien:Depart99x | chpasswd');
    const attempt = (fresh: string) => run(`printf 'Depart99x\\n${fresh}\\n${fresh}\\n' | su julien -c passwd`);
    expect(await attempt('chat1')).toContain('You must choose a longer password.');
    expect(await attempt('chaton')).toContain('Bad: new password is too simple');
    expect(await attempt('kayak11kayak')).toContain('Bad: new password cannot be a palindrome');
    expect(await attempt('depart99X')).toContain('Bad: new and old password must differ by more than just case');
    expect(await attempt('99xdepart')).toContain('Bad: new password is just a wrapped version of the old one');
    expect(await attempt('Moka2015')).toContain('password updated successfully');
  });
});
