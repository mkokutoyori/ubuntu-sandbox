/**
 * MEASURED: `login`, `cppw`, `cpgr`, `shadowconfig`, `newuidmap` and `newgidmap` answered
 * `command not found`, `apt install uidmap` did not know its package, /proc/PID belonged to
 * root and had neither uid_map, gid_map nor setgroups.
 * AUTHORITY: shadow 4.8.1 (src/login.c, newuidmap.c, newgidmap.c, libmisc/idmapping.c,
 * shell.c, setupenv.c, env.c, lib/subordinateio.c) with the patches of 4.8.1-2ubuntu2
 * (008_login_log_failure_in_FTMP, 429, 463, 401_cppw_src), debian/shadowconfig, and
 * kernel/user_namespace.c for the EPERM of an id map that is already written.
 * DISCRIMINATION: all the cases fall before, the WITNESS excepted.
 */
import { describe, it, expect } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { polkitTerminal } from './_helpers/polkitTerminal';

interface Lab { readonly server: LinuxServer; readonly run: (command: string) => Promise<string> }

async function lab(): Promise<Lab> {
  const server = new LinuxServer('linux-server', 'SRV', 0, 0);
  const run = async (command: string): Promise<string> => (await server.executeCommand(command)).trimEnd();
  await run("useradd -m -s /bin/bash -c 'Zoe' zoe; echo zoe:Secret123 | chpasswd");
  return { server, run };
}

describe('cppw and cpgr', () => {
  it('replaces the database and keeps its owner and mode', async () => {
    const { run } = await lab();
    await run("cp /etc/passwd /tmp/p; chmod 600 /tmp/p; echo 'neo:x:1500:100::/home/neo:/bin/sh' >> /tmp/p");
    expect(await run('cppw /tmp/p; echo $?; stat -c "%a %U" /etc/passwd; id -u neo; ls /etc/passwd.new')).toBe(
      "0\n644 root\n1500\nls: cannot access '/etc/passwd.new': No such file or directory");
    expect(await run('cp /etc/gshadow /tmp/g; echo "neo:!::" >> /tmp/g; cpgr -s /tmp/g; tail -1 /etc/gshadow; stat -c "%a %G" /etc/gshadow')).toBe('neo:!::\n640 shadow');
  });

  it('says what it leaves unchanged', async () => {
    const { run } = await lab();
    expect(await run('cppw; echo $?')).toBe('cppw: wrong number of arguments, -h for usage\ncppw: no changes\n1');
    expect(await run('cppw -s /nope; echo $?')).toBe('cppw: /nope: No such file or directory\ncppw: /etc/shadow is unchanged\n1');
    expect(await run("su zoe -c 'cpgr /etc/group; echo $?'")).toBe("cpgr: Permission denied.\ncpgr: Couldn't lock file\ncpgr: /etc/group is unchanged\n5");
    expect(await run('cpgr -h | head -1; cpgr -z >/dev/null 2>&1; echo $?')).toBe('Usage:\n2');
  });
});

describe('shadowconfig', () => {
  it('is the script of the package: it moves the passwords out of /etc/shadow and back', async () => {
    const { run } = await lab();
    expect(await run('shadowconfig')).toBe('Usage: /usr/sbin/shadowconfig on | off');
    expect(await run('shadowconfig off; ls /etc/shadow; grep -c "^zoe:[$]" /etc/passwd')).toBe(
      "Shadow passwords are now off.\nls: cannot access '/etc/shadow': No such file or directory\n1");
    expect(await run('shadowconfig on; stat -c "%a %U:%G" /etc/shadow; grep "^zoe" /etc/passwd | cut -d: -f2')).toBe(
      'Shadow passwords are now on.\n640 root:shadow\nx');
  });
});

