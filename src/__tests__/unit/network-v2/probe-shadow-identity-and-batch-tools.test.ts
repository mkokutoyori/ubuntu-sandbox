/**
 * MEASURED: `chsh`, `newusers`, `chgpasswd`, `groupmems`, `pwconv`, `pwunconv`, `grpconv`,
 * `grpunconv`, `vipw`, `vigr` and `sg` answered `command not found`; `chfn --help` printed
 * nothing, a user could change its full name and no password was asked; `pwck` and `grpck`
 * printed sentences of their own (`pwck: no errors`, `duplicate uid 0 …`), ignored every
 * option and never repaired; without /etc/shadow no password opened a session.
 * AUTHORITY: shadow 4.8.1 (src/chfn.c, chsh.c, newusers.c, chgpasswd.c, groupmems.c,
 * pwconv.c, pwunconv.c, grpconv.c, grpunconv.c, vipw.c, newgrp.c, pwck.c, grpck.c,
 * libmisc/yesno.c, lib/fields.c) with the patches of 4.8.1-2ubuntu2 and debian/rules
 * (--with-libpam, --disable-account-tools-setuid, DEFAULT_EDITOR sensible-editor).
 * DISCRIMINATION: 13 of the 14 cases fall before; the witness is `root changes the finger
 * fields of an account`, which passes in both states.
 */
import { describe, it, expect } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { LinuxTerminalSession } from '@/terminal/sessions/LinuxTerminalSession';
import { buildLinuxInteractionPlan } from '@/network/devices/linux/interaction/LinuxInteractionPlanner';

interface Lab { server: LinuxServer; run: (command: string) => Promise<string> }

function lab(): Lab {
  const server = new LinuxServer('linux-server', 'SRV', 0, 0);
  return { server, run: async (command) => (await server.executeCommand(command)).trimEnd() };
}

async function labWithZoe(): Promise<Lab> {
  const made = lab();
  await made.run("useradd -m -s /bin/bash -c 'Zoe' zoe; echo zoe:Secret123 | chpasswd");
  return made;
}

describe('chfn and chsh', () => {
  it('WITNESS: root changes the finger fields of an account', async () => {
    const { run } = await labWithZoe();
    await run('chfn -r 12 -w 0102 zoe');
    expect(await run('getent passwd zoe | cut -d: -f5')).toBe('Zoe,12,0102,');
  });

  it('chfn asks the password of a user, who may not change its full name (CHFN_RESTRICT rwh)', async () => {
    const { run } = await labWithZoe();
    expect(await run("su - zoe -c 'chfn -f Other; echo $?' 2>&1")).toBe('chfn: Permission denied.\n1');
    expect(await run("su - zoe -c 'echo wrong | chfn -r 9; echo $?' 2>&1")).toBe('Password: chfn: PAM: Authentication failure\n1');
    expect(await run("su - zoe -c 'echo Secret123 | chfn -r 14 2>/dev/null; echo $?'; getent passwd zoe | cut -d: -f5")).toBe('0\nZoe,14,,');
    expect(await run('chfn -r 1:2 zoe 2>&1; echo $?')).toBe("chfn: invalid room number: '1:2'\n1");
  });

  it('chsh warns root and refuses a user a shell that /etc/shells does not list', async () => {
    const { run } = await labWithZoe();
    expect(await run("su - zoe -c 'echo Secret123 | chsh -s /usr/bin/id' 2>&1")).toContain('chsh: /usr/bin/id is an invalid shell');
    expect(await run('chsh -s /bin/nope zoe 2>&1; getent passwd zoe | cut -d: -f7')).toBe('chsh: Warning: /bin/nope does not exist\n/bin/nope');
    expect(await run("su -s /bin/bash zoe -c 'chsh -s /bin/bash' 2>&1")).toBe("You may not change the shell for 'zoe'.");
    expect(await run('chsh ghost 2>&1; echo $?')).toBe("chsh: user 'ghost' does not exist\n1");
  });

  it('chsh asks for the shell on a terminal', async () => {
    const { server, run } = await labWithZoe();
    const asked: string[] = [];
    const plan = buildLinuxInteractionPlan('chsh zoe', { currentUser: 'root', currentUid: 0 }, server);
    expect(plan?.steps.map(({ kind }) => kind)).toContain('text');
    await server.shadowToolOnTerminal('chsh', ['zoe'], true)({ print: () => undefined, ask: async (prompt) => { asked.push(prompt); return '/bin/sh'; } });
    expect(asked).toEqual(['\tLogin Shell [/bin/bash]: ']);
    expect(await run('getent passwd zoe | cut -d: -f7')).toBe('/bin/sh');
  });
});

