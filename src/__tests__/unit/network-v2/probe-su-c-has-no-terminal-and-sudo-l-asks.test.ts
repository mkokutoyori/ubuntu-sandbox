/**
 * `su USER -c COMMAND` runs the command in a session of its own, without a
 * controlling terminal, and sudo proves who asks before it lists anything.
 *
 * Measured before: `su camille -c "sudo id"` answered uid=0 without a
 * password; `sudo -l` and `sudo -v` never asked one; -ll was refused;
 * an outsider of sudoers was told so before proving who they were; in a
 * terminal a NOPASSWD rule still asked for the password; the standard
 * error of the command of su came out on its standard output.
 *
 * Authorities: util-linux v2.37.2, login-utils/su-common.c (same_session is
 * set for --session-command, without a command and for root, otherwise
 * setsid()); sudo SUDO_1_9_9, plugins/sudoers/sudoers.c, check.c, parse.c
 * (sudoers_lookup_pseudo, listpw any, verifypw all). Texts measured with
 * the sudo of the jammy package in a mount namespace.
 *
 * Discrimination (worktree of the parent commit): 11 of 12 fall, the
 * WITNESS too, for --session-command was not known; `sudo -S` with a password passes
 * either way
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { LinuxTerminalSession } from '@/terminal/sessions/LinuxTerminalSession';

const NO_TERMINAL = 'sudo: a terminal is required to read the password; either use the -S option to read from standard input or configure an askpass helper\nsudo: a password is required';
const ENTER = { key: 'Enter', ctrlKey: false, altKey: false, metaKey: false, shiftKey: false };

let server: LinuxServer;
const run = (command: string): Promise<string> => server.executeCommand(command);
const as = (user: string, command: string): Promise<string> => run(`su ${user} -c '${command}'`);

beforeEach(async () => {
  server = new LinuxServer('linux-server', 'S', 0, 0);
  server.powerOn();
  await run('useradd -m -s /bin/bash -G sudo camille; useradd -m -s /bin/bash lea; echo camille:Moka-12 | chpasswd; echo lea:Moka-13 | chpasswd');
});

describe('su -c', () => {
  it('leaves the command without a controlling terminal, its input still is one', async () => {
    expect(await as('camille', 'sudo id')).toBe(NO_TERMINAL);
    expect(await as('camille', 'tty')).toBe('/dev/pts/0');
  });
  it('WITNESS: --session-command and root keep it', async () => {
    expect(await run('su camille --session-command "sudo id -un"')).toBe('root');
    expect(await run('su root -c "sudo id -un"')).toBe('root');
  });
  it('sudo -S reads the password where it is', async () => {
    expect(await as('camille', 'echo Moka-12 | sudo -S id -un')).toBe('[sudo] password for camille: root');
  });
  it('the errors of the command stay errors', async () => {
    expect(await run("su camille -c 'ls /absent; echo un' 2>/dev/null")).toBe('un');
    expect(await run("su camille -c 'echo Moka-12 | sudo -S id -un' 2>/dev/null")).toBe('root');
    expect(await run("bash -c 'ls /absent; echo un' 2>&1 >/dev/null")).toBe("ls: cannot access '/absent': No such file or directory");
  });
});

describe('sudo -l and sudo -v', () => {
  it('ask the password of the one who asks', async () => {
    expect(await as('camille', 'sudo -l')).toBe(NO_TERMINAL);
    expect(await as('camille', 'sudo -n -l')).toBe('sudo: a password is required');
    expect(await as('camille', 'sudo -v')).toBe(NO_TERMINAL);
    expect(await as('camille', 'echo Moka-12 | sudo -S -l')).toMatch(/^\[sudo\] password for camille: Matching Defaults entries for camille on S:$[\s\S]*^ {4}\(ALL : ALL\) ALL$/m);
  });
  it('an outsider proves who they are, then hears it', async () => {
    expect(await as('lea', 'sudo id')).toBe(NO_TERMINAL);
    expect(await as('lea', 'echo Moka-13 | sudo -S -l')).toBe('[sudo] password for lea: Sorry, user lea may not run sudo on S.');
    expect(await as('lea', 'sudo -v')).toBe('Sorry, user lea may not run sudo on S.');
    expect(await run('grep -c "lea : command not allowed ; .*COMMAND=list" /var/log/auth.log')).toBe('1');
  });
  it('the rights of someone else are for whoever may run everything', async () => {
    expect(await as('lea', 'echo Moka-13 | sudo -S -l -U camille')).toMatch(/^\[sudo\] password for lea: Sorry, user lea is not allowed to execute 'list' as camille on S\.$/);
    expect(await as('camille', 'echo Moka-12 | sudo -S -l -U lea')).toBe('[sudo] password for camille: User lea is not allowed to run sudo on S.');
  });
  it('one NOPASSWD rule opens the list, all of them the validation', async () => {
    await run("printf 'lea ALL=(root) NOPASSWD: /usr/bin/id\\n' > /etc/sudoers.d/lea; chmod 440 /etc/sudoers.d/lea");
    expect(await as('lea', 'sudo -n -l; sudo -n -v; echo $?')).toMatch(/NOPASSWD: \/usr\/bin\/id\n0$/);
    await run("printf 'lea ALL=(root) NOPASSWD: /usr/bin/id, PASSWD: /usr/bin/whoami\\n' > /etc/sudoers.d/lea");
    expect(await as('lea', 'sudo -n -l | tail -n 1; sudo -n -v')).toMatch(/PASSWD: \/usr\/bin\/whoami\nsudo: a password is required$/);
  });
  it('a command that does not exist is said missing', async () => {
    expect(await run('sudo -l absente; echo $?')).toBe('sudo: absente: command not found\n1');
  });
});

describe('at the keyboard', () => {
  it('behind su -c, the journal still names the owner of the terminal', async () => {
    const pc = new LinuxPC('linux-pc', 'P', 0, 0);
    pc.powerOn();
    await pc.executeCommand('sudo useradd -m -G sudo camille; echo camille:Moka-12 | sudo chpasswd');
    const terminal = new LinuxTerminalSession('t', pc);
    await type(terminal, "su camille -c 'sudo -S id -un'");
    await type(terminal, 'Moka-12');
    await type(terminal, 'Moka-12');
    expect(terminal.lines.map((line) => line.text)).toContain('root');
    expect(await pc.executeCommand('grep "session opened for user root" /var/log/auth.log | tail -n 1')).toMatch(/by user\(uid=1\d{3}\)$/);
  });
  const session = async (user: string): Promise<LinuxTerminalSession> => {
    const terminal = new LinuxTerminalSession('t', server);
    await type(terminal, `su - ${user}`);
    return terminal;
  };
  const type = async (terminal: LinuxTerminalSession, text: string): Promise<void> => {
    if (terminal.currentInputMode.type === 'password') terminal.setPasswordBuf(text); else terminal.setInput(text);
    terminal.handleKey(ENTER);
    for (let turn = 0; turn < 10; turn++) await new Promise((done) => setTimeout(done, 5));
  };
  it('NOPASSWD asks nothing', async () => {
    await run("printf 'camille ALL=(ALL) NOPASSWD: /usr/bin/id\\n' > /etc/sudoers.d/c; chmod 440 /etc/sudoers.d/c");
    const terminal = await session('camille');
    await type(terminal, 'sudo id -un');
    expect(terminal.currentInputMode.type).not.toBe('password');
    expect(terminal.lines.map((line) => line.text)).toContain('root');
  });
  it('sudo -l asks, and an outsider is asked too', async () => {
    const camille = await session('camille');
    await type(camille, 'sudo -l');
    expect(camille.currentInputMode.type).toBe('password');
    await type(camille, 'Moka-12');
    expect(camille.lines.map((line) => line.text).join('\n')).toContain('(ALL : ALL) ALL');
    const lea = await session('lea');
    await type(lea, 'sudo id');
    expect(lea.currentInputMode.type).toBe('password');
    await type(lea, 'Moka-13');
    expect(lea.lines.map((line) => line.text)).toContain('lea is not in the sudoers file.  This incident will be reported.');
  });
});