describe('newuidmap and newgidmap', () => {
  it('come with uidmap, setuid root', async () => {
    const { run } = await lab();
    expect(await run('ls /usr/bin/newuidmap')).toContain('No such file or directory');
    await run('apt-get install -y uidmap');
    expect(await run('stat -c "%a %n" /usr/bin/new?idmap; dpkg -S /usr/bin/newgidmap')).toBe(
      '4755 /usr/bin/newgidmap\n4755 /usr/bin/newuidmap\nuidmap: /usr/bin/newgidmap');
  });

  it('checks the arguments, the owner of the process and /etc/subuid', async () => {
    const { run } = await lab();
    await run('apt-get install -y uidmap');
    expect(await run('newuidmap; echo $?')).toBe('usage: newuidmap <pid> <uid> <loweruid> <count> [ <uid> <loweruid> <count> ] ... \n1');
    expect(await run('newuidmap 99999 0 0 1')).toBe('newuidmap: Could not open proc directory for target 99999');
    expect(await run('newuidmap 1 0 0 1 2')).toContain('ranges: 2 argc: 4\nnewuidmap: Not enough arguments to form 2 mappings\nusage:');
    expect(await run('newuidmap 1 0 4294967295 2')).toBe('newuidmap: subuid overflow detected.');
    expect(await run("su zoe -c 'newgidmap 1 0 0 1'")).toMatch(/^newgidmap: Target 1 is owned by a different user: uid:(\d+) pw_uid:\1 st_uid:0, gid:(\d+) pw_gid:\2 st_gid:0$/);
    const own = (words: string): Promise<string> => run(`su zoe -c 'sleep 60 & ${words}'`);
    const [first, count] = (await run("grep '^zoe' /etc/subuid")).split(':').slice(1).map(Number);
    expect(await own(`newuidmap $! 0 ${first} ${count + 1}`)).toBe(`newuidmap: uid range [0-${count + 1}) -> [${first}-${first + count + 1}) not allowed`);
    expect(await own(`newuidmap $! 0 ${first} ${count}`)).toBe('newuidmap: write to uid_map failed: Operation not permitted');
    expect(await own('newgidmap $! 0 $(id -g) 1')).toBe('newgidmap: failed to setgroups deny\n policy: Operation not permitted');
  });

  it('/proc/PID belongs to the owner of the process and shows the map of the initial namespace', async () => {
    const { run } = await lab();
    expect(await run('cat /proc/1/uid_map /proc/1/setgroups')).toBe('         0          0 4294967295\nallow');
    expect(await run("su zoe -c 'sleep 60 & stat -c %U /proc/$! /proc/$!/gid_map'")).toBe('zoe\nzoe');
  });
});

describe('login', () => {
  it('is not setuid, checks its flags and needs a terminal', async () => {
    const { run } = await lab();
    expect(await run("su zoe -c 'login; echo $?'")).toBe('login: Cannot possibly work without effective root\n1');
    const usage = 'Usage: login [-p] [name]\n       login [-p] [-h host] [-f name]\n1';
    for (const words of ['-f', '-pf zoe', '-r host', '-z']) expect(await run(`login ${words}; echo $?`)).toContain(usage);
    expect(await run('echo zoe | login; echo $?')).toBe('1');
  });

  it('asks for the name and the password, and opens a login shell', async () => {
    const { server, run } = await lab();
    const tty = polkitTerminal(server as never);
    await tty.type('sudo login');
    expect(tty.session.currentInputMode).toMatchObject({ promptText: 'SRV login: ' });
    await tty.choose('zoe');
    expect(tty.session.currentInputMode.type).toBe('password');
    expect((await tty.password('Secret123')).join('\n')).toContain('Welcome to Ubuntu');
    expect((await tty.type('whoami; pwd; echo $HUSHLOGIN; id -u')).slice(0, 4)).toEqual(['zoe', '/home/zoe', 'FALSE', expect.stringMatching(/^\d+$/)]);
    await tty.type('exit');
    expect((await tty.type('whoami'))[0]).not.toBe('zoe');
    expect(await run('grep -c "login.*session opened for user zoe" /var/log/auth.log')).toBe('1');
  });

  it('counts the failures in auth.log and btmp, and gives up after LOGIN_RETRIES', async () => {
    const { server, run } = await lab();
    await run("sed -i 's/^LOGIN_RETRIES.*/LOGIN_RETRIES 2/' /etc/login.defs");
    const tty = polkitTerminal(server as never);
    await tty.type('sudo login zoe');
    expect((await tty.password('wrong')).join('\n')).toContain('\nLogin incorrect');
    await tty.choose('nobodyhere');
    expect((await tty.password('wrong')).join('\n')).toContain('Login incorrect\nMaximum number of tries exceeded (2)');
    const log = await run('grep "login\\[" /var/log/auth.log');
    expect(log).toContain("FAILED LOGIN (1) on '/dev/pts/0' FOR 'zoe', Authentication failure");
    expect(log).toContain("FAILED LOGIN (2) on '/dev/pts/0' FOR 'UNKNOWN', Authentication failure");
    expect(log).toContain("TOO MANY LOGIN TRIES (2) on '/dev/pts/0' FOR 'UNKNOWN'");
    expect(await run('lastb | grep -c -E "^(zoe|UNKNOWN) +pts/0"')).toBe('2');
  });

  it('-f trusts the caller, passes variables and refuses the ones that matter', async () => {
    const { run } = await lab();
    const out = await run('login -f zoe COULEUR=bleu PATH=/tmp sixieme');
    expect(out).toContain('You may not change $PATH');
    expect(await run('echo $COULEUR $L1; echo $PATH | grep -c "^/tmp\\|:/tmp"')).toBe('bleu sixieme\n0');
    await run('exit');
    expect(await run('usermod -s /usr/sbin/nologin zoe; login -f zoe | tail -1; whoami')).toContain('This account is currently not available.');
    expect(await run('login -f root >/dev/null; whoami; grep -c "ROOT LOGIN  on" /var/log/auth.log')).toBe('root\n1');
  });

  it('WITNESS: su opens the same shell', async () => {
    const { run } = await lab();
    await run('su - zoe');
    expect(await run('whoami; pwd')).toBe('zoe\n/home/zoe');
  });
});
