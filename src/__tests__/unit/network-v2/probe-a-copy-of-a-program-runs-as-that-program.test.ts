/**
 * A file that holds a shipped program runs as that program, whatever its name.
 *
 * Measured before: `cp /usr/bin/id /usr/local/bin/moi; moi -un` answered
 * "command not found", `cp /usr/bin/ping p; ./p` answered "ping6: command not
 * found", a copy of curl, sed or yes printed nothing, `find -exec /bin/ls` and
 * `xargs /bin/ls` ran nothing, xargs lost what its commands wrote on stderr,
 * and a script placed before /usr/bin in PATH under the name of a command was
 * never started.
 *
 * Authority for the name a program prints: glibc error() prints
 * program_invocation_name, the word typed; coreutils 8.32, sed 4.8, findutils
 * 4.8.0 and tar 1.34 set program_name to argv[0]; grep 3.7 takes the short name
 * in its usage (getprogname) and the word typed in its errors; util-linux
 * warnx and procps take the last component; curl and iproute2 write their own
 * name.
 *
 * Discrimination (worktree of the parent commit): 12 of the 14 cases fall.
 * The case of sshd was added after a regression of that change: its runner gave
 * the name of the program where it was typed by path.
 * Passing either way: "is what sudoers names" (sudo was already judging the
 * path) and "never replaces a builtin", the two non-regressions.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';

let server: LinuxServer;
const run = async (command: string): Promise<string> => (await server.executeCommand(command)).replace(/\n$/, '');

beforeEach(() => {
  server = new LinuxServer('linux-server', 'srv', 0, 0);
});

describe('a copy of a program', () => {
  it('is found through PATH under its new name', async () => {
    await run('cp /usr/bin/id /usr/local/bin/moi');
    expect(await run('moi -un')).toBe('root');
    expect(await run('A=$(moi -u); echo "[$A]"; moi -un | cat')).toBe('[0]\nroot');
  });

  it('runs a network program from the current directory', async () => {
    expect(await run('cp /usr/bin/ping p; ./p -c1 -q 127.0.0.1')).toContain('1 packets transmitted, 1 received, 0% packet loss');
    expect(await run('./p')).toBe('./p: usage error: Destination address required');
  });

  it('keeps the options and the output of curl', async () => {
    expect(await run('cp /usr/bin/curl /tmp/c; /tmp/c -V')).toMatch(/^curl \d/);
    expect(await run('/tmp/c')).toBe("curl: try 'curl --help' or 'curl --manual' for more information");
  });

  it('writes the word typed in the messages of coreutils and sed', async () => {
    await run('cp /bin/ls myls; cp /bin/sed s');
    expect(await run('./myls /nope')).toBe("./myls: cannot access '/nope': No such file or directory");
    expect(await run('./myls --foo')).toBe("./myls: unrecognized option '--foo'\nTry './myls --help' for more information.");
    expect(await run('echo aa | ./s s/a/b/')).toBe('ba');
  });

  it('writes the short name in the usage of grep and in procps', async () => {
    await run('cp /bin/grep g; cp /usr/bin/free fr');
    expect(await run('./g')).toBe("Usage: g [OPTION]... PATTERNS [FILE]...\nTry 'g --help' for more information.");
    expect(await run('./g a /nope')).toBe('./g: /nope: No such file or directory');
    expect(await run('./fr --foo')).toMatch(/^fr: unrecognized option/);
  });

  it('is judged by its content when it takes the place of another program', async () => {
    expect(await run('cp /bin/ls /bin/cat; cat -d /etc')).toBe('/etc');
    expect(await run('cp /bin/true t; ./t; echo $?; cp /bin/false t; ./t; echo $?')).toBe('0\n1');
  });

  it('survives the removal of the original', async () => {
    expect(await run('mv /usr/bin/id /usr/bin/id2; id2 -u')).toBe('0');
  });

  it('needs its execute bit', async () => {
    await run('cp /usr/bin/id /usr/local/bin/moi; chmod 644 /usr/local/bin/moi');
    expect(await run('moi')).toBe('-bash: /usr/local/bin/moi: Permission denied');
  });

  it('carries its own name in the process table', async () => {
    expect(await run('cp /bin/sleep nap; ./nap 100 & pgrep -a nap')).toMatch(/\d+ \.\/nap 100$/);
  });

  it('is what sudoers names', async () => {
    await run('cp /usr/bin/id /tmp/id; useradd -m eve; echo "eve ALL=(ALL) NOPASSWD: /tmp/id" > /etc/sudoers.d/eve');
    expect(await run("su eve -c 'sudo -n /tmp/id -u'")).toBe('0');
    expect(await run("su eve -c 'sudo -n /usr/bin/id -u'")).toBe('sudo: a password is required');
  });
});

describe('a program started by its path', () => {
  it('prints the path it was typed with', async () => {
    expect(await run('/bin/ls /nope')).toBe("/bin/ls: cannot access '/nope': No such file or directory");
    expect(await run('ls /nope')).toBe("ls: cannot access '/nope': No such file or directory");
  });

  it('signs a message that follows output without a newline, and leaves it on stderr', async () => {
    expect(await run("/usr/bin/printf 'abc%y' 1 2>/dev/null; echo; /usr/bin/printf 'abc%y' 1 2>&1 >/dev/null")).toBe('abc\n/usr/bin/printf: %y: invalid conversion specification');
  });

  it('reaches the program that wants an absolute path', async () => {
    expect(await run('/usr/sbin/sshd -p 2200; echo -p 2201 | xargs /usr/sbin/sshd; ss -Hltn4 | grep -c :220[01]')).toBe('2');
    expect(await run('sshd -p 2202')).toBe('sshd re-exec requires execution with an absolute path');
  });

  it('is run by find and xargs, and xargs lets its errors through', async () => {
    await run('cp /bin/ls myls');
    expect(await run('find /etc/hostname -exec ./myls {} \\;')).toBe('/etc/hostname');
    expect(await run('echo /etc/hostname | xargs /bin/ls')).toBe('/etc/hostname');
    expect(await run('echo /nope | xargs /bin/ls')).toBe("/bin/ls: cannot access '/nope': No such file or directory");
  });
});

describe('a script under the name of a command', () => {
  it('runs when its directory comes first in PATH', async () => {
    await run("printf '#!/bin/sh\\necho mine $1\\n' > /usr/local/bin/who; chmod +x /usr/local/bin/who; cp /usr/local/bin/who /usr/local/bin/ping");
    expect(await run('who a; ping 192.0.2.1')).toBe('mine a\nmine 192.0.2.1');
    expect(await run('/usr/bin/ping -c1 -q 127.0.0.1')).toContain('1 received');
  });

  it('never replaces a builtin', async () => {
    expect(await run("printf '#!/bin/sh\\n' > /usr/local/bin/echo; chmod +x /usr/local/bin/echo; echo still")).toBe('still');
  });
});
