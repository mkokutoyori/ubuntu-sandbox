/*
 * Probe - a PATH that does not hold the program, measured on bash 5.2.21 and dash 0.5.12 (Ubuntu 24.04).
 *
 * What bash does. `PATH=/nope ls` is `ls: command not found`, status 127, for every external program, sudo and which included; builtins, functions
 * and names holding a slash still run. An empty or unset PATH searches only the working directory and words the failure `No such file or directory`.
 * An empty or relative element of PATH is the working directory, and `type` and `command -v` then name `./s1`. `command -v` reads the same PATH as
 * the execution, knows the keywords everywhere and the aliases where they expand.
 *
 * Discriminated by restoring the parent's sources: 9 of the 10 cases fail (the program ran, or printed nothing with status 0; `command -v` answered
 * from a fixed list of directories; a relative element of PATH was looked up from the root). `builtins, functions and slashes` passes either way: it
 * is the witness that a lost PATH keeps what needs no search.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { resetCounters, MACAddress } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';

describe('a PATH that does not hold the program, as bash 5.2 answers it', () => {
  let server: LinuxServer;
  const sh = async (command: string): Promise<string[]> => (await server.executeCommand(command)).replace(/\n$/, '').split('\n');

  beforeEach(() => {
    resetCounters(); resetDeviceCounters(); MACAddress.resetCounter();
    server = new LinuxServer('linux-server', 'SRV', 0, 0);
  });

  it('refuses a program outside the PATH of the command', async () => {
    expect(await sh('PATH=/nope ls; echo rc=$?; PATH=/nope eval ls; echo rc=$?; PATH=/nope command ls; echo rc=$?; PATH=/nope sudo ls; echo rc=$?')).toEqual([
      '-bash: ls: command not found', 'rc=127', '-bash: ls: command not found', 'rc=127', '-bash: ls: command not found', 'rc=127', '-bash: sudo: command not found', 'rc=127',
    ]);
  });

  it('refuses it after the shell lost its PATH, a hashed command included', async () => {
    expect(await sh('ls /etc/hostname; PATH=/nope; ls; echo rc=$?; which ls')).toEqual([
      '/etc/hostname', '-bash: ls: command not found', 'rc=127', '-bash: which: command not found',
    ]);
  });

  it('words an empty or unset PATH as a missing file', async () => {
    expect(await sh('PATH= ls; echo rc=$?; PATH= nosuch; echo rc=$?; unset PATH; ls | cat; echo ${PIPESTATUS[@]}')).toEqual([
      '-bash: ls: No such file or directory', 'rc=127', '-bash: nosuch: No such file or directory', 'rc=127',
      '-bash: ls: No such file or directory', '-bash: cat: No such file or directory', '127 127',
    ]);
  });

  it('follows the redirections and the conditions', async () => {
    expect(await sh('PATH=/nope ls > /tmp/x 2>&1; echo rc=$?; cat /tmp/x; if PATH=/nope ls; then echo y; else echo n; fi')).toEqual([
      'rc=127', '-bash: ls: command not found', '-bash: ls: command not found', 'n',
    ]);
  });

  it('names the line of the script, as bash and as dash', async () => {
    await sh("printf 'PATH=/nope ls\\necho $?\\nPATH= ls\\n' > /tmp/p.sh");
    expect(await sh('bash /tmp/p.sh; sh /tmp/p.sh')).toEqual([
      '/tmp/p.sh: line 1: ls: command not found', '127', '/tmp/p.sh: line 3: ls: No such file or directory',
      '/tmp/p.sh: 1: ls: not found', '127', '/tmp/p.sh: 3: ls: not found',
    ]);
  });

  it('builtins, functions and slashes', async () => {
    expect(await sh('ls() { echo f; }; PATH=/nope ls; unset -f ls; PATH=/nope echo hi; PATH=/nope /bin/ls /etc/hostname; PATH=/nope command -p ls /etc/hostname')).toEqual([
      'f', 'hi', '/etc/hostname', '/etc/hostname',
    ]);
  });

  it('answers command -v from the same PATH', async () => {
    expect(await sh('PATH=/nope command -v ls; echo rc=$?; PATH=/nope type ls; echo rc=$?; command -v ls')).toEqual([
      'rc=1', '-bash: type: ls: not found', 'rc=1', '/usr/bin/ls',
    ]);
  });

  it('takes an empty or relative element of PATH for the working directory', async () => {
    await sh("cd /tmp; printf 'echo hello\\n' > s1; chmod +x s1");
    expect(await sh('cd /tmp; PATH=/nope: s1; PATH= s1; PATH=:$PATH type s1; PATH=.:$PATH command -v s1')).toEqual(['hello', 'hello', 's1 is ./s1', './s1']);
  });

  it('knows the keywords for command -v', async () => {
    expect(await sh('command -v if; command -V if; command -pv "[["')).toEqual(['if', 'if is a shell keyword', '[[']);
  });

  it('knows an alias for command -v only where aliases expand', async () => {
    await sh(`printf '%s\\n' 'alias ll="ls -l"' 'command -v ll; echo $?' 'shopt -s expand_aliases' 'command -v ll; command -V ll' > /tmp/a.sh`);
    expect(await sh('bash /tmp/a.sh')).toEqual(['1', "alias ll='ls -l'", "ll is aliased to \`ls -l'"]);
  });
});
