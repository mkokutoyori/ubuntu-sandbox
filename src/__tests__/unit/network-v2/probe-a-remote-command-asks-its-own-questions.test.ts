/*
 * A command typed in a remote session asks its own questions on the far side, through the plan the machine itself declares
 * (`interactionPlanFor`), the way routers and switches already do over a vty (`VtyInteraction`). Before, the ssh client
 * faked `sudo` and `su` locally: it asked the password, then sent `sudo -S <command>` with the password as standard
 * input, so a command that asked a second question (ufw 0.36.1 `enable` under ssh, `delete NUM`, `reset`: frontend.py
 * continue_under_ssh, delete_rule, reset) read an empty line and answered "Aborted" with no chance to type `y`. The
 * Linux telnetd ran every line flat, so `sudo` never asked anything there. Now the Linux ssh server and the Linux
 * telnetd both run the machine's plan in the session and send each question across as `pendingInput`.
 *
 * Measured with `git stash push -u -- src/network src/terminal src/shell src/labs`: 5 of 7 cases fall before the fix.
 * Passing either way: "su asks the password on the server" is a NON-REGRESSION (the old client-side broker reached a
 * root shell too; the case proves moving su to the server kept it working) and "a command with no question runs at
 * once over ssh" is a WITNESS (no plan, nothing changes).
 */
import { describe, it, expect } from 'vitest';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { Cable } from '@/network/hardware/Cable';
import { IPAddress, SubnetMask } from '@/network/core/types';
import { LinuxTerminalSession } from '@/terminal/sessions/LinuxTerminalSession';
import type { KeyEvent, TerminalSession } from '@/terminal/sessions/TerminalSession';
import { reinstallDefaultShells } from '@/shell/registerDefaults';
import { TelnetClientSession, type TelnetClientTransport } from '@/network/protocols/telnet/TelnetClientSession';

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

async function sshAsAlice(client: LinuxPC): Promise<LinuxTerminalSession> {
  const t = new LinuxTerminalSession('t', client);
  await type(t, 'ssh -o StrictHostKeyChecking=no alice@10.0.0.20');
  await secret(t, 'alicepw');
  return t;
}

const screen = (t: TerminalSession): string => t.lines.map((line) => line.text).join('\n');

describe('a remote command asks its own questions', () => {
  it('over ssh, sudo asks the password on the server, then ufw asks its ssh question, and y enables it', async () => {
    const { client, server } = await lab();
    const t = await sshAsAlice(client);
    await type(t, 'sudo ufw enable');
    expect(t.currentInputMode.type).toBe('password');
    await secret(t, 'alicepw');
    expect(t.currentInputMode.type).toBe('interactive-text');
    expect((t.currentInputMode as { promptText?: string }).promptText).toBe('Command may disrupt existing ssh connections. Proceed with operation (y|n)? ');
    await type(t, 'y');
    expect(screen(t)).toContain('Firewall is active and enabled on system startup');
    expect(await server.executeCommand('ufw status')).toMatch(/^Status: active/);
  });

  it('answered n, enable is aborted and the firewall stays inactive', async () => {
    const { client, server } = await lab();
    const t = await sshAsAlice(client);
    await type(t, 'sudo ufw enable');
    if (t.currentInputMode.type === 'password') await secret(t, 'alicepw');
    if (t.currentInputMode.type === 'interactive-text' && /Proceed/.test((t.currentInputMode as { promptText?: string }).promptText ?? '')) await type(t, 'n');
    expect(screen(t)).toMatch(/Aborted/);
    expect(await server.executeCommand('ufw status')).toBe('Status: inactive');
  });

  it('over ssh, a wrong sudo password is refused by the server in sudo words', async () => {
    const { client } = await lab();
    const t = await sshAsAlice(client);
    await type(t, 'sudo whoami');
    await secret(t, 'wrong');
    expect(screen(t)).toContain('Sorry, try again.');
    expect(t.currentInputMode.type).toBe('password');
  });

  it('over ssh, su asks the password on the server and opens a root shell there', async () => {
    const { client, server } = await lab();
    await server.executeCommand('echo "root:rootpw" | chpasswd');
    const t = await sshAsAlice(client);
    await type(t, 'su -');
    expect(t.currentInputMode.type).toBe('password');
    await secret(t, 'rootpw');
    await type(t, 'whoami');
    expect(screen(t)).toMatch(/\nroot$/m);
  });

  it('over ssh, sudo passwd asks the new password, then its confirmation, each in its own words', async () => {
    const { client, server } = await lab();
    await server.executeCommand('useradd -m zoe');
    const t = await sshAsAlice(client);
    await type(t, 'sudo passwd zoe');
    await secret(t, 'alicepw');
    const prompts: string[] = [];
    for (let round = 0; round < 2; round++) {
      prompts.push((t.currentInputMode as { promptText?: string }).promptText ?? '');
      await secret(t, 'Zo3-pass-word');
    }
    expect(prompts).toEqual(['New password: ', 'Retype new password: ']);
    expect(screen(t)).toContain('passwd: password updated successfully');
  });

  it('a command with no question runs at once over ssh', async () => {
    const { client } = await lab();
    const t = await sshAsAlice(client);
    await type(t, 'hostname');
    expect(screen(t)).toMatch(/\nSERVER$/im);
  });

  it('over telnet, sudo asks the password through the line and runs as root', async () => {
    const { client, server } = await lab();
    await server.executeCommand('systemctl start telnet');
    const socket = await (client as unknown as { tcpConnect(h: string, p: number): Promise<TelnetClientTransport | null> }).tcpConnect('10.0.0.20', 23);
    const session = new TelnetClientSession(socket!);
    await flush();
    session.drain();
    session.send('alice');
    await flush();
    session.send('alicepw');
    await flush();
    session.drain();
    session.send('sudo whoami');
    await flush();
    expect(session.drain()).toContain('[sudo] password for alice:');
    session.send('alicepw');
    await flush();
    expect(session.drain()).toMatch(/\broot\b/);
  });
});
