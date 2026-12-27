/**
 * A terminal starts the login shell of its account, and that shell reads its startup files.
 *
 * Authority: bash 5.2.15 shell.c run_startup_files (login: /etc/profile then ~/.profile; a command run by sshd: /etc/bash.bashrc
 * and ~/.bashrc, non-interactive) and variables.c get_bash_name; the files of Ubuntu itself, /usr/share/base-files/dot.bashrc and
 * dot.profile (base-files) and /etc/bash.bashrc (bash 5.2.21-2ubuntu4), read on an Ubuntu 24.04 machine; coreutils ls.c and
 * grep.c: no colour without --color, and `auto` asks isatty(1).
 *
 * Measured before: a terminal read none of these files (`ll: command not found`, empty PS1 and HISTCONTROL), root had no dotfile,
 * and `ls` painted its output in a pipe without any --color, while `grep --color=auto` painted into a pipe.
 *
 * An alias was a list of words put in front of the command after expansion: no list, no loop, no expansion in its text, and a quoted
 * name was replaced too (parse.y reads the text of an alias in place of an unquoted first word).
 *
 * Discriminated with git stash: 25 of 35 cases fall; the last two, added after, fall on the parent commit of their fix. The 10 others pass either way: the cases named "witness", the prompt that is
 * not exported and does not reach bash -c (it was empty everywhere), `ls` through its alias (every `ls` was painted), `grep` in a
 * pipe (it had no alias) and the alias with an empty value.
 */
import { describe, it, expect } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { LinuxMachine } from '@/network/devices/LinuxMachine';

const ESC = String.fromCharCode(27);
const BLUE_HOME = `${ESC}[0m${ESC}[01;34m/home${ESC}[0m`;

async function inTerminal(machine: LinuxMachine, user: string, ...lines: string[]): Promise<string> {
  const session = machine.openShellSession({ user, readsTerminal: true });
  let last = '';
  for (const line of lines) last = await machine.executeCommandInSession(line, session);
  return last.replace(/\n$/, '');
}

const server = (): LinuxServer => new LinuxServer('linux-server', 'S1', 0, 0);

describe('the terminal of an account', () => {
  it.each([
    ['has the ll alias', "alias ll", "alias ll='ls -alF'"],
    ['aliases ls to --color=auto', 'type ls', "ls is aliased to `ls --color=auto'"],
    ['knows its own path', 'echo $BASH', '/bin/bash'],
    ['ignores duplicates in the history', 'echo $HISTCONTROL $HISTSIZE $HISTFILESIZE', 'ignoredups:ignorespace 1000 2000'],
    ['appends to the history file', 'shopt histappend', 'histappend     \ton'],
    ['has the prompt of ~/.bashrc', 'echo "$PS1"', '\\[\\e]0;\\u@\\h: \\w\\a\\]${debian_chroot:+($debian_chroot)}\\u@\\h:\\w\\$ '],
    ['does not export the prompt', 'printenv PS1; echo $?', '1'],
    ['exports LS_COLORS', 'printenv LS_COLORS | cut -c1-15', 'rs=0:di=01;34:l'],
    ['witness: is a login shell', 'shopt login_shell', 'login_shell    \ton'],
  ])('root %s', async (_what, line, expected) => {
    expect(await inTerminal(server(), 'root', line)).toBe(expected);
  });

  it('gives root the dotfiles of base-files', async () => {
    expect(await inTerminal(server(), 'root', "stat -c '%s %a %U' /root/.bashrc /root/.profile")).toBe('3106 644 root\n161 644 root');
  });

  it('reads /etc/profile.d and ~/.bash_aliases', async () => {
    const machine = server();
    await machine.executeCommand("echo 'export FROM_PROFILE_D=yes' > /etc/profile.d/site.sh");
    await machine.executeCommand(`echo "alias hi='echo hello'" > /root/.bash_aliases`);
    expect(await inTerminal(machine, 'root', 'hi $FROM_PROFILE_D')).toBe('hello yes');
  });

  it('prefers ~/.bash_profile to ~/.profile', async () => {
    const machine = server();
    await machine.executeCommand("echo 'only=bash_profile' > /root/.bash_profile");
    expect(await inTerminal(machine, 'root', 'echo $only; alias ll')).toBe('bash_profile\n-bash: alias: ll: not found');
  });

  it('greets a member of sudo with the hint of /etc/bash.bashrc', () => {
    const machine = new LinuxPC('linux-pc', 'PC1', 0, 0);
    expect(machine.openShellSession({ user: 'user', readsTerminal: true }).greeting)
      .toBe('To run a command as administrator (user "root"), use "sudo <command>".\nSee "man sudo_root" for details.\n\n');
    expect(machine.openShellSession({ user: 'root', readsTerminal: true }).greeting).toBe('');
  });

  it('keeps the interactive part of ~/.bashrc out of bash -c', async () => {
    expect(await inTerminal(server(), 'root', 'bash -c "alias"; bash -c \'echo [$PS1]\'')).toBe('[]');
  });
});

