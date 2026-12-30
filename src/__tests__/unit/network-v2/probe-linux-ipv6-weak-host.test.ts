/*
 * A Linux host answers for every global IPv6 address it owns, whatever the interface the packet came by (the weak host model
 * its IPv4 side already had); Windows only answers on the interface that carries the address (strong host model).
 * Before the fix the first case fell: the packet was forwarded or dropped. The two others pass either way (witness, Windows).
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { WindowsPC } from '@/network/devices/WindowsPC';
import { Cable } from '@/network/hardware/Cable';
import { IPv6Address, MACAddress, resetCounters } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';

beforeEach(() => { resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); });

async function asker(peer: LinuxPC | WindowsPC, peerPort: string): Promise<LinuxPC> {
  const host = new LinuxPC('linux-pc', 'A', 0, 0);
  new Cable('c').connect(host.getPort('eth0')!, peer.getPort(peerPort)!);
  for (const line of ['sudo ip link set eth0 up', 'sudo ip -6 addr add 2001:db8:1::1/64 dev eth0', 'sudo ip -6 route add 2001:db8:9::/48 via 2001:db8:1::2']) await host.executeCommand(line);
  return host;
}

describe('the address of another interface', () => {
  it('is answered by a Linux host', async () => {
    const peer = new LinuxPC('linux-pc', 'B', 0, 0);
    const host = await asker(peer, 'eth0');
    for (const line of ['sudo ip link set eth0 up', 'sudo ip -6 addr add 2001:db8:1::2/64 dev eth0', 'sudo ip -6 addr add 2001:db8:9::9/128 dev lo']) await peer.executeCommand(line);
    expect(await host.executeCommand('ping -6 -c 1 -W 1 2001:db8:9::9')).toContain(' 0% packet loss');
  });

  it('witness: the address of the interface itself is answered', async () => {
    const peer = new LinuxPC('linux-pc', 'B', 0, 0);
    const host = await asker(peer, 'eth0');
    for (const line of ['sudo ip link set eth0 up', 'sudo ip -6 addr add 2001:db8:1::2/64 dev eth0']) await peer.executeCommand(line);
    expect(await host.executeCommand('ping -6 -c 1 -W 1 2001:db8:1::2')).toContain(' 0% packet loss');
  });

  it('is not answered by a Windows host', async () => {
    const peer = new WindowsPC('windows-pc', 'W', 0, 0);
    const [first, second] = peer.getPorts();
    const host = await asker(peer, first.getName());
    first.configureIPv6(new IPv6Address('2001:db8:1::2'), 64);
    second?.configureIPv6(new IPv6Address('2001:db8:9::9'), 128);
    expect(await host.executeCommand('ping -6 -c 1 -W 1 2001:db8:9::9')).toContain('100% packet loss');
  });
});
