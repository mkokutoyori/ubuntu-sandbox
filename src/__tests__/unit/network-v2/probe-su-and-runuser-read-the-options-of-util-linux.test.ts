/**
 * su and runuser read their command line as su-common.c does (util-linux
 * v2.37.2): getopt_long, the first operand is the user, the others are
 * the arguments of the shell.
 *
 * Measured before: `su --command=id lea` tried root, everything after -c
 * was glued to the command, --help and unknown options asked for a
 * password, -g, -G, -m, -w and -P were ignored, runuser did not exist, `id` never
 * showed the group taken by newgrp or su -g, and USER became root in a plain `su root`.
 *
 * Texts measured with su and runuser of util-linux 2.39.3 on this machine, checked against
 * the v2.37.2 source.
 *
 * Discrimination (worktree of the parent commit): 12 of 15 fall. Pass either
 * way, as witnesses: `su lea -c`, `su -c … lea` and `su - lea -c`
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';

let server: LinuxServer;
const run = (command: string): Promise<string> => server.executeCommand(command);

beforeEach(async () => {
  server = new LinuxServer('linux-server', 'S', 0, 0);
  server.powerOn();
  await run('useradd -m -u 1500 -s /bin/bash lea; groupadd -g 1600 soins; usermod -aG soins lea; groupadd -g 1700 autre');
});

describe('the command line of su', () => {
  it.each([
    ['su lea -c "id -un"', 'lea'], ['su -c "id -un" lea', 'lea'], ['su --command="id -un" lea', 'lea'], ['su -lc "id -un; pwd" lea', 'lea\n/home/lea'],
    ['su - lea -c pwd', '/home/lea'], ["su -s /bin/sh -c 'echo $0 $1' lea un deux", 'un deux'], ["su lea -c 'echo $1' -- un deux", 'deux'],
  ])('%s', async (line, answer) => {
    expect(await run(line)).toBe(answer);
  });

  it('a script is an argument too', async () => {
    await run("printf 'echo $1 par $(id -un)\\n' > /tmp/s; chmod 644 /tmp/s");
    expect(await run('su lea /tmp/s bonjour')).toBe('bonjour par lea');
  });

  it('explains itself, and refuses what it does not know', async () => {
    expect(await run('su --help | sed -n 2,3p')).toBe('Usage:\n su [options] [-] [<user> [<argument>...]]');
    expect(await run('su -Z; echo $?')).toBe("su: invalid option -- 'Z'\nTry 'su --help' for more information.\n1");
    expect(await run('su -V')).toBe('su from util-linux 2.37.2');
    expect(await run('su absente')).toBe('su: user absente does not exist or the user entry does not contain all the required fields');
    expect(await run('su -g nulle lea -c id')).toBe('su: group nulle does not exist');
    expect(await run('su lea -c "su -g autre lea -c id"')).toBe('su: only root can specify alternative groups');
  });
});

describe('the identity and the environment', () => {
  it('-g and -G replace the groups', async () => {
    expect(await run('su lea -c id')).toBe('uid=1500(lea) gid=1500(lea) groups=1500(lea),1600(soins)');
    expect(await run('su -g autre lea -c id')).toBe('uid=1500(lea) gid=1700(autre) groups=1700(autre)');
    expect(await run('su -g autre -G lea lea -c "touch /tmp/f; id -Gn"; stat -c %G /tmp/f')).toBe('autre lea\nautre');
    expect(await run('id')).toBe('uid=0(root) gid=0(root) groups=0(root)');
  });

  it('newgrp shows in id', async () => {
    await run('newgrp soins');
    expect(await run('id')).toBe('uid=0(root) gid=1600(soins) groups=1600(soins),0(root)');
    expect(await run('id lea')).toBe('uid=1500(lea) gid=1500(lea) groups=1500(lea),1600(soins)');
  });

  it('a plain su to root leaves USER alone', async () => {
    expect(await run("USER=camille su root -c 'echo $USER $HOME'")).toBe('camille /root');
    expect(await run("su lea -c 'echo $USER $LOGNAME $HOME'")).toBe('lea lea /home/lea');
  });

  it('-m keeps everything, -w names what a login keeps', async () => {
    expect(await run("su -m lea -c 'echo $HOME'")).toBe('/root');
    expect(await run("A=1 B=2 su -w A - lea -c 'echo $A,$B,$HOME'")).toBe('1,,/home/lea');
    expect(await run("su -m - lea -c 'echo $HOME'")).toBe("su: ignoring --preserve-environment, it's mutually exclusive with --login\n/home/lea");
  });
});

describe('runuser', () => {
  it('runs a command as someone, for root, without a password and without a session line of su', async () => {
    expect(await run('runuser -u lea -- id -un')).toBe('lea');
    expect(await run("runuser -l lea -c 'pwd; tty'")).toBe('/home/lea\n/dev/pts/0');
    expect(await run('grep -c "runuser: pam_unix(runuser" /var/log/auth.log; grep -c "(to lea)" /var/log/auth.log')).toMatch(/^\d+\n0$/);
  });
  it('refuses the others, and an incomplete line', async () => {
    expect(await run('su lea -c "runuser -u root id"')).toBe('runuser: may not be used by non-root users');
    expect(await run('runuser -u lea')).toBe('runuser: no command was specified');
    expect(await run('runuser -u lea -c id')).toBe('runuser: options --{shell,fast,command,session-command,login} and --user are mutually exclusive');
    expect(await run('command -v runuser')).toBe('/usr/sbin/runuser');
  });
});