describe('colour belongs to --color and to the terminal', () => {
  it.each([
    ['ls through the alias', 'ls -d /home', BLUE_HOME],
    ['ls in a pipe', 'ls -d /home | cat', '/home'],
    ['ls without its alias', '\\ls -d /home', '/home'],
    ['ls into a file', 'ls -d /home > /tmp/f; cat /tmp/f', '/home'],
    ['sudo ls has no alias', 'sudo ls -d /home', '/home'],
    ['grep on the terminal', 'echo abc | grep b', `a${ESC}[01;31m${ESC}[Kb${ESC}[m${ESC}[Kc`],
    ['grep in a pipe', 'echo abc | grep b | cat', 'abc'],
    ['witness: --color=never', 'ls --color=never -d /home', '/home'],
    ['witness: --color=always in a pipe', 'ls --color=always -d /home | cat', BLUE_HOME],
  ])('%s', async (_what, line, expected) => {
    expect(await inTerminal(server(), 'root', line)).toBe(expected);
  });
});

describe('an alias is replaced by its text before the line is read', () => {
  it.each([
    ['a list', ["alias two='echo a; echo b'", 'two c'], 'a\nb c'],
    ['an expansion with quotes', ['alias n=\'echo $((1+2)) "x  y"\'', 'n'], '3 x  y'],
    ['a loop', ["alias f='for i in 1 2; do echo $i; done'", 'f'], '1\n2'],
    ['a value ending in a blank reads the next word', ["alias p='echo ' q='quoted'", 'p q'], 'quoted'],
    ['an empty value', ['alias e=', 'e echo hi'], 'hi'],
    ['a quoted name is no alias', ["alias pwd='echo ALIASED'", "'pwd'"], '/root'],
    ['an escaped name is no alias', ["alias pwd='echo ALIASED'", '\\pwd'], '/root'],
    ['a name coming from a variable is no alias', ["alias pwd='echo ALIASED'; x=pwd", '$x'], '/root'],
    ['in the background', ["alias sl='sleep 100'", 'sl &', 'jobs'], '[1]+  Running                 sleep 100 &'],
    ['an unfinished text', ["alias bad='echo ('", 'bad', 'echo $?'], '2'],
    ['witness: itself, once', ["alias echo='echo again'", 'echo x'], 'again x'],
    ['witness: two that name each other', ['alias a=b b=a', 'a'], '-bash: a: command not found'],
  ])('%s', async (_what, lines, expected) => {
    expect(await inTerminal(server(), 'root', ...lines)).toBe(expected);
  });
});

describe('the startup files leave the shell as the typed lines build it', () => {
  it('ssh-add sees the agent that this terminal started', async () => {
    expect(await inTerminal(server(), 'root', 'eval $(ssh-agent)', 'ssh-add -l')).toBe('The agent has no identities.');
  });

  it('a line of a script host says nothing when it exits', async () => {
    const machine = server();
    expect(await machine.executeCommand('exit 300')).toBe('');
    expect(await machine.executeCommand('echo $?')).toBe('44');
  });
});
