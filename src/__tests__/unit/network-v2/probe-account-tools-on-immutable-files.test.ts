/**
 * The account tools of shadow 4.8.1 on an immutable account file, and the password change through pam_unix. Sources read
 * outside the repository: shadow 4.8.1 src/usermod.c, userdel.c, groupadd.c, groupdel.c, groupmod.c, gpasswd.c, chage.c,
 * chsh.c, chfn.c, passwd.c, chpasswd.c (open_files: which database each opens, in which order, and the exit code of
 * "%s: cannot open %s"; the E_* codes; chpasswd's "error detected, changes ignored" printed only without PAM),
 * lib/exitcodes.h; linux-pam 1.4.0 modules/pam_unix/passverify.c unix_update_shadow (/etc/nshadow renamed over
 * /etc/shadow, PAM_AUTHTOK_ERR when it cannot be), passwd.c do_pam_passwd ("Authentication token manipulation error",
 * "password unchanged", exit 10).
 * Measured before: with `chattr +i` on the database only useradd refused; usermod, userdel, groupadd, groupdel, groupmod,
 * gpasswd, chage, chsh, chfn and passwd -l rewrote the file, passwd and chpasswd changed the password, usermod and the
 * group tools answered 0 on every error, and chpasswd printed the non-PAM "changes ignored" line.
 * Discriminated with git stash on src/network: 6 of the 7 cases fall. Pass either way: the WITNESS that the tools still
 * write a database that is not immutable.
 */
import { describe, it, expect } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';

async function lab(): Promise<LinuxServer> {
  const machine = new LinuxServer('linux-server', 'SRV');
  machine.powerOn();
  await machine.executeCommand('useradd -m camille; groupadd equipe');
  return machine;
}

describe('the account tools cannot open an immutable database', () => {
  it('usermod, userdel, chsh and chfn on /etc/passwd', async () => {
    const s = await lab();
    await s.executeCommand('chattr +i /etc/passwd');
    expect(await s.executeCommand('usermod -s /bin/bash camille; echo $?')).toBe('usermod: cannot open /etc/passwd\n1');
    expect(await s.executeCommand('userdel camille; echo $?')).toBe('userdel: cannot open /etc/passwd\n1');
    expect(await s.executeCommand('chsh -s /bin/sh camille; echo $?')).toBe('chsh: cannot open /etc/passwd\n1');
    expect(await s.executeCommand('chfn -r 12 camille; echo $?')).toBe('chfn: cannot open /etc/passwd\n1');
    expect(await s.executeCommand('chattr -i /etc/passwd; getent passwd camille | cut -d: -f1')).toBe('camille');
  });

  it('the group tools and usermod -G on /etc/group', async () => {
    const s = await lab();
    await s.executeCommand('chattr +i /etc/group');
    expect(await s.executeCommand('groupadd g2; echo $?')).toBe('groupadd: cannot open /etc/group\n10');
    expect(await s.executeCommand('groupdel equipe; echo $?')).toBe('groupdel: cannot open /etc/group\n10');
    expect(await s.executeCommand('groupmod -n eq2 equipe; echo $?')).toBe('groupmod: cannot open /etc/group\n10');
    expect(await s.executeCommand('gpasswd -a camille equipe; echo $?')).toBe('Adding user camille to group equipe\ngpasswd: cannot open /etc/group\n1');
    expect(await s.executeCommand('usermod -aG equipe camille; echo $?')).toBe('usermod: cannot open /etc/group\n10');
  });

  it('chage and passwd -l on /etc/shadow, chage -l still reads it', async () => {
    const s = await lab();
    await s.executeCommand('chattr +i /etc/shadow');
    expect(await s.executeCommand('chage -M 90 camille; echo $?')).toBe('chage: cannot open /etc/shadow\n1');
    expect(await s.executeCommand('passwd -l camille; echo $?')).toBe('passwd: cannot open /etc/shadow\n3');
    expect(await s.executeCommand('chage -l camille | head -1')).toMatch(/^Last password change\t+: /);
  });

  it('passwd and chpasswd go through pam_unix, which cannot replace /etc/shadow', async () => {
    const s = await lab();
    await s.executeCommand('chattr +i /etc/shadow');
    expect(await s.executeCommand("printf 'Nouveau2024!\\nNouveau2024!\\n' | passwd camille; echo $?")).toBe(
      'New password: Retype new password: passwd: Authentication token manipulation error\npasswd: password unchanged\n10',
    );
    expect(await s.executeCommand('echo camille:Nouveau2024! | chpasswd; echo $?')).toBe(
      'chpasswd: (user camille) pam_chauthtok() failed, error:\nAuthentication token manipulation error\nchpasswd: (line 1, user camille) password not changed\n1',
    );
  });
});

describe('the exit status of the group tools and usermod', () => {
  it('a missing user or group, and a name in use, answer shadow\'s codes', async () => {
    const s = await lab();
    expect(await s.executeCommand('usermod -s /bin/sh absent; echo $?')).toBe("usermod: user 'absent' does not exist\n6");
    expect(await s.executeCommand('groupadd equipe; echo $?')).toBe("groupadd: group 'equipe' already exists\n9");
    expect(await s.executeCommand('groupdel absent; echo $?')).toBe("groupdel: group 'absent' does not exist\n6");
  });

  it('chpasswd through PAM does not print the line of the non-PAM path', async () => {
    const s = await lab();
    expect(await s.executeCommand('echo absent:Nouveau2024! | chpasswd 2>&1 | tail -1')).toBe('chpasswd: (line 1, user absent) password not changed');
  });

  it('WITNESS: a database that is not immutable is written', async () => {
    const s = await lab();
    expect(await s.executeCommand('usermod -s /bin/bash camille; echo $?; getent passwd camille | cut -d: -f7')).toBe('0\n/bin/bash');
  });
});
