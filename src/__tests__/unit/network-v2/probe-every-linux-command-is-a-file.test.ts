/**
 * A command that `type` or `which` names is a file of the disk, where the Ubuntu 22.04 package puts it.
 *
 * Authority: Contents-amd64 of jammy (archive.ubuntu.com, main and universe) for the paths; execute_cmd.c and findcmd.c of
 * bash 5.2.15 for the search along PATH.
 *
 * Measured before: 211 commands (`which apt`, `type -P less`, `whereis tcpdump`) were answered `/usr/bin/NAME` although the disk had
 * no such file, `ls` contradicted it, `/usr/bin/less` was "No such file or directory", administration tools were named in the
 * wrong directory, builtins without a program (`cd`) were found by `exec`, and commands nobody wrote (`more`, `xz`,
 * `emacs`) were announced by `which`. `man` worked alone on its line and nowhere else, with another text than man-db 2.11.2.
 *
 * Discriminated against the parent commit: 21 of the 22 cases fall. `ls is /usr/bin/ls` passes either way: it is the witness, that file was
 * already on the disk.
 */
import { describe, it, expect } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';

const server = () => new LinuxServer('linux-server', 'S1', 0, 0);

describe('the file of a command', () => {
  it.each([
    ['apt', '/usr/bin/apt'], ['less', '/usr/bin/less'], ['tcpdump', '/usr/bin/tcpdump'], ['df', '/usr/bin/df'],
    ['ss', '/usr/bin/ss'], ['sysctl', '/usr/sbin/sysctl'], ['route', '/usr/sbin/route'], ['arp', '/usr/sbin/arp'],
    ['adduser', '/usr/sbin/adduser'], ['fdisk', '/usr/sbin/fdisk'], ['visudo', '/usr/sbin/visudo'], ['tc', '/usr/sbin/tc'],
    ['ls', '/usr/bin/ls'],
  ])('%s is %s', async (name, path) => {
    const machine = server();
    expect(await machine.executeCommand(`which ${name}`)).toBe(path);
    expect(await machine.executeCommand(`stat -c '%F %a' ${path}`)).toMatch(/^regular file (4?755)$/);
  });

  it('runs by its path, and stops running when the file is removed', async () => {
    const machine = server();
    expect(await machine.executeCommand('/usr/bin/seq 2')).toBe('1\n2');
    await machine.executeCommand('sudo rm /usr/bin/seq');
    expect(await machine.executeCommand('which seq; echo $?')).toBe('1');
    expect(await machine.executeCommand('seq 2')).toMatch(/seq: (command not found|No such file or directory)$/);
  });

  it('is listed by ls and found by whereis', async () => {
    const machine = server();
    expect(await machine.executeCommand('ls /usr/sbin/sysctl')).toBe('/usr/sbin/sysctl');
    expect(await machine.executeCommand('whereis -b sysctl')).toBe('sysctl: /usr/sbin/sysctl');
  });

  it('does not exist for a builtin that has no program', async () => {
    const machine = server();
    expect(await machine.executeCommand('type -P read; which export; echo $?')).toBe('1');
    expect(await machine.executeCommand("bash -c 'exec cd /'; echo $?")).toBe('bash: line 1: exec: cd: not found\n127');
  });

  it.each(['more', 'xz', 'emacs', 'pgid', 'snap'])('does not exist for %s, which this machine cannot run', async (name) => {
    const machine = server();
    expect(await machine.executeCommand(`which ${name}; echo $?`)).toBe('1');
    expect(await machine.executeCommand(name)).toContain('command not found');
  });

  it('is man, on a pipeline as alone on its line', async () => {
    const machine = server();
    expect(await machine.executeCommand('man dnsmasq | grep -c SYNOPSIS')).toBe('1');
    expect(await machine.executeCommand('man; echo $?')).toBe("What manual page do you want?\nFor example, try 'man man'.\n1");
    expect(await machine.executeCommand('man 5 nonesuch; echo $?')).toBe('No manual entry for nonesuch in section 5\n16');
  });
});
