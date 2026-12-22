/*
 * `sudo -l` announced env_reset and secure_path while every variable of the caller reached the command: `sudo printenv V` showed
 * V, SUDO_USER and SUDO_COMMAND did not exist, PATH was the caller's, `sudo V=7 script` ignored V.
 *
 * Port of rebuild_env, plugins/sudoers/env.c, SUDO_1_9_9; the lists below were printed by sudo 1.9.15p5 of the container
 * (`env -i PATH=… HOME=/home/zz USER=zz … sudo env`, with -E and with an assignment).
 *
 * Measured against the commit before (5886aaaf8, in a worktree): 8 of the 9 cases fall. Passes either way: the line keeps
 * its own environment and its directory (witness).
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';

let server: LinuxServer;
const run = (command: string): Promise<string> => server.executeCommand(command);
const CALLER = "env -i PATH=/bin:/usr/bin HOME=/home/zz USER=zz LOGNAME=zz SHELL=/bin/zsh TERM=xterm V=4 LANG=fr_FR.UTF-8 'LC_TIME=%n' TZ=UTC DISPLAY=:0 EDITOR=vi PS1=x MAIL=/m";
const SECURE_PATH = '/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin:/snap/bin';
const sorted = (text: string): string[] => text.split('\n').sort();

beforeEach(async () => {
  server = new LinuxServer('linux-server', 'S', 0, 0);
  server.powerOn();
  await run("useradd -m -s /bin/bash eve; echo 'eve ALL=(ALL) NOPASSWD: ALL' > /etc/sudoers.d/eve; chmod 440 /etc/sudoers.d/eve");
});

describe('what a command receives', () => {
  it('the kept variables, the ones of the target and SUDO_*', async () => {
    expect(sorted(await run(`${CALLER} sudo env`))).toEqual([
      'DISPLAY=:0', 'HOME=/root', 'LANG=fr_FR.UTF-8', 'LOGNAME=root', 'MAIL=/var/mail/root', `PATH=${SECURE_PATH}`, 'PS1=x', 'SHELL=/bin/bash',
      'SUDO_COMMAND=/usr/bin/env', 'SUDO_GID=0', 'SUDO_UID=0', 'SUDO_USER=root', 'TERM=xterm', 'TZ=UTC', 'USER=root',
    ]);
  });
  it('everything but the names with -E', async () => {
    expect(sorted(await run('env -i PATH=/bin:/usr/bin HOME=/home/zz USER=zz TERM=xterm V=4 LANG=C sudo -E env'))).toEqual([
      'HOME=/home/zz', 'LANG=C', 'LOGNAME=root', `PATH=${SECURE_PATH}`, 'SHELL=/bin/bash', 'SUDO_COMMAND=/usr/bin/env', 'SUDO_GID=0', 'SUDO_UID=0',
      'SUDO_USER=root', 'TERM=xterm', 'USER=root', 'V=4',
    ]);
  });
  it('who asked, for a person who is not root', async () => {
    expect(await run("su - eve --session-command 'export V=9; sudo printenv V SUDO_USER SUDO_UID HOME'")).toMatch(/^eve\n\d+\n\/root$/);
  });
  it('the assignments of the line, in a program and in a script', async () => {
    await run("printf '#!/bin/bash\\necho \"$V $SUDO_USER\"\\n' > /tmp/v.sh; chmod +x /tmp/v.sh; export V=4");
    expect(await run('sudo V=7 printenv V')).toBe('7');
    expect(await run('sudo V=7 /tmp/v.sh')).toBe('7 root');
    expect(await run('sudo /tmp/v.sh')).toBe(' root');
  });
});

describe('what the configuration changes', () => {
  const allow = (line: string): Promise<string> => run(`echo '${line}' > /etc/sudoers.d/env; chmod 440 /etc/sudoers.d/env; export V=4 EDITOR=vi`);
  it('env_keep adds a name', async () => {
    await allow('Defaults env_keep += "V"');
    expect(await run('sudo printenv V EDITOR')).toBe('4');
  });
  it('!env_reset keeps all but the dangerous ones', async () => {
    await allow('Defaults !env_reset');
    expect(await run('LD_PRELOAD=/tmp/x.so sudo printenv V LD_PRELOAD')).toBe('4');
  });
  it('--preserve-env names one', async () => {
    await run('export V=4 W=5');
    expect(await run('sudo --preserve-env=W printenv V W')).toBe('5');
  });
});

describe('around the command', () => {
  it('a root shell starts clean too, and the caller finds its variables back', async () => {
    await run('export V=4');
    await run('sudo -s');
    expect(await run('echo "=$V= $SUDO_USER"')).toBe('== root');
    await server.executeCommand('exit');
    expect(await run('echo $V')).toBe('4');
  });
  it('witness: the line keeps its own environment and its directory', async () => {
    await run('export V=4; cd /etc');
    expect(await run('sudo pwd; echo $V; pwd')).toBe('/etc\n4\n/etc');
  });
});