describe('newusers, chgpasswd and groupmems', () => {
  it('newusers creates everything or nothing', async () => {
    const { run } = lab();
    await run("printf 'ana:Passw0rd9:::Ana A:/home/ana:/bin/bash\\nbad line\\n' > /root/u");
    expect(await run('newusers /root/u 2>&1; echo $?; id ana 2>&1')).toBe('newusers: line 2: invalid line\nnewusers: error detected, changes ignored\n1\nid: ‘ana’: no such user');
    await run('userdel ana 2>/dev/null; sed -i 2d /root/u; newusers /root/u');
    expect(await run('getent passwd ana | cut -d: -f5-; stat -c "%U %a" /home/ana; grep -c "^ana:" /etc/subuid; echo Passw0rd9 | su - nobody -s /bin/bash -c "su ana -c whoami" 2>/dev/null')).toContain('Ana A:/home/ana:/bin/bash\nana 750\n1');
    expect(await run('grep ^ana: /etc/shadow | cut -c1-8')).toBe('ana:$y$j');
    expect(await run('newusers /nope 2>&1; echo $?')).toBe('newusers: /nope: No such file or directory\n1');
  });

  it('chgpasswd gives a group the password that sg asks a stranger', async () => {
    const { run } = await labWithZoe();
    await run('groupadd compta; echo compta:Grp123 | chgpasswd');
    expect(await run('grep ^compta: /etc/gshadow | cut -c1-10')).toBe('compta:$6$');
    expect(await run("su - zoe -c 'echo Grp123 | sg compta \"id -gn\"'")).toMatch(/compta$/);
    expect(await run("su - zoe -c 'echo Nope | sg compta id' 2>&1")).toContain('Invalid password.');
    expect(await run('echo ghosts:x | chgpasswd 2>&1; echo $?')).toBe("chgpasswd: line 1: group 'ghosts' does not exist\nchgpasswd: error detected, changes ignored\n1");
  });

  it('sg runs one command, newgrp opens a shell that exit leaves', async () => {
    const { run } = lab();
    await run('groupadd compta');
    expect(await run('sg compta "id -gn"; id -gn')).toBe('compta\nroot');
    await run('newgrp compta');
    expect(await run('id -gn')).toBe('compta');
    await run('exit');
    expect(await run('id -gn; grep -oE "newgrp.*(switched|returned).*" /var/log/auth.log | sed "s/.*) //"')).toBe("root\nswitched to group 'compta'\nreturned to group 'root'");
    expect(await run('newgrp ghosts 2>&1; newgrp -h 2>&1; sg 2>&1; echo $?')).toBe("newgrp: group 'ghosts' does not exist\nUsage: newgrp [-] [group]\nUsage: sg group [[-c] command]\n1");
  });

  it('groupmems lists the members', async () => {
    const { run } = await labWithZoe();
    await run('groupadd compta; gpasswd -a zoe compta; gpasswd -a bob compta');
    expect(await run('groupmems -g compta -l')).toBe('zoe  bob');
    expect(await run('groupmems -g ghosts -l 2>&1; echo $?')).toBe("groupmems: group 'ghosts' does not exist in /etc/group\n9");
  });
});

describe('vipw on a terminal', () => {
  const settled = () => new Promise<void>((resolve) => setTimeout(resolve, 5));

  it('opens the editor on the copy and installs what is saved', async () => {
    const { server, run } = await labWithZoe();
    const session = new LinuxTerminalSession('term-1', server);
    session.setInput('vipw');
    session.handleKey({ key: 'Enter', ctrlKey: false, altKey: false, metaKey: false, shiftKey: false });
    await settled();
    const mode = session.inputMode as { type: string; absolutePath: string; content: string };
    expect(mode.type).toBe('editor');
    expect(mode.absolutePath).toBe('/etc/passwd.edit');
    session.editorSave(mode.content.replace('Zoe', 'Zoey'), mode.absolutePath);
    session.editorExit(true);
    await settled();
    expect(await run('getent passwd zoe | cut -d: -f5')).toBe('Zoey');
    expect(session.lines.some(({ text }) => text === 'You have modified /etc/passwd.')).toBe(true);
  });
});

