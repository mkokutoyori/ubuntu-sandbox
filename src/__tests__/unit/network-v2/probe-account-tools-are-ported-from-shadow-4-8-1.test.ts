/**
 * The account tools of jammy (package passwd 1:4.8.1) against their sources:
 * src/useradd.c, usermod.c, userdel.c, groupadd.c, groupmod.c, groupdel.c,
 * gpasswd.c, chage.c, passwd.c, libmisc/find_new_uid.c and find_new_sub_uids.c
 * at tag 4.8.1, lib/commonio.c for the lock refusal, and the adduser 3.118
 * scripts of Debian (adduser, deluser).
 *
 * What was measured before: useradd ignored -K, -D, -b and every value it did
 * not understand; usermod knew -s -d -c -G -L -U only; userdel accepted a
 * missing user name; auth.log carried sentences no tool ever writes; deluser
 * announced the removal of a member who was not one.
 *
 * On the parent commit 22 cases of 23 fail; the witness passes either way.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { LinuxTerminalSession } from '@/terminal/sessions/LinuxTerminalSession';

let machine: LinuxServer;
const run = (line: string): Promise<string> => machine.executeCommand(line);
const status = (line: string): Promise<string> => run(`${line} >/dev/null 2>&1; echo $?`);
const logged = async (program: string): Promise<string[]> => {
  const text = await run('cat /var/log/auth.log');
  return text.split('\n').flatMap((line) => {
    const found = new RegExp(` ${program}\\[\\d+\\]: (.*)$`).exec(line);
    return found === null ? [] : [found[1]];
  });
};

beforeEach(() => {
  machine = new LinuxServer('linux-server', 'SRV', 0, 0);
});

describe('useradd', () => {
  it('prints and rewrites its defaults', async () => {
    expect(await run('useradd -D')).toBe('GROUP=100\nHOME=/home\nINACTIVE=-1\nEXPIRE=\nSHELL=/bin/sh\nSKEL=/etc/skel\nCREATE_MAIL_SPOOL=no');
    await run('useradd -D -s /bin/bash -b /srv');
    expect(await run('useradd -D | sed -n "2p;5p"')).toBe('HOME=/srv\nSHELL=/bin/bash');
    expect(await run('grep -c "^#" /etc/default/useradd')).not.toBe('0');
    await run('useradd nora');
    expect(await run('grep ^nora: /etc/passwd')).toMatch(/:\/srv\/nora:\/bin\/bash$/);
  });

  it('lets -K override login.defs, for the ageing fields and for the UID range', async () => {
    await run('useradd -K PASS_MAX_DAYS=30 -K UID_MIN=3000 tim');
    expect(await run('id -u tim')).toBe('3000');
    expect(await run('cut -d: -f1,4-6 /etc/shadow | grep ^tim')).toBe('tim:0:30:7');
    expect(await run('useradd -K FOO=1 x; echo $?')).toBe("configuration error - unknown item 'FOO' (notify administrator)\n3");
  });

  it('refuses a value it cannot use, with the status of the manual page', async () => {
    expect(await run('useradd -e 32/45 x; echo $?')).toBe("useradd: invalid date '32/45'\n3");
    expect(await run('useradd -d rel x; echo $?')).toBe("useradd: invalid home directory 'rel'\n3");
    expect(await run('useradd -s bash x; echo $?')).toBe("useradd: invalid shell 'bash'\n3");
    expect(await run('useradd -G adm,nope x; echo $?')).toBe("useradd: group 'nope' does not exist\n6");
    expect(await run('useradd -u 1000 x; echo $?')).toBe('useradd: UID 1000 is not unique\n4');
    expect(await run('useradd "a b"; echo $?')).toBe("useradd: invalid user name 'a b'\n3");
    expect(await run('useradd alice; echo $?')).toBe("useradd: user 'alice' already exists\n9");
    expect(await run('groupadd solo; useradd solo; echo $?')).toBe('useradd: group solo exists - if you want to add this user to that group, use -g.\n9');
    expect(await status('useradd')).toBe('2');
    expect((await run('useradd -mM x')).split('\n').slice(0, 2)).toEqual(['useradd: options -m and -M conflict', 'Usage: useradd [options] LOGIN']);
  });

  it('gives a system account no ageing and no subordinate ids', async () => {
    await run('useradd -r svc; useradd usr');
    expect(await run('cut -d: -f1,2,4- /etc/shadow | grep ^svc')).toBe('svc:!::::::');
    expect(await run('id -u svc')).toBe('998');
    expect(await run('grep -c ^svc /etc/subuid')).toBe('0');
    expect(await run('grep ^usr /etc/subuid')).toMatch(/^usr:\d+:65536$/);
  });

  it('writes in auth.log what the program writes, under one PID', async () => {
    await run('useradd -m -s /bin/bash -G adm,sudo marie');
    expect((await logged('useradd')).slice(-6)).toEqual([
      'new group: name=marie, GID=1004',
      expect.stringMatching(/^new user: name=marie, UID=1004, GID=1004, home=\/home\/marie, shell=\/bin\/bash, from=/),
      "add 'marie' to group 'adm'",
      "add 'marie' to group 'sudo'",
      "add 'marie' to shadow group 'adm'",
      "add 'marie' to shadow group 'sudo'",
    ]);
    const pids = new Set((await run("grep marie /var/log/auth.log | grep -o 'useradd\\[[0-9]*\\]'")).split('\n'));
    expect(pids.size).toBe(1);
    await run('useradd marie');
    expect((await logged('useradd')).at(-1)).toBe("failed adding user 'marie', data deleted");
  });

  it('creates every missing parent of the home and copies the skeleton', async () => {
    await run('mkdir -p /etc/skel/.config; echo x > /etc/skel/.config/rc; useradd -m -d /srv/a/b tim');
    expect(await run("stat -c '%U %a' /srv/a /srv/a/b /srv/a/b/.config/rc")).toBe('root 755\ntim 750\ntim 644');
  });
});

describe('usermod', () => {
  it('renames an account and follows it into the groups', async () => {
    await run('useradd -G adm marie; usermod -l maria marie');
    expect(await run('grep ^adm: /etc/group')).toMatch(/maria$/);
    expect((await logged('usermod')).slice(-3)).toEqual([
      "change user name 'marie' to 'maria'", "change 'marie' to 'maria' in group 'adm'", "change 'marie' to 'maria' in shadow group 'adm'",
    ]);
  });

  it('moves the home and gives the files to the new UID', async () => {
    await run('useradd -m tim; usermod -d /home/tim2 -m tim; usermod -u 4000 tim');
    expect(await run("ls -d /home/tim; stat -c '%u' /home/tim2 /home/tim2/.bashrc")).toBe("ls: cannot access '/home/tim': No such file or directory\n4000\n4000");
  });

  it('sets the expiry, the inactivity, the secret and the subordinate ranges', async () => {
    await run('useradd tim; usermod -e 2030-02-03 -f 5 -p secret tim; usermod -v 700000-700010 tim');
    expect(await run('cut -d: -f1,2,7,8 /etc/shadow | grep ^tim')).toBe('tim:secret:5:21948');
    expect(await run('grep ^tim /etc/subuid | tail -1')).toBe('tim:700000:11');
  });

  it('says when it has nothing to do or cannot', async () => {
    expect(await run('usermod -s /bin/bash alice')).toBe('usermod: no changes');
    expect((await run('usermod alice')).split('\n')[0]).toBe('usermod: no options');
    expect((await run('usermod -a alice')).split('\n')[0]).toBe('usermod: -a flag is only allowed with the -G flag');
    expect(await run('usermod -l bob alice; echo $?')).toBe("usermod: user 'bob' already exists\n9");
  });
});

describe('userdel and deluser', () => {
  it('removes the private group, the membership and the ranges', async () => {
    await run('useradd -m -G adm tim');
    expect(await run('userdel -r tim; echo $?')).toBe('userdel: tim mail spool (/var/mail/tim) not found\n0');
    expect(await run('grep -cw tim /etc/passwd /etc/group /etc/gshadow /etc/subuid /etc/subgid')).toBe(
      '/etc/passwd:0\n/etc/group:0\n/etc/gshadow:0\n/etc/subuid:0\n/etc/subgid:0');
    expect(await logged('userdel')).toEqual([
      "delete user 'tim'", "delete 'tim' from group 'adm'", "removed group 'tim' owned by 'tim'",
      "removed shadow group 'tim' owned by 'tim'", "delete 'tim' from shadow group 'adm'",
    ]);
  });

  it('keeps a home that belongs to somebody else', async () => {
    await run('useradd -d /home/alice tim');
    expect(await run('userdel -r tim; echo $?')).toBe(
      'userdel: tim mail spool (/var/mail/tim) not found\nuserdel: /home/alice not owned by tim, not removing\n12');
    expect(await run('ls -d /home/alice')).toBe('/home/alice');
  });

  it('refuses an account that runs a process, unless -f', async () => {
    await run('useradd tim; su tim -c "sleep 500 &"');
    expect(await run('userdel tim; echo $?')).toMatch(/^userdel: user tim is currently used by process \d+\n8$/);
    expect(await status('userdel -f tim')).toBe('0');
  });

  it('deluser checks the user, the group and the membership', async () => {
    expect(await run('deluser nope; echo $?')).toBe("/usr/sbin/deluser: The user `nope' does not exist.\n2");
    expect(await run('deluser alice adm; echo $?')).toBe("/usr/sbin/deluser: The user `alice' is not a member of group `adm'.\n6");
    expect(await run('deluser alice alice; echo $?')).toBe('/usr/sbin/deluser: You may not remove the user from their primary group.\n7');
    expect(await run('deluser alice sudo')).toBe("Removing user `alice' from group `sudo' ...\nDone.");
    expect(await run('deluser alice')).toBe("Removing user `alice' ...\nWarning: group `alice' has no more members.\nDone.");
    expect(await run('delgroup nog; echo $?')).toBe("The group `nog' does not exist.\n3");
  });
});

describe('groups', () => {
  it('groupadd, groupmod and groupdel answer with the statuses of their manual', async () => {
    expect(await run('groupadd -g 1000 x; echo $?')).toBe("groupadd: GID '1000' already exists\n4");
    expect(await run('groupadd adm; echo $?; groupadd -f adm; echo $?')).toBe("groupadd: group 'adm' already exists\n9\n0");
    expect(await run('groupadd web; groupmod -g 5000 -n www web; grep ^www: /etc/group')).toBe('www:x:5000:');
    expect(await run('groupdel alice; echo $?')).toBe("groupdel: cannot remove the primary group of user 'alice'\n8");
    expect(await run('groupdel nope; echo $?')).toBe("groupdel: group 'nope' does not exist\n6");
  });

  it('gpasswd manages members and administrators, and lets an administrator act', async () => {
    expect(await run('gpasswd -a alice adm')).toBe('Adding user alice to group adm');
    expect(await run('gpasswd -d bob adm; echo $?')).toBe("Removing user bob from group adm\ngpasswd: user 'bob' is not a member of 'adm'\n3");
    expect(await run("su bob -c 'gpasswd -a bob adm'; echo $?")).toBe('gpasswd: Permission denied.\n1');
    await run('gpasswd -A bob -M alice,carl adm');
    expect(await run('grep ^adm: /etc/gshadow')).toBe('adm:*:bob:alice,carl');
    expect(await run("su bob -c 'gpasswd -a bob adm'")).toBe('Adding user bob to group adm');
    expect(await logged('gpasswd')).toEqual(expect.arrayContaining([
      'user alice added by root to group adm', 'bob failed to add user bob to group adm: Permission denied',
      'administrators of group adm set by root to bob', 'members of group adm set by root to alice,carl', 'user bob added by bob to group adm',
    ]));
  });
});

describe('gpasswd GROUP', () => {
  const enter = { key: 'Enter', ctrlKey: false, altKey: false, metaKey: false, shiftKey: false };
  const settle = async (): Promise<void> => {
    for (let turn = 0; turn < 8; turn++) await new Promise<void>((resolve) => setTimeout(resolve, 0));
  };
  const answer = async (session: LinuxTerminalSession, ...passwords: string[]): Promise<void> => {
    for (const password of passwords) {
      expect(session.currentInputMode.type).toBe('password');
      session.setPasswordBuf(password);
      session.handleKey(enter);
      await settle();
    }
  };
  const open = async (line = 'gpasswd adm'): Promise<LinuxTerminalSession> => {
    const session = new LinuxTerminalSession('t', machine);
    session.setInput(line);
    session.setInputBuf(line);
    session.handleKey(enter);
    await settle();
    return session;
  };
  const shown = (session: LinuxTerminalSession): string => session.lines.map((line) => line.text).join('\n');

  it('asks twice, starts again when the answers differ, and stores a hash', async () => {
    const session = await open();
    await answer(session, 'one', 'two', 'secret', 'secret');
    expect(shown(session)).toContain('Changing the password for group adm');
    expect(shown(session)).toContain("They don't match; try again");
    expect(await run('grep ^adm: /etc/gshadow')).toMatch(/^adm:\$6\$/);
    expect((await logged('gpasswd')).at(-1)).toBe('password of group adm changed by root');
  });

  it('asks the same two questions behind sudo', async () => {
    const session = await open('sudo gpasswd adm');
    await answer(session, 'secret', 'secret');
    expect(await run('grep ^adm: /etc/gshadow')).toMatch(/^adm:\$6\$/);
  });

  it('gives up after three tries, and refuses without a terminal', async () => {
    const session = await open();
    await answer(session, 'a', 'b', 'c', 'd', 'e', 'f');
    expect(shown(session)).toContain('gpasswd: Try again later');
    expect(session.currentInputMode.type).toBe('normal');
    expect(await run('grep ^adm: /etc/gshadow')).toMatch(/^adm:\*:/);
    expect(await run('gpasswd adm; echo $?')).toBe('gpasswd: Not a tty\n1');
  });
});

describe('the lock comes after the arguments', () => {
  it('an ordinary user is told about the name first, then about the lock', async () => {
    expect(await run("su bob -c 'useradd alice'")).toBe("useradd: user 'alice' already exists");
    expect(await run("su bob -c 'useradd zoe'; echo $?")).toBe('useradd: Permission denied.\nuseradd: cannot lock /etc/passwd; try again later.\n1');
    expect(await run("su bob -c 'groupadd zoe'; echo $?")).toBe('groupadd: Permission denied.\ngroupadd: cannot lock /etc/group; try again later.\n10');
  });

  it('adduser and deluser stop before anything else', async () => {
    expect(await run("su bob -c 'adduser zoe'; echo $?")).toBe('adduser: Only root may add a user or group to the system.\n1');
    expect(await run("su bob -c 'deluser alice'; echo $?")).toBe('/usr/sbin/deluser: Only root may remove a user or group from the system.\n1');
  });
});

describe('passwd and chage', () => {
  it('passwd -u does not open an account that never had a password', async () => {
    await run('useradd tim');
    expect(await run('passwd -u tim; echo $?')).toBe(
      'passwd: unlocking the password would result in a passwordless account.\nYou should set a password with usermod -p to unlock the password of this account.\n3');
    await run('passwd -l alice');
    expect((await logged('passwd')).at(-1)).toBe("password for 'alice' changed by 'root'");
    expect(await run('chage -E foo alice 2>&1 | head -n 2')).toBe("chage: invalid date 'foo'\nUsage: chage [options] LOGIN");
  });
});

describe('witness', () => {
  it('the lab creates, shows and removes an account', async () => {
    await run('useradd -m tim');
    expect(await run('id -un tim')).toBe('tim');
    await run('userdel tim');
    expect(await run('id tim')).toContain('no such user');
  });
});
