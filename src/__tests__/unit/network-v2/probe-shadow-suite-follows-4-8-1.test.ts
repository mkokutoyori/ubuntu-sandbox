/**
 * MEASURED: `usermod` accepted -u, -g, -l, -e, -f, -p without a word and changed nothing,
 * `-d -m` left the files behind and `-G nogroup` succeeded; `useradd 'Bad Name'` created
 * an account, every useradd failure exited 1 and `useradd -D` said "missing username";
 * `groupadd -g 1000` duplicated a GID, `groupadd -r` took a regular one and `groupdel`
 * removed the primary group of a user; `passwd -i`, `gpasswd -a`, `chage` without option
 * and `--help` did nothing; /etc/subuid was recomputed at each write; the auth.log lines
 * were not those of the tools.
 * AUTHORITY: shadow 4.8.1 (src/useradd.c, usermod.c, userdel.c, groupadd.c, groupmod.c,
 * groupdel.c, gpasswd.c, passwd.c, chage.c; libmisc/find_new_*.c, lib/subordinateio.c)
 * with the patches of 4.8.1-2ubuntu2 (506_relaxed_usernames, 1010 to 1016).
 * DISCRIMINATION: 14 of the 15 cases fall before; the witness is `the ordinary life of an
 * account`, which passes in both states.
 */
import { describe, it, expect } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { buildLinuxInteractionPlan } from '@/network/devices/linux/interaction/LinuxInteractionPlanner';

interface Lab { server: LinuxServer; run: (command: string) => Promise<string> }

function lab(): Lab {
  const server = new LinuxServer('linux-server', 'SRV', 0, 0);
  return { server, run: async (command) => (await server.executeCommand(command)).trimEnd() };
}

const LOG = "grep -oE '(useradd|usermod|userdel|groupadd|groupmod|groupdel|gpasswd|passwd|chage)\\[[0-9]+\\]: .*' /var/log/auth.log | sed 's/\\[[0-9]*\\]//'";

describe('useradd', () => {
  it('the ordinary life of an account', async () => {
    const { run } = lab();
    await run('useradd -m -s /bin/bash zoe');
    expect(await run('id -un zoe; ls -1A /home/zoe')).toBe('zoe\n.bash_logout\n.bashrc\n.profile');
    await run('userdel -r zoe 2>/dev/null');
    expect(await run('id zoe 2>&1; ls /home | grep -c zoe')).toBe('id: ‘zoe’: no such user\n0');
  });

  it('refuses with the messages and the exit codes of the source', async () => {
    const { run } = lab();
    const refusal = (command: string) => run(`${command} 2>&1 | head -n 1; ${command} >/dev/null 2>&1; echo $?`);
    expect(await refusal("useradd 'Bad Name'")).toBe("useradd: invalid user name 'Bad Name'\n3");
    expect(await refusal('useradd 1234')).toBe("useradd: invalid user name '1234'\n3");
    expect(await refusal('useradd -u 1001 zoe')).toBe('useradd: UID 1001 is not unique\n4');
    expect(await refusal('useradd -g ghosts zoe')).toBe("useradd: group 'ghosts' does not exist\n6");
    expect(await refusal('useradd root')).toBe("useradd: user 'root' already exists\n9");
    expect(await refusal('useradd sudo')).toBe('useradd: group sudo exists - if you want to add this user to that group, use -g.\n9');
    expect(await refusal('useradd -m -M zoe')).toBe('useradd: options -m and -M conflict\n2');
    expect(await refusal('useradd')).toBe('Usage: useradd [options] LOGIN\n2');
  });

  it('-D shows the defaults and changes them in /etc/default/useradd', async () => {
    const { run } = lab();
    expect(await run('useradd -D')).toBe('GROUP=100\nHOME=/home\nINACTIVE=-1\nEXPIRE=\nSHELL=/bin/sh\nSKEL=/etc/skel\nCREATE_MAIL_SPOOL=no');
    await run('useradd -D -s /bin/bash -f 30; useradd zoe');
    expect(await run('getent passwd zoe | cut -d: -f7; grep ^zoe: /etc/shadow | cut -d: -f7')).toBe('/bin/bash\n30');
  });

  it('-K overrides login.defs, and an unknown item is named', async () => {
    const { run } = lab();
    await run('useradd -K UID_MIN=5000 -K PASS_MAX_DAYS=90 zoe');
    expect(await run('id -u zoe; grep ^zoe: /etc/shadow | cut -d: -f5')).toBe('5000\n90');
    expect(await run('useradd -K NOPE=1 max 2>&1; echo $?')).toBe("configuration error - unknown item 'NOPE' (notify administrator)\n3");
  });

  it('delegates a range of subordinate ids that usermod can change', async () => {
    const { run } = lab();
    await run('useradd zoe; usermod -v 700000-700099 zoe; useradd -r daemon2; echo zoe:x | chpasswd');
    expect(await run("grep -cE '^zoe:[0-9]+:65536$' /etc/subuid; grep 700000 /etc/subuid; grep -c daemon2 /etc/subuid")).toBe('1\nzoe:700000:100\n0');
    await run('usermod -V 700010-700019 zoe');
    expect(await run('grep 7000 /etc/subuid')).toBe('zoe:700000:10\nzoe:700020:80');
  });
});

