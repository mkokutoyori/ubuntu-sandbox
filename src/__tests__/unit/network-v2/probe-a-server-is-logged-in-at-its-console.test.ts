/*
 * Probe: the terminal of a server is its console, tty1, held by login(1): systemd -> login -> -bash. A workstation keeps a window of its desktop, on a pseudo-terminal.
 *
 * Measured first: who and last showed the console login on tty1, but `tty` answered /dev/pts/0 and -bash was a child of systemd. A window of the interface added a second -bash to the first.
 *
 * Authority: shadow 4.8.1 src/login.c (the name is wiped from the arguments, login forks and waits for the shell, chown_tty gives the terminal to the account), login.defs of jammy (TTYGROUP tty,
 * TTYPERM 0600), pts(4) for the lowest free number.
 *
 * Discrimination (the probe run on the parent commit): 9 of the 10 cases fall, all but the WITNESS (the workstation, which does not change).
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { LinuxPC } from '@/network/devices/LinuxPC';
import type { LinuxShellSession } from '@/network/devices/linux/shell/LinuxShellSession';

let server: LinuxServer;
const run = (line: string): Promise<string> => server.executeCommand(line);
const typed = (session: LinuxShellSession, line: string): Promise<string> => server.executeCommandInSession(line, session);
const words = (row: string): string => row.trim().replace(/ +/g, ' ');

beforeEach(() => {
  server = new LinuxServer('linux-server', 'SRV', 0, 0);
  server.powerOn();
});

describe('a server is logged in at its console', () => {
  it('tty and who name the same terminal', async () => {
    expect(await run('tty')).toBe('/dev/tty1');
    expect((await run('who')).split(/ +/)[1]).toBe('tty1');
    expect((await run('who am i')).split(/ +/)[1]).toBe('tty1');
  });

  it('systemd -> login -> -bash', async () => {
    const shell = words(await run('ps -o pid=,ppid=,sess=,tty=,args= -p $$')).split(' ');
    const login = words(await run('ps -C login -o pid=,ppid=,sess=,tty=,user=,args=')).split(' ');
    expect(login.slice(1)).toEqual(['1', login[0], 'tty1', 'root', '/bin/login', '-p', '--']);
    expect(shell.slice(1)).toEqual([login[0], login[0], 'tty1', '-bash']);
  });

  it('the terminal belongs to the account that logged in', async () => {
    expect(await run('stat -c "%U %G %a" /dev/tty1')).toBe('root tty 600');
  });

  it('stty reads the terminal by its path', async () => {
    expect(await run('stty -F /dev/tty1 -g')).toBe(await run('stty -g'));
  });

  it('sudo and the audit trail say tty1', async () => {
    await run('sudo -u alice id; useradd carol');
    expect(await run('grep "sudo:.*COMMAND" /var/log/auth.log')).toContain('TTY=tty1');
    expect(await run('ausearch -m ADD_USER --raw')).toContain('terminal=tty1');
  });

  it('the first window is the console, the next one a pseudo-terminal', async () => {
    const first = server.openShellSession();
    const second = server.openShellSession();
    expect([await typed(first, 'tty'), await typed(second, 'tty')]).toEqual(['/dev/tty1', '/dev/pts/0']);
    expect((await typed(first, 'ps -t tty1 -o comm=')).split('\n')).toEqual(['login', 'bash', 'ps']);
  });

  it('closing the console window logs in again, on the same terminal', async () => {
    const before = await run('echo $$');
    server.closeShellSession(server.openShellSession());
    expect(await run('echo $$')).not.toBe(before);
    expect((await run('ps -t tty1 -o comm=')).split('\n')).toEqual(['login', 'bash', 'ps']);
    expect(await typed(server.openShellSession(), 'tty')).toBe('/dev/tty1');
  });

  it('a reboot gives the console back', async () => {
    const window = server.openShellSession();
    server.powerOff();
    server.powerOn();
    expect(await typed(window, 'tty')).toBe('/dev/tty1');
    expect((await typed(window, 'ps -t tty1 -o comm=')).split('\n')).toEqual(['login', 'bash', 'ps']);
  });

  it('an ssh login and its shell are on one terminal, whatever windows are open', async () => {
    server.openShellSession();
    const second = server.openShellSession();
    server.recordSshLogin('alice', '10.0.0.9', '10.0.0.9', true);
    expect((await typed(second, 'who')).split('\n').map((row) => row.split(/ +/)[1])).toEqual(['tty1', 'pts/1']);
  });

  it('WITNESS: a workstation keeps the pseudo-terminal of its desktop', async () => {
    const pc = new LinuxPC('linux-pc', 'PC', 0, 0);
    pc.powerOn();
    expect(await pc.executeCommand('tty')).toBe('/dev/pts/0');
    expect(await pc.executeCommand('ps -C login -o pid=')).toBe('');
    expect(await pc.executeCommandInSession('tty', pc.openShellSession())).toBe('/dev/pts/0');
  });
});
