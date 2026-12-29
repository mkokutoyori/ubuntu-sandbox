/*
 * A terminal window opened on a Linux machine is a console login: its `-bash` is a child of `/bin/login`, itself a child of init. `openShellSession`
 * parented EVERY window's shell to the sshd master, whatever opened it, so a second window on a server looked like an
 * ssh login: ufw 0.36.1 (`ufw.util.under_ssh`, which walks the parent chain looking for sshd) asked "Command may disrupt
 * existing ssh connections" on a plain console and, with nobody to answer, said "Aborted". A shell opened by the ssh
 * server, for its part, belongs to the connection's own sshd process, not to the master daemon that only listens.
 *
 * Measured with `git stash push -u -- src/network`: 3 of 4 cases fall before the fix. Passing either way: "over ssh,
 * ufw enable still asks its question" is a WITNESS (the ssh path must keep asking; it proves the lab reaches sshd).
 */
import { describe, it, expect } from 'vitest';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { Cable } from '@/network/hardware/Cable';
import { IPAddress, SubnetMask } from '@/network/core/types';
import { LinuxTerminalSession } from '@/terminal/sessions/LinuxTerminalSession';
import type { KeyEvent, TerminalSession } from '@/terminal/sessions/TerminalSession';
import { reinstallDefaultShells } from '@/shell/registerDefaults';

const MASK = new SubnetMask('255.255.255.0');

function key(k: string): KeyEvent {
  return { key: k, ctrlKey: false, altKey: false, metaKey: false, shiftKey: false };
}

async function flush(times = 12): Promise<void> {
  for (let i = 0; i < times; i++) {
    await Promise.resolve();
    await new Promise<void>((r) => setTimeout(r, 0));
  }
}

async function lab(): Promise<{ client: LinuxPC; server: LinuxServer }> {
  reinstallDefaultShells();
  const client = new LinuxPC('linux-pc', 'CLIENT');
  const server = new LinuxServer('linux-server', 'SERVER');
  client.getPort('eth0')!.configureIP(new IPAddress('10.0.0.10'), MASK);
  server.getPort('eth0')!.configureIP(new IPAddress('10.0.0.20'), MASK);
  new Cable('cab').connect(client.getPort('eth0')!, server.getPort('eth0')!);
  await server.executeCommand('useradd -m -s /bin/bash -G sudo alice');
  await server.executeCommand('echo "alice:alicepw" | chpasswd');
  return { client, server };
}

async function type(t: TerminalSession, line: string): Promise<void> {
  t.setInput(line); t.setInputBuf(line); t.handleKey(key('Enter')); await flush();
}

async function secret(t: TerminalSession, value: string): Promise<void> {
  t.setPasswordBuf(value); t.handleKey(key('Enter')); await flush();
}

const screen = (t: TerminalSession): string => t.lines.map((line) => line.text).join('\n');

describe('a terminal window is a console, not an ssh session', () => {
  it('a window opened on the server runs ufw enable without the ssh question', async () => {
    const { server } = await lab();
    const t = new LinuxTerminalSession('console', server);
    await type(t, 'ufw enable');
    expect(screen(t)).toContain('Firewall is active and enabled on system startup');
    expect(screen(t)).not.toContain('Command may disrupt existing ssh connections');
  });

  it('the shell of a window is a child of login, itself a child of init', async () => {
    const { server } = await lab();
    const t = new LinuxTerminalSession('console', server);
    await type(t, 'ps -o ppid=,args= -p $(ps -o ppid= -p $$)');
    expect(screen(t)).toMatch(/^ +1 \/bin\/login -p --$/m);
  });

  it('the shell of an ssh login is a child of its connection, not of the listening daemon', async () => {
    const { client } = await lab();
    const t = new LinuxTerminalSession('t', client);
    await type(t, 'ssh -o StrictHostKeyChecking=no alice@10.0.0.20');
    await secret(t, 'alicepw');
    await type(t, 'ps -o args= -p $(ps -o ppid= -p $$)');
    expect(screen(t)).toMatch(/^sshd: alice/m);
    expect(screen(t)).not.toMatch(/^\/usr\/sbin\/sshd -D$/m);
  });

  it('over ssh, ufw enable still asks its question', async () => {
    const { client } = await lab();
    const t = new LinuxTerminalSession('t', client);
    await type(t, 'ssh -o StrictHostKeyChecking=no alice@10.0.0.20');
    await secret(t, 'alicepw');
    await type(t, 'sudo ufw enable');
    await secret(t, 'alicepw');
    expect((t.currentInputMode as { promptText?: string }).promptText).toBe('Command may disrupt existing ssh connections. Proceed with operation (y|n)? ');
  });
});