describe('the files themselves', () => {
  it('pwunconv puts the hashes back in /etc/passwd, where they still open a session', async () => {
    const { run } = await labWithZoe();
    await run('pwunconv');
    expect(await run('ls /etc/shadow 2>&1; grep ^zoe: /etc/passwd | cut -c1-7')).toBe("ls: cannot access '/etc/shadow': No such file or directory\nzoe:$y$");
    expect(await run("su - zoe -c 'echo Secret123 | su zoe -c whoami' 2>/dev/null")).toMatch(/zoe$/);
    await run('pwconv');
    expect(await run('grep ^zoe: /etc/passwd | cut -c1-6; stat -c "%a %G" /etc/shadow; stat -c %a /etc/passwd-')).toBe('zoe:x:\n440 shadow\n600');
  });

  it('grpunconv and grpconv move the group passwords', async () => {
    const { run } = lab();
    await run('groupadd compta; gpasswd -a bob compta; grpunconv');
    expect(await run('ls /etc/gshadow 2>&1; grep ^compta: /etc/group | cut -d: -f2')).toBe("ls: cannot access '/etc/gshadow': No such file or directory\n!");
    await run('grpconv');
    expect(await run('grep ^compta: /etc/group | cut -d: -f2; grep ^compta: /etc/gshadow')).toBe('x\ncompta:!::bob');
  });

  it('pwck and grpck report, and repair what one says yes to', async () => {
    const { run } = lab();
    await run("echo 'broken line' >> /etc/passwd; echo 'ghosts:x:4242:nobodyhome' >> /etc/group");
    expect(await run('pwck -qr; echo $?')).toBe("invalid password file entry\ndelete line 'broken line'? No\npwck: no changes\n2");
    expect(await run('grpck -r; echo $?')).toBe("group ghosts: no user nobodyhome\ndelete member 'nobodyhome'? No\nno matching group file entry in /etc/gshadow\nadd group 'ghosts' in /etc/gshadow? No\ngrpck: no changes\n2");
    expect(await run('echo y | pwck -q | tail -c 32; yes | grpck > /dev/null; grep ghosts /etc/group /etc/gshadow; grep -c broken /etc/passwd'))
      .toBe('pwck: the files have been updated\n/etc/group:ghosts:x:4242:\n/etc/gshadow:ghosts:x::\n0'.slice(2));
    expect(await run('pwck -s; cut -d: -f3 /etc/passwd > /tmp/a; sort -n /tmp/a | cmp /tmp/a - && echo sorted; pwck -s -r 2>&1; echo $?')).toBe('sorted\npwck: -s and -r are incompatible\n1');
  });

  it('vipw edits a copy and installs it, or says that nothing changed', async () => {
    const { server, run } = await labWithZoe();
    expect(await run("EDITOR='sed -i s/Zoe/Zoey/' vipw; getent passwd zoe | cut -d: -f5")).toBe(
      "You have modified /etc/passwd.\nYou may need to modify /etc/shadow for consistency.\nPlease use the command 'vipw -s' to do so.\nZoey",
    );
    expect(await run('EDITOR=true vigr; ls /etc/*.edit 2>/dev/null; grep -c "vipw.*file /etc/passwd.edit edited" /var/log/auth.log')).toBe('vigr: /etc/group is unchanged\n1');
    const { result, edit } = server.openVipw('vipw', ['-s']);
    expect(result.exitCode).toBe(0);
    expect(edit?.draft).toBe('/etc/shadow.edit');
    expect(server.closeVipw(edit!, 'vi', 0).output).toBe('vipw: /etc/shadow is unchanged\n');
  });

  it('every tool shows the usage of its source', async () => {
    const { run } = lab();
    const first = (command: string) => run(`${command} 2>&1 | head -n 1`);
    expect(await first('chfn --help')).toBe('Usage: chfn [options] [LOGIN]');
    expect(await first('pwck --help')).toBe('Usage: pwck [options] [passwd [shadow]]');
    expect(await first('grpconv --help')).toBe('Usage: grpconv [options]');
    expect(await first('newusers -c SHA512')).toBe("newusers: invalid option -- 'c'");
  });
});
