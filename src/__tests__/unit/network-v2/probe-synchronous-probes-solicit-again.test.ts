/**
 * Measured: a machine is switched off, Test-NetConnection fails, the machine comes back and
 * Test-NetConnection still answers False for two seconds, while `ping` typed in the same console is
 * answered. The unanswered ARP request was held as "in flight", so the synchronous echo and the
 * synchronous TCP probe queued their packet behind it and sent no request, where every other
 * synchronous client (tcpEgressOptions, sendPingProbeSync6) solicits first.
 *
 * Discrimination (git stash of EndHost.ts): 2 of the 4 cases fall. The two others are witnesses that
 * pass either way: the peer answers before the outage, and is really silent during it.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { WindowsPC } from '@/network/devices/WindowsPC';
import { WindowsServer } from '@/network/devices/WindowsServer';
import { Cable } from '@/network/hardware/Cable';
import { IPAddress, SubnetMask } from '@/network/core/types';
import { PowerShellSubShell } from '@/terminal/subshells/PowerShellSubShell';

describe('synchronous probes after an outage', () => {
  let server: WindowsServer;
  let client: WindowsPC;
  const peer = new IPAddress('10.0.0.1');
  const ps = async (line: string): Promise<string> =>
    (await PowerShellSubShell.create(client).subShell.processLine(line)).output.join('\n').trim();
  const smb = (): Promise<string> => ps('(Test-NetConnection 10.0.0.1 -Port 445 -WarningAction SilentlyContinue).TcpTestSucceeded');

  beforeEach(() => {
    server = new WindowsServer('SRV', 0, 0);
    client = new WindowsPC('windows-pc', 'PC', 0, 0);
    server.powerOn();
    client.powerOn();
    new Cable('link').connect(server.getPort('eth0')!, client.getPort('eth0')!);
    server.configureInterface('eth0', peer, new SubnetMask('255.255.255.0'));
    client.configureInterface('eth0', new IPAddress('10.0.0.2'), new SubnetMask('255.255.255.0'));
  });

  it('WITNESS: the peer answers before the outage', async () => {
    expect(await smb()).toBe('True');
    expect(client.sendPingProbeSync(peer).success).toBe(true);
  });

  it('WITNESS: the peer is silent while it is off', async () => {
    server.powerOff();
    expect(await smb()).toBe('False');
    expect(client.sendPingProbeSync(peer).success).toBe(false);
  });

  it('reaches the port as soon as the peer is back', async () => {
    server.powerOff();
    expect(await smb()).toBe('False');
    server.powerOn();
    expect(await smb()).toBe('True');
  });

  it('gets the echo reply as soon as the peer is back', () => {
    server.powerOff();
    expect(client.sendPingProbeSync(peer).success).toBe(false);
    server.powerOn();
    expect(client.sendPingProbeSync(peer).success).toBe(true);
  });
});