describe('usermod', () => {
  it('-u, -g, -l, -c, -e, -f and -p change the account, and the files of the home follow the uid', async () => {
    const { run } = lab();
    await run("useradd -m zoe; groupadd -g 4242 compta; usermod -u 2500 -g compta -c 'Zoe Roux' -e 2027-01-01 -f 5 -p '$6$ab$cd' zoe");
    expect(await run('getent passwd zoe; grep ^zoe: /etc/shadow | cut -d: -f2,7,8')).toBe('zoe:x:2500:4242:Zoe Roux:/home/zoe:/bin/sh\n$6$ab$cd:5:20819');
    expect(await run("stat -c '%u %g' /home/zoe /home/zoe/.bashrc")).toBe('2500 4242\n2500 4242');
    await run('usermod -aG sudo zoe; usermod -l zelie zoe');
    expect(await run('id zoe 2>&1; id -nG zelie; grep ^sudo: /etc/gshadow | grep -c zelie')).toBe('id: ‘zoe’: no such user\ncompta sudo\n1');
  });

  it('-d -m moves the home, and refuses a directory that exists', async () => {
    const { run } = lab();
    await run('useradd -m zoe; echo note > /home/zoe/note; mkdir -p /srv; usermod -m -d /srv/zoe zoe');
    expect(await run('cat /srv/zoe/note; ls -d /home/zoe 2>&1; getent passwd zoe | cut -d: -f6')).toBe("note\nls: cannot access '/home/zoe': No such file or directory\n/srv/zoe");
    expect(await run('usermod -m -d /tmp zoe 2>&1; echo $?')).toBe('usermod: directory /tmp exists\n12');
  });

  it('refuses what the source refuses', async () => {
    const { run } = lab();
    await run('useradd zoe');
    expect(await run('usermod -G ghosts zoe 2>&1; echo $?')).toBe("usermod: group 'ghosts' does not exist\n6");
    expect(await run('usermod -a zoe 2>&1 | head -n 1')).toBe('usermod: -a flag is only allowed with the -G flag');
    expect(await run('usermod zoe 2>&1 | head -n 1')).toBe('usermod: no options');
    expect(await run('usermod -s /bin/sh zoe; echo $?')).toBe('usermod: no changes\n0');
    expect(await run('usermod -U zoe 2>&1 | head -n 1')).toBe("usermod: unlocking the user's password would result in a passwordless account.");
    expect(await run('usermod -l root zoe 2>&1; echo $?')).toBe("usermod: user 'root' already exists\n9");
  });
});

describe('the group tools', () => {
  it('protect a GID in use, a primary group and a group with members', async () => {
    const { run } = lab();
    await run('useradd zoe; useradd -G zoe max');
    expect(await run('groupadd -g 1001 compta 2>&1; echo $?')).toBe("groupadd: GID '1001' already exists\n4");
    expect(await run('groupdel zoe 2>&1; echo $?')).toBe("groupdel: cannot remove the primary group of user 'zoe'\n8");
    expect(await run('userdel zoe 2>&1; getent group zoe | cut -d: -f1,4')).toBe('userdel: group zoe not removed because it has other members.\nzoe:max');
  });

  it('groupadd -r searches down from SYS_GID_MAX, groupmod -g renumbers the users of the group', async () => {
    const { run } = lab();
    await run('groupadd -r relais; groupadd compta; useradd -g compta zoe; groupmod -g 4000 -n finances compta');
    expect(await run('test $(getent group relais | cut -d: -f3) -lt 1000 && echo system; id zoe | cut -d" " -f2')).toBe('system\ngid=4000(finances)');
  });

  it('gpasswd adds, removes, names an administrator, and that administrator needs no root', async () => {
    const { run } = lab();
    await run('groupadd compta; useradd -m -s /bin/bash zoe; gpasswd -A zoe compta');
    expect(await run("su - zoe -c 'gpasswd -a bob compta; gpasswd -M bob compta' 2>&1")).toBe('Adding user bob to group compta\ngpasswd: Permission denied.');
    expect(await run('grep ^compta: /etc/gshadow')).toBe('compta:!:zoe:bob');
    expect(await run('gpasswd -d root compta 2>&1; echo $?')).toBe("Removing user root from group compta\ngpasswd: user 'root' is not a member of 'compta'\n3");
    expect(await run('gpasswd compta 2>&1')).toBe('gpasswd: Not a tty');
  });
});

