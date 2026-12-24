/*
 * `ssh -R 0:host:port`: the server allocates the listening port and the client prints it.
 * Source: OpenSSH 8.9p1 (the version the simulator announces). readconf.c parse_forward() refuses a listen port 0 only
 * when the forward is not remote ("!remotefwd && fwd->listen_port == 0") and a connect port that is not positive.
 * ssh.c ssh_confirm_remote_forward() reads the uint32 the server put in its SSH_MSG_REQUEST_SUCCESS (RFC 4254 §7.1:
 * "If a client passes 0 as port number to bind and has 'want reply' as TRUE, then the server allocates the next
 * available unprivileged port number, and replies with the following message") and logs
 * "Allocated port %u for remote forward to %s:%d" with the connect host as typed.
 * Measured before the fix (git stash on src/network and src/terminal): 4 of the 5 cases fall - the spec was dropped by
 * SshPortForward.parse, so no tcpip-forward request left the client, nothing listened on the server and ssh printed
 * nothing. Passes either way: the WITNESS (a fixed -R port listens on the server and relays to the target), which proves
 * the lab and the forwarding path.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { resetCounters, MACAddress, IPAddress, SubnetMask } from '@/network/core/types';
import { Logger } from '@/network/core/Logger';
import { EquipmentRegistry } from '@/network/equipment/EquipmentRegistry';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { GenericSwitch } from '@/network/devices/GenericSwitch';
import { Cable } from '@/network/hardware/Cable';
import { LinuxTerminalSession } from '@/terminal/sessions/LinuxTerminalSession';
import type { KeyEvent } from '@/terminal/sessions/TerminalSession';
import { buildLan, assignIps, PC2_IP, PC3_IP, type SshLan } from './ssh-lan-fixtures';

const settle = () => new Promise<void>((resolve) => setTimeout(resolve, 30));
const LINUX_EPHEMERAL = { low: 32768, high: 60999 };

function echoService(device: SshLan['pc3'], port: number): void {
  device.getTcpStack().listen(port, {
    onAccept: (socket) => { socket.onData((data) => { socket.send(`ECHO:${String(data)}`); }); },
  });
}

async function talk(from: SshLan['pc2'], host: string, port: number, payload: string): Promise<string> {
  const replies: string[] = [];
  const socket = from.getTcpStack().connect(host, port, { onData: (data) => replies.push(String(data)) });
  await settle();
  socket?.send(payload);
  await settle();
  return replies.join('');
}

const listenerOn = (device: SshLan['pc2'], port: number) =>
  device.getTcpStack().listListeners().find((listener) => listener.localPort === port);

let lan: SshLan;

beforeEach(async () => {
  resetCounters();
  MACAddress.resetCounter();
  Logger.reset();
  EquipmentRegistry.getInstance().clear();
  lan = buildLan();
  await assignIps(lan);
});

describe('ssh -R with a listen port of 0', () => {
  it('WITNESS: a fixed -R port listens on the server and relays to the target', async () => {
    echoService(lan.pc3, 8080);
    await lan.pc1.executeCommand(`ssh -f -N -R 9100:${PC3_IP}:8080 user@${PC2_IP}`, 'admin\n');
    expect(await talk(lan.pc2, '127.0.0.1', 9100, 'PING')).toBe('ECHO:PING');
  });

  it('ssh prints the port the server allocated, in the words of ssh_confirm_remote_forward', async () => {
    const output = await lan.pc1.executeCommand(`ssh -f -N -R 0:${PC3_IP}:8080 user@${PC2_IP}`, 'admin\n');
    expect(output).toMatch(new RegExp(`^Allocated port (\\d+) for remote forward to ${PC3_IP.replace(/\./g, '\\.')}:8080$`, 'm'));
  });

  it('the allocated port is an ephemeral port the server listens on, on the loopback', async () => {
    const output = await lan.pc1.executeCommand(`ssh -f -N -R 0:${PC3_IP}:8080 user@${PC2_IP}`, 'admin\n');
    const port = Number(/Allocated port (\d+)/.exec(output)?.[1]);
    expect(port).toBeGreaterThanOrEqual(LINUX_EPHEMERAL.low);
    expect(port).toBeLessThanOrEqual(LINUX_EPHEMERAL.high);
    expect(listenerOn(lan.pc2, port)?.localIp).toBe('127.0.0.1');
  });

  it('a connection to the allocated port reaches the target through the tunnel', async () => {
    echoService(lan.pc3, 8080);
    const output = await lan.pc1.executeCommand(`ssh -f -N -R 0:${PC3_IP}:8080 user@${PC2_IP}`, 'admin\n');
    const port = Number(/Allocated port (\d+)/.exec(output)?.[1]);
    expect(await talk(lan.pc2, '127.0.0.1', port, 'PONG')).toBe('ECHO:PONG');
  });

  it('the interactive terminal prints the same line', async () => {
    const key = (name: string): KeyEvent => ({ key: name, ctrlKey: false, altKey: false, metaKey: false, shiftKey: false });
    const flush = async (): Promise<void> => {
      for (let round = 0; round < 30; round += 1) {
        await Promise.resolve();
        await new Promise<void>((resolve) => setTimeout(resolve, 0));
      }
    };
    const client = new LinuxPC('linux-pc', 'CLI');
    const server = new LinuxServer('linux-server', 'SRV');
    const sw = new GenericSwitch('switch-generic', 'SW', 8, 0, 0);
    const mask = new SubnetMask('255.255.255.0');
    client.configureInterface('eth0', new IPAddress('10.0.9.1'), mask);
    server.configureInterface('eth0', new IPAddress('10.0.9.2'), mask);
    new Cable('t1').connect(client.getPort('eth0')!, sw.getPorts()[0]);
    new Cable('t2').connect(server.getPort('eth0')!, sw.getPorts()[1]);
    await server.executeCommand('useradd -m alice');
    await server.executeCommand('sh -c "echo \'alice:secret\' | chpasswd"');
    const terminal = new LinuxTerminalSession('t', client);
    await terminal.init();
    terminal.setInput('ssh -o StrictHostKeyChecking=accept-new -R 0:localhost:8080 alice@10.0.9.2');
    terminal.handleKey(key('Enter'));
    await flush();
    terminal.setPasswordBuf('secret');
    terminal.handleKey(key('Enter'));
    await flush();
    const transcript = terminal.lines.map((line) => (typeof line === 'string' ? line : line.text ?? '')).join('\n');
    const port = Number(/^Allocated port (\d+) for remote forward to localhost:8080$/m.exec(transcript)?.[1]);
    expect(port).toBeGreaterThanOrEqual(LINUX_EPHEMERAL.low);
    expect(server.getTcpStack().listListeners().some((listener) => listener.localPort === port)).toBe(true);
  });
});
