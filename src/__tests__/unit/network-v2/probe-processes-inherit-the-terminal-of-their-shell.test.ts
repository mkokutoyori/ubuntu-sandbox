/*
 * Probe: a process has the controlling terminal of the shell that forked it (tty_ioctl(4), credentials(7)), so ps, /proc, the job table and the audit records of a second window name its pseudo-terminal.
 *
 * Measured first: `tty` answered /dev/pts/1 in the second window while every process typed there was on pts/0, and `ssh host ps` (no terminal requested) showed pts/0 where a real sshd gives `?`.
 *
 * Discrimination (the probe run on the parent commit): 5 of the 8 cases fall. The 3 that pass either way are the two WITNESSES and the device number of /proc/self/stat, already read from
 * the shell itself.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { buildLan, assignIps, PC2_IP } from './ssh-lan-fixtures';
import type { LinuxShellSession } from '@/network/devices/linux/shell/LinuxShellSession';

let server: LinuxServer;
let first: LinuxShellSession;
let second: LinuxShellSession;
const typed = (session: LinuxShellSession, line: string): Promise<string> => server.executeCommandInSession(line, session);

beforeEach(() => {
  server = new LinuxServer('linux-server', 'SRV', 0, 0);
  server.powerOn();
  first = server.openShellSession({ user: 'root' });
  second = server.openShellSession({ user: 'root' });
});

describe('the terminal of a process is the one of its shell', () => {
  it('WITNESS: tty names one pseudo-terminal per window', async () => {
    expect([await typed(first, 'tty'), await typed(second, 'tty')]).toEqual(['/dev/pts/0', '/dev/pts/1']);
  });

  it('WITNESS: the first window is on pts/0', async () => {
    await typed(first, 'sleep 100 &');
    expect((await typed(first, 'ps -C sleep -o tty=')).trim()).toBe('pts/0');
  });

  it('a background job of the second window is on pts/1', async () => {
    await typed(second, 'sleep 100 &');
    expect((await typed(first, 'ps -C sleep -o tty=')).trim()).toBe('pts/1');
  });

  it('ps in the second window lists its own processes', async () => {
    const rows = (await typed(second, 'ps')).split('\n').slice(1).map((line) => line.trim().split(/ +/));
    expect(rows.map((row) => row[1])).toEqual(['pts/1', 'pts/1']);
    expect(rows.map((row) => row[3])).toEqual(['bash', 'ps']);
  });

  it('/proc/self/stat carries the device number of pts/1', async () => {
    expect((await typed(second, 'cat /proc/self/stat')).split(' ')[6]).toBe(String((136 << 8) | 1));
  });

  it('useradd is audited on the terminal it was typed at', async () => {
    await typed(second, 'useradd carol');
    const records = await typed(second, 'ausearch -m ADD_USER --raw');
    expect(records).toContain('terminal=pts/1');
    expect(records).not.toContain('terminal=pts/0');
  });

  it('sudo names the terminal of its window', async () => {
    await typed(second, 'useradd -m -s /bin/bash -G sudo dave; echo dave:pw | chpasswd');
    const dave = server.openShellSession({ user: 'dave' });
    await server.executeCommandInSession('echo pw | sudo -S id', dave);
    expect(await typed(first, 'grep "sudo:.*dave.*COMMAND" /var/log/auth.log')).toContain('TTY=pts/2');
  });

  it('a command run by ssh has no terminal unless -t asks for one', async () => {
    const lan = buildLan();
    await assignIps(lan);
    const seen = async (option: string): Promise<string> => (await lan.pc1.executeCommand(`ssh ${option} user@${PC2_IP} 'ps -o tty= -p $$'`, 'admin\n')).match(/^\s*(\?|pts\/\d+)\s*$/m)?.[1] ?? 'none';
    expect(await seen('')).toBe('?');
    expect(await seen('-tt')).toMatch(/^pts\/\d$/);
  });
});