describe('passwd and chage', () => {
  it('passwd ages, locks and reports as the source does', async () => {
    const { run } = lab();
    await run('useradd zoe; echo zoe:x | chpasswd; passwd -q -n 2 -x 60 -w 5 -i 10 zoe; passwd -l zoe');
    expect(await run('passwd -S zoe | cut -d" " -f1,2,4-')).toBe('zoe L 2 60 5 10');
    expect(await run('passwd -l ghost 2>&1; echo $?')).toBe("passwd: user 'ghost' does not exist\n1");
    expect(await run('passwd -x abc zoe 2>&1 | head -n 1')).toBe("passwd: invalid numeric argument 'abc'");
  });

  it('chage without option asks its six questions, on standard input and on a terminal', async () => {
    const { server, run } = lab();
    await run("useradd zoe; printf '1\\n30\\n2026-01-02\\n3\\n4\\n2027-02-03\\n' | chage zoe");
    expect(await run('chage -li zoe | cut -d: -f2 | tr -d "\\n"')).toBe(' 2026-01-02 2026-02-01 2026-02-05 2027-02-03 1 30 3');
    const asked: string[] = [];
    await server.shadowToolOnTerminal('chage', ['zoe'], true)({
      print: () => undefined,
      ask: async (prompt) => { asked.push(prompt); return prompt.includes('Maximum') ? '45' : ''; },
    });
    expect(asked).toHaveLength(6);
    expect(asked[1]).toBe('\tMaximum Password Age [30]: ');
    expect(await run('chage -l zoe | grep Maximum | cut -f3')).toBe(': 45');
    expect(buildLinuxInteractionPlan('chage zoe', { currentUser: 'root', currentUid: 0 }, server)?.steps.some((step) => step.kind === 'text')).toBe(true);
  });
});

describe('the suite as a whole', () => {
  it('writes its own lines in auth.log, one pid for each run', async () => {
    const { run } = lab();
    await run('useradd -G sudo zoe; usermod -s /bin/bash zoe; gpasswd -a zoe adm; chage -M 9 zoe; userdel zoe');
    expect((await run(LOG)).split('\n').map((line) => line.replace(/\d{4}/g, 'N'))).toEqual([
      'useradd: new group: name=zoe, GID=N', 'useradd: new user: name=zoe, UID=N, GID=N, home=/home/zoe, shell=/bin/sh, from=/dev/pts/0',
      "useradd: add 'zoe' to group 'sudo'", "useradd: add 'zoe' to shadow group 'sudo'", "usermod: change user 'zoe' shell from '/bin/sh' to '/bin/bash'",
      'gpasswd: user zoe added by root to group adm', 'chage: changed password expiry for zoe', "userdel: delete user 'zoe'",
      "userdel: delete 'zoe' from group 'adm'", "userdel: delete 'zoe' from group 'sudo'", "userdel: removed group 'zoe' owned by 'zoe'",
      "userdel: removed shadow group 'zoe' owned by 'zoe'", "userdel: delete 'zoe' from shadow group 'adm'", "userdel: delete 'zoe' from shadow group 'sudo'",
    ]);
  });

  it('works in another root with -R and -P', async () => {
    const { run } = lab();
    await run('mkdir -p /mnt/img/etc; cp /etc/passwd /etc/group /etc/shadow /etc/gshadow /etc/login.defs /mnt/img/etc/');
    await run('useradd -R /mnt/img zoe; groupadd -P /mnt/img compta');
    expect(await run('grep -c ^zoe: /mnt/img/etc/passwd; grep -c ^compta: /mnt/img/etc/group; getent passwd zoe; getent group compta')).toBe('1\n1');
  });
});
